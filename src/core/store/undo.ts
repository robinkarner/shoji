// Undo-Stapel (Plan §5.7): 50 Schritte, persistent über das Repository; Redo nur im Speicher.
// Ein Eintrag wird erst angewandt und dann aus dem Log genommen — scheitert das Anwenden, bleibt er stehen.

import { type ColumnFields, type DatasetEdit, type Id, type Item, type ItemDocument, type Patch, type SectionEdit, type Settings, type TimeRange, UNDO_SECTION_KEYS, type UndoEntry, type UndoSections, VIEW_KEYS, type ViewKey } from '../domain/types';
import type { ChangeSet, Repository, RowBases } from './repository';
import { changeSetIsEmpty, UNDO_MAX } from './repository';

/** `entry`: the entry the patches belong to (R14-WN1-B2: the links it names go with the items an undo of its creation removes). */
type ApplyPatches = (patches: Patch[], entry?: UndoEntry) => Promise<void> | void;

/** Direction an undo entry is applied in: undo writes the state before the action, redo the state after it. */
export type UndoDirection = 'undo' | 'redo';

/** Was der Store dem Undo-Stapel zum Anwenden eines Eintrags bereitstellt; nur `applyPatches` ist Pflicht. */
export interface UndoHooks {
  applyPatches: ApplyPatches;
  /**
   * Applies a whole entry in one direction (C-E12 (4), r12c/p15a). Without it the manager applies the sections through the
   * single hooks below in their fixed order (applySectionsVia) – the way until applyChangeSet (15b) writes an entry at once.
   */
  applySections?: (entry: UndoEntry, direction: UndoDirection) => Promise<void> | void;
  /** Undo einer Löschung von Spalten/Zeitbereichen: Stammdaten zurückschreiben (läuft vor den Patches). */
  restoreMeta?: (meta: NonNullable<UndoEntry['meta']>) => Promise<void> | void;
  /** Redo derselben Löschung (läuft nach den Patches). */
  deleteMeta?: (meta: NonNullable<UndoEntry['meta']>) => Promise<void> | void;
  /** Undo einer Element-Löschung: Schnappschuss zurückschreiben. */
  restoreItems?: (items: Item[], links: ItemDocument[]) => Promise<void> | void;
  /**
   * Redo einer Element-Löschung. WN1 (RV-W1-2): `rows` – the items as the deletion took them (the guard of the removal); `links`
   * (R14-WN1-B2) – their links as it took them: an item with another link (another tab's since) stays.
   */
  deleteItems?: (ids: Id[], rows?: readonly Item[], links?: readonly ItemDocument[]) => Promise<void> | void;
  /**
   * Zeitbereiche auf einen Stand setzen (Undo/Redo einer Bearbeitung); value null = entfernen. r14-w1 (W1-4): `from` – the state the
   * entry left (null: none), the guard of the field-wise write.
   */
  setTimeRanges?: (ranges: { id: Id; value: TimeRange | null; from: TimeRange | null }[]) => Promise<void> | void;
  /** Einstellungsfelder von `from` auf `to` bringen (Undo/Redo einer Einstellungsänderung, kind 'settings'). */
  setSettings?: (to: Partial<Settings>, from: Partial<Settings>) => Promise<void> | void;
  /**
   * Set fields of columns (undo/redo of a move or a recolour, r12s/p12); a column that no longer exists is skipped. r14-w1 (W1-4):
   * `from` – the fields as the entry left them (the guard of the field-wise write).
   */
  setColumnFields?: (edits: { id: Id; fields: ColumnFields; from: ColumnFields }[]) => Promise<void> | void;
}

export function invertPatches(patches: Patch[]): Patch[] {
  return patches.map((p) => ({ itemId: p.itemId, before: p.after, after: p.before })).reverse();
}

/** Alles außer Kopf (id, at, label) eines Eintrags — das, was in der Spalte `patches` als JSON liegt. */
export type UndoPayload = Pick<UndoEntry, 'patches' | 'kind' | 'meta' | 'items' | 'itemDocuments' | 'rangeEdits' | 'settings' | 'columnEdits' | 'dataset' | 'view' | keyof UndoSections>;

