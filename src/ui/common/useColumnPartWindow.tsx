// A place's own host of the window of a column's part (r14-kf, Auftrag runde14-1.0.2-teil-c Paket KF, E33; taken out of the
// details' links in r14-kr2, E57 (2), for the second place – the calendar's tray; r14-kg1, ME15: the details' links are gone, the
// column head's menu is the other host, ColumnMenuHost): the window's state lives where it was opened –
// not in ColumnSlotsDialog nor useColumnPopover, which hang only in the board's edit mode (a second host on that store opened two
// windows). One window of a column at a time: opening here closes the edit mode's, and the edit mode's opening closes this one.
// The place says where the window stands (`place`, called when it opens and measured again on every new window size and whenever
// `form` changes); the window goes with its column. Esc and „Fertig“ (the sheet's „Schließen“) close it, the focus goes back to what
// opened it (web).

import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { Platform, useWindowDimensions, type View } from 'react-native';

import type { Id } from '@/core/domain/types';
import type { ColumnPart } from '@/core/layout/columnEditor';
import type { AnchorRect } from '@/core/layout/menuPlacement';
import { ColumnPartWindow } from '@/ui/common/ColumnPartWindow';
import type { PartPlacement } from '@/ui/common/PartWindowFrame';
import { useEscapeLayer } from '@/ui/common/useKeyboardShortcuts';
import { useAppStore } from '@/ui/state/appStore';
import { useColumnPopover } from '@/ui/state/itemUi';
import { loadSlotKindsIntro } from '@/ui/state/slotKindsIntro';

/** The window from below (the phone's layout, the calendar's drawer). */
export const PART_SHEET: PartPlacement = { kind: 'sheet' };

/** The window rectangle of a view (web: the DOM box; natively measureInWindow). */
export function measureView(node: View | null, done: (rect: AnchorRect) => void): void {
  if (!node) return;
  if (Platform.OS === 'web') {
    const r = (node as unknown as HTMLElement).getBoundingClientRect?.();
    if (r) done({ x: r.left, y: r.top, width: r.width, height: r.height });
    return;
  }
  node.measureInWindow((x, y, width, height) => done({ x, y, width, height }));
}

/**
 * Beside a tall panel (the details, the tray) at the height of what opened it (`trigger`); the room begins at the panel's top, under
 * the head bar, and ends at the window's bottom.
 */
export function placeBesidePanel(panel: View | null, trigger: View | null, windowHeight: number, done: (placement: PartPlacement) => void): void {
  measureView(panel, (rect) => measureView(trigger, (near) => done({ kind: 'element', element: rect, room: { top: rect.y, free: windowHeight }, near })));
}

/** Is a window of a column's part open in the edit mode (ColumnSlotsDialog)? */
const editWindowOpen = (s: ReturnType<typeof useColumnPopover.getState>) => s.request?.kind === 'slots' || s.request?.kind === 'labels';

interface OpenPart {
  part: ColumnPart;
  columnId: Id;
  placement: PartPlacement;
  /** What opened it, read when needed (its node may be another one after a new size). */
  trigger: () => View | null;
  returnTo: HTMLElement | null;
}

export interface ColumnPartHost {
  /** The open window's part and column; undefined = none. */
  open: { part: ColumnPart; columnId: Id } | undefined;
  /** `returnTo` (r14-kg1, the column head's menu): where the focus goes back (web), instead of what opened it. */
  show: (part: ColumnPart, columnId: Id, trigger: () => View | null, returnTo?: HTMLElement | null) => void;
  /** Closes the window (a view switch, r14-kg1). */
  close: () => void;
  /** The window (a Modal); render it anywhere in the place. */
  node: ReactNode;
}

/** `place`: where the window stands for what opened it; `form`: a value that changes when that rule does (a sheet or beside). */
export function useColumnPartWindow(place: (trigger: View | null, windowHeight: number, done: (placement: PartPlacement) => void) => void, form: string | boolean): ColumnPartHost {
  const { width: vw, height: vh } = useWindowDimensions();
  const [open, setOpen] = useState<OpenPart | null>(null);
  const placeRef = useRef(place);
  useEffect(() => {
    placeRef.current = place;
  });
  // the window shows the column it was opened for (renamed meanwhile: its new name); gone, the window goes
  const shown = useAppStore((s) => (open ? s.columns.find((c) => c.id === open.columnId) : undefined));
  // one window of a column at a time (E33): the edit mode's window closes this one
  useEffect(
    () =>
      useColumnPopover.subscribe((s) => {
        if (editWindowOpen(s)) setOpen(null);
      }),
    [],
  );
  // a new window size: the place stands elsewhere – measured again (the sheet follows by itself)
  const trigger = open?.trigger;
  useEffect(() => {
    if (!trigger) return;
    placeRef.current(trigger(), vh, (placement) => setOpen((cur) => (cur ? { ...cur, placement } : cur)));
    // only on a new size or form (the opening measured already)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vw, vh, form]);

  const show = (part: ColumnPart, columnId: Id, from: () => View | null, back?: HTMLElement | null) => {
    // r13-u10: the compartments' introduction reads its flag before its window stands (as ColumnSlotsDialog and ColumnManager do
    // on mounting) – here at the press, so the place reads nothing more when it opens
    loadSlotKindsIntro();
    const popover = useColumnPopover.getState();
    if (editWindowOpen(popover)) popover.hide();
    const node = from();
    const returnTo = Platform.OS === 'web' ? (back !== undefined ? back : (node as unknown as HTMLElement | null)) : null;
    placeRef.current(node, vh, (placement) => setOpen({ part, columnId, placement, trigger: from, returnTo }));
  };
  const close = useCallback(() => setOpen(null), []);

  const node =
    open && shown ? (
      <ColumnPartWindow
        // a fresh window per part and column (its measured height, its first focus)
        key={`${open.part}/${open.columnId}`}
        part={open.part}
        column={shown}
        placement={open.placement}
        returnTo={open.returnTo}
        onClose={() => setOpen(null)}
        useEscape={useEscapeLayer}
      />
    ) : null;
  return { open: open && shown ? { part: open.part, columnId: open.columnId } : undefined, show, close, node };
}
