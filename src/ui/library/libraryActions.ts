// Actions of „Editor & Dateien“ (r12c/p16a requirement 3), one place for the tab actions, the keys, the menu and the editor
// head: create and open, duplicate, the one deletion rule, open a document (in the editor beside the library from 1024 px on,
// as the route doc/[id] below), the file side (r12c/p16c: import Markdown files, save a document as .md) and the dialog state
// (menu of a document, the deletion question, the picker „An Aufgabe hängen“).

import { router } from 'expo-router';
import { Dimensions } from 'react-native';
import { create } from 'zustand';

import { DOCUMENT_SIZE, deleteDocumentPrompt, linksOfDocument } from '@/core/domain/documents';
import { passesFilter } from '@/core/domain/documentSearch';
import { errorMessage } from '@/core/domain/errors';
import { importRejectionNote, importResultText, planMarkdownImport, withMarkdownEnding } from '@/core/domain/markdownImport';
import type { DocumentKind, Id } from '@/core/domain/types';
import { sidePlacement } from '@/core/layout/breakpoints';
import { FileAccessUnavailableError, fileSaveMode, MARKDOWN_IMPORT_ACCEPT, MIME, pickTextFiles, safeDownloadName, saveTextFile } from '@/platform/files';
import { canAddDocument, LIMIT_HEADLINES, PROTOTYPE_TIER } from '@/platform/purchases';
import { enterView, registerTransientLayer } from '@/ui/app/viewMemory';
import { VIEW_PATH } from '@/ui/app/views';
import type { MenuAnchor } from '@/ui/common/ContextMenu';
import { useAppStore } from '@/ui/state/appStore';
import { type EditorIntent, useLibraryUi } from '@/ui/state/libraryUi';

/** The library's visible order (set by the list, read by the keys and the deletion): not state – nothing renders for it. */
let visibleOrder: readonly Id[] = [];
export function setLibraryOrder(ids: readonly Id[]): void {
  visibleOrder = ids;
}
export function libraryOrder(): readonly Id[] {
  return visibleOrder;
}

/**
 * Is the window wide enough for the editor beside the library (else documents open as the route doc/[id])? r14-fo (E11): never in
 * the phone's operation (below 500 px high either). Without a size: the window now.
 */
export function editorBeside(windowWidth?: number, windowHeight?: number): boolean {
  const now = Dimensions.get('window');
  return sidePlacement('persistent', windowWidth ?? now.width, windowHeight ?? now.height) === 'inflow';
}

/** The address follows the open document (set by the screen's routed selection; below 1024 px it pushes the route). */
let routedSelect: ((id?: Id) => void) | undefined;
export function setLibrarySelect(fn: ((id?: Id) => void) | undefined): void {
  routedSelect = fn;
}

/** Opens a document: selects it (?doc=, or the route below 1024 px) and asks its editor for writing or the title, if wanted. */
export function openDocument(id: Id, intent?: EditorIntent): void {
  const ui = useLibraryUi.getState();
  if (intent) ui.request(id, intent);
  if (routedSelect) routedSelect(id);
  else {
    ui.select(id);
    router.push({ pathname: '/doc/[id]', params: { id } });
  }
}

/** „+ Dokument“, „+ Notiz“, N: a new empty one, selected, its title open for typing (requirement 3). */
export async function createAndOpen(kind: DocumentKind): Promise<Id | undefined> {
  const id = await useAppStore.getState().createDocument({ kind });
  if (id) openDocument(id, 'title');
  return id;
}

/** Strg/Cmd+D and „Duplizieren“: a copy, opened. */
export async function duplicateAndOpen(id: Id): Promise<Id | undefined> {
  const copy = await useAppStore.getState().duplicateDocument(id);
  if (copy) openDocument(copy);
  return copy;
}

/**
 * „Importieren“ (r12c/p16c requirement 1): Markdown and text files → one document each, all in one undo step with the toast
 * „n Dokumente importiert“ (+ what was left out: over 200 kB, no text file, beyond the limits of one import). A single file opens;
 * several open the first beside the editor (from 1024 px), on the phone the list shows them on top. A filter or search that would
 * hide the new documents is reset – the user sees what came in.
 */
