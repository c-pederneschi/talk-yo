import { createServer } from "node:http";
import { parse } from "node:url";
import next from "next";
import { Server } from "socket.io";
import {
  insertMessage,
  joinMember,
  listMembers,
  listMentions,
  listMessages,
  listMessagesAround,
  markRead,
  renameMember,
  touchMembers,
} from "./lib/database";
import type {
  ChatSocketData,
  ClientToServerEvents,
  ServerToClientEvents,
} from "./lib/chat-types";
import { splitMessageText } from "./lib/message-text";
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

  function socketsIn(room: string) {
    return [...(io.sockets.adapter.rooms.get(room) ?? [])].flatMap(
      (id) => io.sockets.sockets.get(id) ?? [],
    );
  }

  function onlineMembers(room: string) {
    return new Set(socketsIn(room).flatMap((socket) => socket.data.memberId ?? []));
  }

  function findMentions(room: string, text: string) {
    if (!text.includes("@")) return [];
    const members = listMembers(room, onlineMembers(room));
    const mentioned = new Set(
      splitMessageText(text, members.map((member) => member.name)).flatMap((part) =>
        part.type === "mention" ? part.name.toLowerCase() : [],
      ),
    );
    return members
      .filter((member) => mentioned.has(member.name.toLowerCase()))
      .map((member) => ({ memberId: member.id, name: member.name }));
  }

  function broadcastMembers(room: string) {
    io.to(room).emit("members:update", listMembers(room, onlineMembers(room)));
  }

  function handleLeave(room: string, memberId: number) {
    try {
      if (!onlineMembers(room).has(memberId)) {
        touchMembers([memberId]);
        io.to(room).emit("chat:typing", memberId, false);
      }
      broadcastMembers(room);
    } catch (error) {
      console.error("Falha ao registrar saída:", error);
    }
  }

  // Mantém o "visto por último" correto mesmo se o servidor for encerrado.
  setInterval(() => {
    try {
      touchMembers(
        [...io.sockets.sockets.values()].flatMap((socket) => socket.data.memberId ?? []),
      );
    } catch (error) {
      console.error("Falha ao atualizar presença:", error);
    }
  }, 60_000).unref();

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

        const { room: previousRoom, memberId: previousMember } = socket.data;
        if (previousRoom && previousMember && previousRoom !== room) {
          void socket.leave(previousRoom);
          handleLeave(previousRoom, previousMember);
        }
        const clientId =
          typeof identity.clientId === "string" && identity.clientId
            ? identity.clientId.slice(0, 64)
            : socket.id;
        const memberId = joinMember(room, clientId, name, onlineMembers(room));
        const messages = listMessages(room);
        socket.data = { room, name, memberId };
        void socket.join(room);
        acknowledge({ ok: true, memberId, messages, mentions: listMentions(memberId) });
        broadcastMembers(room);
      } catch (error) {
        console.error("Falha ao carregar sala:", error);
        acknowledge({
          ok: false,
          error: "Não foi possível entrar nesta sala. Tente novamente.",
        });
      }
    });

    socket.on("chat:history", (messageId, respond) => {
      const acknowledge = safeAcknowledge(respond);
      const { room } = socket.data;
      try {
        const messages =
          room && Number.isSafeInteger(messageId) ? listMessagesAround(room, messageId) : null;
        acknowledge(
          messages
            ? { ok: true, messages }
            : { ok: false, error: "Essa mensagem não existe mais ou é antiga demais." },
        );
      } catch (error) {
        console.error("Falha ao carregar histórico:", error);
        acknowledge({ ok: false, error: "Não foi possível carregar a mensagem." });
      }
    });

    socket.on("chat:rename", (newName) => {
      const name = cleanName(newName);
      const { room, memberId } = socket.data;
      if (!name || !room || !memberId || name === socket.data.name) return;
      try {
        renameMember(memberId, name);
        // As outras abas da mesma pessoa acompanham a troca.
        for (const peer of socketsIn(room)) {
          if (peer.data.memberId === memberId) peer.data.name = name;
        }
        broadcastMembers(room);
      } catch (error) {
        console.error("Falha ao trocar apelido:", error);
      }
    });

    socket.on("chat:read", (messageId) => {
      const { room, memberId } = socket.data;
      if (!room || !memberId || !Number.isSafeInteger(messageId)) return;
      try {
        const readId = markRead(room, memberId, messageId);
        if (readId !== null) io.to(room).emit("chat:read", memberId, readId);
      } catch (error) {
        console.error("Falha ao registrar leitura:", error);
      }
    });

    socket.on("chat:typing", (typing) => {
      const { room, memberId } = socket.data;
      if (!room || !memberId) return;
      socket.to(room).emit("chat:typing", memberId, typing === true);
    });

    socket.on("disconnect", () => {
      const { room, memberId } = socket.data;
      if (room && memberId) handleLeave(room, memberId);
    });

    socket.on("chat:send", (payload, respond) => {
      const acknowledge = safeAcknowledge(respond);
      try {
        const { room, name, memberId } = socket.data;
        if (!room || !name || !memberId) {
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

        const message = insertMessage(room, {
          memberId,
          name,
          text,
          imageUrl,
          replyToId: Number.isSafeInteger(payload.replyToId) ? payload.replyToId! : null,
          mentions: findMentions(room, text),
        });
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
