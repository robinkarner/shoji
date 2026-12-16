// The dialogs of a document (r12c/p16a requirements 2 and 3), mounted once at the app root like the item menu: the menu (right
// click on a library row, its „⋯“, a long press, the editor's „⋯“) with Umbenennen, Duplizieren, An Aufgabe hängen … and Löschen,
// the question of the one deletion rule („Hängt an 2 Aufgaben – trotzdem löschen?“: „Abbrechen“ has the focus, the safe choice;
// Esc closes) and the picker „An Aufgabe hängen“. r12c/p16c: „Als .md speichern“ in both menus. r12c/p16b1: the menu of a document
// chip in an item's details (chipEntries) and the picker „Aus Dateien“ (DocumentPicker). r12c/p17c: „Auf Pinnwand legen …“ in
// both menus (the choice of the pinboard; the user stays where they are, placeOnCanvas.ts).

import { ArrowLeft, ArrowRight, Copy, Download, ExternalLink, FilePlus, Paperclip, Pencil, StickyNotePlus, Trash2, Unlink } from 'lucide-react-native';
import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';

import { movedInOrder } from '@/core/domain/documents';
import type { Id } from '@/core/domain/types';
import { IN_LIBRARY, OPEN_IN_LIBRARY } from '@/core/domain/viewNames';
import { placeOnCanvasRow } from '@/ui/canvas/placeOnCanvas';
import { ConfirmDialog } from '@/ui/common/ConfirmDialog';
import { ContextMenu, type ContextMenuItem, ContextMenuTitle, type MenuAnchor } from '@/ui/common/ContextMenu';
import { isTouchPointer } from '@/ui/common/IconButton';
import { useAppStore } from '@/ui/state/appStore';

import { DocumentPickerHost } from './DocumentPicker';
import { ItemPickerHost } from './ItemPicker';
import { createAndOpen, deleteByRule, deleteNow, duplicateAndOpen, exportDocument, openDocument, openInLibrary, useDocumentDialogs } from './libraryActions';

const MENU_W = 248;
const TITLE_H = 26;

/**
 * The menu of a document chip in an item's details (r12c/p16b1 requirement 1): Umbenennen (in place, in the chip), In Dateien
 * öffnen, An weitere Aufgabe hängen …, the order by arrows (reorderItemDocuments; dimmed at the ends), Lösen (the document stays in
 * the library) and Löschen (the one deletion rule – the document hangs on this task at least, so it always asks and counts).
 */
function chipEntries(docId: Id, itemId: Id, order: readonly Id[], anchor: MenuAnchor | undefined): ContextMenuItem[] {
  const left = movedInOrder(order, docId, -1);
  const right = movedInOrder(order, docId, 1);
  const reorder = (ids: Id[] | undefined) => (ids ? () => void useAppStore.getState().reorderItemDocuments(itemId, ids) : undefined);
  return [
    { key: 'rename', Icon: Pencil, label: 'Umbenennen', onPress: () => useDocumentDialogs.getState().setRenameChip({ itemId, docId }) },
    { key: 'open', Icon: ExternalLink, label: OPEN_IN_LIBRARY, onPress: () => openInLibrary(docId) },
    { key: 'link', Icon: Paperclip, label: 'An Aufgabe hängen …', onPress: () => useDocumentDialogs.getState().openPicker(docId) },
    placeOnCanvasRow('doc', docId),
    { key: 'export', Icon: Download, label: 'Als .md speichern', onPress: () => void exportDocument(docId) },
    { key: 'left', Icon: ArrowLeft, label: 'Nach links', ruleBefore: true, onPress: reorder(left) },
    { key: 'right', Icon: ArrowRight, label: 'Nach rechts', onPress: reorder(right) },
    { key: 'unlink', Icon: Unlink, label: 'Lösen', hint: 'bleibt erhalten', accessibilityLabel: `Lösen – das Dokument bleibt ${IN_LIBRARY}`, ruleBefore: true, onPress: () => void useAppStore.getState().unlinkDocument(itemId, docId) },
    { key: 'delete', Icon: Trash2, label: 'Löschen', danger: true, onPress: () => deleteByRule(docId, anchor) },
  ];
}

