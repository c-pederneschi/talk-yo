import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import path from "node:path";
import type { ChatMessage, Mention, RoomMember } from "./chat-types";

let database: Database.Database | undefined;

function getDatabase() {
  if (!database) {
    const directory = path.join(process.cwd(), "data");
    mkdirSync(directory, { recursive: true });
    database = new Database(path.join(directory, "chat.sqlite"));
    database.pragma("journal_mode = WAL");
    database.exec(`
      CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        room TEXT NOT NULL DEFAULT 'papo-livre',
        name TEXT NOT NULL,
        text TEXT NOT NULL,
        image_url TEXT,
        created_at TEXT NOT NULL
      )
    `);

    const columns = database.pragma("table_info(messages)") as {
      name: string;
    }[];
    if (!columns.some((column) => column.name === "room")) {
      database.exec(
        "ALTER TABLE messages ADD COLUMN room TEXT NOT NULL DEFAULT 'papo-livre'",
      );
    }
    if (!columns.some((column) => column.name === "member_id")) {
      database.exec("ALTER TABLE messages ADD COLUMN member_id INTEGER");
    }
    if (!columns.some((column) => column.name === "reply_to")) {
      database.exec("ALTER TABLE messages ADD COLUMN reply_to INTEGER");
    }
    database.exec(`
      CREATE TABLE IF NOT EXISTS members (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        room TEXT NOT NULL,
        client_id TEXT NOT NULL,
        name TEXT NOT NULL,
        last_seen TEXT NOT NULL,
        last_read_id INTEGER NOT NULL DEFAULT 0,
        joined_after_id INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS members_room_client ON members(room, client_id);
      CREATE TABLE IF NOT EXISTS mentions (
        member_id INTEGER NOT NULL,
        message_id INTEGER NOT NULL,
        name TEXT NOT NULL,
        PRIMARY KEY (member_id, message_id)
      ) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS mentions_message ON mentions(message_id);
    `);
    database.exec("CREATE INDEX IF NOT EXISTS messages_room_id ON messages(room, id)");
  }

  return database;
}

const messageQuery = `
  SELECT m.id, m.member_id AS memberId, m.name, m.text, m.image_url AS imageUrl,
         m.created_at AS createdAt, q.id AS quotedId, q.name AS quotedName,
         q.text AS quotedText, q.image_url AS quotedImageUrl,
         (SELECT json_group_array(json_object('memberId', member_id, 'name', name))
          FROM mentions WHERE message_id = m.id) AS mentions
  FROM messages m
  LEFT JOIN messages q ON q.id = m.reply_to AND q.room = m.room`;

interface MessageRow extends Omit<ChatMessage, "replyTo" | "mentions"> {
  mentions: string;
  quotedId: number | null;
  quotedName: string;
  quotedText: string;
  quotedImageUrl: string | null;
}

function toMessage(row: MessageRow): ChatMessage {
  const { quotedId, quotedName, quotedText, quotedImageUrl, mentions, ...message } = row;
  return {
    ...message,
    mentions: JSON.parse(mentions) as Mention[],
    replyTo:
      quotedId === null
        ? null
        : {
            id: quotedId,
            name: quotedName,
            text: quotedText,
            imageUrl: quotedImageUrl,
          },
  };
}

export function listMessages(room: string): ChatMessage[] {
  const rows = getDatabase()
    .prepare(`${messageQuery} WHERE m.room = ? ORDER BY m.id DESC LIMIT 100`)
    .all(room) as MessageRow[];

  return rows.reverse().map(toMessage);
}

const historyLimit = 500;
const historyContext = 20;

/**
 * Tudo que há entre pouco antes da mensagem e o momento atual; null se ela não
 * existe na sala ou está distante demais para carregar.
 */
export function listMessagesAround(room: string, messageId: number): ChatMessage[] | null {
  const position = getDatabase()
    .prepare(
      `SELECT (SELECT COUNT(*) FROM messages WHERE room = @room AND id >= @messageId)
       WHERE EXISTS (SELECT 1 FROM messages WHERE room = @room AND id = @messageId)`,
    )
    .pluck()
    .get({ room, messageId }) as number | undefined;
  if (position === undefined || position > historyLimit) return null;

  const rows = getDatabase()
    .prepare(`${messageQuery} WHERE m.room = ? ORDER BY m.id DESC LIMIT ?`)
    .all(room, position + historyContext) as MessageRow[];
  return rows.reverse().map(toMessage);
}

