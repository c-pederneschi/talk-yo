"use client";

import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import type {
  ChatMessage,
  ClientToServerEvents,
  OnlineUser,
  ServerToClientEvents,
} from "@/lib/chat-types";

type ChatSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

const maxTextLength = 500;
const sendTimeout = 10_000;
const emojis = ["😀", "😂", "😍", "🥹", "😎", "🤔", "👋", "❤️", "🔥", "🎉", "🙌", "✨"];

function formatTime(date: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(date));
}

function formatDay(date: string) {
  const day = new Date(date);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (day.toDateString() === today.toDateString()) return "hoje";
  if (day.toDateString() === yesterday.toDateString()) return "ontem";
  return new Intl.DateTimeFormat("pt-BR", {
    day: "numeric",
    month: "long",
    year: day.getFullYear() === today.getFullYear() ? undefined : "numeric",
  }).format(day);
}

function isSameDay(a: string, b: string) {
  return new Date(a).toDateString() === new Date(b).toDateString();
}

const groupWindow = 5 * 60 * 1000;

function belongsToGroup(message: ChatMessage, previous?: ChatMessage) {
  return (
    previous !== undefined &&
    previous.name === message.name &&
    isSameDay(previous.createdAt, message.createdAt) &&
    Date.parse(message.createdAt) - Date.parse(previous.createdAt) < groupWindow
  );
}

const avatarColors = ["avatar-green", "avatar-coral", "avatar-purple", "avatar-blue"];

