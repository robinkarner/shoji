// Labels in the app store (r13-u11, Auftrag runde13-oberflaeche Paket U11; U-E11): every label in memory by id (small rows, at
// most 12 per column). appStore.ts mixes this slice in and hands it its internals (write chain, undo stack, toast, item memory).
// Each action is ONE undo entry with the section `labels` (C-E12), written with its rows in one transaction (applyChangeSet);
// undo and redo run through the document slice's one change set (appStore sectionExtra → commitRows here). Removing a label takes
// it from every item that carries it in the same entry (core labelRemovalPatches); choosing a label for an item is an ordinary item
// patch of the app store (setItemLabel → applyAction).
// r13-g19 (G19-E3): a new label stores the default shade of its turn; changing a shade or removing a label stores the defaults of the
// later labels of its sequence in the same entry, so no other label changes its tone (core frozenShadePatches).

import {
  frozenShadePatches,
  labelExistsText,
  labelForName,
  labelHolders,
  labelInColumnToast,
  labelName,
  labelRemovalPatches,
  labelRemovedToast,
  LABELS_PER_COLUMN_MAX,
  labelShadeToast,
  labelsCreatedToast,
  labelsFullText,
  movedLabels,
  NEW_LABEL_NAME,
  newLabel,
  newLabels,
  ownLabels,
  shadePeers,
} from '@/core/domain/labels';
import type { Id, Item, Label, LabelIcon, Millis, Patch, SectionEdit, UndoEntry } from '@/core/domain/types';
import { validateLabel } from '@/core/domain/validate';
import type { ChangeSet, Repository } from '@/core/store/repository';
import { basesOf } from '@/core/store/rowMerge';
import { newId } from '@/platform/ids';

export interface LabelState {
  /** Every label by id (r13-u11). A change replaces the map; an unchanged label keeps its object (a card selects its own). */
  labels: ReadonlyMap<Id, Label>;
}

export interface LabelActions {
  /**
   * A new label at the end of the column's list (requirement 1): `name` (default „Neue Kategorie“), the first symbol the column does
   * not use yet. ONE undo entry, toast with „Rückgängig“. undefined = nothing written (12 already, no such column: a toast says so).
   * r14-kg2 (ME16, the calendar's tray): a typed `name` follows labelForName – the column has one of that name already (case aside):
   * none is made, the toast „Kategorie „Reise“ gibt es schon“; else the toast names the label and its column („… in „Projekte“
   * angelegt“). An empty typed name makes nothing.
   */
  createLabel(columnId: Id, fields?: { name?: string; icon?: LabelIcon }): Promise<Label | undefined>;
  /**
   * r13-fk1 (FK1-E3, the suggestion „Prioritäten“): several labels at the end of the column's list in the given order, each with its
   * symbol and shade – ONE undo entry, one change set, toast „3 Kategorien angelegt“ with „Rückgängig“. undefined = nothing written
   * (they do not all fit the column's 12, an empty name, no such column: a toast says why when the limit is the reason).
   */
  createLabels(columnId: Id, fields: readonly { name: string; icon?: LabelIcon; shade?: number }[]): Promise<Label[] | undefined>;
  /**
   * Rename a label, change its symbol or its shade (r13-g19, requirement 5: 1–10, toast „Kategorie „Prüfung“: Stufe 7“); an empty
   * name keeps the old one. A new shade writes the defaults of the later-created labels of its sequence without one in the same
   * entry (G19-E3: frozenShadePatches). `false` = nothing written (unchanged, or a shade outside 1–10).
   */
  updateLabel(id: Id, change: { name?: string; icon?: LabelIcon; shade?: number }): Promise<boolean>;
  /** One place up (-1) or down (+1) in its column's list. `false` = nothing written (at the edge). */
  moveLabel(id: Id, dir: -1 | 1): Promise<boolean>;
  /**
   * Remove a label: every item that carries it loses it in the same undo entry (the caller asked first when there were any –
   * requirement 1 „Rückfrage mit der Zahl der Kasterl“); the later-created labels of its sequence without a shade keep theirs
   * (r13-g19, G19-E3); toast with „Rückgängig“. `false` = nothing written (unknown).
   */
  deleteLabel(id: Id): Promise<boolean>;
}

export interface LabelSliceInternals {
  /** Fresh state after a (re)load. */
  reset(labels: readonly Label[]): void;
  /** The memory for rows a sync, an import or an undo/redo wrote (after their transaction). */
  commitRows(cs: Pick<ChangeSet, 'labels' | 'deleteLabelIds'>): void;
}

