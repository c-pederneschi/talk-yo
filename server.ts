import { createServer } from "node:http";
import { parse } from "node:url";
import next from "next";
import { Server } from "socket.io";
import { insertMessage, listMessages } from "./lib/database";
import type {
  ChatSocketData,
  ChatMessage,
  ClientToServerEvents,
  ServerToClientEvents,
} from "./lib/chat-types";
import { isValidRoomSlug } from "./lib/rooms";

const dev = process.env.NODE_ENV !== "production";
const hostname = "0.0.0.0";
const port = Number(process.env.PORT ?? 3000);
const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

async function startServer() {
  await app.prepare();

  const httpServer = createServer((request, response) => {
    handle(request, response, parse(request.url ?? "/", true));
  });

  const io = new Server<
    ClientToServerEvents,
    ServerToClientEvents,
    Record<string, never>,
    ChatSocketData
  >(httpServer);

  io.on("connection", (socket) => {
    socket.on("chat:join", (room, acknowledge) => {
      try {
        if (!isValidRoomSlug(room)) {
          acknowledge?.({ ok: false, error: "O link desta sala não é válido." });
          return;
        }

        if (socket.data.room && socket.data.room !== room) {
          void socket.leave(socket.data.room);
        }
        socket.data.room = room;
        void socket.join(room);
        acknowledge?.({ ok: true, messages: listMessages(room) });
      } catch (error) {
        console.error("Falha ao carregar sala:", error);
        acknowledge?.({
          ok: false,
          error: "Não foi possível entrar nesta sala. Tente novamente.",
        });
      }
    });

    socket.on("chat:send", (payload, acknowledge) => {
      try {
        const room = socket.data.room;
        if (!room) {
          acknowledge?.({ ok: false, error: "Entre em uma sala antes de enviar." });
          return;
        }

        const name = payload.name
          .replace(/[\u0000-\u001f\u007f]/g, "")
          .trim()
          .slice(0, 32);
        const text = payload.text.trim().slice(0, 500);
        const imageUrl = payload.imageUrl?.trim() || null;

        if (!name || (!text && !imageUrl)) {
          acknowledge?.({ ok: false, error: "Escreva uma mensagem para enviar." });
          return;
        }

        if (imageUrl && !/^\/uploads\/[a-f0-9-]+\.(png|jpe?g|gif|webp)$/i.test(imageUrl)) {
          acknowledge?.({ ok: false, error: "A imagem enviada não é válida." });
          return;
        }

        const message: ChatMessage = {
          id: 0,
          name,
          text,
          imageUrl,
          createdAt: new Date().toISOString(),
        };
        message.id = insertMessage(room, message);
        io.to(room).emit("chat:new", message);
        acknowledge?.({ ok: true });
      } catch (error) {
        console.error("Falha ao salvar mensagem:", error);
        acknowledge?.({
          ok: false,
          error: "Não foi possível enviar a mensagem. Tente novamente.",
        });
      }
    });
  });

  httpServer.listen(port, hostname, () => {
    console.log(`> Chat disponível em http://localhost:${port}`);
  });
}

startServer().catch((error: unknown) => {
  console.error("Não foi possível iniciar o servidor:", error);
  process.exitCode = 1;
});
