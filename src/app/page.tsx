"use client";

import Image from "next/image";
import { ChangeEvent, FormEvent, useEffect, useRef, useState } from "react";
import { io, Socket } from "socket.io-client";
import styles from "./page.module.css";

type ChatMessage = {
  id: number;
  name: string;
  text: string;
  image: string | null;
  createdAt: string;
};

type SendResponse = { ok: boolean; error?: string };

const emojis = ["😀", "😂", "😍", "🥰", "😎", "🥳", "❤️", "👍", "🙏", "✨"];
const maxImageSize = 2 * 1024 * 1024;
const supportedImageTypes = ["image/png", "image/jpeg", "image/gif", "image/webp"];

export default function Home() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [name, setName] = useState("Visitante");
  const [text, setText] = useState("");
  const [image, setImage] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const [showEmojis, setShowEmojis] = useState(false);
  const [error, setError] = useState("");
  const [socket, setSocket] = useState<Socket | null>(null);
  const messagesEnd = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const savedName = localStorage.getItem("talk-yo-name");
    if (savedName) setName(savedName);
  }, []);

  useEffect(() => {
    localStorage.setItem("talk-yo-name", name);
  }, [name]);

  useEffect(() => {
    const chatSocket = io({ autoConnect: false });
    setSocket(chatSocket);
    chatSocket.on("connect", () => setConnected(true));
    chatSocket.on("disconnect", () => setConnected(false));
    chatSocket.on("messages:history", (history: ChatMessage[]) => setMessages(history));
    chatSocket.on("message:new", (message: ChatMessage) => {
      setMessages((current) => [...current, message]);
    });
    chatSocket.connect();

    return () => {
      chatSocket.disconnect();
    };
  }, []);

  useEffect(() => {
    messagesEnd.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  function handleImageChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    setError("");
    if (!file) return;
    if (!supportedImageTypes.includes(file.type)) {
      setError("Escolha uma imagem PNG, JPEG, GIF ou WebP.");
      return;
    }
    if (file.size > maxImageSize) {
      setError("A imagem deve ter no máximo 2 MB.");
      return;
    }

    const reader = new FileReader();
    reader.onload = () => setImage(typeof reader.result === "string" ? reader.result : null);
    reader.onerror = () => setError("Não foi possível carregar a imagem.");
    reader.readAsDataURL(file);
  }

  function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!socket || !connected || (!text.trim() && !image)) return;

    setError("");
    socket.emit(
      "message:send",
      { name: name.trim(), text: text.trim(), image },
      (response: SendResponse) => {
        if (!response.ok) {
          setError(response.error || "Não foi possível enviar a mensagem.");
          return;
        }
        setText("");
        setImage(null);
      },
    );
  }

  return (
    <main className={styles.page}>
      <section className={styles.chat} aria-label="Chat Talk Yo">
        <header className={styles.header}>
          <div className={styles.brand}>
            <div className={styles.brandIcon} aria-hidden="true">yo</div>
            <div>
              <h1>talk yo</h1>
              <p>um lugar pra conversar</p>
            </div>
          </div>
          <label className={styles.nameField}>
            <span className={styles.avatar} aria-hidden="true">{name.trim().charAt(0).toUpperCase() || "V"}</span>
            <input
              aria-label="Seu nome"
              maxLength={24}
              onChange={(event) => setName(event.target.value)}
              placeholder="Seu nome"
              value={name}
            />
          </label>
        </header>

        <div className={styles.statusBar}>
          <span className={`${styles.statusDot} ${connected ? styles.online : ""}`} />
          {connected ? "Conectado • conversa em tempo real" : "Conectando..."}
          <span className={styles.temporary}>As mensagens somem ao reiniciar</span>
        </div>

        <div className={styles.messages} aria-live="polite">
          {messages.length === 0 ? (
            <div className={styles.empty}>
              <span className={styles.wave} aria-hidden="true">👋</span>
              <h2>Comece a conversa</h2>
              <p>Envie uma mensagem, uma imagem ou um emoji.</p>
            </div>
          ) : (
            messages.map((message) => (
              <article className={styles.message} key={message.id}>
                <div className={styles.messageAvatar} aria-hidden="true">
                  {message.name.trim().charAt(0).toUpperCase() || "V"}
                </div>
                <div className={styles.messageContent}>
                  <div className={styles.messageMeta}>
                    <strong>{message.name}</strong>
                    <time dateTime={message.createdAt}>
                      {new Date(message.createdAt).toLocaleTimeString("pt-BR", {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </time>
                  </div>
                  {message.text && <p className={styles.messageText}>{message.text}</p>}
                  {message.image && (
                    <Image
                      alt={`Imagem enviada por ${message.name}`}
                      className={styles.messageImage}
                      height={360}
                      src={message.image}
                      unoptimized
                      width={480}
                    />
                  )}
                </div>
              </article>
            ))
          )}
          <div ref={messagesEnd} />
        </div>

        <form className={styles.composer} onSubmit={sendMessage}>
          {image && (
            <div className={styles.attachmentPreview}>
              <Image alt="Prévia da imagem" height={72} src={image} unoptimized width={72} />
              <button
                aria-label="Remover imagem"
                className={styles.removeAttachment}
                onClick={() => setImage(null)}
                type="button"
              >
                ×
              </button>
            </div>
          )}
          {showEmojis && (
            <div className={styles.emojiPicker} aria-label="Escolha um emoji">
              {emojis.map((emoji) => (
                <button
                  aria-label={`Adicionar ${emoji}`}
                  key={emoji}
                  onClick={() => setText((current) => current + emoji)}
                  type="button"
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}
          {error && <p className={styles.error} role="alert">{error}</p>}
          <div className={styles.inputRow}>
            <button
              aria-expanded={showEmojis}
              aria-label="Adicionar emoji"
              className={styles.toolButton}
              onClick={() => setShowEmojis((current) => !current)}
              type="button"
            >
              ☺
            </button>
            <label aria-label="Anexar imagem" className={styles.toolButton}>
              <span aria-hidden="true">＋</span>
              <input
                accept="image/png,image/jpeg,image/gif,image/webp"
                className={styles.fileInput}
                onChange={handleImageChange}
                type="file"
              />
            </label>
            <input
              aria-label="Mensagem"
              className={styles.messageInput}
              maxLength={2000}
              onChange={(event) => setText(event.target.value)}
              placeholder="Escreva uma mensagem..."
              value={text}
            />
            <button
              aria-label="Enviar mensagem"
              className={styles.sendButton}
              disabled={!connected || (!text.trim() && !image) || !name.trim()}
              type="submit"
            >
              <span aria-hidden="true">➤</span>
            </button>
          </div>
          <p className={styles.composerHint}>Enter para enviar <span>•</span> até 2 MB por imagem</p>
        </form>
      </section>
      <footer className={styles.footer}>Feito para conversas leves <span aria-hidden="true">✦</span></footer>
    </main>
  );
}
