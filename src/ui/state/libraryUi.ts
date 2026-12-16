// UI state of „Editor & Dateien“ (r12c/p16a, Auftrag runde12-los-c Paket 16a): the open document (?doc=), the debounced query
// and the filter chip of the library, and one-shot requests to the editor (open in writing, edit the title) and to the search
// field (focus). Apart from the app store, like itemUi.ts: a keystroke in the search field renders only the field, the list
// renders once the debounced query lands here (requirement 5: „kein Render der Bibliothek je Tastendruck außer dem Suchfeld“).
// The open document belongs to the library as a place, not to a passing selection: leaving the view keeps it (since r12fs/fs5
// every view keeps its state, viewMemory.ts) – back in „Editor & Dateien“ the same document stands open, as in Apple Notes or Obsidian.

import { create } from 'zustand';

import type { LibraryFilter } from '@/core/domain/documentSearch';
import type { Id } from '@/core/domain/types';

/** What the editor of a document does once when it shows it: go into writing (the caret in the text) or edit the title. */
export type EditorIntent = 'write' | 'title';

interface LibraryUiState {
  /** The document open in the editor (?doc=); undefined: none – the editor shows its empty state. */
  selectedDocId: Id | undefined;
  /** The query the list searches for (debounced by the search field, trimmed); '' = no search. */
  query: string;
  filter: LibraryFilter;
  /** A request to the editor of `docId`, taken once (takeIntent). */
  intent: { docId: Id; kind: EditorIntent } | undefined;
  /** Raised to focus the search field (F, Strg/Cmd+F). */
  searchFocus: number;
  /** Raised to clear the search field (Esc). */
  searchClear: number;
  select(id: Id | undefined): void;
  setQuery(query: string): void;
  setFilter(filter: LibraryFilter): void;
  /** Open `docId` and ask its editor for writing or the title. */
  request(docId: Id, kind: EditorIntent): void;
  /**
   * Ask the editor that shows `docId` next (a document route, the details) for writing or the title – without opening it in the
   * library (r12c/p17b, P17B-B8: the phone's new note opens its route in writing).
   */
  askEditor(docId: Id, kind: EditorIntent): void;
  /** The editor of `docId` takes its request (once); undefined: none for it. */
  takeIntent(docId: Id): EditorIntent | undefined;
  focusSearch(): void;
  clearSearch(): void;
}

export const useLibraryUi = create<LibraryUiState>((set, get) => ({
  selectedDocId: undefined,
  query: '',
  filter: 'all',
  intent: undefined,
  searchFocus: 0,
  searchClear: 0,
  select: (id) => {
    if (get().selectedDocId !== id) set({ selectedDocId: id });
  },
  setQuery: (query) => {
    if (get().query !== query) set({ query });
  },
  setFilter: (filter) => {
    if (get().filter !== filter) set({ filter });
  },
  request: (docId, kind) => set({ selectedDocId: docId, intent: { docId, kind } }),
  askEditor: (docId, kind) => set({ intent: { docId, kind } }),
  takeIntent: (docId) => {
    const intent = get().intent;
    if (!intent || intent.docId !== docId) return undefined;
    set({ intent: undefined });
    return intent.kind;
  },
  focusSearch: () => set((s) => ({ searchFocus: s.searchFocus + 1 })),
  clearSearch: () => set((s) => ({ searchClear: s.searchClear + 1, query: '' })),
}));
