// Concurrent notes and titles (r13-sr2 P-SR2-5, „Robins Woche“, SA0 A3): two or three devices change the same note offline – an
// item's (also a week item's) or a series' note. A register keeps one text (last writer wins); every other text stays as a
// conflict copy in the note (appendConflictCopy, labelled from its own stamp, UTC, „Gerät <id8>“), on every device alike, and the
// note does not grow over further rounds. Titles: the younger one stays (never longer, one line); an older one comes as a line
// „Konfliktkopie Titel – <Gerät, Zeit>: <alter Titel>“ into the note of the same item or series (a week item's title belongs to
// its series: there the rule applies). Only write rules – every format stays at sync schema 6 (V-1).
//
// Who writes: only the device whose own version wins the register. A third device cannot tell whether two foreign versions were
// concurrent (schema-6 lines of items carry no causal data), and every device that composes writes a new version – so it decides
// alone. It reads the versions of other devices that are unknown at its last run (V-3, knowledge.ts), older than its own and of
// another text: patch lines, and the registers of every snapshot before the merge; a put that repeats a text (a record put back,
// a week item kept) is no version. A version is split into head and copy blocks; only what stands neither as head nor as a block
// with the same text in the note is appended. Nothing changes – nothing is written. The written note is stamped fresh (above all
// seen), so it wins; it is again concurrent with nothing the device has not just read.
// - A device that loses writes nothing; a put that wins a register is rule 4's case (knowledge.ts: the losing device writes its
//   change again, then it wins and decides here).
// - Has the winning device no device file any more or none newer than WINNER_IDLE_MS (a new installation has a new id; it may
//   never come back), the device with the smallest id among the active ones decides by the same rule for it – against what the
//   winner had read: its knowledge published in its device file (DeviceFile.known, written after each run that appended), not the
//   own knowledge. Without device files (a run straight on the engine) the winner's last line or snapshot and its own snapshot's
//   clock count. Limit: a winner that published no knowledge (an older app) – a text it had replaced may come as a copy once too
//   often (never lost).
// - A version is read in its line: a snapshot holds only the winning register, so a text that lost in another device's snapshot
//   counts as unknown until its line was read (knowledge.ts `lines`).
// - Writes the device a note for a title line without winning the note, it takes the note's versions unknown to it as well, and
//   its own version that lost (the previous winner no longer decides). Limit: a text that winner had replaced on purpose may come
//   as a copy once too often.
// - r13-st1 (long run, AZ-6): a removed record keeps its copies too. Removed by another device, the copy goes into its note register
//   (a patch never revives an ordinary item); did that device not know the note, its rule 2 (knowledge.ts) brings the record back
//   with the copy. Removed by this device (now or earlier) without knowing the version, it comes back as rule 2 does it: a put
//   just above the own tombstone, then the note with the copy.
// - r13-st1 (R13-ST1-B1, long run of 2000 seeds): an own version that loses its register in a run to a version of another device
//   unknown at the last run, whose device had not read the own one (its device file's `known`, else its own snapshot), is owed.
//   The winner writes it when it reads it – but only while it still wins; a change written here on top of the winner first took
//   that over, and nobody wrote it. The device keeps it in its knowledge (`owed`, knowledge.ts) and writes it whenever it decides
//   for the field (own, substitute, or a note taken for a title line); it goes once the field holds it. Limit: a device file that
//   arrives after the winner's line makes a version replaced on purpose come back as a copy once (never lost).
// NOTE_MAX_CHARS is not enforced here – nothing is cut. Pure TypeScript, deterministic.

import { appendConflictCopy } from '../domain/markdownTasks';
import { compareHlc, hlcWall, unpackHlc } from './hlc';
import { justAbove, type OwedText, REMOVAL_MEMORY_MS, revivalPut } from './knowledge';
import { outlivesRemoval } from './materialize';
import type { EntityRecord, Register, SyncState } from './merge';
import type { SyncData } from './schema';
import { lastActiveOf, type ParsedSnapshot } from './snapshot';
import { conflictCopyLabel } from './text';
import type { LogLine, SyncOp } from './types';

