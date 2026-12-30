export interface ThemeColors {
  accent: string;
  background: string;
}

export interface Hsv {
  h: number;
  s: number;
  v: number;
}

export const themeStorageKey = "talkyo-theme";
export const defaultTheme: ThemeColors = { accent: "#2f785b", background: "#f6f8f5" };

export const themePresets: (ThemeColors & { name: string })[] = [
  { name: "Padrão", ...defaultTheme },
  { name: "Oceano", accent: "#1f6feb", background: "#eaf2fb" },
  { name: "Lavanda", accent: "#7a4fd0", background: "#f3eefb" },
  { name: "Pôr do sol", accent: "#d4552d", background: "#fdf0e6" },
  { name: "Rosa", accent: "#d02f77", background: "#fdeef4" },
  { name: "Noite", accent: "#5cc99a", background: "#121816" },
];

type Rgb = [number, number, number];

function toRgb(hex: string): Rgb {
  const value = parseInt(hex.slice(1), 16);
  return [value >> 16, (value >> 8) & 255, value & 255];
}

function toHex(rgb: number[]) {
  return `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;
}

export function parseHex(value: string): string | null {
  const digits = value.trim().replace(/^#/, "").toLowerCase();
  if (/^[0-9a-f]{6}$/.test(digits)) return `#${digits}`;
  if (/^[0-9a-f]{3}$/.test(digits)) return `#${digits.replace(/./g, "$&$&")}`;
  return null;
}

function mix(from: string, to: string, amount: number) {
  const target = toRgb(to);
  return toHex(toRgb(from).map((c, i) => c + (target[i] - c) * amount));
}

function luminance(hex: string) {
  const [r, g, b] = toRgb(hex).map((c) => {
    const value = c / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string) {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

function bestTextOn(background: string) {
  return contrast("#ffffff", background) >= contrast("#101412", background)
    ? "#ffffff"
    : "#101412";
}

/** Aproxima a cor do preto ou do branco até ficar legível sobre o fundo. */
function readable(color: string, background: string, ratio = 4.5) {
  const limit = bestTextOn(background);
  for (let amount = 0; amount < 1; amount += 0.05) {
    const candidate = mix(color, limit, amount);
    if (contrast(candidate, background) >= ratio) return candidate;
  }
  return limit;
}

/** Clareia ou escurece a cor até caber um texto confortável por cima. */
function roomForText(color: string, text: string, ratio = 6.5) {
  const limit = text === "#ffffff" ? "#000000" : "#ffffff";
  for (let amount = 0; amount < 1; amount += 0.02) {
    const candidate = mix(color, limit, amount);
    if (contrast(candidate, text) >= ratio) return candidate;
  }
  return limit;
}

/** Deriva todas as cores da interface a partir das duas escolhidas. */
export function buildThemeVariables({ accent, background }: ThemeColors) {
  const text = bestTextOn(background);
  const dark = text === "#ffffff";
  // De 0 (branco) a 1 (cor viva): quanto da cor de fundo chega aos cartões, às
  // bolhas e ao texto. Fundos suaves continuam com cartões quase brancos.
  const strength = 1 - Math.min(...toRgb(background)) / 255;
  const paper = roomForText(
    mix(background, "#ffffff", dark ? 0.06 : 0.18 + 0.72 * (1 - strength) ** 1.5),
    text,
  );
  const baseText = mix(dark ? "#f1f5f2" : "#252c29", background, 0.16 * strength);
  const ink = readable(baseText, paper, 9);
  const tinted = dark ? paper : mix(paper, background, 0.06 + 0.3 * strength);
  const surface = mix(tinted, ink, dark ? 0.05 : 0.03 + 0.05 * strength);
  const onCanvas = readable(baseText, background, 7);
  const accentSoft = mix(paper, accent, 0.14);
  // Um destaque igual ao cartão deixaria os botões invisíveis.
  const button = readable(accent, paper, 1.4);
  return {
    "color-scheme": dark ? "dark" : "light",
    "--canvas": background,
    "--on-canvas": onCanvas,
    "--on-canvas-muted": readable(mix(onCanvas, background, 0.4), background),
    "--canvas-line": mix(background, onCanvas, 0.12),
    "--accent-on-canvas": readable(accent, background),
    "--glow": mix(background, accent, 0.1),
    "--paper": paper,
    "--surface": surface,
    "--line": mix(paper, ink, 0.11 + 0.07 * strength),
    "--ink": ink,
    "--muted": readable(mix(ink, paper, 0.4), surface),
    "--accent": button,
    "--accent-strong": mix(button, bestTextOn(button) === "#ffffff" ? "#000000" : "#ffffff", 0.18),
    "--on-accent": bestTextOn(button),
    "--accent-soft": accentSoft,
    "--accent-text": readable(readable(accent, accentSoft), surface),
    "--danger": readable("#c04a4a", paper),
    "--online": readable("#69ac79", surface, 2),
    "--read": readable("#1c86d6", surface, 3.5),
  };
}

export function loadTheme(): ThemeColors {
  try {
    const stored = JSON.parse(window.localStorage.getItem(themeStorageKey) ?? "null");
    const accent = parseHex(String(stored?.accent));
    const background = parseHex(String(stored?.background));
    if (accent && background) return { accent, background };
  } catch {
    // Valor inválido: usa o tema padrão.
  }
  return defaultTheme;
}

export function applyTheme(theme: ThemeColors) {
  const variables = buildThemeVariables(theme);
  const isDefault =
    theme.accent === defaultTheme.accent && theme.background === defaultTheme.background;
  for (const [name, value] of Object.entries(variables)) {
    if (isDefault) document.documentElement.style.removeProperty(name);
    else document.documentElement.style.setProperty(name, value);
  }
  try {
    if (isDefault) window.localStorage.removeItem(themeStorageKey);
    else window.localStorage.setItem(themeStorageKey, JSON.stringify({ ...theme, variables }));
  } catch {
    // Sem armazenamento, o tema vale só nesta visita.
  }
}

/** Roda antes da primeira pintura, para a página não piscar com as cores padrão. */
export const themeBootScript = `try{var t=JSON.parse(localStorage.getItem("${themeStorageKey}"));for(var k in t.variables)document.documentElement.style.setProperty(k,t.variables[k])}catch(e){}`;

export function hexToHsv(hex: string): Hsv {
  const [r, g, b] = toRgb(hex).map((c) => c / 255);
  const max = Math.max(r, g, b);
  const delta = max - Math.min(r, g, b);
  let h = 0;
  if (delta) {
    if (max === r) h = ((g - b) / delta + 6) % 6;
    else if (max === g) h = (b - r) / delta + 2;
    else h = (r - g) / delta + 4;
  }
  return { h: h * 60, s: max ? delta / max : 0, v: max };
}

export function hsvToHex({ h, s, v }: Hsv) {
  const channel = (n: number) => {
    const k = (n + h / 60) % 6;
    return 255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)));
  };
  return toHex([channel(5), channel(3), channel(1)]);
}
