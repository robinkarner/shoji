// The pinboard's page actions and menus (r12c/p17b requirement 2, declared through useViewActions). Renders the menus and the
// small name and delete dialogs; nothing renders while the view pans.
// r13-gk2 (Robin N187 „Also die Menüleiste oben ist Katastrophe“; docs/runde13/n187/SPEZ.md §6.1): what only the pinboard can do
// lives on its surface – the pinboard's name with its list at the top left, the tools (Auswählen, Notiz, Dokument, Bild) at the
// bottom, the zoom at the bottom right (CanvasToolbar.tsx). The logic stays here and in canvasActions – choosing, renaming,
// creating and deleting a pinboard, the zoom's menu, „Einpassen“ –, only the buttons moved: the islands ask for a menu through
// canvasUi (`pageMenu`), this component shows it.
// r13-gk3 (Robin N187 „Macht da einfach ein Standard-Einstellungsmenü, das sich pro Seite einfach ändert, ganz rechts“; SPEZ §3.2):
// the pinboard's menu „Ansicht“ opens from the bar's one menu button – „Als Liste zeigen“, „Alles zeigen“, at the touch „Mehrere
// auswählen“, the side of the details (from 768 px), cards without a target; on the phone first „Pinnwand · <Name> ›“ with the
// pinboards as a submenu (choose, new, rename, delete; R13-GK2-B4 b: the chip left the bar). The look is the one of every page's
// menu (ViewMenu: ViewMenuFrame, viewMenuEntries). The tools stand on the surface on the phone too and replace the floating „+“
// (R5-E7). Überholt durch N187: `Allgemein ▾ · 86 % ▾ · Liste · Notiz · Dokument … · (touch: Auswählen)` im Reiter der Kopfzeile
// (fs6), danach „Ansicht ▾ · Liste“ und am Handy der Chip der Pinnwand-Wahl (r13-gk2), die Gruppe „Details“ mit zwei Zeilen (r13-kz1).
// r12fs/fs8 (Anf. 1, W11): the question before deleting a pinboard is the one ConfirmDialog.

import { Maximize, Pencil, Plus, SquareDashedMousePointer, Trash2, ZoomIn } from 'lucide-react-native';
import { useMemo, useRef, useState } from 'react';
import { Modal, Platform, StyleSheet, useWindowDimensions, View } from 'react-native';

import { ZOOM_PRESETS, zoomLabel } from '@/core/canvas/camera';
import { islandAround } from '@/core/canvas/islands';
import { ACTION_NAMES } from '@/core/domain/menuText';
import type { Id } from '@/core/domain/types';
import { TITLE_MAX } from '@/core/domain/validate';
import { canvasMenuRows, VIEW_MENU_LABEL } from '@/core/layout/viewMenu';
import { useViewActions, VIEW_MENU_ACTION, type ViewAction } from '@/ui/app/viewActions';
import { PinboardIcon } from '@/ui/app/ViewIcons';
import { ViewMenuFrame, viewMenuEntries } from '@/ui/app/ViewMenu';
import { usePopupFocus } from '@/ui/board/popupFocus';
import { Text } from '@/ui/common/AppText';
import { Chip } from '@/ui/common/Chip';
import { ConfirmDialog } from '@/ui/common/ConfirmDialog';
import { usePhoneLayout } from '@/ui/common/usePhoneLayout';
import { ContextMenu, type ContextMenuEntry, ContextMenuTitle, type MenuAnchor, type SubmenuRow } from '@/ui/common/ContextMenu';
import { Field } from '@/ui/common/Field';
import { isTouchPointer } from '@/ui/common/IconButton';
import { ALL_ORIENTATIONS, MOD_KEY } from '@/ui/common/platformProps';
import { Scrim } from '@/ui/common/Scrim';
import { useScrimGuard } from '@/ui/common/scrimGuard';
import { useEscapeLayer } from '@/ui/common/useKeyboardShortcuts';
import { useAppStore } from '@/ui/state/appStore';
import { useSelectionEdge } from '@/ui/state/panelSidePref';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import { useTheme } from '@/ui/theme/useTheme';

import { chooseAllFromMenu, chooseNone, fitView, zoomTo } from './canvasActions';
import { type PageMenuRequest, useCanvasUi } from './canvasUi';
import { chooseCanvas } from './canvasViewStore';

