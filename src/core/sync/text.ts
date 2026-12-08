// Document text across devices without loss (r13-s1b requirement 1, DMG-06): an op that sets a document's text names in `base`
// the text version it was written from (the HLCs of that version's heads, usually one) and in `author` the device name. Two text
// versions of which neither has seen the other are concurrent: every device then shows the same text – the youngest version,
// below it the others as conflict copies in the editor's format (appendConflictCopy, device name and time), youngest first.
//
// State per document (a join-semilattice, so the result does not depend on order, duplicates, partial logs, snapshots or
// compaction):
// - `versions`: text versions with a base that no other version has seen (the heads), sorted by stamp;
// - `seen`: per device the highest HLC named in any base – a version is seen when `seen[its device] >= its HLC`. A device always
//   writes from a text that contains its own earlier versions, so "seen up to h" covers every earlier version of that device;
// - `barrier`: the newest version WITHOUT a base (an older device): it behaves as before (last writer wins) – it covers every
//   older version, and any younger version covers it.
// Also seen: an older version of a device that has a younger version with a base among the heads. Everything seen is pruned,
// so the state stays small (heads plus one HLC per device). The text register of the document (last writer wins) stays as
// before; with fewer than two heads the document shows it unchanged.

import { utf8Size } from '../domain/markdownBlocks';
import { appendConflictCopy } from '../domain/markdownTasks';
import { canonicalJson } from './canonical';
import { compareHlc, hlcWall, isDeviceId, unpackHlc } from './hlc';

/** At most this many heads in one `base` (a text with more conflict copies than this is not plausible). */
export const TEXT_BASE_MAX = 32;
/** Longest device name an op carries as `author`. */
export const TEXT_AUTHOR_MAX = 64;

export interface TextStamp {
  hlc: string;
  seq: number;
}

/** A text version written with a base. */
export interface TextVersion extends TextStamp {
  value: string;
  /** HLCs of the heads of the version it was written from – sorted, unique. */
  base: string[];
  /** Device name when written ('' = unknown). */
  author: string;
}

export interface TextState {
  versions: TextVersion[];
  seen: Record<string, string>;
  barrier?: TextStamp;
}

export function compareTextStamp(a: TextStamp, b: TextStamp): number {
  return compareHlc(a.hlc, b.hlc) || a.seq - b.seq;
}

export function emptyTextState(): TextState {
  return { versions: [], seen: {} };
}

export function cloneTextState(t: TextState): TextState {
  return {
    versions: t.versions.map((v) => ({ ...v, base: [...v.base] })),
    seen: { ...t.seen },
    ...(t.barrier ? { barrier: { ...t.barrier } } : {}),
  };
}

const nodeOf = (hlc: string) => unpackHlc(hlc)?.node;

/** A list of HLCs as a set: sorted, without duplicates. */
export function normalizeTextBase(base: readonly string[]): string[] {
  return [...new Set(base)].sort((a, b) => compareHlc(a, b));
}

function see(state: TextState, hlc: string): void {
  const node = nodeOf(hlc);
  if (node === undefined) return;
  const known = state.seen[node];
  if (known === undefined || compareHlc(hlc, known) > 0) state.seen[node] = hlc;
}

/** Same stamp = the same op; should the content differ (damaged data), a fixed rule picks one so every order agrees. */
function pick(a: TextVersion, b: TextVersion): TextVersion {
  return canonicalJson([a.value, a.base, a.author]) >= canonicalJson([b.value, b.base, b.author]) ? a : b;
}

/** Drops every version that is seen (see the head of this file) and sorts the rest. Changes `state`. */
function prune(state: TextState): void {
  const byStamp = new Map<string, TextVersion>();
  for (const v of state.versions) {
    const key = `${v.hlc}#${v.seq}`;
    const other = byStamp.get(key);
    byStamp.set(key, other ? pick(v, other) : v);
  }
  const all = [...byStamp.values()];
  state.versions = all
    .filter((v) => {
      const node = nodeOf(v.hlc);
      if (node === undefined) return false;
      const seenUpTo = state.seen[node];
      if (seenUpTo !== undefined && compareHlc(seenUpTo, v.hlc) >= 0) return false;
      if (state.barrier && compareTextStamp(v, state.barrier) <= 0) return false;
      return !all.some((w) => w !== v && nodeOf(w.hlc) === node && compareTextStamp(w, v) > 0);
    })
    .sort(compareTextStamp);
}

