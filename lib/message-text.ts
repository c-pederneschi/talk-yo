import { createRoomSlug } from "./rooms";

export type TextPart =
  | { type: "text"; text: string }
  | { type: "mention"; text: string; name: string }
  | { type: "room"; text: string; room: string };

const wordCharacter = "[\\p{L}\\p{M}\\p{N}_]";

function escapePattern(value: string) {
  return value.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");
}

/**
 * Separa um texto em trechos comuns, menções (@apelido) e salas (#nome).
 * Apelidos podem ter espaços, então só dá para reconhecer os que forem passados.
 */
export function splitMessageText(text: string, names: string[]): TextPart[] {
  // Os mais longos primeiro: "@Ana Maria" não pode virar "@Ana".
  const alternatives = [...new Set(names)]
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map(escapePattern);
  const mention = alternatives.length
    ? `@(?<name>${alternatives.join("|")})(?!${wordCharacter})|`
    : "";
  // O que vem antes não pode ser parte de palavra, e-mail ou endereço.
  const pattern = new RegExp(
    `(?<![\\p{L}\\p{M}\\p{N}_#@/&])(?:${mention}#(?<room>[\\p{L}\\p{N}](?:[\\p{L}\\p{M}\\p{N}_-]*[\\p{L}\\p{M}\\p{N}])?))`,
    "giu",
  );

  const parts: TextPart[] = [];
  let position = 0;
  for (const match of text.matchAll(pattern)) {
    const { name, room } = match.groups!;
    const slug = room ? createRoomSlug(room) : "";
    if (!name && !slug) continue;
    if (match.index > position) {
      parts.push({ type: "text", text: text.slice(position, match.index) });
    }
    parts.push(
      name
        ? { type: "mention", text: match[0], name }
        : { type: "room", text: match[0], room: slug },
    );
    position = match.index + match[0].length;
  }
  if (position < text.length) parts.push({ type: "text", text: text.slice(position) });
  return parts;
}

export interface MentionQuery {
  start: number;
  query: string;
}

/** Trecho "@…" que está sendo digitado logo antes do cursor. */
export function findMentionQuery(text: string, caret: number): MentionQuery | null {
  const match = /(?<![\p{L}\p{M}\p{N}_#@/&])@([^@\n]{0,32})$/u.exec(text.slice(0, caret));
  return match ? { start: match.index, query: match[1] } : null;
}

function simplify(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

export function matchesMentionQuery(name: string, query: string) {
  const simpleName = simplify(name);
  const simpleQuery = simplify(query);
  return simpleName.startsWith(simpleQuery) || simpleName.includes(` ${simpleQuery}`);
}