type Staged<T> = { done: T } | { write: () => Promise<T> };

/** What the slice needs of the app store (its internals, appStore.ts). */
export interface LabelSliceContext {
  get: () => LabelState & { items: Record<Id, Item>; columns: readonly { id: Id; name: string }[]; showToast(text: string, canUndo?: boolean): void };
  set: (partial: Partial<LabelState>) => void;
  repo: () => Repository;
  /** r14-sp: a change set with the store's net (canvasSlice.ts, CanvasSliceContext.persist); false when it waits. */
  persist: (cs: ChangeSet, undo?: UndoEntry) => Promise<boolean>;
  runStaged: <T>(memory: () => Staged<T>) => Promise<T>;
  beginUndo: (entryId: Id) => void;
  /** The entry is in the log already (written with its rows): only onto the stack. */
  pushLogged: (entry: UndoEntry) => Promise<void>;
  actionView: () => Pick<UndoEntry, 'view'>;
  /** Item field patches into memory (each `after` with the action's `updatedAt`). */
  applyItemPatches: (patches: readonly Patch[]) => void;
}

/** The map after a change set's label rows (the same map when nothing changes). */
export function labelsWith(labels: ReadonlyMap<Id, Label>, cs: Pick<ChangeSet, 'labels' | 'deleteLabelIds'>): ReadonlyMap<Id, Label> {
  if (!cs.labels?.length && !cs.deleteLabelIds?.length) return labels;
  const next = new Map(labels);
  for (const id of cs.deleteLabelIds ?? []) next.delete(id);
  for (const l of cs.labels ?? []) next.set(l.id, l);
  return next;
}

