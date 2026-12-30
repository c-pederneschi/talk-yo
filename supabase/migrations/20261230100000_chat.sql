-- Só o servidor do chat (chave secreta, papel service_role) acessa estes dados.
-- RLS fica ligado e sem políticas: as chaves públicas não leem nem gravam nada.

create table public.members (
  id bigint generated always as identity primary key,
  room text not null,
  client_id text not null,
  name text not null,
  last_seen timestamptz not null default now(),
  last_read_id bigint not null default 0,
  joined_after_id bigint not null default 0
);
create index members_room_client on public.members (room, client_id);
create index members_room_last_seen on public.members (room, last_seen desc);

create table public.messages (
  id bigint generated always as identity primary key,
  room text not null,
  member_id bigint references public.members (id) on delete set null,
  name text not null,
  text text not null,
  image_url text,
  reply_to bigint references public.messages (id) on delete set null,
  created_at timestamptz not null default now()
);
create index messages_room_id on public.messages (room, id desc);
create index messages_member_id on public.messages (member_id);
create index messages_reply_to on public.messages (reply_to);

create table public.mentions (
  member_id bigint not null references public.members (id) on delete cascade,
  message_id bigint not null references public.messages (id) on delete cascade,
  name text not null,
  primary key (member_id, message_id)
);
create index mentions_message on public.mentions (message_id);

alter table public.members enable row level security;
alter table public.messages enable row level security;
alter table public.mentions enable row level security;

create function public.chat_iso(value timestamptz) returns text
language sql immutable set search_path = ''
as $$ select to_char(value at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') $$;

-- Mensagem no formato que o site espera, com a citação e as menções.
create function public.chat_message_json(m public.messages) returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'id', m.id,
    'memberId', m.member_id,
    'name', m.name,
    'text', m.text,
    'imageUrl', m.image_url,
    'createdAt', public.chat_iso(m.created_at),
    'replyTo', (
      select jsonb_build_object('id', q.id, 'name', q.name, 'text', q.text, 'imageUrl', q.image_url)
      from public.messages q where q.id = m.reply_to
    ),
    'mentions', coalesce((
      select jsonb_agg(jsonb_build_object('memberId', x.member_id, 'name', x.name))
      from public.mentions x where x.message_id = m.id
    ), '[]'::jsonb)
  )
$$;

create function public.chat_recent_messages(p_room text, p_limit int) returns jsonb
language sql stable set search_path = ''
as $$
  select coalesce(jsonb_agg(public.chat_message_json(m) order by m.id), '[]'::jsonb)
  from (
    select * from public.messages where room = p_room order by id desc limit p_limit
  ) m
$$;

-- Encontra ou cria o participante e devolve o que a sala precisa para abrir.
-- O mesmo navegador voltando com outro apelido continua sendo a mesma pessoa, a
-- não ser que o apelido anterior ainda esteja online em outra aba.
create function public.chat_join(
  p_room text, p_client_id text, p_name text, p_online_ids bigint[]
) returns jsonb
language plpgsql set search_path = ''
as $$
declare
  v_member_id bigint;
begin
  -- Duas abas entrando juntas não podem criar a mesma pessoa duas vezes.
  perform pg_advisory_xact_lock(hashtextextended(p_room || '/' || p_client_id, 0));

  select id into v_member_id
  from public.members
  where room = p_room and client_id = p_client_id
    and (name = p_name or not id = any (p_online_ids))
  order by (name = p_name) desc, last_seen desc
  limit 1;

  if v_member_id is null then
    insert into public.members (room, client_id, name, joined_after_id)
    values (
      p_room, p_client_id, p_name,
      coalesce((select max(id) from public.messages where room = p_room), 0)
    )
    returning id into v_member_id;
  else
    update public.members set name = p_name, last_seen = now() where id = v_member_id;
  end if;

  return jsonb_build_object(
    'memberId', v_member_id,
    'messages', public.chat_recent_messages(p_room, 100),
    'mentions', coalesce((
      select jsonb_agg(public.chat_message_json(m) order by m.id)
      from (
        select msg.* from public.messages msg
        join public.mentions x on x.message_id = msg.id and x.member_id = v_member_id
        where msg.member_id is distinct from v_member_id
        order by msg.id desc limit 50
      ) m
    ), '[]'::jsonb)
  );