/**
 * A stored view value → ViewKey: an unknown value (a later or corrupted log) reads as 'board' (C-E1, r12c/p15a). `known`: the keys
 * a version knows – the app passes none (VIEW_KEYS); a test passes an older version's list (r14-ph: 1.0 reads `photos` as 'board').
 */
export function storedViewKey(value: unknown, known: readonly string[] = VIEW_KEYS): ViewKey {
  return known.includes(value as string) ? (value as ViewKey) : 'board';
}

/** A section row as stored: an object with a string id whose before/after are objects or null (anything else is dropped). */
function isSectionRow(row: unknown): row is SectionEdit<unknown> {
  if (!row || typeof row !== 'object') return false;
  const r = row as Partial<SectionEdit<unknown>>;
  const side = (v: unknown) => typeof v === 'object'; // an object or null; missing (undefined) is not a row
  return typeof r.id === 'string' && side(r.before) && side(r.after);
}

/**
 * Eintrag → JSON-Text für die Spalte `patches`. In den Patches bedeutet `undefined` „Feld löschen“; JSON würde solche
 * Schlüssel verwerfen, darum werden sie als `null` geschrieben (applyPatch löscht bei beidem). Schnappschüsse und
 * Stammdaten bleiben normales JSON (dort heißt fehlend einfach fehlend). Since r12c/p15a (C-E12 (2)) the entry's view and
 * its sections travel in the same JSON – no new column, no schema upgrade for the undo log.
 */
export function serializeUndoPayload(entry: UndoEntry): string {
  const patches = JSON.parse(JSON.stringify(entry.patches, (_key, value: unknown) => (value === undefined ? null : value))) as Patch[];
  const payload: UndoPayload = { patches };
  if (entry.kind && entry.kind !== 'patch') payload.kind = entry.kind;
  if (entry.meta) payload.meta = entry.meta;
  if (entry.items) payload.items = entry.items;
  if (entry.itemDocuments) payload.itemDocuments = entry.itemDocuments;
  if (entry.rangeEdits) payload.rangeEdits = entry.rangeEdits;
  if (entry.settings) payload.settings = entry.settings;
  if (entry.columnEdits) payload.columnEdits = entry.columnEdits;
  if (entry.dataset) payload.dataset = entry.dataset;
  for (const key of UNDO_SECTION_KEYS) if (entry[key]?.length) Object.assign(payload, { [key]: entry[key] });
  if (entry.view) payload.view = entry.view;
  return JSON.stringify(payload);
}

/** The tables of a stored DatasetEdit (r13-s5); rows of another form are dropped, an edit without rows is none. */
const DATASET_TABLES = [
  'columns',
  'timeRanges',
  'items',
  'documents',
  'itemDocuments',
  'canvases',
  'canvasCards',
  // r13-u5w1: the media records were dropped here after a restart (an import's undo kept them only in memory); data stage v6
  'assets',
  'labels',
  'recurrences',
  'recurrenceDays',
  'canvasEdges',
] as const satisfies readonly (keyof DatasetEdit)[];

function datasetOf(value: unknown): DatasetEdit | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const v = value as Record<string, unknown>;
  const out: DatasetEdit = {};
  let rows = 0;
  for (const key of DATASET_TABLES) {
    const list = v[key];
    if (!Array.isArray(list)) continue;
    const kept = list.filter(isSectionRow);
    if (kept.length) {
      Object.assign(out, { [key]: kept });
      rows += kept.length;
    }
  }
  const settings = v.settings as { before?: unknown; after?: unknown } | undefined;
  if (settings && typeof settings.before === 'object' && settings.before && typeof settings.after === 'object' && settings.after) {
    out.settings = { before: settings.before as Partial<Settings>, after: settings.after as Partial<Settings> };
    rows += 1;
  }
  return rows ? out : undefined;
}

