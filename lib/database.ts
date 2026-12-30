import type { ChatMessage, Mention, RoomMember } from "./chat-types";
import { callFunction } from "./supabase";

// As consultas ficam em supabase/migrations, como funções do banco.

export function joinRoom(room: string, clientId: string, name: string, onlineIds: Set<number>) {
  return callFunction<{ memberId: number; messages: ChatMessage[]; mentions: ChatMessage[] }>(
    "chat_join",
    { p_room: room, p_client_id: clientId, p_name: name, p_online_ids: [...onlineIds] },
  );
}

export function insertMessage(
  room: string,
  message: {
    memberId: number;
    name: string;
    text: string;
    imageUrl: string | null;
    replyToId: number | null;
    mentions: Mention[];
  },
) {
  return callFunction<ChatMessage>("chat_send", {
    p_room: room,
    p_member_id: message.memberId,
    p_name: message.name,
    p_text: message.text,
    p_image_url: message.imageUrl,
    p_reply_to: message.replyToId,
    p_mentions: message.mentions,
  });
}

/** Null se a mensagem não existe na sala ou está distante demais para carregar. */
export function listMessagesAround(room: string, messageId: number) {
  return callFunction<ChatMessage[] | null>("chat_history", {
    p_room: room,
    p_message_id: messageId,
  });
}

/** Quem passou pela sala nos últimos 7 dias. */
export function listMembers(room: string) {
  return callFunction<Omit<RoomMember, "online">[]>("chat_members", { p_room: room });
}

export function renameMember(memberId: number, name: string) {
  return callFunction<null>("chat_rename", { p_member_id: memberId, p_name: name });
}

export function touchMembers(memberIds: number[]) {
  return callFunction<null>("chat_touch", { p_member_ids: memberIds });
}

/** Retorna a posição gravada, ou null se nada mudou. */
export function markRead(room: string, memberId: number, messageId: number) {
  return callFunction<number | null>("chat_mark_read", {
    p_room: room,
    p_member_id: memberId,
    p_message_id: messageId,
  });
}