/** The window rectangle of a pressed button (a menu anchors below it; where there is no room, above). */
export function menuAnchorOf(node: View | null, then: (a: MenuAnchor) => void): void {
  if (!node) return;
  if (Platform.OS === 'web') {
    const r = (node as unknown as HTMLElement).getBoundingClientRect?.();
    if (r) then({ button: { x: r.left, y: r.top, width: r.width, height: r.height } });
    return;
  }
  node.measureInWindow((x, y, width, height) => then({ button: { x, y, width, height } }));
}

/** Asks for a menu of the page under (or above) the pressed button. */
export function openPageMenu(kind: PageMenuRequest['kind'], node: View | null): void {
  menuAnchorOf(node, (anchor) => useCanvasUi.getState().showPageMenu({ kind, anchor }));
}

const closePageMenu = () => useCanvasUi.getState().showPageMenu(undefined);
/** The menus' width. */
const MENU_W = 264;
/** The head of the free area's menu: the pinboard's name, one line (ContextMenuTitle, as the card menu's). */
const FREE_TITLE_H = 26;

type Dialog = { kind: 'rename'; id: Id } | { kind: 'new' } | { kind: 'delete'; id: Id };

export function CanvasTabActions({ canvasId }: { canvasId: Id }) {
  // r14-fo (E11): the phone's operation also across below 500 px high
  const phone = usePhoneLayout();
  const touch = isTouchPointer();
  const open = useCanvasUi((s) => s.pageMenu?.kind === 'view');
  const [dialog, setDialog] = useState<Dialog | undefined>(undefined);

  // the bar's menu button opens the menu „Ansicht“ (no dot: the pinboard hides nothing)
  const actions = useMemo((): ViewAction[] => [{ key: VIEW_MENU_ACTION, kind: 'menu', active: open, accessibilityLabel: VIEW_MENU_LABEL, onPress: (node) => openPageMenu('view', node) }], [open]);
  useViewActions('canvas', actions);

  return (
    <>
      <CanvasMenus canvasId={canvasId} onDialog={setDialog} phone={phone} touch={touch} />
      {dialog && dialog.kind !== 'delete' ? <CanvasDialog dialog={dialog} onClose={() => setDialog(undefined)} /> : null}
      <CanvasDeleteQuestion id={dialog?.kind === 'delete' ? dialog.id : undefined} onClose={() => setDialog(undefined)} />
    </>
  );
}

/** The question before a pinboard goes with its cards (the documents stay; r12fs/fs8 Anf. 1: the one ConfirmDialog, G7). */
function CanvasDeleteQuestion({ id, onClose }: { id: Id | undefined; onClose: () => void }) {
  const title = useAppStore((s) => (id ? s.canvases.find((c) => c.id === id)?.title : undefined));
  const count = useAppStore((s) => (id ? (s.canvasCards.get(id)?.size ?? 0) : 0));
  const remove = async () => {
    if (!id) return;
    onClose();
    chooseNone();
    await useAppStore.getState().deleteCanvas(id);
  };
  return (
    <ConfirmDialog
      open={!!id && title !== undefined}
      title={`„${title ?? ''}“ löschen?`}
      text={count === 1 ? '1 Karte geht mit. Notizen, Dokumente und Elemente bleiben.' : `${count} Karten gehen mit. Notizen, Dokumente und Elemente bleiben.`}
      confirmLabel="Löschen"
      onConfirm={() => void remove()}
      onCancel={onClose}
    />
  );
}

/** The pinboards: choose one, a new one, rename or delete this one (the island's menu; on the phone a submenu of „Ansicht“). */
function pinboardRows(canvases: readonly { id: Id; title: string }[], canvasId: Id, onDialog: (d: Dialog) => void): SubmenuRow[] {
  // r14-mw (E23): rows of a submenu on the phone – none opens a submenu of its own
  const rows: SubmenuRow[] = canvases.map((c) => ({
    key: `c-${c.id}`,
    Icon: PinboardIcon,
    label: c.title,
    checked: c.id === canvasId,
    onPress: () => {
      if (c.id === canvasId) return;
      chooseNone();
      chooseCanvas(c.id);
    },
  }));
  rows.push({ key: 'new', Icon: Plus, label: 'Neue Pinnwand …', ruleBefore: true, onPress: () => onDialog({ kind: 'new' }) });
  rows.push({ key: 'rename', Icon: Pencil, label: 'Umbenennen …', onPress: () => onDialog({ kind: 'rename', id: canvasId }) });
  rows.push({ key: 'delete', Icon: Trash2, label: 'Pinnwand löschen …', danger: true, onPress: canvases.length > 1 ? () => onDialog({ kind: 'delete', id: canvasId }) : undefined });
  return rows;
}

