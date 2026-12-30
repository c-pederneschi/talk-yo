"use client";

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from "react";
import {
  categoryLabels,
  loadRecentEmojis,
  loadTone,
  rememberEmoji,
  saveTone,
  searchEmojis,
  skinTones,
  withTone,
  type EmojiCategory,
  type EmojiEntry,
} from "@/lib/emojis";
import { useDismiss } from "@/lib/use-dismiss";

interface EmojiPickerProps {
  toggleRef: RefObject<HTMLElement | null>;
  onPick: (emoji: string) => void;
  onClose: () => void;
}

export default function EmojiPicker({ toggleRef, onPick, onClose }: EmojiPickerProps) {
  const [categories, setCategories] = useState<EmojiCategory[]>([]);
  const [failed, setFailed] = useState(false);
  const [category, setCategory] = useState("smileys");
  const [query, setQuery] = useState("");
  const [tone, setTone] = useState("");
  // Lidos só ao abrir: se mudassem a cada escolha, os emojis fugiriam do dedo.
  const [recent] = useState(loadRecentEmojis);
  const rootRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const onPickRef = useRef(onPick);

  useDismiss(true, onClose, rootRef, toggleRef);

  useEffect(() => {
    onPickRef.current = onPick;
  });

  useEffect(() => {
    let active = true;
    setTone(loadTone());
    // No celular, focar a busca abriria o teclado por cima dos emojis.
    if (window.matchMedia("(hover: hover)").matches) searchRef.current?.focus();
    // A lista é grande; só é baixada quando alguém abre a janela.
    import("@/lib/emoji-data.json").then(
      (module) => active && setCategories(module.default as unknown as EmojiCategory[]),
      () => active && setFailed(true),
    );
    return () => {
      active = false;
    };
  }, []);

  // Usa só o espaço livre acima do campo, que muda com o teclado e o texto.
  useLayoutEffect(() => {
    const root = rootRef.current;
    const composer = root?.parentElement;
    const layout = root?.closest(".chat-layout");
    if (!root || !composer || !layout) return;
    const fit = () => {
      const space =
        composer.getBoundingClientRect().top - layout.getBoundingClientRect().top - 12;
      root.style.height = `${Math.min(380, space)}px`;
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(composer);
    observer.observe(layout);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [category, query]);

  const searching = query.trim() !== "";

  const content = useMemo(() => {
    function pick(emoji: string) {
      rememberEmoji(emoji);
      onPickRef.current(emoji);
    }
    function renderGrid(emojis: { emoji: string; label: string }[], label: string) {
      return (
        <div className="emoji-grid" role="group" aria-label={label}>
          {emojis.map(({ emoji, label: name }) => (
            <button
              key={emoji}
              type="button"
              title={name}
              aria-label={name}
              // Não tira o foco de onde a pessoa está escrevendo.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => pick(emoji)}
            >
              {emoji}
            </button>
          ))}
        </div>
      );
    }
    const toItems = (entries: EmojiEntry[]) =>
      entries.map((entry) => ({
        emoji: withTone(entry, tone),
        label: entry[1].split(" ").slice(0, 5).join(" "),
      }));

    if (failed) return <p className="emoji-empty">Não foi possível carregar os emojis.</p>;
    if (categories.length === 0) return <p className="emoji-empty">Carregando…</p>;

    if (searching) {
      const found = searchEmojis(categories, query);
      return found.length ? (
        renderGrid(toItems(found), "Resultados")
      ) : (
        <p className="emoji-empty">Nenhum emoji encontrado para “{query.trim()}”.</p>
      );
    }

    const { label } = categoryLabels[category];
    const current = categories.find((item) => item.id === category);
    return (
      <>
        {category === "smileys" && recent.length > 0 && (
          <>
            <h3>Usados recentemente</h3>
            {renderGrid(recent.map((emoji) => ({ emoji, label: emoji })), "Usados recentemente")}
          </>
        )}
        <h3>{label}</h3>
        {renderGrid(toItems(current?.emojis ?? []), label)}
      </>
    );
  }, [categories, category, failed, query, recent, searching, tone]);

  function changeTone(next: string) {
    setTone(next);
    saveTone(next);
  }

  function handleGridKeys(event: ReactKeyboardEvent<HTMLDivElement>) {
    const steps: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 0, ArrowUp: 0 };
    if (!(event.key in steps)) return;
    const buttons = [...event.currentTarget.querySelectorAll("button")];
    const index = buttons.indexOf(event.target as HTMLButtonElement);
    if (index === -1) return;
    event.preventDefault();
    let next: HTMLButtonElement | undefined = buttons[index + steps[event.key]];
    if (steps[event.key] === 0) {
      const { offsetLeft, offsetTop } = buttons[index];
      next =
        event.key === "ArrowDown"
          ? buttons.find((item) => item.offsetTop > offsetTop && item.offsetLeft >= offsetLeft)
          : buttons.findLast(
              (item) => item.offsetTop < offsetTop && item.offsetLeft <= offsetLeft,
            );
      if (!next && event.key === "ArrowUp") searchRef.current?.focus();
    }
    next?.focus();
  }

  return (
    <div className="emoji-picker" ref={rootRef} role="dialog" aria-label="Emojis">
      <div className="emoji-top">
        <input
          ref={searchRef}
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          aria-label="Buscar emoji"
          placeholder="Buscar emoji"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            const first = scrollRef.current?.querySelector("button");
            if (event.key === "Enter") {
              // Está dentro do formulário: sem isso, enviaria a mensagem.
              event.preventDefault();
              if (searching && !event.nativeEvent.isComposing) first?.click();
            } else if (event.key === "ArrowDown") {
              event.preventDefault();
              first?.focus();
            }
          }}
        />
        <button className="emoji-close" type="button" aria-label="Fechar emojis" onClick={onClose}>
          ×
        </button>
      </div>
      {!searching && (
        <div className="emoji-tabs" role="group" aria-label="Categorias">
          {Object.entries(categoryLabels).map(([id, { label, icon }]) => (
            <button
              key={id}
              type="button"
              title={label}
              aria-label={label}
              aria-pressed={category === id}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => setCategory(id)}
            >
              {icon}
            </button>
          ))}
        </div>
      )}
      <div className="emoji-scroll" ref={scrollRef} onKeyDown={handleGridKeys}>
        {!searching && category === "people" && (
          <div className="emoji-tones" role="group" aria-label="Tom de pele">
            {skinTones.map((value) => (
              <button
                key={value}
                type="button"
                aria-label={value ? `Tom de pele ${skinTones.indexOf(value)}` : "Tom padrão"}
                aria-pressed={tone === value}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => changeTone(value)}
              >
                {`✋${value}`}
              </button>
            ))}
          </div>
        )}
        {content}
      </div>
    </div>
  );
}