/** After this long without a line or snapshot of the winning device another device decides for it (P-SR2-5). */
export const WINNER_IDLE_MS = 24 * 60 * 60 * 1000;

/** The start of an older title in the note: „Konfliktkopie Titel – <label>: <title>“. */
export const TITLE_COPY_PREFIX = 'Konfliktkopie Titel – ';

type TextEntity = 'item' | 'recurrence';
type TextField = 'note' | 'title';
const TEXT_ENTITIES: readonly TextEntity[] = ['item', 'recurrence'];
const LIST_OF: Record<TextEntity, 'items' | 'recurrences'> = { item: 'items', recurrence: 'recurrences' };

interface Stamp {
  hlc: string;
  seq: number;
}

interface Observation extends Stamp {
  value: unknown;
  /** Written by a put (a line, or a snapshot register stamped like its record's presence). */
  put: boolean;
  /** Read in a log (else a snapshot register). */
  line: boolean;
}

/** A conflict copy this run wrote into a note (Anforderung 6: listed under „Nicht übernommen“). */
export interface TextConflict {
  entity: TextEntity;
  id: string;
  field: TextField;
  /** Label of the copied version (device and time, UTC). */
  label: string;
}

export interface ConcurrentTextsInput {
  deviceId: string;
  /** The state after the run's own lines. */
  state: SyncState;
  /** Every line read and applied in this run, the run's own included. */
  lines: readonly LogLine[];
  /** The snapshots read in this run. */
  snapshots: readonly ParsedSnapshot[];
  /** The caller's last synced state – a text it had is no version (it replaced it, or still shows it). */
  base?: SyncData;
  /** Knowledge at the last run (V-3); without it the rule stays off, as before. */
  isUnknown?: (hlc: string, seq: number) => boolean;
  /**
   * The same for a line read in a log (knowledge.ts `lines`): a snapshot holds the winning register alone, so a text that lost
   * in another device's snapshot is first seen in its line – it is a version until read as a line. Missing = `isUnknown`.
   */
  isUnknownLine?: (hlc: string, seq: number) => boolean;
  /** The stamp of the notes this run writes: above everything seen. */
  stamp: string;
  now: number;
  /**
   * The device files read before the run (syncStore: the schema gate). With them a winner is idle without a file or with none
   * newer than WINNER_IDLE_MS, and what it had read is its published `known`; without them (a run straight on the engine) its
   * last line or snapshot and its own snapshot's clock count.
   */
  peers?: readonly PeerFile[];
  /** r13-st1 (R13-ST1-B1): the own versions owed after the last run (knowledge `owed`). */
  owed?: readonly OwedText[];
  /** The highest own line number before this run's lines (they are numbered above it). Missing = every own line is an old one. */
  ownSeqBefore?: number;
}

/** What a device file tells (workspace.ts DeviceFile). */
export interface PeerFile {
  deviceId: string;
  lastSyncAt: string;
  known?: Record<string, number>;
  /** r13-sic2 (P-SIC2-2, V-6): the device's highest written line at its last run – the target the others read up to. */
  seq?: number;
}

const nodeOf = (hlc: string) => unpackHlc(hlc)?.node;
const compareStamp = (a: Stamp, b: Stamp) => compareHlc(a.hlc, b.hlc) || a.seq - b.seq;
const sameStamp = (a: Stamp, b: Stamp) => a.hlc === b.hlc && a.seq === b.seq;
const trimEnd = (s: string) => s.replace(/\s+$/, '');
const textOf = (v: unknown) => (typeof v === 'string' ? v : '');
/** A week item's title belongs to its series (no title rule on the item). */
const isWeekItem = (entity: TextEntity, rec: EntityRecord) => entity === 'item' && rec.fields.recurrenceId?.value !== undefined && rec.fields.recurrenceId.value !== null;

