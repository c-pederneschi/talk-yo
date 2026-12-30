let audio: AudioContext | undefined;

/** Navegadores só liberam áudio depois de um gesto; chame a partir de um clique ou tecla. */
export function unlockSound() {
  try {
    audio ??= new AudioContext();
    if (audio.state !== "running") void audio.resume().catch(() => undefined);
  } catch {
    // Navegador sem suporte a áudio.
  }
}

export function playNotificationSound() {
  if (!audio || audio.state !== "running") return;
  for (const [offset, frequency] of [[0, 660], [0.11, 880]]) {
    const start = audio.currentTime + offset;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.16, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.24);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(start);
    oscillator.stop(start + 0.25);
  }
}

let badgeCount = 0;

/** Desenha o ícone da aba com a cor do tema e o total de mensagens não vistas. */
export function updateFavicon(count = badgeCount) {
  badgeCount = count;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const context = canvas.getContext("2d");
  if (!context) return;

  const styles = getComputedStyle(document.documentElement);
  context.fillStyle = styles.getPropertyValue("--accent").trim();
  context.beginPath();
  context.roundRect(2, 2, 60, 60, [20, 20, 20, 6]);
  context.fill();
  context.fillStyle = styles.getPropertyValue("--on-accent").trim();
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.font = "800 44px Manrope, sans-serif";
  context.fillText("t", 32, 31);

  if (count > 0) {
    context.fillStyle = "#e5383b";
    context.beginPath();
    context.arc(44, 44, 20, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = "#fff";
    context.font = `800 ${count > 9 ? 22 : 30}px Manrope, sans-serif`;
    context.fillText(count > 9 ? "9+" : String(count), 44, 46);
  }

  let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!link) {
    link = document.createElement("link");
    link.rel = "icon";
    document.head.append(link);
  }
  link.type = "image/png";
  link.removeAttribute("sizes");
  link.href = canvas.toDataURL("image/png");
}