end
$$;

-- p_mentions: [{"memberId": 1, "name": "Ana"}]
create function public.chat_send(
  p_room text, p_member_id bigint, p_name text, p_text text,
  p_image_url text, p_reply_to bigint, p_mentions jsonb
) returns jsonb
language plpgsql set search_path = ''
as $$
declare
  v_message public.messages;
begin
  insert into public.messages (room, member_id, name, text, image_url, reply_to)
  values (
    p_room, p_member_id, p_name, p_text, p_image_url,
    (select id from public.messages where id = p_reply_to and room = p_room)
  )
  returning * into v_message;

  insert into public.mentions (member_id, message_id, name)
  select (item ->> 'memberId')::bigint, v_message.id, item ->> 'name'
  from jsonb_array_elements(p_mentions) item
  on conflict do nothing;

  return public.chat_message_json(v_message);
end
$$;

-- De pouco antes da mensagem até agora; null se ela não existe na sala ou está
-- distante demais para carregar.
create function public.chat_history(p_room text, p_message_id bigint) returns jsonb
language plpgsql stable set search_path = ''
as $$
declare
  v_position int;
begin
  if not exists (
    select 1 from public.messages where id = p_message_id and room = p_room
  ) then
    return null;
  end if;
  select count(*) into v_position from (
    select 1 from public.messages where room = p_room and id >= p_message_id limit 501
  ) newer;
  if v_position > 500 then
    return null;
  end if;
  return public.chat_recent_messages(p_room, v_position + 20);
end
$$;

-- Quem passou pela sala nos últimos 7 dias.
create function public.chat_members(p_room text) returns jsonb
language sql stable set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'name', name, 'lastSeen', public.chat_iso(last_seen),
    'lastReadId', last_read_id, 'joinedAfterId', joined_after_id
  ) order by last_seen desc), '[]'::jsonb)
  from public.members
  where room = p_room and last_seen >= now() - interval '7 days'
$$;

create function public.chat_rename(p_member_id bigint, p_name text) returns void
language sql set search_path = ''
as $$ update public.members set name = p_name where id = p_member_id $$;

create function public.chat_touch(p_member_ids bigint[]) returns void
language sql set search_path = ''
as $$ update public.members set last_seen = now() where id = any (p_member_ids) $$;

-- Devolve a posição gravada, ou null se nada mudou.
create function public.chat_mark_read(p_room text, p_member_id bigint, p_message_id bigint)
returns bigint
language sql set search_path = ''
as $$
  update public.members m
  set last_read_id = latest.id
  from (
    select least(p_message_id, coalesce(max(id), 0)) as id
    from public.messages where room = p_room
  ) latest
  where m.id = p_member_id and m.last_read_id < latest.id
  returning m.last_read_id
$$;

revoke all on public.members, public.messages, public.mentions from anon, authenticated;
grant select, insert, update, delete
  on public.members, public.messages, public.mentions to service_role;

revoke execute on function
  public.chat_iso(timestamptz),
  public.chat_message_json(public.messages),
  public.chat_recent_messages(text, int),
  public.chat_join(text, text, text, bigint[]),
  public.chat_send(text, bigint, text, text, text, bigint, jsonb),
  public.chat_history(text, bigint),
  public.chat_members(text),
  public.chat_rename(bigint, text),
  public.chat_touch(bigint[]),
  public.chat_mark_read(text, bigint, bigint)
from public, anon, authenticated;
grant execute on function
  public.chat_iso(timestamptz),
  public.chat_message_json(public.messages),
  public.chat_recent_messages(text, int),
  public.chat_join(text, text, text, bigint[]),
  public.chat_send(text, bigint, text, text, text, bigint, jsonb),
  public.chat_history(text, bigint),
  public.chat_members(text),
  public.chat_rename(bigint, text),
  public.chat_touch(bigint[]),
  public.chat_mark_read(text, bigint, bigint)
to service_role;

-- Imagens do chat: privadas, entregues pelo próprio site em /uploads/.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'chat-images', 'chat-images', false, 5242880,
  array['image/png', 'image/jpeg', 'image/gif', 'image/webp']
);