export function listMentions(memberId: number): ChatMessage[] {
  const rows = getDatabase()
    .prepare(
      `${messageQuery}
       JOIN mentions mine ON mine.message_id = m.id AND mine.member_id = ?
       WHERE m.member_id IS NOT mine.member_id
       ORDER BY m.id DESC LIMIT 50`,
    )
    .all(memberId) as MessageRow[];
  return rows.reverse().map(toMessage);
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
): ChatMessage {
  const database = getDatabase();
  const messageId = database.transaction(() => {
    const { lastInsertRowid } = database
      .prepare(
        `INSERT INTO messages (room, member_id, name, text, image_url, reply_to, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        room,
        message.memberId,
        message.name,
        message.text,
        message.imageUrl,
        message.replyToId,
        new Date().toISOString(),
      );
    const insertMention = database.prepare(
      "INSERT OR IGNORE INTO mentions (member_id, message_id, name) VALUES (?, ?, ?)",
    );
    for (const mention of message.mentions) {
      insertMention.run(mention.memberId, lastInsertRowid, mention.name);
    }
    return lastInsertRowid;
  })();

  return toMessage(
    database.prepare(`${messageQuery} WHERE m.id = ?`).get(messageId) as MessageRow,
  );
}

function latestMessageId(room: string): number {
  return getDatabase()
    .prepare("SELECT COALESCE(MAX(id), 0) FROM messages WHERE room = ?")
    .pluck()
    .get(room) as number;
}

function findMembers(room: string, clientId: string) {
  return getDatabase()
    .prepare(
      "SELECT id, name FROM members WHERE room = ? AND client_id = ? ORDER BY last_seen DESC",
    )
    .all(room, clientId) as { id: number; name: string }[];
}

/**
 * Encontra ou cria o participante. O mesmo navegador voltando com outro apelido
 * continua sendo a mesma pessoa, a não ser que o apelido anterior ainda esteja
 * online em outra aba.
 */
export function joinMember(
  room: string,
  clientId: string,
  name: string,
  onlineIds: Set<number>,
): number {
  const known = findMembers(room, clientId);
  const member =
    known.find((candidate) => candidate.name === name) ??
    known.find((candidate) => !onlineIds.has(candidate.id));
  const now = new Date().toISOString();

  if (member) {
    getDatabase()
      .prepare("UPDATE members SET name = ?, last_seen = ? WHERE id = ?")
      .run(name, now, member.id);
    return member.id;
  }

  const result = getDatabase()
    .prepare(
      `INSERT INTO members (room, client_id, name, last_seen, joined_after_id)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .run(room, clientId, name, now, latestMessageId(room));
  return Number(result.lastInsertRowid);
}

export function renameMember(memberId: number, name: string) {
  getDatabase().prepare("UPDATE members SET name = ? WHERE id = ?").run(name, memberId);
}

export function touchMembers(memberIds: Iterable<number>) {
  const update = getDatabase().prepare("UPDATE members SET last_seen = ? WHERE id = ?");
  const now = new Date().toISOString();
  for (const memberId of memberIds) update.run(now, memberId);
}

/** Retorna a posição gravada, ou null se nada mudou. */
export function markRead(room: string, memberId: number, messageId: number): number | null {
  const readId = Math.min(messageId, latestMessageId(room));
  const result = getDatabase()
    .prepare("UPDATE members SET last_read_id = ? WHERE id = ? AND last_read_id < ?")
    .run(readId, memberId, readId);
  return result.changes > 0 ? readId : null;
}

const memberRetention = 7 * 24 * 60 * 60 * 1000;

/** Quem está online e quem passou pela sala nos últimos 7 dias. */
export function listMembers(room: string, onlineIds: Set<number>): RoomMember[] {
  const rows = getDatabase()
    .prepare(
      `SELECT id, name, last_seen AS lastSeen, last_read_id AS lastReadId,
              joined_after_id AS joinedAfterId
       FROM members WHERE room = ? AND last_seen >= ? ORDER BY last_seen DESC`,
    )
    .all(room, new Date(Date.now() - memberRetention).toISOString()) as Omit<
    RoomMember,
    "online"
  >[];
  return rows.map((row) => ({ ...row, online: onlineIds.has(row.id) }));
}