export function createLabelSlice(ctx: LabelSliceContext): { state: LabelState; actions: LabelActions; internals: LabelSliceInternals } {
  const { get, set } = ctx;

  const internals: LabelSliceInternals = {
    reset(labels) {
      set({ labels: new Map(labels.map((l) => [l.id, l] as const)) });
    },
    commitRows(cs) {
      const next = labelsWith(get().labels, cs);
      if (next !== get().labels) set({ labels: next });
    },
  };

  /**
   * ONE entry: the label rows (`edits`) and the item patches, memory at once, the rows and the entry in one transaction after it.
   * `false` (nothing written) when a label breaks the rules.
   */
  const stage = (label: string, edits: SectionEdit<Label>[], patches: readonly Patch[] = []): Staged<boolean> => {
    for (const e of edits) {
      if (e.after && validateLabel(e.after).length) return { done: false };
    }
    const s = get();
    const at: Millis = Date.now();
    const fieldPatches = patches.map((p) => ({ itemId: p.itemId, before: { ...p.before, updatedAt: s.items[p.itemId]?.updatedAt }, after: { ...p.after, updatedAt: at } }));
    const entry: UndoEntry = { id: newId(), at, label, patches: fieldPatches, labels: edits, ...ctx.actionView() };
    ctx.beginUndo(entry.id);
    const cs: ChangeSet = {};
    const puts = edits.flatMap((e) => (e.after ? [e.after] : []));
    const gone = edits.flatMap((e) => (e.after ? [] : [e.id]));
    if (puts.length) cs.labels = puts;
    if (gone.length) cs.deleteLabelIds = gone;
    if (fieldPatches.length) cs.itemPatches = fieldPatches;
    // r14-w1 (W1-2): a changed category goes field by field onto the stored row (another tab's fields stay)
    const bases = basesOf(edits);
    if (bases.length) cs.before = { labels: bases };
    internals.commitRows(cs);
    if (fieldPatches.length) ctx.applyItemPatches(fieldPatches);
    return {
      write: async () => {
        // r14-sp: refused twice, the categories stay on screen and wait for „Erneut versuchen“ – no entry, the hint instead
        if (!(await ctx.persist(cs, entry))) return true;
        await ctx.pushLogged(entry);
        get().showToast(label, true);
        return true;
      },
    };
  };

  const actions: LabelActions = {
    createLabel(columnId, fields = {}) {
      return ctx.runStaged<Label | undefined>(() => {
        const s = get();
        const column = s.columns.find((c) => c.id === columnId);
        if (!column) return { done: undefined };
        let label: Label | undefined;
        let toast = 'Kategorie angelegt';
        if (fields.name !== undefined) {
          // r14-kg2 (ME16): a typed name – the column's own of that name stays the only one (labelForName, as at an item)
          const found = labelForName(s.labels.values(), columnId, fields.name, newId(), Date.now());
          if (found === undefined) return { done: undefined };
          if (found === 'full') {
            s.showToast(labelsFullText());
            return { done: undefined };
          }
          if (!found.made) {
            s.showToast(labelExistsText(found.label.name));
            return { done: undefined };
          }
          label = fields.icon ? { ...found.label, icon: fields.icon } : found.label;
          toast = labelInColumnToast(label.name, column.name);
        } else {
          const own = ownLabels(s.labels.values(), columnId);
          if (own.length >= LABELS_PER_COLUMN_MAX) {
            s.showToast(labelsFullText());
            return { done: undefined };
          }
          label = newLabel({ id: newId(), columnId, name: NEW_LABEL_NAME, icon: fields.icon }, own, Date.now());
        }
        if (!label) return { done: undefined };
        const made = label;
        const staged = stage(toast, [{ id: made.id, before: null, after: made }]);
        return 'done' in staged ? { done: undefined } : { write: async () => ((await staged.write()) ? made : undefined) };
      });
    },
    createLabels(columnId, fields) {
      return ctx.runStaged<Label[] | undefined>(() => {
        const s = get();
        if (!s.columns.some((c) => c.id === columnId)) return { done: undefined };
        const own = ownLabels(s.labels.values(), columnId);
        if (own.length + fields.length > LABELS_PER_COLUMN_MAX) {
          s.showToast(labelsFullText());
          return { done: undefined };
        }
        const made = newLabels(
          fields.map((f) => ({ ...f, id: newId() })),
          columnId,
          own,
          Date.now(),
        );
        if (!made) return { done: undefined };
        const staged = stage(
          labelsCreatedToast(made.length),
          made.map((l) => ({ id: l.id, before: null, after: l })),
        );
        return 'done' in staged ? { done: undefined } : { write: async () => ((await staged.write()) ? made : undefined) };
      });
    },
    updateLabel(id, change) {
      return ctx.runStaged<boolean>(() => {
        const s = get();
        const cur = s.labels.get(id);
        if (!cur) return { done: false };
        const name = change.name === undefined ? cur.name : labelName(change.name) || cur.name;
        const icon = change.icon ?? cur.icon;
        const shade = change.shade !== undefined && change.shade !== cur.shade ? change.shade : undefined;
        if (name === cur.name && icon === cur.icon && shade === undefined) return { done: false };
        const now = Date.now();
        const after: Label = { ...cur, name, icon, ...(shade === undefined ? {} : { shade }), updatedAt: now };
        // G19-E3: a new shade keeps the later labels' defaults where they are (one entry with it)
        const frozen = shade === undefined ? [] : frozenShadePatches(shadePeers(s.labels.values(), cur.columnId), id, now);
        const label = name !== cur.name ? `Kategorie umbenannt: ${name}` : icon !== cur.icon ? `Zeichen von „${name}“ geändert` : labelShadeToast(name, shade ?? 0);
        return stage(label, [{ id, before: cur, after }, ...frozen]);
      });
    },
    moveLabel(id, dir) {
      return ctx.runStaged<boolean>(() => {
        const s = get();
        const cur = s.labels.get(id);
        if (!cur?.columnId) return { done: false };
        const changed = movedLabels(ownLabels(s.labels.values(), cur.columnId), id, dir, Date.now());
        if (changed.length === 0) return { done: false };
        return stage(
          'Kategorien umsortiert',
          changed.map((l) => ({ id: l.id, before: s.labels.get(l.id) ?? null, after: l })),
        );
      });
    },
    deleteLabel(id) {
      return ctx.runStaged<boolean>(() => {
        const s = get();
        const cur = s.labels.get(id);
        if (!cur) return { done: false };
        const holders = labelHolders(Object.values(s.items), id);
        // G19-E3: the later labels without a shade keep the default they show now (their turn would move up)
        const frozen = frozenShadePatches(shadePeers(s.labels.values(), cur.columnId), id, Date.now());
        return stage(labelRemovedToast(cur.name, holders.length), [{ id, before: cur, after: null }, ...frozen], labelRemovalPatches(holders, id));
      });
    },
  };

  return { state: { labels: new Map() }, actions, internals };
}
