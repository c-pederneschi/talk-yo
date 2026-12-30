import { useEffect, useRef, type RefObject } from "react";

/** Fecha um painel ao tocar fora dele (ou de qualquer das refs) e com Esc. */
export function useDismiss(
  open: boolean,
  onDismiss: () => void,
  ...refs: RefObject<HTMLElement | null>[]
) {
  const latest = useRef({ onDismiss, refs });
  useEffect(() => {
    latest.current = { onDismiss, refs };
  });

  useEffect(() => {
    if (!open) return;
    function handlePress(event: PointerEvent) {
      const target = event.target as Node;
      if (!latest.current.refs.some((ref) => ref.current?.contains(target))) {
        latest.current.onDismiss();
      }
    }
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") latest.current.onDismiss();
    }
    document.addEventListener("pointerdown", handlePress);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("pointerdown", handlePress);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);
}