/** A register written by a put: only put and del set the presence, a del writes no field (knowledge.ts, rule 4). */
function fromPut(rec: EntityRecord, reg: Stamp): boolean {
  const p = rec.presence;
  return !!p && p.alive && sameStamp(p, reg);
}

const BLOCK_RE = /(?:^|\r?\n\r?\n)---\r?\n\r?\n\*\*Konfliktkopie\*\* – ([^\r\n]*)\r?\n(?:\r?\n|$)/g;

/** A note as head and conflict copy blocks (the format of appendConflictCopy). Texts without trailing whitespace. */
export function splitCopies(text: string): { head: string; blocks: { label: string; body: string }[] } {
  const matches = [...text.matchAll(BLOCK_RE)];
  if (!matches.length) return { head: trimEnd(text), blocks: [] };
  const blocks = matches.map((m, i) => {
    const start = m.index + m[0].length;
    const end = i + 1 < matches.length ? matches[i + 1].index : text.length;
    return { label: m[1], body: trimEnd(text.slice(start, end)) };
  });
  return { head: trimEnd(text.slice(0, matches[0].index)), blocks };
}

/** The line an older title leaves in the note. Titles are one line; a line break would split it. */
export function titleCopyLine(label: string, title: string): string {
  return `${TITLE_COPY_PREFIX}${label}: ${title.replace(/\s*\r?\n\s*/g, ' ')}`;
}

/** Inserts lines at the end of the head (before the first copy block), each only once. */
function withTitleLines(note: string, lines: readonly string[]): string {
  const missing = lines.filter((l) => !note.split(/\r?\n/).includes(l));
  if (!missing.length) return note;
  const m = [...note.matchAll(BLOCK_RE)][0];
  const head = trimEnd(m ? note.slice(0, m.index) : note);
  const rest = m ? note.slice(m.index) : '';
  const eol = note.includes('\r\n') ? '\r\n' : '\n';
  return `${head ? `${head}${eol}` : ''}${missing.join(eol)}${rest}`;
}

const isTitleLine = (line: string) => line.startsWith(TITLE_COPY_PREFIX);

/** A part of a note without its title lines (they stand once in the head, whoever carried them), and those lines. */
function withoutTitleLines(text: string): { rest: string; titleLines: string[] } {
  const lines = text.split(/\r?\n/);
  return { rest: trimEnd(lines.filter((l) => !isTitleLine(l)).join('\n')), titleLines: lines.filter(isTitleLine) };
}

/**
 * The note with the versions appended: each part (head, blocks) of each version that is not yet in the note, youngest version
 * first; the title lines of the versions and `titleLines` once in the head. Parts are compared without their title lines. An empty
 * note takes the first text as its head.
 */
export function mergeNote(note: string, versions: readonly { value: string; label: string }[], titleLines: readonly string[] = []): string {
  const own = splitCopies(note);
  const texts = new Set<string>([own.head, ...own.blocks.map((b) => b.body)].map((t) => withoutTitleLines(t).rest).filter((t) => t.trim()));
  const lines = [...titleLines];
  const added: { text: string; label: string }[] = [];
  for (const v of versions) {
    const parts = splitCopies(v.value);
    for (const p of [{ text: parts.head, label: v.label }, ...parts.blocks.map((b) => ({ text: b.body, label: b.label }))]) {
      const { rest, titleLines: carried } = withoutTitleLines(p.text);
      lines.push(...carried);
      if (!rest.trim() || texts.has(rest)) continue;
      texts.add(rest);
      added.push({ text: rest, label: p.label });
    }
  }
  let out = withTitleLines(note, [...new Set(lines)]);
  for (const a of added) out = trimEnd(out) ? appendConflictCopy(out, a.text, a.label) : a.text;
  return out;
}

