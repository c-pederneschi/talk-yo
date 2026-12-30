"use client";

import { useEffect, useRef, useState } from "react";
import type { ChatMessage } from "@/lib/chat-types";
import { formatDay, formatTime } from "@/lib/format";
import { useDismiss } from "@/lib/use-dismiss";

interface MentionsBoxProps {
  room: string;
  /** Da mais antiga para a mais nova. */
  mentions: ChatMessage[];
  onSelect: (messageId: number) => void;
}

export default function MentionsBox({ room, mentions, onSelect }: MentionsBoxProps) {
  const [open, setOpen] = useState(false);
  const [seenAt, setSeenAt] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  // Guarda a data, e não o id: os ids recomeçam se o banco for recriado.
  const storageKey = `talkyo-mentions-seen:${room}`;
  const latest = mentions.at(-1)?.createdAt;
  const unseen = mentions.filter((message) => message.createdAt > seenAt).length;

  useDismiss(open, () => setOpen(false), rootRef);

  useEffect(() => {
    setSeenAt(window.localStorage.getItem(storageKey) ?? "");
  }, [storageKey]);

  useEffect(() => {
    if (!open || !latest) return;
    setSeenAt(latest);
    window.localStorage.setItem(storageKey, latest);
  }, [open, latest, storageKey]);

  return (
    <div className="mentions-box" ref={rootRef}>
      <button
        className="topbar-button mentions-toggle"
        type="button"
        title="Menções a você"
        aria-label={unseen ? `Menções a você, ${unseen} novas` : "Menções a você"}
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <span aria-hidden="true">@</span>
        {unseen > 0 && (
          <span className="mentions-badge" aria-hidden="true">{unseen > 9 ? "9+" : unseen}</span>
        )}
      </button>
      {open && (
        <section className="popover-panel mentions-panel" aria-label="Menções a você">
          <h2>Menções a você</h2>
          {mentions.length === 0 ? (
            <p>Quando alguém escrever @ e o seu apelido, a mensagem aparece aqui.</p>
          ) : (
            <ul>
              {[...mentions].reverse().map((message) => (
                <li key={message.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onSelect(message.id);
                    }}
                  >
                    <span className="mentions-meta">
                      <strong>{message.name}</strong>
                      <time dateTime={message.createdAt}>
                        {formatDay(message.createdAt)}, {formatTime(message.createdAt)}
                      </time>
                    </span>
                    <span className="mentions-text">{message.text}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
