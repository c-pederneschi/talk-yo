// Gera lib/emoji-data.json a partir do pacote emojibase-data (licença MIT).
// Uso: npm install --no-save emojibase-data && node scripts/generate-emojis.mjs
import { readFileSync, writeFileSync } from "node:fs";

const source = process.argv[2] ?? "node_modules/emojibase-data/pt/data.json";
const emojis = JSON.parse(readFileSync(source, "utf8"));

// Os mais novos aparecem como um quadrado vazio em aparelhos desatualizados.
const newestVersion = 15;
const categories = [
  ["smileys", 0],
  ["people", 1],
  ["nature", 3],
  ["food", 4],
  ["activities", 6],
  ["travel", 5],
  ["objects", 7],
  ["symbols", 8],
  ["flags", 9],
];
// Palavras do dia a dia no Brasil que faltam na lista original.
const extraKeywords = {
  "👍": "joinha beleza blz valeu curti",
  "👎": "não curti ruim",
  "😂": "risada rindo kkk rsrs haha",
  "🤣": "risada kkk rsrs haha",
  "😆": "risada kkk",
  "😭": "chorando choro triste",
  "😢": "chorando choro triste",
  "🥲": "chorando emocionado",
  "🙏": "obrigado obrigada amém por favor fé",
  "👏": "parabéns palmas",
  "🎉": "parabéns festa comemorar",
  "🥳": "parabéns festa aniversário",
  "🎂": "parabéns aniversário bolo",
  "🥰": "amor apaixonado carinho",
  "😍": "amor apaixonado",
  "😘": "beijo bjs",
  "🤡": "palhaço",
  "🤝": "fechado combinado acordo",
  "🫶": "amor carinho",
  "💪": "força treino academia",
  "🍻": "cerveja breja brinde",
  "🍺": "cerveja breja chopp",
  "🍖": "churrasco",
  "🥩": "churrasco carne",
  "🫠": "derretendo vergonha",
  "🤦": "vergonha facepalm",
  "🤷": "sei lá tanto faz",
};
const lightTone = "\u{1F3FB}";

function applyTone(emoji, tone) {
  const [first, ...rest] = Array.from(emoji);
  return first + tone + rest.join("").replace(/^\uFE0F/, "");
}

const data = categories.map(([id, group]) => ({
  id,
  emojis: emojis
    .filter((item) => item.group === group && item.version <= newestVersion)
    .sort((a, b) => a.order - b.order)
    .map((item) => {
      const extra = extraKeywords[item.emoji.replaceAll("\uFE0F", "")] ?? "";
      const keywords = [...new Set([item.label, ...(item.tags ?? []), extra])].join(" ").trim().toLowerCase();
      const light = item.skins?.find((skin) => skin.tone === 1);
      const tonable = light && light.emoji === applyTone(item.emoji, lightTone);
      return tonable ? [item.emoji, keywords, 1] : [item.emoji, keywords];
    }),
}));

writeFileSync("lib/emoji-data.json", `${JSON.stringify(data)}\n`);
console.log(data.map(({ id, emojis }) => `${id}: ${emojis.length}`).join("\n"));
