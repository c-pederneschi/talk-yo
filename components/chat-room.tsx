"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import type {
  ChatMessage,
  ClientToServerEvents,
  ServerToClientEvents,
} from "@/lib/chat-types";

type ChatSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

const emojis = ["😀", "😂", "😍", "🥹", "😎", "🤔", "👋", "❤️", "🔥", "🎉", "🙌", "✨"];

function formatTime(date: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(date));
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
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
  const socketRef = useRef<ChatSocket | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const previewDialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const socket: ChatSocket = io({ autoConnect: false });
    socketRef.current = socket;
    socket.on("connect", () => {
      socket.emit("chat:join", room, (result) => {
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
    socket.on("disconnect", () => setConnected(false));
    socket.on("chat:new", (message) => {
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
    listRef.current?.scrollTo({
      top: listRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages]);

  useEffect(() => {
    const dialog = previewDialogRef.current;
    if (!dialog) return;

    if (previewImage && !dialog.open) dialog.showModal();
    else if (!previewImage && dialog.open) dialog.close();
  }, [previewImage]);

  const sendMessage = useCallback(
    (imageUrl?: string) => {
      const text = draft.trim();
      if ((!text && !imageUrl) || !socketRef.current?.connected) return;

      socketRef.current.emit(
        "chat:send",
        { name, text, imageUrl },
        (result) => {
          if (!result.ok) setError(result.error ?? "Não foi possível enviar.");
          else {
            setDraft("");
            setError("");
            setEmojiOpen(false);
            if (inputRef.current) inputRef.current.style.height = "auto";
          }
        },
      );
    },
    [draft, name],
  );

  async function uploadImage(file: File) {
    setError("");
    setSendingImage(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const response = await fetch("/api/upload", {
        method: "POST",
        body: formData,
      });
      const result = (await response.json()) as {
        imageUrl?: string;
        error?: string;
      };
      if (!response.ok || !result.imageUrl) {
        throw new Error(result.error ?? "Não foi possível enviar a imagem.");
      }
      sendMessage(result.imageUrl);
    } catch (uploadError) {
      setError(
        uploadError instanceof Error
          ? uploadError.message
          : "Não foi possível enviar a imagem.",
      );
    } finally {
      setSendingImage(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  function saveName() {
    const cleanName = nameDraft.trim().slice(0, 32);
    if (!cleanName) return;
    setName(cleanName);
    window.localStorage.setItem(`talkyo-name:${room}`, cleanName);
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
    setDraft((current) => `${current}${emoji}`);
    setEmojiOpen(false);
    inputRef.current?.focus();
  }

  return (
    <main className="page-shell">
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
        <aside className="room-sidebar">
          <div className="sidebar-label">SEU ESPAÇO</div>
          <div className="room-card">
            <span className="room-icon">✳</span>
            <span className="room-details">
              <strong>{room}</strong>
              <small>sala pública</small>
            </span>
            <span className="room-live-dot" />
          </div>
          <div className="sidebar-note">
            <span className="note-icon">✦</span>
            <p>Uma conversa boa começa com um oi.</p>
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
                {connected ? "aberta" : "reconectando"}
              </span>
            </div>
          </div>

          <div className="messages" ref={listRef} aria-live="polite">
            <div className="date-divider"><span>hoje</span></div>
            {messages.length === 0 ? (
              <div className="empty-state">
                <span className="empty-sparkle">✳</span>
                <h2>A sala é toda sua.</h2>
                <p>Que tal começar a conversa com um oi?</p>
              </div>
            ) : (
              messages.map((message, index) => {
                const previous = messages[index - 1];
                const grouped = previous?.name === message.name;
                return (
                  <article
                    className={`message ${grouped ? "message-grouped" : ""}`}
                    key={message.id}
                  >
                    {grouped ? (
                      <span className="avatar-spacer" />
                    ) : (
                      <span className={`avatar ${index % 4 === 1 ? "avatar-coral" : index % 4 === 2 ? "avatar-purple" : index % 4 === 3 ? "avatar-blue" : "avatar-green"}`}>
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
                );
              })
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
                maxLength={500}
                value={draft}
                onChange={(event) => {
                  setDraft(event.target.value);
                  event.target.style.height = "auto";
                  event.target.style.height = `${Math.min(event.target.scrollHeight, 120)}px`;
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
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
                    disabled={sendingImage}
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
