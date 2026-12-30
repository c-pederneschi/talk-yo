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
import { listOnlineUsers, type PresenceMember } from "./lib/presence";
import { isValidRoomSlug } from "./lib/rooms";

const dev = process.env.NODE_ENV !== "production";
const hostname = "0.0.0.0";
const port = Number(process.env.PORT ?? 3000);
const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

function cleanName(name: unknown) {
  if (typeof name !== "string") return "";
  return name
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, 32);
}

// O retorno vem do cliente: um valor que não é função derrubaria o handler.
function safeAcknowledge<T>(acknowledge: ((result: T) => void) | undefined) {
  return (result: T) => {
    if (typeof acknowledge === "function") acknowledge(result);
  };
}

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

  function broadcastPresence(room: string) {
    const members: PresenceMember[] = [];
    for (const socketId of io.sockets.adapter.rooms.get(room) ?? []) {
      const data = io.sockets.sockets.get(socketId)?.data;
      if (data?.name) {
        members.push({ socketId, name: data.name, clientId: data.clientId ?? socketId });
      }
    }
    for (const member of members) {
      io.sockets.sockets
        .get(member.socketId)
        ?.emit("presence:update", listOnlineUsers(members, member));
    }
  }

  io.on("connection", (socket) => {
    socket.on("chat:join", (room, identity, respond) => {
      const acknowledge = safeAcknowledge(respond);
      try {
        if (typeof room !== "string" || !isValidRoomSlug(room)) {
          acknowledge({ ok: false, error: "O link desta sala não é válido." });
          return;
        }

        const name = cleanName(identity?.name);
        if (!name) {
          acknowledge({ ok: false, error: "Escolha um apelido para entrar na sala." });
          return;
        }

        const messages = listMessages(room);
        const previousRoom = socket.data.room;
        if (previousRoom && previousRoom !== room) {
          void socket.leave(previousRoom);
          broadcastPresence(previousRoom);
        }
        socket.data.room = room;
        socket.data.name = name;
        socket.data.clientId =
          typeof identity.clientId === "string" && identity.clientId
            ? identity.clientId.slice(0, 64)
            : socket.id;
        void socket.join(room);
        acknowledge({ ok: true, messages });
        broadcastPresence(room);
      } catch (error) {
        console.error("Falha ao carregar sala:", error);
        acknowledge({
          ok: false,
          error: "Não foi possível entrar nesta sala. Tente novamente.",
        });
      }
    });

    socket.on("chat:rename", (newName) => {
      const name = cleanName(newName);
      const room = socket.data.room;
      if (!name || !room || name === socket.data.name) return;
      socket.data.name = name;
      broadcastPresence(room);
    });

    socket.on("disconnect", () => {
      if (socket.data.room) broadcastPresence(socket.data.room);
    });

    socket.on("chat:send", (payload, respond) => {
      const acknowledge = safeAcknowledge(respond);
      try {
        const { room, name } = socket.data;
        if (!room || !name) {
          acknowledge({ ok: false, error: "Entre em uma sala antes de enviar." });
          return;
        }

        const text = payload.text.trim().slice(0, 500);
        const imageUrl = payload.imageUrl?.trim() || null;

        if (!text && !imageUrl) {
          acknowledge({ ok: false, error: "Escreva uma mensagem para enviar." });
          return;
        }

        if (imageUrl && !/^\/uploads\/[a-f0-9-]+\.(png|jpe?g|gif|webp)$/i.test(imageUrl)) {
          acknowledge({ ok: false, error: "A imagem enviada não é válida." });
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
        acknowledge({ ok: true });
      } catch (error) {
        console.error("Falha ao salvar mensagem:", error);
        acknowledge({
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
