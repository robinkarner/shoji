// Measuring access to the document core (r12c/p15b requirement 9, production export with `?seed=42&docs=2000`): while the
// Perf-HUD is shown (PerfHud.tsx), `window.__appDocProbe` lets the measuring script (tests/perf/tools/dokumente.cjs) build the
// plain-text index, search in the core, save a text and read the size of the index – the same store actions the library (16a)
// and the editor use, timed in the page; r12c/p16a adds the library's query (dateien.cjs). Without the HUD the global does not exist.

import { META_FORMAT_FLAG } from '@/core/store/repository';
import { getRepository, useAppStore } from '@/ui/state/appStore';
import { openDocument } from '@/ui/library/libraryActions';
import { useLibraryUi } from '@/ui/state/libraryUi';

/** Name of the global; tests/perf/tools/dokumente.cjs uses the same string. */
export const DOC_PROBE_GLOBAL = '__appDocProbe';

export interface DocProbe {
  /** Builds the plain-text index (in portions, as on the first search); resolves to its duration in ms. */
  buildTextIndex(): Promise<number>;
  /** One search in the core: duration in ms, number of hits, whether the text index was still being built. */
  search(query: string): { ms: number; hits: number; pending: boolean };
  /** Documents of the index with their size in bytes (to pick the 50-kB ones) and their display title (to find their row). */
  documents(): { id: string; size: number; title: string }[];
  /** Preloads a document and saves its text plus `suffix` (an autosave); resolves to the duration of the save in ms. */
  autosave(id: string, suffix: string): Promise<{ ms: number; ok: boolean }>;
  /** Size of the plain-text index (documents, characters). */
  textStats(): { docs: number; chars: number };
  /** Hangs a document on an item in first place (the details show it): the reader measurement of a 50-kB document. */
  attachFirst(itemId: string, docId: string): Promise<boolean>;
  /**
   * r12c/p16a requirement 5: the library's query as the search field sets it at the end of its debounce; returns the moment
   * (performance.now) – the measuring script times from here to the drawn hit list (tests/perf/tools/dateien.cjs).
   */
  libraryQuery(query: string): number;
  /** Opens a document in „Editor & Dateien“ as a click on its row does (openDocument); returns the moment of the call. */
  libraryOpen(id: string): number;
  /**
   * r12fs/fs10 requirement 10: the one rebuild of the document index (W30) – the format mark set to an older value, then the
   * repository's list() as at the first start: its duration in ms, the rows and the mark afterwards (2).
   */
  rebuildIndex(): Promise<{ ms: number; docs: number; mark: string }>;
}

const probe: DocProbe = {
  async buildTextIndex() {
    const t0 = performance.now();
    await useAppStore.getState().loadDocTextIndex();
    return performance.now() - t0;
  },
  search(query) {
    const t0 = performance.now();
    const r = useAppStore.getState().searchDocuments(query);
    return { ms: performance.now() - t0, hits: r.ids.length, pending: r.contentPending };
  },
  documents() {
    return [...useAppStore.getState().docIndex.values()].map((m) => ({ id: m.id, size: m.size, title: m.title }));
  },
  async autosave(id, suffix) {
    const s = useAppStore.getState();
    const doc = await s.preloadDocument(id);
    if (!doc) return { ms: 0, ok: false };
    const t0 = performance.now();
    const result = await s.saveDocumentText(id, doc.markdown + suffix, doc.updatedAt);
    return { ms: performance.now() - t0, ok: result.ok };
  },
  textStats() {
    return useAppStore.getState().docTextStats();
  },
  async attachFirst(itemId, docId) {
    const s = useAppStore.getState();
    if (!(await s.linkDocument(itemId, docId))) return false;
    const ids = (useAppStore.getState().docLinks.get(itemId) ?? []).map((l) => l.documentId);
    if (ids[0] !== docId) await s.reorderItemDocuments(itemId, [docId, ...ids.filter((id) => id !== docId)]);
    return true;
  },
  libraryQuery(query) {
    const t0 = performance.now();
    useLibraryUi.getState().setQuery(query);
    return t0;
  },
  libraryOpen(id) {
    const t0 = performance.now();
    openDocument(id);
    return t0;
  },
  async rebuildIndex() {
    // the format mark of an older version: the next list() rebuilds every index row – the path of the first start (W30)
    const repo = getRepository();
    await repo.writeFlag(META_FORMAT_FLAG, '1');
    const t0 = performance.now();
    const metas = await repo.documents.list();
    const ms = performance.now() - t0;
    return { ms, docs: metas.length, mark: (await repo.readFlag(META_FORMAT_FLAG)) ?? '' };
  },
};

/** Sets the global while the measurement is on, removes it otherwise. */
export function exposeDocProbe(on: boolean): void {
  const g = globalThis as unknown as Record<string, DocProbe | undefined>;
  if (on) g[DOC_PROBE_GLOBAL] = probe;
  else delete g[DOC_PROBE_GLOBAL];
}
