// The window „Zeitbereiche“ at the place where one picks a range (r14-ko, Auftrag runde14-1.1-marke-1 Paket KO, KE4; Robin N257 „auch
// alles andere, was da irgendwie versteckt ist, muss man schon voll bedienen können“; N314: no link with three dots in the details):
// the editor of the settings (TimeRangeEditor – no second one) in the frame of the column's windows (PartWindowFrame). It opens with a
// new range already made and picked, its name marked for typing. Places: the details of board, calendar, pinboard and the phone's page
// and the calendar's detail card (RangeAdd, the „+“ beside „Zeitbereich“), the sheet „Verschieben nach“ (its row „Neuer Zeitbereich“).
// - Making the range and picking it are two steps of ↶ (the pick first): a range is removed only once no item lies in it any more
//   (undoViolations in the store) – no new way of storing.
// - Beside the details or the card as their other windows (under, over, beside, never on them); in the phone's layout, and where neither
//   side holds it (the iPad upright), the sheet from below. `embedded`: inside the sheet's own Modal – there the sheet steps aside for it
//   on the phone and where neither side holds it (never two sheets).
// - Esc closes and drops what is being typed (as in the calendar's window of the ranges); „Fertig“, „Schließen“ and a press beside keep
//   it. The focus goes back to what opened it.
// No room for another range: the toast says so and the window opens all the same – there one can shorten a range.

import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Platform, useWindowDimensions, type View } from 'react-native';

import type { Id, TimeRange } from '@/core/domain/types';
import { MENU_EDGE } from '@/core/layout/menuPlacement';
import { RANGE_WINDOW, rangeWindowWidth } from '@/core/layout/rangeWindow';
import { anchorOf } from '@/ui/board/popupFocus';
import { type PartPlacement, PartWindowFrame } from '@/ui/common/PartWindowFrame';
import { useEscapeLayer } from '@/ui/common/useKeyboardShortcuts';
import { TimeRangeEditor } from '@/ui/inspector/TimeRangeEditor';
import { addTimeRange } from '@/ui/state/itemCommands';
import { saveOpenDrafts } from '@/ui/state/openDrafts';

/** The window's heading and accessible name. */
export const TIME_RANGES_TITLE = 'Zeitbereiche';
const TITLE_ID = 'time-ranges-title';
/** The new range's name; without one (no room) the first button of the list – no field, so no on-screen keyboard. */
const FIRST_FOCUS = { fresh: '[data-freshrange]', none: '[role="button"]:not([data-skipinitial])' } as const;

interface TimeRangeWindowProps {
  /** The range just made; undefined: none (no room). */
  fresh: Id | undefined;
  placement: PartPlacement;
  returnTo: HTMLElement | null;
  onClose: () => void;
  embedded?: boolean;
  settling: boolean;
}

function TimeRangeWindow({ fresh, placement, returnTo, onClose, embedded, settling }: TimeRangeWindowProps) {
  const { width: vw } = useWindowDimensions();
  // beside: as wide as the side holds; a narrow window gives each range two lines (TimeRangeEditor `stacked`)
  const width = placement.kind === 'element' ? (rangeWindowWidth(placement.element, vw) ?? RANGE_WINDOW.normal) : Math.min(RANGE_WINDOW.wide, vw - 2 * MENU_EDGE);
  return (
    <PartWindowFrame
      title={TIME_RANGES_TITLE}
      titleId={TITLE_ID}
      scrimName={TIME_RANGES_TITLE}
      closeName={`${TIME_RANGES_TITLE} schließen`}
      placement={placement}
      returnTo={returnTo}
      onClose={onClose}
      useEscape={useEscapeLayer}
      width={width}
      initial={fresh ? FIRST_FOCUS.fresh : FIRST_FOCUS.none}
      embedded={embedded}
      settling={settling}
    >
      {({ head, scroll, footer }) => (
        <>
          {head(null)}
          {scroll(<TimeRangeEditor fresh={fresh} stacked={placement.kind === 'sheet' || width >= RANGE_WINDOW.wide ? undefined : true} />)}
          {footer(null)}
        </>
      )}
    </PartWindowFrame>
  );
}