/**
 * The page's menus (canvasUi `pageMenu`): the pinboards (the island at the top left), the zoom (50 / 100 / 200 % and
 * „Einpassen“), „Ansicht“ (the bar's menu button; the look of every page's menu, SPEZ §3) and the one of the free area (r14-pt, E61:
 * „Alle auswählen“; a finger held there, a right click).
 */
function CanvasMenus({ canvasId, onDialog, phone, touch }: { canvasId: Id; onDialog: (d: Dialog) => void; phone: boolean; touch: boolean }) {
  const theme = useTheme();
  const menu = useCanvasUi((s) => s.pageMenu);
  const canvases = useAppStore((s) => s.canvases);
  const title = useAppStore((s) => s.canvases.find((c) => c.id === canvasId)?.title ?? 'Pinnwand');
  const listMode = useCanvasUi((s) => s.listMode);
  const selectMode = useCanvasUi((s) => s.selectMode);
  // the placeholders of this pinboard (cards whose target a sync removed): only read while „Ansicht“ is open
  const orphans = useAppStore((s) => (menu?.kind === 'view' ? s.orphanCards(canvasId).length : 0));
  // r14-pt: „Alle auswählen“ has something to choose – only read while a menu with it is open
  const cardCount = useAppStore((s) => (menu?.kind === 'view' || menu?.kind === 'free' ? (s.canvasCards.get(canvasId)?.size ?? 0) : 0));
  // the side of the pinboard's details (one string – a choice renders the menu, it stays open)
  const side = useSelectionEdge('canvas');
  const entries = useMemo<ContextMenuEntry[]>(() => {
    if (!menu) return [];
    if (menu.kind === 'zoom') {
      return [
        ...ZOOM_PRESETS.map((z) => ({ key: `z${z}`, Icon: ZoomIn, label: zoomLabel(z), onPress: () => zoomTo(z) })),
        { key: 'fit', Icon: Maximize, label: 'Einpassen', hint: '1', ruleBefore: true, onPress: () => fitView() },
      ];
    }
    if (menu.kind === 'canvas') return pinboardRows(canvases, canvasId, onDialog);
    // r14-pt (E61): the free area (a finger held there, a right click) – it acts as Strg+A
    if (menu.kind === 'free') return [{ key: 'choose-all', Icon: SquareDashedMousePointer, label: ACTION_NAMES.chooseAll, hint: touch ? undefined : `${MOD_KEY}+A`, onPress: cardCount > 0 ? chooseAllFromMenu : undefined }];
    // „Ansicht“ (SPEZ §3.2): at the touch every tap adds or takes out a card while „Mehrere auswählen“ is on (17b requirement 6;
    // the tool „Auswählen“ of the surface is the plain one); in „Liste“ there is no view to fit and nothing to select
    const rows = canvasMenuRows({
      pinboard: phone ? title : undefined,
      listMode,
      selectMany: touch ? { on: selectMode } : undefined,
      selectAll: { some: cardCount > 0, hint: touch ? undefined : `${MOD_KEY}+A` },
      panelSide: phone ? undefined : side,
      orphans,
      fitKey: touch ? undefined : '1',
    });
    return viewMenuEntries(rows, theme, {
      panelView: 'canvas',
      toggleList: () => useCanvasUi.getState().setListMode(!useCanvasUi.getState().listMode),
      pinboards: phone ? pinboardRows(canvases, canvasId, onDialog) : undefined,
      command: (key) => {
        if (key === 'fit') fitView();
        else if (key === 'selectMany') useCanvasUi.getState().setSelectMode(!useCanvasUi.getState().selectMode);
        else if (key === 'selectAll') chooseAllFromMenu();
        else if (key === 'orphans') {
          const ids = useAppStore.getState().orphanCards(canvasId).map((c) => c.id);
          if (ids.length) void useAppStore.getState().removeCards(ids);
        }
      },
    });
  }, [menu, canvases, canvasId, title, orphans, cardCount, onDialog, phone, touch, listMode, selectMode, side, theme]);
  // the pinboards' list under the island at the top left starts at the island's left edge, MENU_GAP below it (r14-kw, P63; until then
  // at the button inside the island: 5 px to the right and 1 px below the frame)
  const anchor = useMemo<MenuAnchor | undefined>(() => {
    if (!menu || menu.kind !== 'canvas' || !('button' in menu.anchor)) return menu?.anchor;
    return { button: islandAround(menu.anchor.button), align: 'start' };
  }, [menu]);
  if (menu?.kind === 'view') {
    const button = 'button' in menu.anchor ? menu.anchor.button : null;
    return <ViewMenuFrame view="canvas" anchor={button} entries={entries} onClose={closePageMenu} />;
  }
  const free = menu?.kind === 'free';
  return (
    <ContextMenu
      open={!!menu}
      anchor={anchor}
      onClose={closePageMenu}
      label={menu?.kind === 'zoom' ? 'Zoom' : free ? `Pinnwand: ${title}` : 'Pinnwände'}
      title={free ? <ContextMenuTitle text={title} /> : undefined}
      titleHeight={free ? FREE_TITLE_H : 0}
      entries={entries}
      width={MENU_W}
      focusFirst={!menu?.held}
    />
  );
}