/** A place that holds conflict copies (Anforderung 6, „Nicht übernommen“ with its place). */
export interface ConflictPlace {
  entity: 'item' | 'recurrence' | 'document';
  id: string;
  /** note = copy blocks in a note, title = older titles in a note, text = copy blocks in a document, copy = a copy document. */
  kind: 'note' | 'title' | 'text' | 'copy';
  count: number;
}

/**
 * Every conflict copy the data hold, by place – the same on every device, until a person removes it (requirement 6: every
 * conflict copy stands with its place under „Nicht übernommen“, the sync state counts it). `isCopyDocument` tells a copy document
 * (copyDocuments.ts) by its id.
 */
export function conflictPlaces(data: SyncData, isCopyDocument: (id: string) => boolean): ConflictPlace[] {
  const out: ConflictPlace[] = [];
  for (const entity of TEXT_ENTITIES) {
    for (const row of (data[LIST_OF[entity]] ?? []) as readonly { id: string; note?: string }[]) {
      if (!row.note) continue;
      const blocks = splitCopies(row.note).blocks.length;
      if (blocks) out.push({ entity, id: row.id, kind: 'note', count: blocks });
      const titles = row.note.split(/\r?\n/).filter(isTitleLine).length;
      if (titles) out.push({ entity, id: row.id, kind: 'title', count: titles });
    }
  }
  for (const doc of data.documents) {
    if (isCopyDocument(doc.id)) out.push({ entity: 'document', id: doc.id, kind: 'copy', count: 1 });
    const blocks = splitCopies(doc.markdown).blocks.length;
    if (blocks) out.push({ entity: 'document', id: doc.id, kind: 'text', count: blocks });
  }
  return out;
}

export interface ConcurrentTextsResult {
  ops: SyncOp[];
  conflicts: TextConflict[];
  revived: { entity: 'item'; id: string }[];
  /** r13-st1 (R13-ST1-B1): the own versions still owed after this run (for the knowledge). */
  owed: OwedText[];
}