function DocumentMenuHost() {
  const request = useDocumentDialogs((s) => s.menu);
  const hide = useDocumentDialogs((s) => s.hideMenu);
  const title = useAppStore((s) => (request ? s.docIndex.get(request.docId)?.title : undefined));
  const docId = request?.docId;
  const itemId = request?.itemId;
  // the chip's order (only while a chip's menu is open; a reorder shows at once in the arrows)
  const order = useAppStore(useShallow((s) => (itemId ? (s.docLinks.get(itemId) ?? []).map((l) => l.documentId) : [])));
  const entries = useMemo<ContextMenuItem[]>(() => {
    if (!docId) return [];
    if (itemId) return chipEntries(docId, itemId, order, request?.anchor);
    return [
      { key: 'rename', Icon: Pencil, label: 'Umbenennen', onPress: () => openDocument(docId, 'title') },
      { key: 'duplicate', Icon: Copy, label: 'Duplizieren', hint: 'Strg+D', onPress: () => void duplicateAndOpen(docId) },
      { key: 'link', Icon: Paperclip, label: 'An Aufgabe hängen …', onPress: () => useDocumentDialogs.getState().openPicker(docId) },
      placeOnCanvasRow('doc', docId),
      { key: 'export', Icon: Download, label: 'Als .md speichern', onPress: () => void exportDocument(docId) },
      { key: 'delete', Icon: Trash2, label: 'Löschen', hint: 'Entf', danger: true, ruleBefore: true, onPress: () => deleteByRule(docId, request?.anchor) },
    ];
  }, [docId, itemId, order, request?.anchor]);
  const open = !!request && title !== undefined;
  return (
    <ContextMenu
      open={open}
      anchor={request?.anchor}
      onClose={hide}
      label={title ? `Dokument: ${title}` : 'Dokument'}
      title={title ? <ContextMenuTitle text={title} /> : undefined}
      titleHeight={TITLE_H}
      width={MENU_W}
      entries={entries}
    />
  );
}

/**
 * „+ Neu ▾“ in the head of the file list (r13-gk2, N187, SPEZ §7): Neues Dokument (N) · Neue Notiz – in every width. The import of
 * Markdown files stays a button of the top bar until GK3 (then a row of the menu „Ansicht“). Überholt durch N187: das „+“ der
 * Handy-Kopfzeile mit „Markdown importieren …“ als dritter Zeile.
 */
const newEntries = (keys: boolean): ContextMenuItem[] => [
  // the key N only where there is a keyboard to press it
  { key: 'doc', Icon: FilePlus, label: 'Neues Dokument', hint: keys ? 'N' : undefined, onPress: () => void createAndOpen('document') },
  { key: 'note', Icon: StickyNotePlus, label: 'Neue Notiz', onPress: () => void createAndOpen('note') },
];
const NEW_ENTRIES_KEYS = newEntries(true);
const NEW_ENTRIES_TOUCH = newEntries(false);

function NewMenuHost() {
  const anchor = useDocumentDialogs((s) => s.newMenu);
  const hide = useDocumentDialogs((s) => s.hideNewMenu);
  return <ContextMenu open={!!anchor} anchor={anchor} onClose={hide} label="Neu" width={MENU_W} entries={isTouchPointer() ? NEW_ENTRIES_TOUCH : NEW_ENTRIES_KEYS} />;
}

/** The question of the one deletion rule (16a Anf. 3; since r12fs/fs8 through the one ConfirmDialog, G7). */
function DeleteQuestion() {
  const ask = useDocumentDialogs((s) => s.ask);
  const hide = useDocumentDialogs((s) => s.hideAsk);
  const title = useAppStore((s) => (ask ? s.docIndex.get(ask.docId)?.title : undefined));
  const remove = () => {
    if (!ask) return;
    hide();
    deleteNow(ask.docId);
  };
  return <ConfirmDialog open={!!ask && title !== undefined} title={`„${title ?? ''}“ löschen?`} text={ask?.text ?? ''} confirmLabel="Löschen" onConfirm={remove} onCancel={hide} anchor={ask?.anchor} />;
}

/** Menu, deletion question and picker of documents (app root). */
export function DocumentDialogsHost() {
  return (
    <>
      <DocumentMenuHost />
      <NewMenuHost />
      <DeleteQuestion />
      <ItemPickerHost />
      <DocumentPickerHost />
    </>
  );
}