/** A text op with a base. Changes `state`. */
export function addTextVersion(state: TextState, version: TextVersion): void {
  for (const b of version.base) see(state, b);
  state.versions.push({ ...version, base: normalizeTextBase(version.base) });
  prune(state);
}

/** A text op without a base (older device). Changes `state`. */
export function addTextBarrier(state: TextState, stamp: TextStamp): void {
  if (!state.barrier || compareTextStamp(stamp, state.barrier) > 0) state.barrier = { hlc: stamp.hlc, seq: stamp.seq };
  prune(state);
}

/** `other` into `target` (snapshot into the merged state). Changes `target`. */
export function joinTextState(target: TextState, other: TextState): void {
  for (const hlc of Object.values(other.seen)) see(target, hlc);
  if (other.barrier && (!target.barrier || compareTextStamp(other.barrier, target.barrier) > 0)) target.barrier = { ...other.barrier };
  target.versions.push(...other.versions.map((v) => ({ ...v, base: [...v.base] })));
  prune(target);
}

/**
 * Identity of the text a document shows: the HLCs of its heads, or – with fewer than two heads and none – the stamp of the
 * text register. An op written from this text names it as `base`.
 */
export function textIdentity(state: TextState | undefined, registerHlc: string | undefined): string[] | undefined {
  if (state && state.versions.length) return normalizeTextBase(state.versions.map((v) => v.hlc));
  return registerHlc === undefined ? undefined : [registerHlc];
}

/**
 * Origin of a conflict copy: device name (or the short device id) and the time of the version in UTC – the text must be the same
 * on every device, whatever its time zone.
 */
