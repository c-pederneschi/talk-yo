"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { updateFavicon } from "@/lib/notifications";
import {
  applyTheme,
  defaultTheme,
  hexToHsv,
  hsvToHex,
  loadTheme,
  parseHex,
  themePresets,
  type Hsv,
  type ThemeColors,
} from "@/lib/theme";

type Target = keyof ThemeColors;

const targets: { key: Target; label: string }[] = [
  { key: "accent", label: "Destaque" },
  { key: "background", label: "Fundo" },
];

export default function ThemePicker() {
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState<ThemeColors>(defaultTheme);
  const [target, setTarget] = useState<Target>("accent");
  // O matiz vive aqui porque se perderia no hexadecimal de cinzas e do preto.
  const [hsv, setHsv] = useState<Hsv>(() => hexToHsv(defaultTheme.accent));
  const [hexDraft, setHexDraft] = useState(defaultTheme.accent);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const saved = loadTheme();
    setTheme(saved);
    setHsv(hexToHsv(saved.accent));
    setHexDraft(saved.accent);
    updateFavicon();
  }, []);

  useEffect(() => {
    if (!open) return;
    function closeOnOutsidePress(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", closeOnOutsidePress);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePress);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  function changeTheme(next: ThemeColors) {
    setTheme(next);
    applyTheme(next);
    updateFavicon();
  }

  function selectTarget(next: Target, colors = theme) {
    setTarget(next);
    setHsv(hexToHsv(colors[next]));
    setHexDraft(colors[next]);
  }

  function changeHsv(next: Hsv) {
    const hex = hsvToHex(next);
    setHsv(next);
    setHexDraft(hex);
    changeTheme({ ...theme, [target]: hex });
  }

  function changeHex(value: string) {
    setHexDraft(value);
    const hex = parseHex(value);
    if (!hex) return;
    setHsv(hexToHsv(hex));
    changeTheme({ ...theme, [target]: hex });
  }

  function pickFromWheel(event: ReactPointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - box.left - box.width / 2;
    const y = event.clientY - box.top - box.height / 2;
    changeHsv({
      h: ((Math.atan2(x, -y) * 180) / Math.PI + 360) % 360,
      s: Math.min(1, Math.hypot(x, y) / (box.width / 2)),
      // No preto toda a roda daria a mesma cor; clicar nela pede uma cor visível.
      v: hsv.v < 0.05 ? 1 : hsv.v,
    });
  }

  const angle = (hsv.h * Math.PI) / 180;

  return (
    <div className="theme-picker" ref={rootRef}>
      <button
        className="topbar-button"
        type="button"
        title="Personalizar cores"
        aria-label="Personalizar cores"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.4 0 2-1 1.6-2.2-.5-1.5.4-2.8 2-2.8h2.1c1.8 0 2.8-1.3 2.8-3.3 0-4.9-3.8-8.7-8.5-8.7Z" />
          <path d="M7.5 12h.01M9.5 8h.01M14.5 8h.01" strokeWidth="2.4" />
        </svg>
      </button>

      {open && (
        <section className="theme-panel" aria-label="Cores do site">
          <h2>Cores do site</h2>
          <div className="theme-presets">
            {themePresets.map((preset) => (
              <button
                key={preset.name}
                type="button"
                title={preset.name}
                aria-label={`Tema ${preset.name}`}
                aria-pressed={
                  preset.accent === theme.accent && preset.background === theme.background
                }
                style={{
                  background: `linear-gradient(135deg, ${preset.accent} 50%, ${preset.background} 50%)`,
                }}
                onClick={() => {
                  const next = { accent: preset.accent, background: preset.background };
                  changeTheme(next);
                  selectTarget(target, next);
                }}
              />
            ))}
          </div>

          <div className="theme-targets">
            {targets.map(({ key, label }) => (
              <button
                key={key}
                type="button"
                aria-pressed={target === key}
                onClick={() => selectTarget(key)}
              >
                <span style={{ background: theme[key] }} />
                {label}
              </button>
            ))}
          </div>

          <div
            className="color-wheel"
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              pickFromWheel(event);
            }}
            onPointerMove={(event) => {
              if (event.currentTarget.hasPointerCapture(event.pointerId)) pickFromWheel(event);
            }}
          >
            <span className="color-wheel-shade" style={{ opacity: (1 - hsv.v) * 0.5 }} />
            <span
              className="color-wheel-thumb"
              style={{
                left: `${50 + Math.sin(angle) * hsv.s * 50}%`,
                top: `${50 - Math.cos(angle) * hsv.s * 50}%`,
                background: theme[target],
              }}
            />
          </div>

          <label className="theme-field">
            Brilho
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(hsv.v * 100)}
              onChange={(event) => changeHsv({ ...hsv, v: Number(event.target.value) / 100 })}
            />
          </label>
          <label className="theme-field">
            Código
            <input
              type="text"
              spellCheck={false}
              autoComplete="off"
              maxLength={7}
              value={hexDraft}
              aria-invalid={!parseHex(hexDraft)}
              onChange={(event) => changeHex(event.target.value)}
              onBlur={() => setHexDraft(theme[target])}
            />
          </label>
          <button
            className="theme-reset"
            type="button"
            onClick={() => {
              changeTheme(defaultTheme);
              selectTarget(target, defaultTheme);
            }}
          >
            Voltar às cores padrão
          </button>
        </section>
      )}
    </div>
  );
}