/** JSON-Text → Eintragsrumpf; versteht das Altformat (nackte Patch-Liste). */
export function deserializeUndoPayload(json: string): UndoPayload {
  const parsed = JSON.parse(json) as unknown;
  if (Array.isArray(parsed)) return { patches: parsed as Patch[] };
  const p = (parsed ?? {}) as Partial<Record<keyof UndoPayload, unknown>> & Partial<UndoPayload>;
  const out: UndoPayload = { patches: Array.isArray(p.patches) ? p.patches : [] };
  if (p.kind === 'delete' || p.kind === 'settings') out.kind = p.kind;
  if (p.meta) out.meta = p.meta;
  if (p.items) out.items = p.items;
  if (p.itemDocuments) out.itemDocuments = p.itemDocuments;
  if (Array.isArray(p.rangeEdits)) out.rangeEdits = p.rangeEdits;
  if (p.settings && typeof p.settings === 'object') out.settings = p.settings;
  if (Array.isArray(p.columnEdits)) out.columnEdits = p.columnEdits;
  const dataset = datasetOf(p.dataset);
  if (dataset) out.dataset = dataset;
  for (const key of UNDO_SECTION_KEYS) {
    const rows = p[key];
    if (!Array.isArray(rows)) continue;
    const kept = rows.filter(isSectionRow);
    if (kept.length) Object.assign(out, { [key]: kept });
  }
  if (p.view !== undefined) out.view = storedViewKey(p.view);
  return out;
}

/**
 * The sections of data stage v6 (r13-u5w1): whole rows of their own tables, applied as they are – no memory of their own yet (their
 * packages U11, W2 and Z0 add it), no rule between them; undo writes `before`, redo `after` (null = remove).
 */
export const PLAIN_SECTION_KEYS = ['recurrences', 'recurrenceDays', 'labels', 'canvasEdges'] as const satisfies readonly (keyof UndoSections)[];

/** The entry without its plain sections (what the other ways of applying get). */
export function withoutPlainSections<E extends UndoSections>(entry: E): E {
  const out = { ...entry };
  for (const key of PLAIN_SECTION_KEYS) delete out[key];
  return out;
}

/**
 * The rows of the plain sections in one direction, as one change set (written in the transaction of the rest of the entry). r14-w1
 * (W1-4): guarded, each row with the state the entry left as its base – a field another tab changed since keeps that tab's value.
 * WN1 (RV-W1-2): a removal too – a row goes only while it is stored as the entry left it.
 */
export function plainSectionChangeSet(entry: UndoSections, direction: UndoDirection): ChangeSet {
  const cs: ChangeSet = {};
  const side = <T>(rows: readonly SectionEdit<T>[] | undefined) => {
    const put: T[] = [];
    const remove: Id[] = [];
    const base: T[] = [];
    for (const row of rows ?? []) {
      const target = direction === 'undo' ? row.before : row.after;
      const source = direction === 'undo' ? row.after : row.before;
      if (target) put.push(target);
      else remove.push(row.id);
      if (source) base.push(source);
    }
    return { put, remove, base };
  };
  const recurrences = side(entry.recurrences);
  const days = side(entry.recurrenceDays);
  const labels = side(entry.labels);
  const edges = side(entry.canvasEdges);
  if (recurrences.put.length) cs.recurrences = recurrences.put;
  if (recurrences.remove.length) cs.deleteRecurrenceIds = recurrences.remove;
  if (days.put.length) cs.recurrenceDays = days.put;
  if (days.remove.length) cs.deleteRecurrenceDayIds = days.remove;
  if (labels.put.length) cs.labels = labels.put;
  if (labels.remove.length) cs.deleteLabelIds = labels.remove;
  if (edges.put.length) cs.canvasEdges = edges.put;
  if (edges.remove.length) cs.deleteCanvasEdgeIds = edges.remove;
  if (changeSetIsEmpty(cs)) return cs;
  cs.guarded = true;
  const before: RowBases = {};
  if (recurrences.base.length) before.recurrences = recurrences.base;
  if (days.base.length) before.recurrenceDays = days.base;
  if (labels.base.length) before.labels = labels.base;
  if (edges.base.length) before.canvasEdges = edges.base;
  if (Object.keys(before).length) cs.before = before;
  return cs;
}

/** r14-w1: two change sets of one entry's transaction as one – their rows and their bases (the tables differ). */
export function joinChangeSets(a: ChangeSet, b: ChangeSet): ChangeSet {
  const out: ChangeSet = { ...a, ...b };
  if (a.before || b.before) out.before = { ...a.before, ...b.before };
  if (a.guarded || b.guarded) out.guarded = true;
  if (a.ownLinks || b.ownLinks) out.ownLinks = [...(a.ownLinks ?? []), ...(b.ownLinks ?? [])];
  return out;
}