function avatarColor(name: string) {
  let hash = 0;
  for (const character of name) hash = (hash * 31 + character.codePointAt(0)!) >>> 0;
  return avatarColors[hash % avatarColors.length];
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

function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => Array.from(part)[0] ?? "")
    .join("")
    .toUpperCase();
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
  const [linkCopied, setLinkCopied] = useState(false);
  const [error, setError] = useState("");
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [onlineUsers, setOnlineUsers] = useState<OnlineUser[]>([]);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const socketRef = useRef<ChatSocket | null>(null);
  const nameRef = useRef(initialName);
  const listRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const followRef = useRef(true);
  const lastScrollRef = useRef({ top: 0, height: 0, view: 0 });
  const sidebarRef = useRef<HTMLElement>(null);
  const sidebarToggleRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const previewDialogRef = useRef<HTMLDialogElement>(null);

  const scrollToBottom = useCallback(() => {
    followRef.current = true;
    setUnreadCount(0);
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, []);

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
  }, [draft]);

  useEffect(() => {
    if (!sidebarOpen) return;
    function closeOnOutsidePress(event: PointerEvent) {
      const target = event.target as Node;
      if (
        !sidebarRef.current?.contains(target) &&
        !sidebarToggleRef.current?.contains(target)
      ) {
        setSidebarOpen(false);
      }
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setSidebarOpen(false);
    }
    document.addEventListener("pointerdown", closeOnOutsidePress);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePress);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [sidebarOpen]);

  useEffect(() => {
    const socket: ChatSocket = io({ autoConnect: false });
    socketRef.current = socket;
    socket.on("connect", () => {
      const identity = { name: nameRef.current, clientId: getClientId() };
      socket.emit("chat:join", room, identity, (result) => {
        if (!result.ok) {
          setError(result.error ?? "Não foi possível entrar na sala.");
          setConnected(false);
          return;
        }
        setMessages(result.messages ?? []);
        setError("");
        setConnected(true);
      });
    });
    socket.on("disconnect", () => {
      setConnected(false);
      setOnlineUsers([]);
    });
    socket.on("presence:update", setOnlineUsers);
    socket.on("chat:new", (message) => {
      if (!followRef.current) setUnreadCount((count) => count + 1);
      setMessages((current) =>
        current.some((item) => item.id === message.id)
          ? current
          : [...current, message].slice(-100),
      );
    });
    socket.connect();

    return () => {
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

  function restoreDraft(text: string) {
    if (!text) return;
    setDraft((current) =>
      (current ? `${text} ${current}` : text).slice(0, maxTextLength),
    );
  }

  function deliver(text: string, imageUrl?: string) {
    const socket = socketRef.current;
    if (!socket?.connected) {
      restoreDraft(text);
      setError("Sem conexão. Tente enviar novamente em instantes.");
      return;
    }

    scrollToBottom();
    socket
      .timeout(sendTimeout)
      .emit("chat:send", { text, imageUrl }, (timeoutError, result) => {
        if (timeoutError || !result.ok) {
          restoreDraft(text);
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
    setEmojiOpen(false);
    deliver(text);
  }

  async function uploadImage(file: File) {
    const caption = draft.trim();
    setDraft("");
    setError("");
    setSendingImage(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const response = await fetch("/api/upload", {
        method: "POST",
        body: formData,
      });
      const result = (await response.json().catch(() => ({}))) as {
        imageUrl?: string;
        error?: string;
      };
      if (!response.ok || !result.imageUrl) {
        throw new Error(result.error);
      }
      deliver(caption, result.imageUrl);
    } catch (uploadError) {
      restoreDraft(caption);
      setError(
        (uploadError instanceof Error &&
          !(uploadError instanceof TypeError) &&
          uploadError.message) ||
          "Não foi possível enviar a imagem.",
      );
    } finally {
      setSendingImage(false);
      if (fileRef.current) fileRef.current.value = "";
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
    setDraft((current) =>
      current.length + emoji.length > maxTextLength ? current : `${current}${emoji}`,
    );
    setEmojiOpen(false);
    inputRef.current?.focus();
  }

  const onlineLabel = connected ? `${onlineUsers.length} online` : "reconectando";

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
            {connected ? "ao vivo" : "conectando"}
          </span>
          <span className="topbar-divider" />
          <span className="topbar-caption">feito para conversar</span>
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
            <h2 className="sidebar-label" id="online-heading">
              ONLINE AGORA{connected ? ` · ${onlineUsers.length}` : ""}
            </h2>
            {connected ? (
              <ul className="online-list" aria-labelledby="online-heading">
                {onlineUsers.map((user) => (
                  <li key={user.id}>
                    <span className={`avatar ${avatarColor(user.name)}`} aria-hidden="true">
                      {initials(user.name)}
                      <span className="status-dot is-online" />
                    </span>
                    <span className="online-name" title={user.name}>{user.name}</span>
                    {user.isYou && <small>você</small>}
                  </li>
                ))}
              </ul>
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
                        <article className={`message ${grouped ? "message-grouped" : ""}`}>
                          {grouped ? (
                            <span className="avatar-spacer" />
                          ) : (
                            <span className={`avatar ${avatarColor(message.name)}`}>
                              {initials(message.name)}
                            </span>
                          )}
                          <div className="message-content">
                            {!grouped && (
                              <div className="message-meta">
                                <strong>{message.name}</strong>
                                <time>{formatTime(message.createdAt)}</time>
                              </div>
                            )}
                            <div className="message-bubble">
                              {message.text && <p>{message.text}</p>}
                              {message.imageUrl && (
                                <button
                                  className="image-preview-button"
                                  type="button"
                                  onClick={() => setPreviewImage(message.imageUrl)}
                                  aria-label="Ampliar imagem compartilhada"
                                >
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img src={message.imageUrl} alt="Imagem compartilhada no chat" />
                                </button>
                              )}
                            </div>
                          </div>
                        </article>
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
              <textarea
                ref={inputRef}
                aria-label="Escreva sua mensagem"
                placeholder="Escreva uma mensagem..."
                rows={1}
                maxLength={maxTextLength}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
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
                    accept="image/png,image/jpeg,image/gif,image/webp"
                    hidden
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) void uploadImage(file);
                    }}
                  />
                  <button
                    className="tool-button"
                    type="button"
                    aria-label="Enviar imagem"
                    title="Enviar imagem (máx. 5 MB)"
                    disabled={sendingImage || !connected}
                    onClick={() => fileRef.current?.click()}
                  >
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <rect x="3.5" y="4.5" width="17" height="15" rx="3" />
                      <circle cx="9" cy="10" r="1.5" />
                      <path d="m5 17 4.5-4.5a2 2 0 0 1 2.8 0L17 17l2-2 1.5 1.5" />
                    </svg>
                  </button>
                  <div className="emoji-wrap">
                    <button
                      className={`tool-button emoji-trigger ${emojiOpen ? "tool-active" : ""}`}
                      type="button"
                      aria-label="Escolher emoji"
                      title="Adicionar emoji"
                      onClick={() => setEmojiOpen((open) => !open)}
                    >
                      <svg viewBox="0 0 24 24" aria-hidden="true">
                        <circle cx="12" cy="12" r="8.5" />
                        <path d="M8.5 14.2s1.2 2 3.5 2 3.5-2 3.5-2" />
                        <path d="M9 9.5h.01M15 9.5h.01" />
                      </svg>
                    </button>
                    {emojiOpen && (
                      <div className="emoji-picker" aria-label="Emojis">
                        {emojis.map((emoji) => (
                          <button
                            key={emoji}
                            type="button"
                            onClick={() => addEmoji(emoji)}
                            aria-label={`Adicionar ${emoji}`}
                          >
                            {emoji}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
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
