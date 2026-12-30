"use client";

import { useEffect, useState, type FormEvent } from "react";
import ChatRoom from "@/components/chat-room";
import ThemePicker from "@/components/theme-picker";

// O apelido mais recente vale para as salas novas, como as abertas por um link #sala.
const lastNameKey = "talkyo-last-name";

export default function RoomExperience({ room }: { room: string }) {
  const [nickname, setNickname] = useState("");
  // null: ainda não se sabe se há um apelido salvo, e mostrar o formulário o faria piscar.
  const [connectedToRoom, setConnectedToRoom] = useState<boolean | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const saved =
      window.localStorage.getItem(`talkyo-name:${room}`) ||
      window.localStorage.getItem(lastNameKey) ||
      "";
    const name = saved.trim().slice(0, 32);
    setNickname(name);
    setConnectedToRoom(name !== "");
  }, [room]);

  function joinRoom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = nickname.trim().slice(0, 32);
    if (!name) {
      setError("Digite seu apelido para entrar na sala.");
      return;
    }

    updateNickname(name);
    setConnectedToRoom(true);
  }

  function updateNickname(name: string) {
    setNickname(name);
    window.localStorage.setItem(`talkyo-name:${room}`, name);
    window.localStorage.setItem(lastNameKey, name);
  }

  if (connectedToRoom) {
    return (
      <ChatRoom
        room={room}
        initialName={nickname}
        onNameChange={updateNickname}
      />
    );
  }

  if (connectedToRoom === null) return <main className="page-shell" aria-busy="true" />;

  return (
    <main className="page-shell landing-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="talkyo início">
          <span className="brand-mark">t</span>
          <span>talkyo<span className="brand-dot">.</span></span>
        </a>
        <div className="topbar-right">
          <a className="back-link" href="/">Criar uma sala</a>
          <ThemePicker />
        </div>
      </header>

      <section className="landing-content room-entry">
        <span className="landing-sparkle">✳</span>
        <p className="eyebrow">VOCÊ FOI CONVIDADO</p>
        <h1>Entre em<br /><span>/{room}</span></h1>
        <p className="landing-description">
          Escolha como quer aparecer para as pessoas nesta conversa.
        </p>

        <form className="join-form landing-form" onSubmit={joinRoom}>
          <label htmlFor="nickname">Seu apelido</label>
          <input
            id="nickname"
            autoComplete="nickname"
            autoFocus
            maxLength={32}
            placeholder="Como vão te chamar?"
            value={nickname}
            onChange={(event) => {
              setNickname(event.target.value);
              setError("");
            }}
          />
          {error && <p className="join-error" role="alert">{error}</p>}
          <button className="join-submit" type="submit">
            Conectar à sala <span aria-hidden="true">→</span>
          </button>
        </form>
        <p className="landing-footnote">Seu apelido aparece junto das mensagens que enviar.</p>
      </section>

      <footer className="landing-footer">
        <span>um cantinho para boas conversas <span className="footer-heart">♥</span></span>
        <span>talkyo</span>
      </footer>
    </main>
  );
}
