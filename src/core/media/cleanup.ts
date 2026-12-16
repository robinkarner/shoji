// Cleaning up media on the device (r13-s6 requirement 8, ADR 0016 point 7): a medium is in use while a document's text links
// it (asset_refs – a conflict copy lies in the text, so it counts), an image card shows it, or an undo or redo entry still
// names it (undo brings the link back). Bytes of a medium in use by none of these are kept at least ASSET_ORPHAN_DAYS from the
// first time this device saw it unused, then removed – on this device only: the record stays (it is a few hundred bytes and
// synced; another device may still use it), the files in the sync target stay (removing them follows later, confirmed by all
// devices), so a later use fetches the bytes again. Pure TypeScript, deterministic: the clock comes in.

import { ASSET_ORPHAN_DAYS } from '../domain/limits';
import type { Id, Millis } from '../domain/types';

export const ASSET_ORPHAN_MS = ASSET_ORPHAN_DAYS * 86_400_000;

const ID_IN_TEXT = /sha256-[0-9a-f]{64}/g;

/** Every medium id a text names (an undo entry's JSON, a document text) – each once. */
export function assetIdsMentioned(text: string): Set<Id> {
  return new Set(text.includes('sha256-') ? (text.match(ID_IN_TEXT) ?? []) : []);
}

export interface CleanupInput {
  /** Ids whose bytes lie on this device (either variant). */
  stored: Iterable<Id>;
  /** Ids in use (document links, image cards, undo and redo entries). */
  used: ReadonlySet<Id>;
  /** Since when each id was seen unused (device-local, from the last run). */
  orphanSince: Readonly<Record<Id, Millis>>;
  now: Millis;
}

export interface CleanupPlan {
  /** Ids whose bytes go now. */
  remove: Id[];
  /** The marks to keep: ids unused but not long enough (an id in use or gone loses its mark). */
  orphanSince: Record<Id, Millis>;
}

/** What one cleanup run removes and remembers (r13-s6 requirement 8). */
export function planAssetCleanup(input: CleanupInput): CleanupPlan {
  const remove: Id[] = [];
  const orphanSince: Record<Id, Millis> = {};
  for (const id of new Set(input.stored)) {
    if (input.used.has(id)) continue;
    const since = input.orphanSince[id];
    const seen = typeof since === 'number' && Number.isFinite(since) && since <= input.now ? since : input.now;
    if (input.now - seen >= ASSET_ORPHAN_MS) remove.push(id);
    else orphanSince[id] = seen;
  }
  return { remove: remove.sort(), orphanSince };
}

/** The marks as stored in a flag (JSON); anything unreadable is no mark. */
export function parseOrphanMarks(raw: string | undefined): Record<Id, Millis> {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw) as unknown;
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    const out: Record<Id, Millis> = {};
    for (const [k, t] of Object.entries(v)) if (typeof t === 'number' && Number.isFinite(t)) out[k] = t;
    return out;
  } catch {
    return {};
  }
}

/** „3 Bilder · 4,2 MB“ – the media of this device for Einstellungen › Daten. */
export function mediaUsageText(count: number, bytes: number): string {
  if (count === 0) return 'Keine Bilder auf diesem Gerät';
  const n = count === 1 ? '1 Bild' : `${count} Bilder`;
  const mb = bytes / 1_000_000;
  const size = mb >= 10 ? `${Math.round(mb)} MB` : mb >= 0.1 ? `${mb.toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(bytes / 1000))} kB`;
  return `${n} · ${size}`;
}
