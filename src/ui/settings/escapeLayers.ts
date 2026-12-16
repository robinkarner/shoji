// Esc-Ebenen der Einstellungen (Entscheidung D18): Esc schließt nur die oberste offene Ebene – erst eine Rückfrage
// („wohin?“ im Spalten-Manager, „Wirklich alles löschen?“, Sync-Wahl), danach den Bildschirm selbst (zurück).
// Ebenen melden sich an, solange sie offen sind; die zuletzt geöffnete liegt oben. Der Bildschirm fragt bei Esc nur
// closeTopEscapeLayer() – liefert es false, ist keine Ebene offen und er geht zurück.

import { useEffect, useLayoutEffect, useRef } from 'react';

interface Layer {
  close: () => void;
}

const stack: Layer[] = [];

/** Ebene anmelden; die Rückgabe meldet sie wieder ab (auch außer der Reihe). */
export function pushEscapeLayer(close: () => void): () => void {
  const layer: Layer = { close };
  stack.push(layer);
  return () => {
    const i = stack.indexOf(layer);
    if (i >= 0) stack.splice(i, 1);
  };
}

/** Oberste Ebene schließen; false, wenn keine offen ist. */
export function closeTopEscapeLayer(): boolean {
  const top = stack[stack.length - 1];
  if (!top) return false;
  top.close();
  return true;
}

/** Zahl der offenen Ebenen (Tests). */
export function escapeLayerCount(): number {
  return stack.length;
}

/** Solange `open`, ist diese Ebene angemeldet; `close` darf sich zwischen den Renders ändern. */
export function useEscapeLayer(open: boolean, close: () => void): void {
  const latest = useRef(close);
  useLayoutEffect(() => {
    latest.current = close;
  });
  useEffect(() => {
    if (!open) return;
    return pushEscapeLayer(() => latest.current());
  }, [open]);
}
