"use client";

import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { io, type Socket } from "socket.io-client";
import type {
  ChatMessage,
  ClientToServerEvents,
  RoomMember,
  ServerToClientEvents,
} from "@/lib/chat-types";
import CameraDialog from "@/components/camera-dialog";
import EmojiPicker from "@/components/emoji-picker";
import MentionsBox from "@/components/mentions-box";
import MessageItem from "@/components/message-item";
import ThemePicker from "@/components/theme-picker";
import { avatarColor, formatDay, formatTime, initials, isSameDay } from "@/lib/format";
import {
  findMentionQuery,
  matchesMentionQuery,
  type MentionQuery,
} from "@/lib/message-text";
import { playNotificationSound, unlockSound, updateFavicon } from "@/lib/notifications";
import { pastedImage, readClipboardImage } from "@/lib/clipboard";
import { prepareImage } from "@/lib/prepare-image";
import { useDismiss } from "@/lib/use-dismiss";

type ChatSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

const maxTextLength = 500;
const loadedMessages = 100;
const sendTimeout = 10_000;

const joinRetryDelay = 4_000;
const reconnectTimeout = 20_000;
const uploadTimeout = 45_000;
// Marca que o celular saiu da página para a galeria ou a câmera.
const pickingStorageKey = "talkyo-picking-image";
const typingInterval = 2_000;
const typingIdle = 3_000;
const typingExpiry = 6_000;
const soundStorageKey = "talkyo-sound";

function isLooking() {
  return document.visibilityState === "visible" && document.hasFocus();
}

function describeTyping(names: string[]) {
  if (names.length === 0) return "";
  if (names.length === 1) return `${names[0]} está digitando`;
  if (names.length === 2) return `${names[0]} e ${names[1]} estão digitando`;
  return `${names.length} pessoas estão digitando`;
}

function describeLastSeen(date: string) {
  return `visto por último ${formatDay(date)} às ${formatTime(date)}`;
}

const groupWindow = 5 * 60 * 1000;

function belongsToGroup(message: ChatMessage, previous?: ChatMessage) {
  return (
    previous !== undefined &&
    previous.name === message.name &&
    previous.memberId === message.memberId &&
    isSameDay(previous.createdAt, message.createdAt) &&
    Date.parse(message.createdAt) - Date.parse(previous.createdAt) < groupWindow
  );
}

// Identifica o navegador, para que várias abas não contem como várias pessoas.
function getClientId() {
  const key = "talkyo-client-id";
  let id = window.localStorage.getItem(key);
  if (!id) {
    // crypto.randomUUID não existe em http fora do localhost.
    id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
    window.localStorage.setItem(key, id);
  }
  return id;
}

/** Junta à lista vinda do servidor o que chegou ao vivo enquanto ela era buscada. */
function mergeNewer(loaded: ChatMessage[], current: ChatMessage[]) {
  const lastId = loaded.at(-1)?.id ?? 0;
  return [...loaded, ...current.filter((message) => message.id > lastId)];
}

function insertInOrder(messages: ChatMessage[], message: ChatMessage) {
  const next = messages.findIndex((item) => item.id > message.id);
  return next === -1
    ? [...messages, message]
    : [...messages.slice(0, next), message, ...messages.slice(next)];
}

interface ChatRoomProps {
  room: string;
  initialName: string;
  onNameChange: (name: string) => void;
}

