// The „+“ beside the choice of a time range (r14-ko, KE4; Robin N257, N314 „Da soll man es ja nur hinzufügen und auswählen können“): the
// bare „+“ of the calendar's „Zeitbereich hinzufügen“ (its sign, stroke and tone), only while „Zeitbereich“ is chosen – in the details at
// the end of the name „Bereich“, in the calendar's detail card beside the time chip. It makes a range, gives it to the item and opens
// the window „Zeitbereiche“ beside the panel with its name marked (TimeRangeWindow; the phone: the sheet from below).
// The window hangs in a host of its own (RangeWindowHost), mounted as long as the details or the card: the „+“ itself goes with its row –
// a longer name puts the row's name above the list, a deleted range takes the row away –, the window must not go with it. The host's
// state is its own: opening the window renders neither the details nor the card.

import { Plus } from 'lucide-react-native';
import { forwardRef, type RefObject, useEffect, useImperativeHandle, useRef } from 'react';
import { useWindowDimensions, type View } from 'react-native';
import { create } from 'zustand';

import type { Id } from '@/core/domain/types';
import { rangeWindowWidth } from '@/core/layout/rangeWindow';
import { IconButton } from '@/ui/common/IconButton';
import { useTimeRangeWindow } from '@/ui/common/TimeRangeWindow';
import { PART_SHEET, placeBesidePanel } from '@/ui/common/useColumnPartWindow';
import { usePhoneLayout } from '@/ui/common/usePhoneLayout';
import { useAppStore } from '@/ui/state/appStore';
import { type ItemPick, rangePick } from '@/ui/state/itemPicks';
import type { Theme } from '@/ui/theme/useTheme';

import { FORM_TOOL } from './DetailsForm';

/** The name of the calendar's „+“ for the same thing. */
export const RANGE_ADD_NAME = 'Zeitbereich hinzufügen';
const MARK = { rangeadd: '1' } as const;

/** The item whose window of the ranges is open (its „+“ shows it). */
const useRangeWindow = create<{ itemId?: Id }>(() => ({}));

export interface RangeWindowHandle {
  /** „+“: makes a range, gives it to the item and opens the window for what was pressed. */
  add: (trigger: () => View | null) => void;
}

export interface RangeWindowHostProps {
  itemId: Id;
  /** The details or the card: the window stands beside it. */
  panel: RefObject<View | null>;
  onPick: (p: ItemPick) => void;
}

export const RangeWindowHost = forwardRef<RangeWindowHandle, RangeWindowHostProps>(function RangeWindowHost({ itemId, panel, onPick }, ref) {
  const phone = usePhoneLayout();
  const { width: vw } = useWindowDimensions();
  // beside the panel where a side holds it, else – and in the phone's layout – the sheet from below
  const ranges = useTimeRangeWindow((trigger, vh, done) => (phone ? done(PART_SHEET) : placeBesidePanel(panel.current, trigger, vh, (p) => done(p.kind === 'element' && rangeWindowWidth(p.element, vw) === undefined ? PART_SHEET : p))), phone);
  useImperativeHandle(ref, () => ({
    add: (trigger) =>
      ranges.add(trigger, (range) => {
        const item = useAppStore.getState().items[itemId];
        const pick = item && rangePick(item, range.id);
        if (pick) onPick(pick);
      }),
  }));
  const { open } = ranges;
  useEffect(() => {
    if (!open) return;
    useRangeWindow.setState({ itemId });
    return () => useRangeWindow.setState({ itemId: undefined });
  }, [open, itemId]);
  return ranges.node;
});

/** The „+“ of `itemId`; `size`: the face's edge, px (default FORM_TOOL, the details' form; the button is 44 px at the touch). */
export function RangeAdd({ theme, itemId, host, size = FORM_TOOL }: { theme: Theme; itemId: Id; host: RefObject<RangeWindowHandle | null>; size?: number }) {
  const ref = useRef<View>(null);
  const open = useRangeWindow((s) => s.itemId === itemId);
  return (
    <IconButton ref={ref} onPress={() => host.current?.add(() => ref.current)} label={RANGE_ADD_NAME} title={RANGE_ADD_NAME} theme={theme} surface="surface" rest="ink2" size={size} held={open} webData={MARK} ringOnFace>
      {(color) => <Plus size={16} color={color} strokeWidth={2.2} />}
    </IconButton>
  );
}
