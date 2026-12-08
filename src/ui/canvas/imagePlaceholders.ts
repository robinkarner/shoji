// The placeholders of pictures on their way onto the pinboard (r13-g15, G15-E2; Robin N083 V391 „flawless wie bei joplin“, N097
// V417 „mit sofortiger Vorschau“): as soon as the sizes of all pictures of a paste or drop are known, each stands at its final place
// and size – the picture itself from the file (a local `blob:` address), „wird eingefügt …“ at its foot – until its image card takes
// exactly that rectangle. A small view store, apart from the app's data: never stored, never synced, not choosable, not draggable.
// Its layer (CanvasImagePlaceholders) renders only when one comes or goes, never per frame of a pan or a zoom.
//
// The handover: the caller names the card each placeholder waits for (awaitCardFaces) before it places the cards; the image card's
// face says when it is mounted (cardFaceMounted, in its layout effect) – the placeholder goes in that same commit, before the
// browser paints, so the picture never blinks. A card that is not mounted (outside the culled part) lets its placeholder go after
// a short while (settlePlaceholders).

import { create } from 'zustand';

import type { Rect } from '@/core/canvas/geometry';
import type { Id } from '@/core/domain/types';

export interface ImagePlaceholder {
  key: string;
  canvasId: Id;
  /** World units: where the card will lie (imageRow). */
  rect: Rect;
  /** The picture from the file; absent: the browser cannot decode it (a quiet surface until its toast). */
  url?: string;
}

interface PlaceholderState {
  list: readonly ImagePlaceholder[];
}

export const useImagePlaceholders = create<PlaceholderState>(() => ({ list: [] }));

let seq = 0;

/** A key for a new placeholder. */
export function placeholderKey(): string {
  seq += 1;
  return `bild-${seq}`;
}

/** card id → the placeholders waiting for its face (the same picture twice in one paste waits for one card). */
const awaiting = new Map<Id, string[]>();

/** The placeholders of one paste or drop – all in one commit (they appear in the same frame). */
export function showPlaceholders(items: readonly ImagePlaceholder[]): void {
  if (items.length === 0) return;
  useImagePlaceholders.setState((s) => ({ list: [...s.list, ...items] }));
}

const revoke = (url: string | undefined) => {
  if (url && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(url);
};

/** Time after the removal before a placeholder's address is freed (its picture is unmounted with that commit). */
const REVOKE_AFTER_MS = 1000;

/** Takes placeholders away (one render of the layer) and frees their addresses afterwards. Unknown keys are no error. */
export function removePlaceholders(keys: readonly string[]): void {
  if (keys.length === 0) return;
  const gone = new Set(keys);
  const { list } = useImagePlaceholders.getState();
  const removed = list.filter((p) => gone.has(p.key));
  if (removed.length === 0) return;
  for (const [cardId, waiting] of awaiting) {
    const rest = waiting.filter((k) => !gone.has(k));
    if (rest.length === 0) awaiting.delete(cardId);
    else if (rest.length !== waiting.length) awaiting.set(cardId, rest);
  }
  useImagePlaceholders.setState({ list: list.filter((p) => !gone.has(p.key)) });
  setTimeout(() => removed.forEach((p) => revoke(p.url)), REVOKE_AFTER_MS);
}

/** The placeholders that wait for the face of their image card (named before the cards are placed). */
export function awaitCardFaces(pairs: readonly { cardId: Id; key: string }[]): void {
  for (const { cardId, key } of pairs) awaiting.set(cardId, [...(awaiting.get(cardId) ?? []), key]);
}

/** An image card's face was mounted (ImageFace, layout effect): the placeholders waiting for it go in this commit. */
export function cardFaceMounted(cardId: Id): void {
  const keys = awaiting.get(cardId);
  if (!keys) return;
  awaiting.delete(cardId);
  removePlaceholders(keys);
}

/** The placeholders still standing after `ms` go then (their card was not mounted: outside the culled part, or the view left). */
export function settlePlaceholders(keys: readonly string[], ms: number): void {
  if (keys.length === 0) return;
  setTimeout(() => removePlaceholders(keys), ms);
}

/** For tests: no placeholder, nothing waiting. */
export function resetPlaceholders(): void {
  awaiting.clear();
  const { list } = useImagePlaceholders.getState();
  useImagePlaceholders.setState({ list: [] });
  list.forEach((p) => revoke(p.url));
}
