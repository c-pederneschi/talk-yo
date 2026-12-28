import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import path from "node:path";
import type { ChatMessage } from "./chat-types";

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
    database.exec("CREATE INDEX IF NOT EXISTS messages_room_id ON messages(room, id)");
  }

  return database;
}

export function listMessages(room: string): ChatMessage[] {
  const rows = getDatabase()
    .prepare(
      `SELECT id, name, text, image_url AS imageUrl, created_at AS createdAt
       FROM messages WHERE room = ? ORDER BY id DESC LIMIT 100`,
    )
    .all(room) as ChatMessage[];

  return rows.reverse();
}

export function insertMessage(room: string, message: ChatMessage): number {
  const result = getDatabase()
    .prepare(
      "INSERT INTO messages (room, name, text, image_url, created_at) VALUES (?, ?, ?, ?, ?)",
    )
    .run(room, message.name, message.text, message.imageUrl, message.createdAt);

  return Number(result.lastInsertRowid);
}