export function conflictCopyLabel(v: Pick<TextVersion, 'hlc' | 'author'>): string {
  const node = nodeOf(v.hlc) ?? '';
  const who = v.author || `Gerät ${node.slice(0, 8)}`;
  const iso = new Date(hlcWall(v.hlc) ?? 0).toISOString(); // YYYY-MM-DDTHH:MM:…Z
  return `${who}, ${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}

/**
 * The text of a document with concurrent versions: the youngest, below it every other head with a different text as a conflict
 * copy, youngest first. `undefined` with fewer than two heads – the document keeps its register text (as before).
 */
export function composeText(state: TextState | undefined): string | undefined {
  return composeTextWithin(state)?.text;
}

/**
 * composeText within `maxBytes` (r13-sr2 P-SR2-3, R13-S-REST c): a copy that would bring the text over the limit is never cut
 * and never appended – it stays out (`left`, youngest first) and becomes a document of its own (copyDocuments.ts). Every device
 * composes alike. Without a limit as composeText.
 */
export function composeTextWithin(state: TextState | undefined, maxBytes = Number.POSITIVE_INFINITY): { text: string; left: TextVersion[] } | undefined {
  if (!state || state.versions.length < 2) return undefined;
  const ordered = [...state.versions].sort(compareTextStamp).reverse();
  const shown = new Set<string>([ordered[0].value]);
  let text = ordered[0].value;
  const left: TextVersion[] = [];
  for (const v of ordered.slice(1)) {
    if (shown.has(v.value)) continue;
    shown.add(v.value);
    const next = appendConflictCopy(text, v.value, conflictCopyLabel(v));
    if (utf8Size(next) > maxBytes) left.push(v);
    else text = next;
  }
  return { text, left };
}

/**
 * r13-sr2: the text a put stamped `hlc` writes to keep a document's text as it is, with its base – the versions older than `hlc`
 * composed (one version: its text), else the text register when it is older. Younger versions stay heads beside it; nothing is
 * shown twice. `undefined`: no text to keep.
 */
export function textAsOf(state: TextState | undefined, register: { value: unknown; hlc: string } | undefined, hlc: string): { value: string; base: string[] } | undefined {
  const older = (state?.versions ?? []).filter((v) => compareHlc(v.hlc, hlc) < 0);
  if (older.length >= 2) return { value: composeText({ versions: older, seen: {} })!, base: normalizeTextBase(older.map((v) => v.hlc)) };
  if (older.length === 1) return { value: older[0].value, base: [older[0].hlc] };
  if (register && typeof register.value === 'string') return { value: register.value, base: compareHlc(register.hlc, hlc) < 0 ? [register.hlc] : [] };
  return undefined;
}

// --- Checks (ops and snapshots) --------------------------------------------------------------------------------------

/** `base` of an op with HLC `opHlc`: a list of HLCs, each older than the op, at most TEXT_BASE_MAX, no duplicates. */
export function isTextBase(v: unknown, opHlc: string): v is string[] {
  if (!Array.isArray(v) || v.length > TEXT_BASE_MAX) return false;
  if (new Set(v).size !== v.length) return false;
  return v.every((h) => typeof h === 'string' && unpackHlc(h) !== undefined && compareHlc(h, opHlc) < 0);
}

/** `author`: a device name, 1 to TEXT_AUTHOR_MAX characters, no control characters. */
export function isTextAuthor(v: unknown): v is string {
  if (typeof v !== 'string' || v.length < 1 || v.length > TEXT_AUTHOR_MAX) return false;
  for (let i = 0; i < v.length; i++) {
    const c = v.charCodeAt(i);
    if (c < 0x20 || c === 0x7f) return false;
  }
  return true;
}

/** A device name as `author` (cut and cleaned); undefined when nothing remains. */
export function textAuthorOf(name: string): string | undefined {
  let out = '';
  for (const ch of name.trim()) {
    const c = ch.charCodeAt(0);
    if (c >= 0x20 && c !== 0x7f) out += ch;
  }
  out = out.slice(0, TEXT_AUTHOR_MAX).trim();
  return out ? out : undefined;
}

// --- Snapshot form ---------------------------------------------------------------------------------------------------

/** [value (null = the register text), hlc, seq, base, author] */
type VersionTuple = [string | null, string, number, string[], string];
export type TextTuple = [VersionTuple[], [string, string][], [string, number] | null];

/** State → snapshot tuple; a head with the register's text stores null instead of the text (it is there already). */
export function encodeTextState(t: TextState, registerValue: unknown): TextTuple {
  const versions = t.versions.map((v): VersionTuple => [v.value === registerValue ? null : v.value, v.hlc, v.seq, [...v.base], v.author]);
  const seen = Object.entries(t.seen).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return [versions, seen, t.barrier ? [t.barrier.hlc, t.barrier.seq] : null];
}

/** A log sequence number: a safe integer from 1 (the text state's stamps and the snapshot's). */
export function isSeq(v: unknown): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 1;
}

/** Snapshot tuple → state, or a German message; checks everything (a snapshot is rejected whole, never in part). */
export function decodeTextState(raw: unknown, registerValue: unknown): TextState | string {
  if (!Array.isArray(raw) || raw.length !== 3) return 'Textstand ungültig';
  const [versions, seen, barrier] = raw as unknown[];
  if (!Array.isArray(versions) || !Array.isArray(seen)) return 'Textstand ungültig';
  const out = emptyTextState();
  for (const s of seen) {
    if (!Array.isArray(s) || s.length !== 2 || !isDeviceId(s[0]) || nodeOf(s[1] as string) !== s[0]) return 'Textstand: gesehene Fassung ungültig';
    if (out.seen[s[0]] !== undefined) return 'Textstand: Gerät doppelt';
    out.seen[s[0]] = s[1] as string;
  }
  if (barrier !== null) {
    if (!Array.isArray(barrier) || barrier.length !== 2 || unpackHlc(barrier[0]) === undefined || !isSeq(barrier[1])) return 'Textstand: Grenze ungültig';
    out.barrier = { hlc: barrier[0] as string, seq: barrier[1] };
  }
  for (const v of versions) {
    if (!Array.isArray(v) || v.length !== 5) return 'Textstand: Fassung ungültig';
    const [value, hlc, seq, base, author] = v as unknown[];
    if (unpackHlc(hlc) === undefined || !isSeq(seq) || !isTextBase(base, hlc as string)) return 'Textstand: Fassung ungültig';
    if (author !== '' && !isTextAuthor(author)) return 'Textstand: Gerätename ungültig';
    const text = value === null ? registerValue : value;
    if (typeof text !== 'string') return 'Textstand: Text fehlt';
    out.versions.push({ value: text, hlc: hlc as string, seq, base: normalizeTextBase(base), author: author as string });
  }
  // a stored state is already pruned; pruning again keeps a damaged one deterministic
  prune(out);
  return out;
}