/** Does the entry carry one of the C-E12 sections (documents, links, canvases, cards, recurrences)? */
export function hasUndoSections(entry: UndoEntry): boolean {
  return UNDO_SECTION_KEYS.some((key) => !!entry[key]?.length);
}

/**
 * Applies an entry through the single hooks in the fixed order that held before C-E12 (r12c/p15a; the store's way until
 * applyChangeSet in 15b): undo – master data back, deleted items back, time ranges, settings, column fields, then the inverted
 * patches; redo – patches, time ranges, settings, column fields, delete the items again, master data last. An entry with a
 * C-E12 section cannot be applied this way: it throws (nothing written) instead of applying half of it.
 */
export async function applySectionsVia(hooks: UndoHooks, entry: UndoEntry, direction: UndoDirection): Promise<void> {
  if (hasUndoSections(entry)) throw new Error('Undo-Eintrag mit Abschnitten braucht applySections (C-E12)');
  if (direction === 'undo') {
    if (entry.meta) await hooks.restoreMeta?.(entry.meta);
    if (entry.kind === 'delete') await hooks.restoreItems?.(entry.items ?? [], entry.itemDocuments ?? []);
    if (entry.rangeEdits) await hooks.setTimeRanges?.(entry.rangeEdits.map((e) => ({ id: e.after.id, value: e.before, from: e.after })));
    if (entry.settings) await hooks.setSettings?.(entry.settings.before, entry.settings.after);
    if (entry.columnEdits) await hooks.setColumnFields?.(entry.columnEdits.map((e) => ({ id: e.id, fields: e.before, from: e.after })));
    await hooks.applyPatches(invertPatches(entry.patches), entry);
    return;
  }
  await hooks.applyPatches(entry.patches, entry);
  if (entry.rangeEdits) await hooks.setTimeRanges?.(entry.rangeEdits.map((e) => ({ id: e.after.id, value: e.after, from: e.before })));
  if (entry.settings) await hooks.setSettings?.(entry.settings.after, entry.settings.before);
  if (entry.columnEdits) await hooks.setColumnFields?.(entry.columnEdits.map((e) => ({ id: e.id, fields: e.after, from: e.before })));
  if (entry.kind === 'delete') await hooks.deleteItems?.((entry.items ?? []).map((i) => i.id), entry.items ?? [], entry.itemDocuments ?? []);
  if (entry.meta) await hooks.deleteMeta?.(entry.meta);
}

export class UndoManager {
  private entries: UndoEntry[] = [];
  private redoStack: UndoEntry[] = [];
  private listeners = new Set<() => void>();
  private readonly hooks: UndoHooks;

  constructor(
    private readonly repo: Repository,
    hooks: ApplyPatches | UndoHooks,
    private readonly max = UNDO_MAX,
  ) {
    this.hooks = typeof hooks === 'function' ? { applyPatches: hooks } : hooks;
  }

  /** Set while load() reads the log: push, undo, redo and discard wait for it (nothing done meanwhile is lost or applied twice). */
  private loading: Promise<void> | undefined;

  /**
   * Reads the log (with the text versions of documents, up to ≈ 5 MB – r12c/p15b, P15B-B6): the store starts it after the first
   * frame, so the start path reads no document text. Until it has read, the stack is empty and the mutations wait.
   */
  async load(): Promise<void> {
    let done!: () => void;
    this.loading = new Promise<void>((resolve) => (done = resolve));
    try {
      this.entries = await this.repo.undo.all();
    } finally {
      this.loading = undefined;
      done();
    }
    this.emit();
  }

  /** Resolves once a running load has read the log (at once when none runs). */
  whenLoaded(): Promise<void> {
    return this.loading ?? Promise.resolve();
  }

