import { createServer } from "node:http";
import { parse } from "node:url";
import next from "next";
import { Server } from "socket.io";
import {
  insertMessage,
  joinRoom,
  listMembers,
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
  // Falha já na partida se o banco não responde: o Render mantém a versão anterior no ar.
  await touchMembers([]);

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

  async function findMentions(room: string, text: string) {
    if (!text.includes("@")) return [];
    const members = await listMembers(room);
    const mentioned = new Set(
      splitMessageText(text, members.map((member) => member.name)).flatMap((part) =>
        part.type === "mention" ? part.name.toLowerCase() : [],
      ),
    );
    return members
      .filter((member) => mentioned.has(member.name.toLowerCase()))
      .map((member) => ({ memberId: member.id, name: member.name }));
  }

  // Várias mudanças seguidas viram um só envio, e um resultado antigo nunca
  // chega depois de um mais novo.
  const pendingBroadcasts = new Map<string, "running" | "again">();

  async function broadcastMembers(room: string) {
    if (pendingBroadcasts.has(room)) {
      pendingBroadcasts.set(room, "again");
      return;
    }
    try {
      do {
        pendingBroadcasts.set(room, "running");
        const members = await listMembers(room);
        const online = onlineMembers(room);
        io.to(room).emit(
          "members:update",
          members.map((member) => ({ ...member, online: online.has(member.id) })),
        );
      } while (pendingBroadcasts.get(room) === "again");
    } catch (error) {
      console.error("Falha ao listar participantes:", error);
    } finally {
      pendingBroadcasts.delete(room);
    }
  }

  async function handleLeave(room: string, memberId: number) {
    if (!onlineMembers(room).has(memberId)) {
      io.to(room).emit("chat:typing", memberId, false);
      await touchMembers([memberId]);
    }
    void broadcastMembers(room);
  }

  // Mantém o "visto por último" correto mesmo se o servidor for encerrado.
  setInterval(() => {
    const online = [...io.sockets.sockets.values()].flatMap(
      (socket) => socket.data.memberId ?? [],
    );
    if (online.length === 0) return;
    touchMembers(online).catch((error: unknown) => {
      console.error("Falha ao atualizar presença:", error);
    });
  }, 60_000).unref();

  io.on("connection", (socket) => {
    // Um evento por vez, na ordem em que chegaram: o banco responde fora de ordem.
    let queue = Promise.resolve();
    function enqueue(description: string, task: () => Promise<void>) {
      queue = queue.then(task).catch((error: unknown) => {
        console.error(`Falha ao ${description}:`, error);
      });
    }

    socket.on("chat:join", (room, identity, respond) => {
      const acknowledge = safeAcknowledge(respond);
      enqueue("carregar sala", async () => {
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
          socket.data = {};
          await socket.leave(previousRoom);
          await handleLeave(previousRoom, previousMember);
        }

        const clientId =
          typeof identity.clientId === "string" && identity.clientId
            ? identity.clientId.slice(0, 64)
            : socket.id;
        try {
          // Entra antes de buscar o histórico, para não perder o que chegar no meio.
          await socket.join(room);
          const { memberId, messages, mentions } = await joinRoom(
            room,
            clientId,
            name,
            onlineMembers(room),
          );
          if (!socket.connected) return;
          socket.data = { room, name, memberId };
          acknowledge({ ok: true, memberId, messages, mentions });
          void broadcastMembers(room);
        } catch (error) {
          if (!socket.data.memberId) void socket.leave(room);
          acknowledge({
            ok: false,
            error: "Não foi possível entrar nesta sala. Tente novamente.",
          });
          throw error;
        }
      });
    });

    socket.on("chat:history", (messageId, respond) => {
      const acknowledge = safeAcknowledge(respond);
      enqueue("carregar histórico", async () => {
        const { room } = socket.data;
        try {
          const messages =
            room && Number.isSafeInteger(messageId)
              ? await listMessagesAround(room, messageId)
              : null;
          acknowledge(
            messages
              ? { ok: true, messages }
              : { ok: false, error: "Essa mensagem não existe mais ou é antiga demais." },
          );
        } catch (error) {
          acknowledge({ ok: false, error: "Não foi possível carregar a mensagem." });
          throw error;
        }
      });
    });

    socket.on("chat:rename", (newName) => {
      enqueue("trocar apelido", async () => {
        const name = cleanName(newName);
        const { room, memberId } = socket.data;
        if (!name || !room || !memberId || name === socket.data.name) return;
        await renameMember(memberId, name);
        // As outras abas da mesma pessoa acompanham a troca.
        for (const peer of [socket, ...socketsIn(room)]) {
          if (peer.data.memberId === memberId) peer.data.name = name;
        }
        void broadcastMembers(room);
      });
    });

    socket.on("chat:read", (messageId) => {
      enqueue("registrar leitura", async () => {
        const { room, memberId } = socket.data;
        if (!room || !memberId || !Number.isSafeInteger(messageId)) return;
        const readId = await markRead(room, memberId, messageId);
        if (readId !== null) io.to(room).emit("chat:read", memberId, readId);
      });
    });

    socket.on("chat:typing", (typing) => {
      const { room, memberId } = socket.data;
      if (!room || !memberId) return;
      socket.to(room).emit("chat:typing", memberId, typing === true);
    });

    socket.on("disconnect", () => {
      enqueue("registrar saída", async () => {
        const { room, memberId } = socket.data;
        if (room && memberId) await handleLeave(room, memberId);
      });
    });

    socket.on("chat:send", (payload, respond) => {
      const acknowledge = safeAcknowledge(respond);
      enqueue("salvar mensagem", async () => {
        const { room, name, memberId } = socket.data;
        if (!room || !name || !memberId) {
          acknowledge({ ok: false, error: "Entre em uma sala antes de enviar." });
          return;
        }

        try {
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

          const message = await insertMessage(room, {
            memberId,
            name,
            // O Postgres não aceita o caractere nulo.
            text: text.replaceAll("\u0000", ""),
            imageUrl,
            replyToId: Number.isSafeInteger(payload.replyToId) ? payload.replyToId! : null,
            mentions: await findMentions(room, text),
          });
          io.to(room).emit("chat:new", message);
          acknowledge({ ok: true });
        } catch (error) {
          acknowledge({
            ok: false,
            error: "Não foi possível enviar a mensagem. Tente novamente.",
          });
          throw error;
        }
      });
    });
  });

  httpServer.listen(port, hostname, () => {
    console.log(`> Chat disponível em http://localhost:${port}`);
  });
}

startServer().catch((error: unknown) => {
  console.error("Não foi possível iniciar o servidor:", error);
  process.exit(1);
});