export default function ChatRoom({
  room,
  initialName,
  onNameChange,
}: ChatRoomProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [name, setName] = useState(initialName);
  const [draft, setDraft] = useState("");
  const [connected, setConnected] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [sendingImage, setSendingImage] = useState(false);
  const [canPasteImage, setCanPasteImage] = useState(false);
  const [touchDevice, setTouchDevice] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [pickerNotice, setPickerNotice] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [error, setError] = useState("");
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [members, setMembers] = useState<RoomMember[]>([]);
  const [memberId, setMemberId] = useState<number | null>(null);
  const [typingIds, setTypingIds] = useState<number[]>([]);
  const [replyingTo, setReplyingTo] = useState<ChatMessage | null>(null);
  const [mentions, setMentions] = useState<ChatMessage[]>([]);
  const [mention, setMention] = useState<MentionQuery | null>(null);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [unseenCount, setUnseenCount] = useState(0);
  const [soundOn, setSoundOn] = useState(true);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const socketRef = useRef<ChatSocket | null>(null);
  const nameRef = useRef(initialName);
  const listRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const followRef = useRef(true);
  const caretRef = useRef<number | null>(null);
  // Onde a pessoa estava escrevendo, mesmo com o foco na janela de emojis; null é o fim.
  const lastCaretRef = useRef<number | null>(null);
  const sendPastedRef = useRef<(image: File) => void>(() => undefined);
  const emojiToggleRef = useRef<HTMLButtonElement>(null);
  const memberIdRef = useRef<number | null>(null);
  const soundOnRef = useRef(true);
  const latestIdRef = useRef(0);
  const reportedReadRef = useRef(0);
  const typingSentAtRef = useRef(0);
  const typingIdleTimerRef = useRef<number | undefined>(undefined);
  const lastScrollRef = useRef({ top: 0, height: 0, view: 0 });
  const sidebarRef = useRef<HTMLElement>(null);
  const sidebarToggleRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const systemCameraRef = useRef<HTMLInputElement>(null);
  const previewDialogRef = useRef<HTMLDialogElement>(null);

  // Só conta como lida a mensagem que a pessoa tem mesmo diante dos olhos.
  const reportRead = useCallback(() => {
    const socket = socketRef.current;
    if (
      !socket?.connected ||
      memberIdRef.current === null ||
      !followRef.current ||
      !isLooking() ||
      latestIdRef.current <= reportedReadRef.current
    ) {
      return;
    }
    reportedReadRef.current = latestIdRef.current;
    socket.emit("chat:read", latestIdRef.current);
  }, []);

  const scrollToBottom = useCallback(() => {
    followRef.current = true;
    setUnreadCount(0);
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
    reportRead();
  }, [reportRead]);

  // Só deixa de acompanhar a conversa quando a pessoa rola para cima. Se o
  // tamanho mudou junto (mensagens ou imagens chegando), foi o navegador que
  // reposicionou a lista, e o ResizeObserver abaixo cuida disso.
  function handleScroll() {
    const list = listRef.current;
    if (!list) return;
    const last = lastScrollRef.current;
    const current = {
      top: list.scrollTop,
      height: list.scrollHeight,
      view: list.clientHeight,
    };
    lastScrollRef.current = current;
    const distance = current.height - current.view - current.top;
    if (distance < 60) {
      followRef.current = true;
      setUnreadCount(0);
      reportRead();
    } else if (
      current.top < last.top &&
      current.height === last.height &&
      current.view === last.view
    ) {
      followRef.current = false;
    }
  }

  // Cobre mensagens novas, imagens carregando, teclado e campo de texto crescendo.
  useEffect(() => {
    const list = listRef.current;
    const content = contentRef.current;
    if (!list || !content) return;
    const observer = new ResizeObserver(() => {
      if (followRef.current) list.scrollTop = list.scrollHeight;
    });
    observer.observe(list);
    observer.observe(content);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.style.height = "auto";
    input.style.height = `${Math.min(input.scrollHeight, 120)}px`;
    if (!draft) lastCaretRef.current = null;
    if (caretRef.current !== null) {
      // Fora de foco, mover o cursor abriria o teclado em alguns celulares.
      if (document.activeElement === input) {
        input.setSelectionRange(caretRef.current, caretRef.current);
      }
      lastCaretRef.current = caretRef.current;
      caretRef.current = null;
    }
  }, [draft]);

  useDismiss(sidebarOpen, () => setSidebarOpen(false), sidebarRef, sidebarToggleRef);

  useEffect(() => {
    latestIdRef.current = messages.at(-1)?.id ?? 0;
    reportRead();
  }, [messages, memberId, reportRead]);

  useEffect(() => {
    function handleAttention() {
      if (!isLooking()) return;
      setUnseenCount(0);
      reportRead();
    }
    window.addEventListener("focus", handleAttention);
    document.addEventListener("visibilitychange", handleAttention);
    document.addEventListener("pointerdown", unlockSound);
    document.addEventListener("keydown", unlockSound);
    unlockSound();
    return () => {
      window.removeEventListener("focus", handleAttention);
      document.removeEventListener("visibilitychange", handleAttention);
      document.removeEventListener("pointerdown", unlockSound);
      document.removeEventListener("keydown", unlockSound);
    };
  }, [reportRead]);

  useEffect(() => {
    const enabled = window.localStorage.getItem(soundStorageKey) !== "off";
    soundOnRef.current = enabled;
    setSoundOn(enabled);
  }, []);

  useEffect(() => {
    if (unseenCount === 0) return;
    const title = document.title;
    document.title = `(${unseenCount}) ${unseenCount === 1 ? "nova mensagem" : "novas mensagens"} — talkyo`;
    updateFavicon(unseenCount);
    return () => {
      document.title = title;
      updateFavicon(0);
    };
  }, [unseenCount]);

  // Outra aba da mesma pessoa pode ter trocado o apelido.
  useEffect(() => {
    const ownName = members.find((member) => member.id === memberId)?.name;
    if (!ownName || ownName === nameRef.current) return;
    nameRef.current = ownName;
    setName(ownName);
    onNameChange(ownName);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [members, memberId]);

  useEffect(() => {
    const typingTimers = new Map<number, number>();
    function setTyping(id: number, typing: boolean) {
      window.clearTimeout(typingTimers.get(id));
      typingTimers.delete(id);
      if (typing) {
        // Se a pessoa cair no meio da digitação, o aviso some sozinho.
        typingTimers.set(id, window.setTimeout(() => setTyping(id, false), typingExpiry));
      }
      setTypingIds((current) => {
        if (current.includes(id) === typing) return current;
        return typing ? [...current, id] : current.filter((item) => item !== id);
      });
    }

    const socket: ChatSocket = io({ autoConnect: false });
    socketRef.current = socket;
    let retryTimer: number | undefined;
    function join() {
      const identity = { name: nameRef.current, clientId: getClientId() };
      socket.emit("chat:join", room, identity, (result) => {
        if (!result.ok) {
          setError(result.error ?? "Não foi possível entrar na sala.");
          setConnected(false);
          retryTimer = window.setTimeout(() => socket.connected && join(), joinRetryDelay);
          return;
        }
        memberIdRef.current = result.memberId ?? null;
        reportedReadRef.current = 0;
        setMemberId(memberIdRef.current);
        const { messages: loaded = [], mentions: loadedMentions = [] } = result;
        setMessages((current) => mergeNewer(loaded, current));
        setMentions((current) => mergeNewer(loadedMentions, current));
        setError("");
        setConnected(true);
      });
    }
    socket.on("connect", join);
    socket.on("disconnect", () => {
      window.clearTimeout(retryTimer);
      setConnected(false);
      memberIdRef.current = null;
      setMemberId(null);
      setMembers([]);
      for (const id of [...typingTimers.keys()]) setTyping(id, false);
    });
    socket.on("members:update", setMembers);
    socket.on("chat:read", (readerId, messageId) => {
      setMembers((current) =>
        current.map((member) =>
          member.id === readerId ? { ...member, lastReadId: messageId } : member,
        ),
      );
    });
    socket.on("chat:typing", setTyping);
    socket.on("chat:new", (message) => {
      if (message.memberId !== null) setTyping(message.memberId, false);
      if (!followRef.current) setUnreadCount((count) => count + 1);
      if (
        message.memberId !== memberIdRef.current &&
        message.mentions.some((item) => item.memberId === memberIdRef.current)
      ) {
        setMentions((current) =>
          current.some((item) => item.id === message.id)
            ? current
            : [...current, message].slice(-50),
        );
      }
      if (message.memberId !== memberIdRef.current && !isLooking()) {
        setUnseenCount((count) => count + 1);
        if (soundOnRef.current) playNotificationSound();
      }
      // Não descarta as antigas enquanto a pessoa está lendo o histórico.
      const following = followRef.current;
      setMessages((current) =>
        current.some((item) => item.id === message.id)
          ? current
          : insertInOrder(current, message).slice(following ? -loadedMessages : 0),
      );
    });
    socket.connect();

    return () => {
      window.clearTimeout(retryTimer);
      typingTimers.forEach((timer) => window.clearTimeout(timer));
      window.clearTimeout(typingIdleTimerRef.current);
      socket.disconnect();
      socketRef.current = null;
    };
  }, [room]);

  useEffect(() => {
    const dialog = previewDialogRef.current;
    if (!dialog) return;

    if (previewImage && !dialog.open) dialog.showModal();
    else if (!previewImage && dialog.open) dialog.close();
  }, [previewImage]);

  function stopTyping() {
    window.clearTimeout(typingIdleTimerRef.current);
    if (typingSentAtRef.current === 0) return;
    typingSentAtRef.current = 0;
    if (socketRef.current?.connected) socketRef.current.emit("chat:typing", false);
  }

  function changeDraft(text: string) {
    setDraft(text);
    if (!text.trim()) {
      stopTyping();
      return;
    }
    if (socketRef.current?.connected && Date.now() - typingSentAtRef.current > typingInterval) {
      typingSentAtRef.current = Date.now();
      socketRef.current.emit("chat:typing", true);
    }
    window.clearTimeout(typingIdleTimerRef.current);
    typingIdleTimerRef.current = window.setTimeout(stopTyping, typingIdle);
  }

  function restoreDraft(text: string, reply: ChatMessage | null) {
    setReplyingTo((current) => current ?? reply);
    if (!text) return;
    setDraft((current) =>
      (current ? `${text} ${current}` : text).slice(0, maxTextLength),
    );
  }

  function startReply(message: ChatMessage) {
    setReplyingTo(message);
    inputRef.current?.focus();
  }

  function highlightMessage(messageId: number) {
    const element = document.getElementById(`message-${messageId}`);
    if (!element) return false;
    followRef.current = false;
    element.scrollIntoView({ block: "center" });
    element.classList.remove("message-highlight");
    void element.offsetWidth; // Reinicia a animação em toques seguidos.
    element.classList.add("message-highlight");
    return true;
  }

  // Só as mensagens recentes ficam na tela; as mais antigas vêm do servidor.
  function showMessage(messageId: number) {
    if (highlightMessage(messageId)) return;
    const socket = socketRef.current;
    if (!socket?.connected) {
      setError("Sem conexão. Tente novamente em instantes.");
      return;
    }
    socket.timeout(sendTimeout).emit("chat:history", messageId, (timeoutError, result) => {
      if (timeoutError || !result.ok || !result.messages) {
        setError(result?.error ?? "Não foi possível carregar a mensagem.");
        return;
      }
      const { messages: history } = result;
      followRef.current = false;
      setError("");
      flushSync(() => setMessages((current) => mergeNewer(history, current)));
      highlightMessage(messageId);
    });
  }

  function updateMention(text: string, caret: number) {
    setMention(findMentionQuery(text, caret));
    setMentionIndex(0);
  }

  function insertMention(member: RoomMember) {
    if (!mention) return;
    const before = `${draft.slice(0, mention.start)}@${member.name} `;
    const after = draft.slice(mention.start + 1 + mention.query.length).replace(/^ /, "");
    setMention(null);
    inputRef.current?.focus();
    if (before.length + after.length > maxTextLength) return;
    caretRef.current = before.length;
    changeDraft(before + after);
  }

  // Colar equivale a escolher o arquivo: a imagem segue direto para a sala.
  function sendPasted(image: File) {
    if (sendingImage) setError("Aguarde a imagem anterior terminar de ser enviada.");
    else void uploadImage(image);
  }

  useEffect(() => {
    sendPastedRef.current = sendPasted;
  });

  // Vale na página toda: a pessoa pode colar sem antes tocar no campo de texto.
  useEffect(() => {
    // No computador, o Ctrl+V já resolve.
    const touch = !window.matchMedia("(hover: hover)").matches;
    setTouchDevice(touch);
    setCanPasteImage(touch && "read" in (navigator.clipboard ?? {}));
    function handlePaste(event: ClipboardEvent) {
      const target = event.target;
      const otherField =
        target !== inputRef.current &&
        (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement);
      const image = !otherField && event.clipboardData && pastedImage(event.clipboardData);
      if (!image) return;
      event.preventDefault();
      sendPastedRef.current(image);
    }
    document.addEventListener("paste", handlePaste);
    return () => document.removeEventListener("paste", handlePaste);
  }, []);

  // Se a marca sobreviveu até aqui, a página foi fechada com a câmera ou a galeria aberta.
  useEffect(() => {
    const clear = () => window.sessionStorage.removeItem(pickingStorageKey);
    if (window.sessionStorage.getItem(pickingStorageKey)) {
      clear();
      setPickerNotice(true);
    }
    // Quem voltou sem escolher nada também não precisa mais dela.
    let timer: number | undefined;
    function handleReturn() {
      window.clearTimeout(timer);
      if (document.visibilityState === "visible") timer = window.setTimeout(clear, 3000);
    }
    document.addEventListener("visibilitychange", handleReturn);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", handleReturn);
    };
  }, []);

  async function pasteFromClipboard() {
    setError("");
    try {
      const image = await readClipboardImage();
      if (image) sendPasted(image);
      else setError("Não há imagem copiada. Copie uma imagem e tente de novo.");
    } catch {
      setError("O navegador não liberou a imagem copiada. Toque em Permitir ou Colar quando ele perguntar.");
    }
  }

  function toggleSound() {
    const enabled = !soundOn;
    soundOnRef.current = enabled;
    setSoundOn(enabled);
    window.localStorage.setItem(soundStorageKey, enabled ? "on" : "off");
    if (enabled) {
      unlockSound();
      playNotificationSound();
    }
  }

  function deliver(text: string, reply: ChatMessage | null, imageUrl?: string) {
    const socket = socketRef.current;
    if (!socket?.connected) {
      restoreDraft(text, reply);
      setError("Sem conexão. Tente enviar novamente em instantes.");
      return;
    }

    scrollToBottom();
    socket
      .timeout(sendTimeout)
      .emit("chat:send", { text, imageUrl, replyToId: reply?.id }, (timeoutError, result) => {
        if (timeoutError || !result.ok) {
          restoreDraft(text, reply);
          setError(result?.error ?? "Não foi possível confirmar o envio. Tente novamente.");
        } else {
          setError("");
        }
      });
  }

  // O campo é limpo já no envio: evita mensagem duplicada com Enter repetido e
  // não apaga o que for digitado enquanto o servidor responde.
  function sendMessage() {
    const text = draft.trim();
    if (!text || !connected) return;
    setDraft("");
    setMention(null);
    setReplyingTo(null);
    setEmojiOpen(false);
    stopTyping();
    deliver(text, replyingTo);
  }

  // Ao abrir a galeria ou a câmera, o celular suspende a página e a conexão cai.
  async function waitForRoom() {
    const deadline = Date.now() + reconnectTimeout;
    while (memberIdRef.current === null && Date.now() < deadline) {
      await new Promise((resolve) => window.setTimeout(resolve, 200));
    }
  }

  // Ao voltar para a página, a primeira tentativa pode usar uma conexão já morta.
  async function postImage(body: FormData) {
    const post = () =>
      fetch("/api/upload", { method: "POST", body, signal: AbortSignal.timeout(uploadTimeout) });
    try {
      return await post();
    } catch (networkError) {
      if (!(networkError instanceof TypeError)) {
        throw new Error("O envio demorou demais. Verifique a internet e tente de novo.");
      }
      await waitForRoom();
      return post();
    }
  }

  function openPicker(input: HTMLInputElement | null) {
    window.sessionStorage.setItem(pickingStorageKey, "1");
    input?.click();
  }

  function handlePicked(input: HTMLInputElement) {
    window.sessionStorage.removeItem(pickingStorageKey);
    const file = input.files?.[0];
    if (file) void uploadImage(file);
  }

  function openCamera() {
    setError("");
    if ("mediaDevices" in navigator) setCameraOpen(true);
    else openPicker(systemCameraRef.current);
  }

  async function uploadImage(file: File) {
    const caption = draft.trim();
    const reply = replyingTo;
    setDraft("");
    setReplyingTo(null);
    stopTyping();
    setError("");
    setSendingImage(true);
    setPickerNotice(false);
    try {
      const formData = new FormData();
      formData.append("file", await prepareImage(file), "imagem");
      const response = await postImage(formData);
      const result = (await response.json().catch(() => ({}))) as {
        imageUrl?: string;
        error?: string;
      };
      if (!response.ok || !result.imageUrl) {
        throw new Error(result.error);
      }
      await waitForRoom();
      deliver(caption, reply, result.imageUrl);
    } catch (uploadError) {
      restoreDraft(caption, reply);
      setError(
        (uploadError instanceof Error &&
          !(uploadError instanceof TypeError) &&
          uploadError.message) ||
          "Não foi possível enviar a imagem.",
      );
    } finally {
      setSendingImage(false);
      if (fileRef.current) fileRef.current.value = "";
      if (systemCameraRef.current) systemCameraRef.current.value = "";
    }
  }

  function saveName() {
    const cleanName = nameDraft.trim().slice(0, 32);
    if (!cleanName) {
      setEditingName(false);
      return;
    }
    setName(cleanName);
    nameRef.current = cleanName;
    if (socketRef.current?.connected) {
      socketRef.current.emit("chat:rename", cleanName);
    }
    onNameChange(cleanName);
    setEditingName(false);
  }

  async function copyRoomLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 2000);
    } catch {
      setError("Não foi possível copiar o link. Copie-o pela barra do navegador.");
    }
  }

  function addEmoji(emoji: string) {
    if (draft.length + emoji.length > maxTextLength) return;
    const caret = Math.min(lastCaretRef.current ?? draft.length, draft.length);
    caretRef.current = caret + emoji.length;
    changeDraft(draft.slice(0, caret) + emoji + draft.slice(caret));
  }

  function toggleEmojis() {
    setMention(null);
    if (emojiOpen) {
      closeEmojis();
      return;
    }
    // Fecha o teclado do celular para dar espaço à janela.
    inputRef.current?.blur();
    setEmojiOpen(true);
  }

  function closeEmojis() {
    setEmojiOpen(false);
    const input = inputRef.current;
    if (!input || !window.matchMedia("(hover: hover)").matches) return;
    // Se a pessoa já clicou em outro lugar, o foco segue para lá.
    const caret = lastCaretRef.current ?? input.value.length;
    input.focus();
    input.setSelectionRange(caret, caret);
  }

  const onlineMembers = members
    .filter((member) => member.online)
    .sort(
      (a, b) =>
        Number(b.id === memberId) - Number(a.id === memberId) ||
        a.name.localeCompare(b.name, "pt-BR"),
    );
  const offlineMembers = members.filter((member) => !member.online);
  const onlineLabel = connected ? `${onlineMembers.length} online` : "reconectando";
  const typingLabel = describeTyping(
    onlineMembers
      .filter((member) => member.id !== memberId && typingIds.includes(member.id))
      .map((member) => member.name),
  );

  const suggestions = mention
    ? [...onlineMembers, ...offlineMembers]
        .filter(
          (member) =>
            member.id !== memberId && matchesMentionQuery(member.name, mention.query),
        )
        .slice(0, 6)
    : [];
  const activeSuggestion = suggestions[Math.min(mentionIndex, suggestions.length - 1)];

  function handleSuggestionKey(key: string) {
    if (!activeSuggestion) return false;
    if (key === "ArrowDown" || key === "ArrowUp") {
      const step = key === "ArrowDown" ? 1 : -1;
      const index = suggestions.indexOf(activeSuggestion);
      setMentionIndex((index + step + suggestions.length) % suggestions.length);
    } else if (key === "Enter" || key === "Tab") {
      insertMention(activeSuggestion);
    } else if (key === "Escape") {
      setMention(null);
    } else {
      return false;
    }
    return true;
  }

  function renderMember(member: RoomMember) {
    const typing = member.online && member.id !== memberId && typingIds.includes(member.id);
    return (
      <li key={member.id} className={member.online ? "" : "is-offline"}>
        <span className={`avatar ${avatarColor(member.name)}`} aria-hidden="true">
          {initials(member.name)}
          <span className={`status-dot ${member.online ? "is-online" : ""}`} />
        </span>
        <span className="member-copy">
          <span className="online-name" title={member.name}>{member.name}</span>
          <small className={typing ? "member-typing" : ""}>
            {typing ? "digitando…" : member.online ? "online" : describeLastSeen(member.lastSeen)}
          </small>
        </span>
        {member.id === memberId && <small className="member-you">você</small>}
      </li>
    );
  }

  return (
    <main className="page-shell chat-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="talkyo início">
          <span className="brand-mark">t</span>
          <span>talkyo<span className="brand-dot">.</span></span>
        </a>
        <div className="topbar-right">
          <span className="online-indicator">
            <span className={`status-dot ${connected ? "is-online" : ""}`} />
            <span className="online-text">{connected ? "ao vivo" : "conectando"}</span>
          </span>
          <span className="topbar-divider" />
          <span className="topbar-caption">feito para conversar</span>
          <MentionsBox room={room} mentions={mentions} onSelect={showMessage} />
          <button
            className="topbar-button"
            type="button"
            title={soundOn ? "Desativar som das notificações" : "Ativar som das notificações"}
            aria-label="Som das notificações"
            aria-pressed={soundOn}
            onClick={toggleSound}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M6.5 10a5.5 5.5 0 0 1 11 0c0 5 2 6 2 6h-15s2-1 2-6M10 19.5a2.2 2.2 0 0 0 4 0" />
              {!soundOn && <path d="m4 4 16 16" />}
            </svg>
          </button>
          <ThemePicker />
        </div>
      </header>

      <section className="chat-layout" aria-label="Sala de conversa">
        <aside
          id="room-sidebar"
          className={`room-sidebar ${sidebarOpen ? "is-open" : ""}`}
          ref={sidebarRef}
        >
          <div className="sidebar-label">SEU ESPAÇO</div>
          <div className="room-card">
            <span className="room-icon">✳</span>
            <span className="room-details">
              <strong>{room}</strong>
              <small>sala pública</small>
            </span>
            <span className="room-live-dot" />
          </div>
          <div className="online-section">
            {connected ? (
              <div className="member-lists">
                <h2 className="sidebar-label" id="online-heading">
                  ONLINE AGORA · {onlineMembers.length}
                </h2>
                <ul className="online-list" aria-labelledby="online-heading">
                  {onlineMembers.map(renderMember)}
                </ul>
                {offlineMembers.length > 0 && (
                  <>
                    <h2 className="sidebar-label" id="offline-heading">
                      OFFLINE · {offlineMembers.length}
                    </h2>
                    <ul className="online-list" aria-labelledby="offline-heading">
                      {offlineMembers.map(renderMember)}
                    </ul>
                  </>
                )}
              </div>
            ) : (
              <p className="online-offline">Reconectando…</p>
            )}
          </div>
          <div className="sidebar-footer">
            <span className="avatar avatar-you">{initials(name) || "V"}</span>
            {editingName ? (
              <form
                className="name-edit"
                onSubmit={(event) => {
                  event.preventDefault();
                  saveName();
                }}
              >
                <input
                  aria-label="Seu apelido"
                  autoFocus
                  maxLength={32}
                  value={nameDraft}
                  onChange={(event) => setNameDraft(event.target.value)}
                  onBlur={saveName}
                />
              </form>
            ) : (
              <button
                className="profile-button"
                onClick={() => {
                  setNameDraft(name);
                  setEditingName(true);
                }}
                title="Alterar apelido"
              >
                <span className="profile-copy">
                  <strong>{name}</strong>
                  <small>seu apelido</small>
                </span>
                <span className="edit-icon">↗</span>
              </button>
            )}
          </div>
        </aside>

        <section className="chat-panel">
          <div className="room-header">
            <div className="room-heading">
              <span className="room-heading-icon">✳</span>
              <div>
                <h1>{room}</h1>
                <p>Compartilhe o link e convide alguém para conversar.</p>
              </div>
            </div>
            <div className="room-actions">
              <button className="share-button" type="button" onClick={copyRoomLink}>
                {linkCopied ? "Link copiado!" : "Compartilhar"}
              </button>
              <span className="room-badge">
                <span className={`status-dot ${connected ? "is-online" : ""}`} />
                {onlineLabel}
              </span>
              <button
                className="room-badge room-badge-toggle"
                type="button"
                ref={sidebarToggleRef}
                aria-expanded={sidebarOpen}
                aria-controls="room-sidebar"
                aria-label={`${onlineLabel}. Ver pessoas e seu apelido`}
                onClick={() => setSidebarOpen((open) => !open)}
              >
                <span className={`status-dot ${connected ? "is-online" : ""}`} />
                {onlineLabel}
              </button>
            </div>
          </div>

          <div className="messages-area">
            <div className="messages" ref={listRef} onScroll={handleScroll} aria-live="polite">
              <div ref={contentRef}>
                {messages.length === 0 ? (
                  <div className="empty-state">
                    <span className="empty-sparkle">✳</span>
                    <h2>A sala é toda sua.</h2>
                    <p>Que tal começar a conversa com um oi?</p>
                  </div>
                ) : (
                  messages.map((message, index) => {
                    const previous = messages[index - 1];
                    const grouped = belongsToGroup(message, previous);
                    const newDay =
                      !previous || !isSameDay(previous.createdAt, message.createdAt);
                    return (
                      <Fragment key={message.id}>
                        {newDay && (
                          <div className="date-divider"><span>{formatDay(message.createdAt)}</span></div>
                        )}
                        <MessageItem
                          message={message}
                          grouped={grouped}
                          isOwn={memberId !== null && message.memberId === memberId}
                          viewerId={memberId}
                          members={members}
                          onReply={startReply}
                          onOpenImage={setPreviewImage}
                          onShowQuoted={showMessage}
                        />
                      </Fragment>
                    );
                  })
                )}
              </div>
            </div>
            {unreadCount > 0 && (
              <button className="unread-button" type="button" onClick={scrollToBottom}>
                {unreadCount === 1 ? "1 nova mensagem" : `${unreadCount} novas mensagens`} ↓
              </button>
            )}
          </div>

          <div className="composer-area">
            <p className="typing-line" role="status">
              {typingLabel && (
                <>
                  <span className="typing-dots" aria-hidden="true"><i /><i /><i /></span>
                  <span>{typingLabel}</span>
                </>
              )}
            </p>
            {error && <p className="error-message" role="alert">{error}</p>}
            {!connected && (
              <p className="connection-hint">Reconectando ao chat…</p>
            )}
            <form
              className="composer"
              onSubmit={(event) => {
                event.preventDefault();
                sendMessage();
              }}
            >
              {emojiOpen && (
                <EmojiPicker
                  toggleRef={emojiToggleRef}
                  onPick={addEmoji}
                  onClose={closeEmojis}
                />
              )}
              {activeSuggestion && (
                <ul className="mention-suggestions" id="mention-suggestions" role="listbox" aria-label="Pessoas para mencionar">
                  {suggestions.map((member) => (
                    <li
                      key={member.id}
                      id={`mention-option-${member.id}`}
                      role="option"
                      aria-selected={member === activeSuggestion}
                      // Mantém o foco (e o teclado do celular) no campo de texto.
                      onPointerDown={(event) => event.preventDefault()}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => insertMention(member)}
                    >
                      <span className={`avatar ${avatarColor(member.name)}`} aria-hidden="true">
                        {initials(member.name)}
                      </span>
                      <span className="online-name">{member.name}</span>
                      <small>{member.online ? "online" : "offline"}</small>
                    </li>
                  ))}
                </ul>
              )}
              {replyingTo && (
                <div className="reply-preview">
                  <span className="reply-preview-copy">
                    <strong>Respondendo a {replyingTo.name}</strong>
                    <span>{replyingTo.text || "Imagem"}</span>
                  </span>
                  <button
                    type="button"
                    aria-label="Cancelar resposta"
                    onClick={() => setReplyingTo(null)}
                  >
                    ×
                  </button>
                </div>
              )}
              {pickerNotice && (
                <p className="error-message" role="alert">
                  O celular fechou a página antes de a foto chegar. Para tirar uma foto, use o
                  botão da câmera aqui embaixo.
                </p>
              )}
              {sendingImage && (
                <p className="sending-image" role="status">Enviando imagem…</p>
              )}
              <textarea
                ref={inputRef}
                aria-label="Escreva sua mensagem"
                placeholder="Escreva uma mensagem..."
                rows={1}
                maxLength={maxTextLength}
                value={draft}
                aria-autocomplete="list"
                aria-controls={activeSuggestion ? "mention-suggestions" : undefined}
                aria-activedescendant={
                  activeSuggestion ? `mention-option-${activeSuggestion.id}` : undefined
                }
                onChange={(event) => {
                  changeDraft(event.target.value);
                  updateMention(event.target.value, event.target.selectionStart);
                }}
                onSelect={(event) => {
                  const caret = event.currentTarget.selectionStart;
                  if (mention && caret !== mention.start + 1 + mention.query.length) {
                    setMention(null);
                  }
                }}
                onBlur={(event) => {
                  const { selectionStart, value } = event.target;
                  lastCaretRef.current = selectionStart < value.length ? selectionStart : null;
                  setMention(null);
                }}
                onKeyDown={(event) => {
                  if (!event.nativeEvent.isComposing && handleSuggestionKey(event.key)) {
                    event.preventDefault();
                    return;
                  }
                  if (event.key === "Escape") setReplyingTo(null);
                  if (
                    event.key === "Enter" &&
                    !event.shiftKey &&
                    !event.nativeEvent.isComposing
                  ) {
                    event.preventDefault();
                    sendMessage();
                  }
                }}
              />
              <div className="composer-tools">
                <div className="tool-group">
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/*"
                    hidden
                    onChange={(event) => handlePicked(event.target)}
                  />
                  <input
                    ref={systemCameraRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    hidden
                    onChange={(event) => handlePicked(event.target)}
                  />
                  <button
                    className="tool-button"
                    type="button"
                    aria-label="Enviar imagem"
                    title="Enviar imagem"
                    disabled={sendingImage || !connected}
                    onClick={() => openPicker(fileRef.current)}
                  >
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <rect x="3.5" y="4.5" width="17" height="15" rx="3" />
                      <circle cx="9" cy="10" r="1.5" />
                      <path d="m5 17 4.5-4.5a2 2 0 0 1 2.8 0L17 17l2-2 1.5 1.5" />
                    </svg>
                  </button>
                  {touchDevice && (
                    <button
                      className="tool-button"
                      type="button"
                      aria-label="Tirar foto com a câmera"
                      title="Tirar foto"
                      disabled={sendingImage || !connected}
                      onClick={openCamera}
                    >
                      <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M4 8.5a2 2 0 0 1 2-2h1.8L9.3 4.5h5.4l1.5 2H18a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z" />
                        <circle cx="12" cy="12.5" r="3.3" />
                      </svg>
                    </button>
                  )}
                  {canPasteImage && (
                    <button
                      className="tool-button"
                      type="button"
                      aria-label="Colar imagem"
                      title="Colar imagem copiada"
                      disabled={sendingImage || !connected}
                      onClick={() => void pasteFromClipboard()}
                    >
                      <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M9 5H7a2 2 0 0 0-2 2v11.5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" />
                        <rect x="9" y="3.5" width="6" height="3.5" rx="1.2" />
                        <path d="M12 10.5v6m-2.5-2.5 2.5 2.5 2.5-2.5" />
                      </svg>
                    </button>
                  )}
                  <button
                    className={`tool-button ${emojiOpen ? "tool-active" : ""}`}
                    type="button"
                    ref={emojiToggleRef}
                    aria-label="Escolher emoji"
                    aria-expanded={emojiOpen}
                    title="Emojis"
                    onClick={toggleEmojis}
                  >
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <circle cx="12" cy="12" r="8.5" />
                      <path d="M8.5 14.2s1.2 2 3.5 2 3.5-2 3.5-2" />
                      <path d="M9 9.5h.01M15 9.5h.01" />
                    </svg>
                  </button>
                  <span className="composer-hint">enter para enviar</span>
                </div>
                <button
                  className="send-button"
                  type="submit"
                  aria-label="Enviar mensagem"
                  disabled={!draft.trim() || !connected}
                >
                  <span>Enviar</span>
                  <svg viewBox="0 0 20 20" aria-hidden="true">
                    <path d="M4 10h11m-4-4 4 4-4 4" />
                  </svg>
                </button>
              </div>
            </form>
            <p className="composer-footnote">Seja gentil. Todo mundo está aqui para conversar.</p>
          </div>
        </section>
      </section>
      <footer className="page-footer">
        <span>um cantinho para boas conversas <span className="footer-heart">♥</span></span>
        <span>talkyo © 2025</span>
      </footer>
      {cameraOpen && (
        <CameraDialog
          onPhoto={(photo) => {
            setCameraOpen(false);
            void uploadImage(photo);
          }}
          onClose={() => setCameraOpen(false)}
          onUseSystemCamera={() => {
            setCameraOpen(false);
            openPicker(systemCameraRef.current);
          }}
        />
      )}
      <dialog
        className="image-viewer"
        ref={previewDialogRef}
        aria-label="Imagem ampliada"
        onClose={() => setPreviewImage(null)}
        onClick={(event) => {
          if (event.target === event.currentTarget) setPreviewImage(null);
        }}
      >
        <button
          className="image-viewer-close"
          type="button"
          aria-label="Fechar imagem ampliada"
          onClick={() => setPreviewImage(null)}
        >
          ×
        </button>
        {previewImage && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={previewImage} alt="Imagem ampliada compartilhada no chat" />
        )}
      </dialog>
    </main>
  );
}