/** The rule above: the patches of notes this run writes, and the copies they carry. */
export function concurrentTextRules(input: ConcurrentTextsInput): ConcurrentTextsResult {
  const { deviceId: me, state, snapshots, isUnknown, stamp, now } = input;
  if (!isUnknown) return { ops: [], conflicts: [], revived: [], owed: [] };
  const unknownLine = input.isUnknownLine ?? isUnknown;
  // every observation of a note or title of another version than the winning register
  const obs = new Map<string, Observation[]>();
  const keyOf = (entity: TextEntity, id: string, field: TextField) => `${entity}\u0000${id}\u0000${field}`;
  const observe = (entity: TextEntity, id: string, field: TextField, o: Observation) => {
    const cur = state.tables[entity].get(id)?.fields[field];
    if (cur && sameStamp(cur, o)) return;
    const k = keyOf(entity, id, field);
    const list = obs.get(k);
    if (list) list.push(o);
    else obs.set(k, [o]);
  };
  for (const l of input.lines) {
    if ((l.entity !== 'item' && l.entity !== 'recurrence') || (l.kind !== 'put' && l.kind !== 'patch')) continue;
    for (const field of ['note', 'title'] as const) {
      if (l.kind === 'patch' && !(l.fields && field in l.fields)) continue;
      observe(l.entity, l.id, field, { hlc: l.hlc, seq: l.seq, value: l.fields?.[field] ?? null, put: l.kind === 'put', line: true });
    }
  }
  for (const s of snapshots) {
    for (const entity of TEXT_ENTITIES) {
      for (const [id, rec] of s.state.tables[entity]) {
        for (const field of ['note', 'title'] as const) {
          const reg = rec.fields[field];
          if (reg) observe(entity, id, field, { hlc: reg.hlc, seq: reg.seq, value: reg.value, put: fromPut(rec, reg), line: false });
        }
      }
    }
  }
  if (!obs.size && !input.owed?.length) return { ops: [], conflicts: [], revived: [], owed: [] };

  const lastActive = lastActiveOf(state, snapshots);
  const peers = input.peers ? new Map(input.peers.map((p) => [p.deviceId, p] as const)) : undefined;
  const lastSeen = (d: string) => (peers ? Date.parse(peers.get(d)?.lastSyncAt ?? '') : lastActive.get(d)) ?? Number.NaN;
  const active = (d: string) => d === me || lastSeen(d) >= now - WINNER_IDLE_MS;
  const substitute = [...new Set([me, ...(peers ? peers.keys() : lastActive.keys())])].filter(active).sort()[0];
  const baseRows = new Map<string, Record<string, unknown>>();
  for (const entity of TEXT_ENTITIES) {
    for (const row of (input.base?.[LIST_OF[entity]] ?? []) as readonly unknown[] as readonly Record<string, unknown>[]) baseRows.set(`${entity}\u0000${String(row.id)}`, row);
  }

  // r13-st1 (R13-ST1-B1): own versions owed – those of the last run and those that lose in this one (see the head)
  const labelOf = (o: Stamp) => conflictCopyLabel({ hlc: o.hlc, author: '' });
  /** The note each record holds after this run's patches (they are applied by the caller). */
  const written = new Map<string, string>();
  const noteNow = (entity: TextEntity, id: string) => written.get(`${entity}\u0000${id}`) ?? textOf(state.tables[entity].get(id)?.fields.note?.value);
  /** Does the field hold the owed version: the note every part of it, the title it or its line in the note? */
  const holds = (o: OwedText): boolean => {
    const note = noteNow(o.entity, o.id);
    if (o.field === 'title') {
      const title = textOf(state.tables[o.entity].get(o.id)?.fields.title?.value);
      return trimEnd(title) === trimEnd(o.value) || note.split(/\r?\n/).includes(titleCopyLine(labelOf(o), o.value));
    }
    return !!trimEnd(note) && mergeNote(note, [{ value: o.value, label: labelOf(o) }]) === note;
  };
  /** Had `winner` read this device's line `seq` (its published knowledge, else its own snapshot's clock)? */
  const winnerKnew = (winner: string, seq: number) =>
    Math.max(peers?.get(winner)?.known?.[me] ?? 0, snapshots.find((s) => s.deviceId === winner)?.state.clock.get(me)?.seq ?? 0) >= seq;
  const owed: OwedText[] = [...(input.owed ?? [])];
  const youngestOwn = new Map<string, { entity: TextEntity; id: string; field: TextField; line: LogLine }>();
  for (const l of input.lines) {
    if (l.deviceId !== me || l.kind !== 'patch' || (l.entity !== 'item' && l.entity !== 'recurrence') || !l.fields) continue;
    for (const field of ['note', 'title'] as const) {
      if (!(field in l.fields)) continue;
      const k = keyOf(l.entity, l.id, field);
      const prev = youngestOwn.get(k);
      if (!prev || compareStamp(l, prev.line) > 0) youngestOwn.set(k, { entity: l.entity, id: l.id, field, line: l });
    }
  }
  for (const { entity, id, field, line } of youngestOwn.values()) {
    const rec = state.tables[entity].get(id);
    const cur = rec?.fields[field];
    const winner = cur ? nodeOf(cur.hlc) : undefined;
    if (!rec || !cur || winner === undefined || winner === me || compareStamp(line, cur) >= 0) continue;
    // lost in this run to a change unknown at the last run – not to a put (rule 4 of knowledge.ts writes the own change again)
    if (!isUnknown(cur.hlc, cur.seq) || fromPut(rec, cur) || (field === 'title' && isWeekItem(entity, rec))) continue;
    const value = textOf(line.fields![field]);
    if (!value.trim()) continue;
    // shown at the last run or written since; else a known version had replaced it before (judged in that run)
    const fresh = input.ownSeqBefore !== undefined && line.seq > input.ownSeqBefore;
    if (!fresh && trimEnd(value) !== trimEnd(textOf(baseRows.get(`${entity}\u0000${id}`)?.[field]))) continue;
    if (winnerKnew(winner, line.seq)) continue;
    const entry: OwedText = { entity, id, field, value, hlc: line.hlc, seq: line.seq, at: now };
    if (!owed.some((o) => o.entity === entity && o.id === id && o.field === field && o.hlc === line.hlc && o.seq === line.seq) && !holds(entry)) owed.push(entry);
  }
  /** The owed versions of a field not held yet, as versions. */
  const owedOf = (entity: TextEntity, id: string, field: TextField): Observation[] =>
    owed.filter((o) => o.entity === entity && o.id === id && o.field === field && !holds(o)).map((o) => ({ hlc: o.hlc, seq: o.seq, value: o.value, put: false, line: true }));
  /** The versions with the owed ones older than the winning register and of another text, youngest first. */
  const withOwed = (versions: Observation[], extra: readonly Observation[], over: Register) => {
    const texts = new Set([trimEnd(textOf(over.value)), ...versions.map((v) => trimEnd(textOf(v.value)))]);
    const add = extra.filter((o) => compareStamp(o, over) < 0 && !texts.has(trimEnd(textOf(o.value))));
    return add.length ? [...versions, ...add].sort((a, b) => compareStamp(b, a)) : versions;
  };

  /** Who decides for a winning register: this device for its own, or as the substitute for an idle winner. */
  const decider = (rec: EntityRecord, reg: Register | undefined): { winner: string; mode: 'own' | 'substitute' } | undefined => {
    if (!reg || fromPut(rec, reg)) return undefined;
    const winner = nodeOf(reg.hlc);
    if (winner === undefined) return undefined;
    if (winner === me) return { winner, mode: 'own' };
    return !active(winner) && substitute === me ? { winner, mode: 'substitute' } : undefined;
  };

  /** The versions of a field: per other device its youngest one by the rule above, youngest first. */
  const versionsOf = (entity: TextEntity, id: string, field: TextField, rec: EntityRecord, over: Stamp, winner: string, mode: 'own' | 'substitute' | 'take') => {
    const list = obs.get(keyOf(entity, id, field)) ?? [];
    const cur = rec.fields[field];
    const shown = trimEnd(textOf(cur?.value));
    const baseValue = baseRows.get(`${entity}\u0000${id}`)?.[field];
    const winnerSnapshot = mode === 'substitute' ? snapshots.find((s) => s.deviceId === winner) : undefined;
    const winnerKnown = mode === 'substitute' ? peers?.get(winner)?.known : undefined;
    /** What the idle winner had read: its published knowledge, else its own snapshot's clock (a maximum – an approximation). */
    const winnerRead = (node: string, seq: number) => (winnerKnown ? (winnerKnown[node] ?? 0) >= seq : !!winnerSnapshot && (winnerSnapshot.state.clock.get(node)?.seq ?? 0) >= seq);
    const youngest = new Map<string, Observation>();
    for (const o of list) {
      const node = nodeOf(o.hlc);
      if (node === undefined || node === winner || compareStamp(o, over) >= 0) continue;
      const text = trimEnd(textOf(o.value));
      if (!text.trim() || text === shown) continue;
      if (mode === 'substitute') {
        if (winnerRead(node, o.seq)) continue;
      } else if (node === me) {
        // taking the note over for a title line: the own version that lost the register (the previous winner no longer decides)
        if (mode !== 'take' || text === trimEnd(textOf(baseValue))) continue;
      } else if (!(o.line ? unknownLine : isUnknown)(o.hlc, o.seq) || text === trimEnd(textOf(baseValue))) continue;
      // a put that repeats a text is no version: the base had it, or an older observation carries it
      if (o.put && (text === trimEnd(textOf(baseValue)) || list.some((p) => compareStamp(p, o) < 0 && trimEnd(textOf(p.value)) === text))) continue;
      const prev = youngest.get(node);
      if (!prev || compareStamp(o, prev) > 0) youngest.set(node, o);
    }
    return [...youngest.values()].sort((a, b) => compareStamp(b, a));
  };

  const ops: SyncOp[] = [];
  const conflicts: TextConflict[] = [];
  const revived: { entity: 'item'; id: string }[] = [];
  const records = new Set<string>();
  for (const k of obs.keys()) {
    const [entity, id] = k.split('\u0000') as [TextEntity, string];
    records.add(`${entity}\u0000${id}`);
  }
  for (const o of owed) records.add(`${o.entity}\u0000${o.id}`);
  for (const rk of [...records].sort()) {
    const [entity, id] = rk.split('\u0000') as [TextEntity, string];
    const rec = state.tables[entity].get(id);
    if (!rec?.presence) continue;
    // r13-st1 (long run, AZ-6): also on a removed record (see the head). Skipped, a copy was lost: the remover brought the record
    // back with the winning note only, or it stayed removed by this device although a version it never saw stood in it
    let removed = !rec.presence.alive && !(entity === 'item' && outlivesRemoval(rec));
    const weekItem = isWeekItem(entity, rec);
    const label = labelOf;

    // titles: only the device with the winning title writes the older ones into the note (r13-st1: its own owed ones too)
    const titleReg = weekItem ? undefined : rec.fields.title;
    const titleBy = titleReg ? decider(rec, titleReg) : undefined;
    const titleVersions = titleBy && titleReg ? withOwed(versionsOf(entity, id, 'title', rec, titleReg, titleBy.winner, titleBy.mode), owedOf(entity, id, 'title'), titleReg) : [];
    const titleLines = titleVersions.map((o) => titleCopyLine(label(o), textOf(o.value)));

    const noteReg = rec.fields.note;
    const noteBy = noteReg ? decider(rec, noteReg) : undefined;
    let noteVersions: Observation[] = [];
    if (noteBy && noteReg) noteVersions = withOwed(versionsOf(entity, id, 'note', rec, noteReg, noteBy.winner, noteBy.mode), owedOf(entity, id, 'note'), noteReg);
    // a note taken for a title line: the owed own versions too (R13-ST1-B1: the base had the own one, it lost in this run)
    else if (titleLines.length && noteReg) noteVersions = withOwed(versionsOf(entity, id, 'note', rec, noteReg, nodeOf(noteReg.hlc) ?? me, 'take'), owedOf(entity, id, 'note'), noteReg);
    if (!titleLines.length && !noteVersions.length) continue;

    const before = textOf(noteReg?.value);
    const merged = mergeNote(
      before,
      noteVersions.map((o) => ({ value: textOf(o.value), label: label(o) })),
      titleLines,
    );
    if (merged === before) continue;
    const fields: Record<string, unknown> = { note: merged, updatedAt: hlcWall(stamp) ?? now };
    if (removed && entity === 'item' && !weekItem && nodeOf(rec.presence.hlc) === me) {
      // removed here without knowing the version: back with it (rule 2's stamp – no younger change of a third device is overwritten)
      const put = revivalPut('item', id, rec, justAbove(rec.presence.hlc, me), me);
      if (put) {
        ops.push(put);
        revived.push({ entity, id });
        removed = false;
      }
    }
    ops.push({ hlc: stamp, deviceId: me, entity, id, kind: 'patch', fields: fields as SyncOp['fields'] });
    written.set(rk, merged);
    // a removed record shows nothing here; its copies are counted where it comes back (conflictPlaces)
    if (removed) continue;
    const known = new Set([splitCopies(before).head, ...splitCopies(before).blocks.map((b) => b.body)]);
    for (const b of splitCopies(merged).blocks) if (!known.has(b.body)) conflicts.push({ entity, id, field: 'note', label: b.label });
    for (const o of titleVersions) conflicts.push({ entity, id, field: 'title', label: label(o) });
  }
  // owed versions the field holds now (written here, or by the winner) go; none is kept longer than a remembered removal
  return { ops, conflicts, revived, owed: owed.filter((o) => now - o.at <= REMOVAL_MEMORY_MS && !holds(o)) };
}
