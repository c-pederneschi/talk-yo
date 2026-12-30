export type EmojiEntry = [emoji: string, keywords: string, tonable?: number];

export interface EmojiCategory {
  id: string;
  emojis: EmojiEntry[];
}

export const categoryLabels: Record<string, { label: string; icon: string }> = {
  smileys: { label: "Carinhas", icon: "😀" },
  people: { label: "Pessoas e gestos", icon: "👋" },
  nature: { label: "Animais e natureza", icon: "🐻" },
  food: { label: "Comidas e bebidas", icon: "🍔" },
  activities: { label: "Atividades", icon: "⚽" },
  travel: { label: "Viagens e lugares", icon: "✈️" },
  objects: { label: "Objetos", icon: "💡" },
  symbols: { label: "Símbolos", icon: "❤️" },
  flags: { label: "Bandeiras", icon: "🏁" },
};

export const skinTones = ["", "\u{1F3FB}", "\u{1F3FC}", "\u{1F3FD}", "\u{1F3FE}", "\u{1F3FF}"];

export function withTone([emoji, , tonable]: EmojiEntry, tone: string) {
  if (!tonable || !tone) return emoji;
  const [first, ...rest] = Array.from(emoji);
  return first + tone + rest.join("").replace(/^\uFE0F/, "");
}

function simplify(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/** Cada palavra buscada precisa ser o começo de alguma palavra do emoji. */
export function searchEmojis(categories: EmojiCategory[], query: string, limit = 120) {
  const terms = simplify(query).split(/\s+/).filter(Boolean);
  const matches: { entry: EmojiEntry; score: number }[] = [];
  for (const { emojis } of categories) {
    for (const entry of emojis) {
      const words = simplify(entry[1]).split(/[^\p{L}\p{N}]+/u);
      if (!terms.every((term) => words.some((word) => word.startsWith(term)))) continue;
      // Palavra inteira vale mais; entre iguais, a que aparece antes no nome.
      const exact = terms.every((term) => words.includes(term));
      const position = words.findIndex((word) => word.startsWith(terms[0]));
      matches.push({ entry, score: (exact ? 0 : 100) + position });
    }
  }
  return matches
    .sort((a, b) => a.score - b.score)
    .slice(0, limit)
    .map(({ entry }) => entry);
}

const recentKey = "talkyo-recent-emojis";
const toneKey = "talkyo-emoji-tone";
const recentLimit = 16;

export function loadRecentEmojis(): string[] {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(recentKey) ?? "[]");
    return Array.isArray(stored)
      ? stored.filter((item) => typeof item === "string").slice(0, recentLimit)
      : [];
  } catch {
    return [];
  }
}

export function rememberEmoji(emoji: string) {
  const recent = [emoji, ...loadRecentEmojis().filter((item) => item !== emoji)];
  window.localStorage.setItem(recentKey, JSON.stringify(recent.slice(0, recentLimit)));
}

export function loadTone() {
  const tone = window.localStorage.getItem(toneKey) ?? "";
  return skinTones.includes(tone) ? tone : "";
}

export function saveTone(tone: string) {
  window.localStorage.setItem(toneKey, tone);
}

/** De um a três emojis, sem mais nada: a mensagem aparece em tamanho grande. */
export function isOnlyEmojis(text: string) {
  return /^(?:\s*(?:\p{RI}{2}|\p{Emoji_Presentation}|\p{Emoji}\uFE0F)(?:\p{EMod}|\uFE0F|\u20E3|\u200D\p{Emoji}|[\u{E0020}-\u{E007F}])*){1,3}\s*$/u.test(
    text,
  );
}