export async function importMarkdownFiles(): Promise<void> {
  const store = useAppStore.getState();
  let picked: Awaited<ReturnType<typeof pickTextFiles>>;
  try {
    // files over the size limit are not even read
    picked = await pickTextFiles(MARKDOWN_IMPORT_ACCEPT, DOCUMENT_SIZE);
  } catch (e) {
    store.showToast(e instanceof FileAccessUnavailableError ? e.message : `Dateien nicht lesbar: ${errorMessage(e)}`);
    return;
  }
  if (picked.length === 0) return; // cancelled
  const plan = planMarkdownImport(picked);
  const note = importRejectionNote(plan.rejected);
  if (plan.documents.length === 0) {
    store.showToast(importResultText(0, note));
    return;
  }
  const ids = await store.importDocuments(plan.documents, note);
  if (ids.length === 0) return; // refused (the store told why)
  const ui = useLibraryUi.getState();
  if (!passesFilter({ id: ids[0], kind: 'document' }, ui.filter, new Set())) ui.setFilter('all');
  ui.clearSearch(); // also text typed within the debounce, not yet in `query`
  if (ids.length === 1 || editorBeside()) openDocument(ids[0]);
}

/**
 * „Als .md speichern“ (r12c/p16c requirement 2; library menu, chip menu, editor „⋯“): the text as a file named after the title
 * (`safeDownloadName(title).md`) – web download, native share sheet (saveTextFile). The web toast says the download started
 * (the browser does not report whether it was kept); the share sheet is its own feedback.
 */
export async function exportDocument(id: Id): Promise<void> {
  const store = useAppStore.getState();
  try {
    const doc = await store.documentForExport(id);
    if (!doc) return;
    const name = withMarkdownEnding(safeDownloadName(doc.title));
    await saveTextFile(name, doc.markdown, MIME.markdown);
    if (fileSaveMode === 'download') store.showToast(`„${name}“ – Download gestartet`);
  } catch (e) {
    store.showToast(e instanceof FileAccessUnavailableError ? e.message : `Speichern fehlgeschlagen: ${errorMessage(e)}`);
  }
}

interface DocumentDialogsState {
  /**
   * The menu of a document (right click, „⋯“, long press). With `itemId` it is the menu of a document chip in the details of that
   * item (r12c/p16b1): rename in place, open in „Editor & Dateien“, hang on further tasks, order, unhang, delete.
   */
  menu: { docId: Id; anchor: MenuAnchor; itemId?: Id } | undefined;
  /** The deletion question of a document on items or pinboards. */
  ask: { docId: Id; text: string; anchor: MenuAnchor | undefined } | undefined;
  /** The picker „An Aufgabe hängen“ of a document. */
  picker: { docId: Id } | undefined;
  /**
   * The picker „Aus Dateien“ of an item (r12c/p16b1): documents of the library to hang on it; or of a pinboard (r12c/p17b
   * requirement 2 „+ Dokument (Bibliothek-Picker)“): documents to lay on it, from the world point `at` on.
   */
  docPicker: { itemId: Id } | { canvasId: Id; at: { x: number; y: number } } | undefined;
  /** The document chip being renamed in place in the details of an item (the chip menu's „Umbenennen“). */
  renameChip: { itemId: Id; docId: Id } | undefined;
  /** The phone's „+“ menu: Dokument | Notiz. */
  newMenu: MenuAnchor | undefined;
  showMenu(docId: Id, anchor: MenuAnchor, itemId?: Id): void;
  hideMenu(): void;
  hideAsk(): void;
  openPicker(docId: Id): void;
  closePicker(): void;
  openDocPicker(itemId: Id): void;
  openCanvasDocPicker(canvasId: Id, at: { x: number; y: number }): void;
  closeDocPicker(): void;
  setRenameChip(target: { itemId: Id; docId: Id } | undefined): void;
  showNewMenu(anchor: MenuAnchor): void;
  hideNewMenu(): void;
}

export const useDocumentDialogs = create<DocumentDialogsState>((set) => ({
  menu: undefined,
  ask: undefined,
  picker: undefined,
  docPicker: undefined,
  renameChip: undefined,
  newMenu: undefined,
  showMenu: (docId, anchor, itemId) => set({ menu: itemId ? { docId, anchor, itemId } : { docId, anchor } }),
  hideMenu: () => set({ menu: undefined }),
  hideAsk: () => set({ ask: undefined }),
  openPicker: (docId) => set({ picker: { docId } }),
  closePicker: () => set({ picker: undefined }),
  openDocPicker: (itemId) => set({ docPicker: { itemId } }),
  openCanvasDocPicker: (canvasId, at) => set({ docPicker: { canvasId, at } }),
  closeDocPicker: () => set({ docPicker: undefined }),
  setRenameChip: (target) => set({ renameChip: target }),
  showNewMenu: (anchor) => set({ newMenu: anchor }),
  hideNewMenu: () => set({ newMenu: undefined }),
}));

