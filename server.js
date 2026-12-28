import { createServer } from "node:http";
import next from "next";
import Database from "better-sqlite3";
import { Server } from "socket.io";
import { validateMessage } from "./src/lib/chat-message.js";

const dev =
  process.env.NODE_ENV === "development" ||
  (process.env.NODE_ENV !== "production" && process.env.npm_lifecycle_event !== "start");
const hostname = process.env.HOST || "0.0.0.0";
const port = Number.parseInt(process.env.PORT || "3000", 10);
const app = next({ dev, hostname, port });
const database = new Database(":memory:");

database.exec(`
  CREATE TABLE messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    text TEXT NOT NULL,
    image TEXT,
    created_at TEXT NOT NULL
  )
`);

const insertMessage = database.prepare(`
  INSERT INTO messages (name, text, image, created_at)
  VALUES (@name, @text, @image, @createdAt)
`);
const listMessages = database.prepare(`
  SELECT id, name, text, image, created_at AS createdAt
  FROM messages
  ORDER BY id DESC
  LIMIT 100
`);

app.prepare().then(() => {
  const httpServer = createServer((request, response) => app.getRequestHandler()(request, response));
  const io = new Server(httpServer, { maxHttpBufferSize: 3 * 1024 * 1024 });

  io.on("connection", (socket) => {
    socket.emit("messages:history", listMessages.all().reverse());

    socket.on("message:send", (payload, acknowledge) => {
      const message = validateMessage(payload);
      if (!message) {
        if (typeof acknowledge === "function") {
          acknowledge({ ok: false, error: "Confira o texto, nome e imagem (máximo de 2 MB)." });
        }
        return;
      }

      const createdAt = new Date().toISOString();
      const result = insertMessage.run({ ...message, createdAt });
      io.emit("message:new", {
        id: Number(result.lastInsertRowid),
        ...message,
        createdAt,
      });
      if (typeof acknowledge === "function") acknowledge({ ok: true });
    });
  });

  httpServer.listen(port, hostname, () => {
    console.log(`> Chat disponível em http://localhost:${port}`);
  });
});
