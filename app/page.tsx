"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import ThemePicker from "@/components/theme-picker";
import { createRoomSlug } from "@/lib/rooms";

export default function Home() {
  const router = useRouter();
  const [roomName, setRoomName] = useState("");
  const [error, setError] = useState("");

  function createRoom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const room = createRoomSlug(roomName);

    if (!room) {
      setError("Digite um nome válido para a sala.");
      return;
    }

    router.push(`/${room}`);
  }

  return (
    <main className="page-shell landing-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="talkyo início">
          <span className="brand-mark">t</span>
          <span>talkyo<span className="brand-dot">.</span></span>
        </a>
        <div className="topbar-right">
          <span className="topbar-caption">um espaço só seu</span>
          <ThemePicker />
        </div>
      </header>

      <section className="landing-content">
        <span className="landing-sparkle">✳</span>
        <p className="eyebrow">CONVERSAS QUE APROXIMAM</p>
        <h1>Seu papo.<br /><span>Seu espaço.</span></h1>
        <p className="landing-description">
          Crie uma sala, compartilhe o link e converse ao vivo com quem você quiser.
        </p>

        <form className="join-form landing-form" onSubmit={createRoom}>
          <label htmlFor="room-name">Nome da sala</label>
          <div className="room-name-input">
            <span>/</span>
            <input
              id="room-name"
              autoComplete="off"
              maxLength={60}
              placeholder="nomedasala"
              value={roomName}
              onChange={(event) => setRoomName(event.target.value)}
            />
          </div>
          {error && <p className="join-error" role="alert">{error}</p>}
          <button className="join-submit" type="submit">
            Criar ou abrir sala <span aria-hidden="true">→</span>
          </button>
        </form>
        <p className="landing-footnote">
          Seu link fica assim: <strong>talkyo.app/{createRoomSlug(roomName) || "nomedasala"}</strong>
        </p>
      </section>

      <footer className="landing-footer">
        <span>um cantinho para boas conversas <span className="footer-heart">♥</span></span>
        <span>talkyo</span>
      </footer>
    </main>
  );
}