// a view switch closes the document menus, the question and the pickers (r12fs/fs5, W10); a chip renamed in place stays (an edit)
registerTransientLayer(() => {
  const d = useDocumentDialogs.getState();
  if (d.menu || d.ask || d.picker || d.docPicker || d.newMenu) useDocumentDialogs.setState({ menu: undefined, ask: undefined, picker: undefined, docPicker: undefined, newMenu: undefined });
});

/**
 * May one more document hang on this item? The free limit `documentsPerItem` only through canAddDocument (r12c/p16b1 requirement
 * 1; the prototype's entitlement is Pro – no paywall): at the limit a toast names it and nothing is linked.
 */
export function mayAddDocument(itemId: Id): boolean {
  const s = useAppStore.getState();
  if (canAddDocument(PROTOTYPE_TIER, s.docCountByItem.get(itemId) ?? 0)) return true;
  s.showToast(LIMIT_HEADLINES.documentsPerItem);
  return false;
}

/** Hangs a document on an item within the limit (picker rows, „Aus Dateien“). */
export function linkWithinLimit(itemId: Id, docId: Id): Promise<boolean> {
  if (!mayAddDocument(itemId)) return Promise.resolve(false);
  return useAppStore.getState().linkDocument(itemId, docId);
}

/** Moves a document from one item to another within the target's limit (a chip released with Alt, r12c/p16b2). */
export function moveWithinLimit(fromItemId: Id, toItemId: Id, docId: Id): Promise<boolean> {
  if (!mayAddDocument(toItemId)) return Promise.resolve(false);
  return useAppStore.getState().moveDocument(fromItemId, toItemId, docId);
}

/**
 * „In Dateien öffnen“ (the chip menu, r12c/p16b1): beside the library (from 1024 px) the view „Editor & Dateien“ opens with the
 * document; below, the route doc/[id] lies over the current view. The view left keeps its state (r12fs/fs5, V284).
 */
export function openInLibrary(id: Id): void {
  useLibraryUi.getState().select(id);
  if (editorBeside()) {
    enterView('library');
    router.navigate({ pathname: VIEW_PATH.library, params: { doc: id } });
  } else router.push({ pathname: '/doc/[id]', params: { id } });
}

/** The neighbour that takes the selection when the open document goes: the next in the list, else the one before. */
function neighbourOf(id: Id): Id | undefined {
  const order = visibleOrder;
  const i = order.indexOf(id);
  if (i < 0) return undefined;
  return order[i + 1] ?? order[i - 1];
}

/**
 * Deletes now (after the question, or without one): the open document hands the selection to its neighbour in the list – beside
 * the editor that one opens; on the library page (below 1024 px) only the highlight moves (no route of another document opens).
 */
export function deleteNow(id: Id): void {
  const ui = useLibraryUi.getState();
  const next = ui.selectedDocId === id ? neighbourOf(id) : undefined;
  void useAppStore.getState().deleteDocument(id);
  if (ui.selectedDocId !== id) return;
  if (routedSelect && editorBeside()) routedSelect(next);
  else ui.select(next);
}

/**
 * The one deletion rule (requirement 3; Konzept §15): a document on no item and no pinboard goes at once with an undo toast; one
 * that hangs on items or lies on pinboards asks first and names how many („Hängt an 2 Aufgaben … – trotzdem löschen?“).
 */
export function deleteByRule(id: Id, anchor?: MenuAnchor): void {
  const s = useAppStore.getState();
  if (!s.docIndex.has(id)) return;
  const items = linksOfDocument(s.docLinks, id).length;
  // r12c/p17b: the pinboards it lies on count too (a card of it on each)
  let canvases = 0;
  for (const cards of s.canvasCards.values()) for (const c of cards.values()) if (c.kind !== 'item' && c.refId === id) {
    canvases += 1;
    break;
  }
  const question = deleteDocumentPrompt(items, canvases);
  if (question) useDocumentDialogs.setState({ ask: { docId: id, text: question, anchor } });
  else deleteNow(id);
}