  get canUndo(): boolean {
    return this.entries.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  get lastLabel(): string | undefined {
    return this.entries[this.entries.length - 1]?.label;
  }

  /** Oberster Eintrag ohne ihn zu entfernen. */
  peek(): UndoEntry | undefined {
    return this.entries[this.entries.length - 1];
  }

  /** Oberster Redo-Eintrag ohne ihn zu entfernen. */
  peekRedo(): UndoEntry | undefined {
    return this.redoStack[this.redoStack.length - 1];
  }

  /** r13-s6: every entry of both stacks (the media cleanup keeps what an undo or redo would bring back). */
  allEntries(): readonly UndoEntry[] {
    return [...this.entries, ...this.redoStack];
  }

  /**
   * Obersten Eintrag verwerfen, ohne ihn anzuwenden (sein Ziel verletzt inzwischen I1–I8, z. B. weil ein Abgleich die Spalte
   * entfernt hat – Plan §5.2: keine stille Reparatur): aus Stapel und Log, kein Redo.
   */
  async discardUndo(): Promise<UndoEntry | undefined> {
    if (this.loading) await this.loading;
    const entry = this.entries.pop();
    if (!entry) return undefined;
    await this.repo.undo.pop();
    this.emit();
    return entry;
  }

  /**
   * Empties both stacks and the log (R13-S5-B2: an import too large for an entry – the older entries would act on the data set
   * it replaced).
   */
  async clear(): Promise<void> {
    if (this.loading) await this.loading;
    if (this.entries.length === 0 && this.redoStack.length === 0) return;
    this.entries = [];
    this.redoStack = [];
    await this.repo.undo.trim(0);
    this.emit();
  }

  /** Obersten Redo-Eintrag verwerfen, ohne ihn anzuwenden (Redo lebt nur im Speicher). */
  discardRedo(): UndoEntry | undefined {
    const entry = this.redoStack.pop();
    if (entry) this.emit();
    return entry;
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    for (const l of this.listeners) l();
  }

  /**
   * Nach einer bereits angewandten Nutzeraktion aufrufen. `logged`: der Eintrag steht schon im Log (Repository
   * applyPatches(patches, entry) schrieb ihn mit den Patches in EINER Transaktion) – nur Stapel, Kürzen und Meldung.
   */
  async push(entry: UndoEntry, opts?: { logged?: boolean }): Promise<void> {
    if (this.loading) {
      await this.loading;
      // logged while the log was being read: the read may already carry it
      if (opts?.logged && this.entries.some((e) => e.id === entry.id)) {
        this.redoStack = [];
        this.emit();
        return;
      }
    }
    this.entries.push(entry);
    this.redoStack = [];
    if (this.entries.length > this.max) this.entries.splice(0, this.entries.length - this.max);
    if (!opts?.logged) await this.repo.undo.push(entry);
    await this.repo.undo.trim(this.max);
    this.emit();
  }

  /**
   * r14-gl9 (GL9 requirement 2): the top entry takes `entry` in its place – same id, in the stack and in the log (the creation with
   * its first title, core/store/undoMerge). false when another entry is on top (nothing changes then).
   */
  async amendTop(entry: UndoEntry): Promise<boolean> {
    if (this.loading) await this.loading;
    const i = this.entries.length - 1;
    if (i < 0 || this.entries[i].id !== entry.id) return false;
    this.entries[i] = entry;
    await this.repo.undo.replaceTop(entry);
    this.emit();
    return true;
  }

  /** One entry in one direction: the store's applySections when it has one, else the single hooks (applySectionsVia). */
  private apply(entry: UndoEntry, direction: UndoDirection): Promise<void> | void {
    return this.hooks.applySections ? this.hooks.applySections(entry, direction) : applySectionsVia(this.hooks, entry, direction);
  }

  /** Erst anwenden, dann aus dem Log nehmen: wirft das Anwenden, bleibt der Eintrag oben liegen. */
  async undo(): Promise<UndoEntry | undefined> {
    if (this.loading) await this.loading;
    const entry = this.peek();
    if (!entry) return undefined;
    await this.apply(entry, 'undo');
    this.entries.pop();
    await this.repo.undo.pop();
    this.redoStack.push(entry);
    this.emit();
    return entry;
  }

  async redo(): Promise<UndoEntry | undefined> {
    if (this.loading) await this.loading;
    const entry = this.redoStack[this.redoStack.length - 1];
    if (!entry) return undefined;
    await this.apply(entry, 'redo');
    this.redoStack.pop();
    this.entries.push(entry);
    await this.repo.undo.push(entry);
    this.emit();
    return entry;
  }
}