const DIALOG_W = 340;
const DIALOG_TITLE = 'canvas-dialog-title';

/** Rename or a new pinboard (a name); the question before deleting one is CanvasDeleteQuestion. */
function CanvasDialog({ dialog, onClose }: { dialog: Exclude<Dialog, { kind: 'delete' }>; onClose: () => void }) {
  const theme = useTheme();
  const { width: vw, height: vh } = useWindowDimensions();
  const current = useAppStore((s) => ('id' in dialog ? s.canvases.find((c) => c.id === dialog.id) : undefined));
  const [name, setName] = useState(dialog.kind === 'rename' ? (current?.title ?? '') : '');
  const panelRef = useRef<View>(null);
  useEscapeLayer(true, onClose);
  usePopupFocus(true, panelRef, { initial: 'input', returnTo: null });
  const closeFromScrim = useScrimGuard(true, onClose);
  const width = Math.min(DIALOG_W, vw - 16);
  const left = (vw - width) / 2;
  const top = Math.max(24, vh / 4);
  const submit = async () => {
    const s = useAppStore.getState();
    const t = name.trim();
    if (!t) return;
    onClose();
    if (dialog.kind === 'rename') await s.renameCanvas(dialog.id, t);
    else {
      const id = await s.createCanvas(t);
      if (id) {
        chooseNone();
        chooseCanvas(id);
      }
    }
  };
  const heading = dialog.kind === 'rename' ? 'Pinnwand umbenennen' : 'Neue Pinnwand';
  return (
    <Modal visible transparent animationType="none" supportedOrientations={ALL_ORIENTATIONS} onRequestClose={Platform.OS === 'web' ? undefined : onClose}>
      <Scrim onPress={closeFromScrim} label="Dialog schließen" />
      <View ref={panelRef} role="dialog" aria-modal aria-labelledby={DIALOG_TITLE} style={[styles.panel, { left, top, width, backgroundColor: theme.c.surface, borderColor: theme.c.border, boxShadow: theme.c.shadow2 }]}>
        <Text nativeID={DIALOG_TITLE} numberOfLines={2} style={[styles.title, { fontFamily: FONT.uiSemibold, color: theme.c.ink }]}>
          {heading}
        </Text>
        <Field theme={theme} value={name} onChangeText={(v) => setName(Array.from(v).slice(0, TITLE_MAX).join(''))} placeholder="Name der Pinnwand" accessibilityLabel="Name der Pinnwand" autoFocus onSubmitEditing={() => void submit()} />
        <View style={styles.buttons}>
          <Chip label="Abbrechen" theme={theme} onPress={onClose} />
          <Chip label={dialog.kind === 'new' ? 'Anlegen' : 'Umbenennen'} theme={theme} onPress={() => void submit()} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  panel: { position: 'absolute', padding: 14, gap: 10, borderWidth: 1, borderRadius: RADIUS.surface },
  title: { fontSize: TYPE.control, lineHeight: LINE.control },
  buttons: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
});
