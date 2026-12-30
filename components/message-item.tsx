"use client";

import Link from "next/link";
import { useState } from "react";
import type { ChatMessage, RoomMember } from "@/lib/chat-types";
import { avatarColor, formatTime, initials } from "@/lib/format";
import { isOnlyEmojis } from "@/lib/emojis";
import { splitMessageText } from "@/lib/message-text";

interface MessageItemProps {
  message: ChatMessage;
  grouped: boolean;
  isOwn: boolean;
  viewerId: number | null;
  members: RoomMember[];
  onReply: (message: ChatMessage) => void;
  onOpenImage: (imageUrl: string) => void;
  onShowQuoted: (messageId: number) => void;
}

function MessageText({ message, viewerId }: { message: ChatMessage; viewerId: number | null }) {
  const { mentions } = message;
  return (
    <p className={isOnlyEmojis(message.text) ? "only-emojis" : undefined}>
      {splitMessageText(message.text, mentions.map((mention) => mention.name)).map(
        (part, index) => {
          if (part.type === "text") return part.text;
          if (part.type === "room") {
            return (
              <Link key={index} className="room-link" href={`/${part.room}`} prefetch={false}>
                {part.text}
              </Link>
            );
          }
          const isViewer = mentions.some(
            (mention) =>
              mention.memberId === viewerId &&
              mention.name.toLowerCase() === part.name.toLowerCase(),
          );
          return (
            <span key={index} className={`mention ${isViewer ? "mention-you" : ""}`}>
              {part.text}
            </span>
          );
        },
      )}
    </p>
  );
}

function ReadReceipt({ message, members }: { message: ChatMessage; members: RoomMember[] }) {
  const [open, setOpen] = useState(false);
  const others = members.filter((member) => member.id !== message.memberId);
  const readers = others.filter((member) => member.lastReadId >= message.id);
  // Quem entrou na sala depois da mensagem não precisa ler para ela contar como vista.
  const pending = others.filter(
    (member) => member.lastReadId < message.id && member.joinedAfterId < message.id,
  );
  const state =
    readers.length === 0 ? "sent" : pending.length === 0 ? "read-all" : "read-some";
  const label = {
    sent: "Enviada",
    "read-some": `Vista por ${readers.length} de ${readers.length + pending.length}`,
    "read-all": "Vista por todos",
  }[state];
  const names = (list: RoomMember[]) => list.map((member) => member.name).join(", ");

  return (
    <>
      <button
        className={`receipt receipt-${state}`}
        type="button"
        title={label}
        aria-label={`${label}. Ver detalhes`}
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <svg viewBox="0 0 22 14" aria-hidden="true">
          <path d="m2 7.5 4 4L14 2.5" />
          {state !== "sent" && <path d="m10.5 11.5 9-9" />}
        </svg>
      </button>
      {open && (
        <span className="receipt-details">
          <strong>{label}</strong>
          {readers.length > 0 && <span>Viram: {names(readers)}</span>}
          {pending.length > 0 && <span>Ainda não viram: {names(pending)}</span>}
        </span>
      )}
    </>
  );
}

export default function MessageItem({
  message,
  grouped,
  isOwn,
  viewerId,
  members,
  onReply,
  onOpenImage,
  onShowQuoted,
}: MessageItemProps) {
  const { replyTo } = message;

  return (
    <article
      id={`message-${message.id}`}
      className={`message ${grouped ? "message-grouped" : ""}`}
    >
      {grouped ? (
        <span className="avatar-spacer" />
      ) : (
        <span className={`avatar ${avatarColor(message.name)}`}>{initials(message.name)}</span>
      )}
      <div className="message-content">
        {!grouped && (
          <div className="message-meta">
            <strong>{message.name}</strong>
            <time>{formatTime(message.createdAt)}</time>
          </div>
        )}
        <div className="message-row">
          <div className="message-bubble">
            {replyTo && (
              <button
                className="message-quote"
                type="button"
                aria-label={`Ir para a mensagem de ${replyTo.name}`}
                onClick={() => onShowQuoted(replyTo.id)}
              >
                <strong>{replyTo.name}</strong>
                <span>{replyTo.text || "Imagem"}</span>
              </button>
            )}
            {message.text && <MessageText message={message} viewerId={viewerId} />}
            {message.imageUrl && (
              <button
                className="image-preview-button"
                type="button"
                onClick={() => onOpenImage(message.imageUrl!)}
                aria-label="Ampliar imagem compartilhada"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={message.imageUrl} alt="Imagem compartilhada no chat" />
              </button>
            )}
          </div>
          {isOwn && <ReadReceipt message={message} members={members} />}
          <button
            className="reply-button"
            type="button"
            title="Responder"
            aria-label={`Responder à mensagem de ${message.name}`}
            onClick={() => onReply(message)}
          >
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <path d="M8 5 3.5 9.5 8 14M4 9.5h7.5a5 5 0 0 1 5 5V16" />
            </svg>
          </button>
        </div>
      </div>
    </article>
  );
}