interface OpenWindow {
  fresh: Id | undefined;
  placement: PartPlacement;
  /** What opened it, read when needed (its node may be another one after a new size). */
  trigger: () => View | null;
  returnTo: HTMLElement | null;
  /** Not drawn yet: its place is measured again once the pick has moved what it stands beside. */
  settling: boolean;
}

export interface TimeRangeWindowHost {
  open: boolean;
  /** It stands beside what opened it (else it is the sheet from below, or in the place of a sheet). */
  beside: boolean;
  /** Makes a range, hands it over (`onMade`: the item takes it) and opens the window with its name marked. */
  add: (trigger: () => View | null, onMade: (range: TimeRange) => void) => void;
  /** The window (a Modal, or `embedded`); render it anywhere in the place. */
  node: ReactNode;
}

/** The longest the window waits for its place. */
const SETTLE_MAX_MS = 400;

/** Runs `then` once what the pick moved stands (the calendar's card follows its item; a running press holds it, anchorOf). */
function afterMove(node: View | null, then: () => void): void {
  const frames = () => requestAnimationFrame(() => requestAnimationFrame(then));
  if (Platform.OS === 'web' && node) anchorOf(node, frames);
  else frames();
}

/** `place`: where the window stands for what opened it; `form`: a value that changes when that rule does (a sheet or beside). */
export function useTimeRangeWindow(place: (trigger: View | null, windowHeight: number, done: (placement: PartPlacement) => void) => void, form: string | boolean, embedded?: boolean): TimeRangeWindowHost {
  const { width: vw, height: vh } = useWindowDimensions();
  const [open, setOpen] = useState<OpenWindow | null>(null);
  const placeRef = useRef(place);
  useEffect(() => {
    placeRef.current = place;
  });
  // a new window size: the place stands elsewhere – measured again (the sheet follows by itself)
  const trigger = open?.trigger;
  useEffect(() => {
    if (!trigger) return;
    placeRef.current(trigger(), vh, (placement) => setOpen((cur) => (cur ? { ...cur, placement } : cur)));
    // only on a new size or form (the opening measured already)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vw, vh, form]);

  const add = (from: () => View | null, onMade: (range: TimeRange) => void) => {
    const node = from();
    const returnTo = Platform.OS === 'web' ? (node as unknown as HTMLElement | null) : null;
    placeRef.current(node, vh, (placement) => {
      const range = addTimeRange(false);
      if (range) onMade(range);
      // it opens with the press (the field's focus brings the on-screen keyboard only then); beside a panel it shows once the panel
      // stands where the pick put it – the calendar's card follows its item into the new range's section
      const settling = placement.kind !== 'sheet';
      setOpen({ fresh: range?.id, placement, trigger: from, returnTo, settling });
      if (!settling) return;
      afterMove(from(), () => placeRef.current(from(), vh, (now) => setOpen((cur) => (cur ? { ...cur, placement: now, settling: false } : cur))));
      // what opened it went with the pick (nothing to measure): it shows where it was first placed
      setTimeout(() => setOpen((cur) => (cur?.settling ? { ...cur, settling: false } : cur)), SETTLE_MAX_MS);
    });
  };
  // natively a press outside a field does not leave it: what was typed is saved as leaving the row would (in the web the press does)
  const close = () => {
    if (Platform.OS !== 'web') saveOpenDrafts();
    setOpen(null);
  };

  const node = open ? <TimeRangeWindow key={open.fresh ?? 'none'} fresh={open.fresh} placement={open.placement} returnTo={open.returnTo} onClose={close} embedded={embedded} settling={open.settling} /> : null;
  return { open: !!open, beside: open?.placement.kind === 'element', add, node };
}
