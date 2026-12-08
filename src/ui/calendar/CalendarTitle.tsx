// The calendar head's title as the way to any week (r13-kk1, Robin N113 „Ja, mit dem neuen Wähler (Empfehlung)“, KD-E14 A, V466;
// ADR 0020): „KW 45 · November 2026“ (tight head and phone: „KW 45“) is a button; a press opens the date picker under it in
// „week or day“ (r14-kw: JumpPicker, the window of the week board too) – the shown week as a band (in „Tag“ and „3 Tage“ the first
// shown day as the face), busy days dotted – and on the phone as a sheet. A pick jumps there (KK1-E1, core/domain/calendarJump) the way ‹ › page
// (Calendar `jumpTo`: showAnchor and goAnchor).
// Pattern WeekStepper (Inspector.tsx, r13-g30): the open window is this component's own state – opening, paging the month and the
// keys inside it render neither Calendar nor the day columns; the busy days are read once per month while it is open.
// Keys (G27-E1): Enter and Space press the button, ↓ and a typed character open the window (the character in its field). The button
// carries no `data-typeopens`: a title focused by a click leaves T, ← → and the digits to the calendar (its rule for every control
// of the head, useKeyboardShortcuts.web.ts) – after a jump with the mouse, T still leads back; a title reached by Tab owns them.
// r13-gk2 (N187, docs/runde13/n187/SPEZ.md §4.2): as high as every surface of the head (34 / 44); „KW 46“ in JetBrains Mono 600
// 18/24 and the month in Inter 500 18/24, both ink, the open-arrow 16 in ink2, 10 px between them; its text stands 16 px after the
// switch (8 px padding of its own after the row's gap). Überholt durch N187: der Monat in ink2 und die nach links gezogene Fläche.
// r13-gk5 (Robin N198 „zuerst KWs 46 November 26, dann … die Bedienung vorwärts, rückwärts“): the title stands FIRST (after the
// tray's handle), the week control right after it; its place is fixed per level for the widest month and KW 53 (`width`), the
// text left in it. Where the head is tight the month shows its short name without the year („Nov“, K7: never gone).

import { ChevronDown } from 'lucide-react-native';
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, type PressableStateCallbackType, StyleSheet, type View } from 'react-native';

import { type CalendarJumpMode, jumpAnchor, jumpPickerValue } from '@/core/domain/calendarJump';
import type { PickValue } from '@/core/domain/datePick';
import type { Id, IsoDate } from '@/core/domain/types';
import { CALENDAR_HEAD, headControl } from '@/core/layout/calendarHead';
import type { AnchorRect } from '@/core/layout/menuPlacement';
import { useRenderProbe } from '@/dev/renderProbe';
import { haptics } from '@/platform/haptics';
import { anchorOf } from '@/ui/board/popupFocus';
import { Text } from '@/ui/common/AppText';
import { typedCharacter } from '@/ui/common/DateButton';
import { JumpPicker } from '@/ui/common/JumpPicker';
import { useWebTitleRef } from '@/ui/common/webTitle';
import { busyDays } from '@/ui/state/itemPicks';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

type HoverState = PressableStateCallbackType & { hovered?: boolean };

/** What the button does, for the tooltip and the start of its accessible name. */
export const CALENDAR_TITLE_ACTION = 'Woche oder Tag wählen';

/** Web: the button opens a dialog (the date picker) for assistive technology. */
const HAS_POPUP_DIALOG = (Platform.OS === 'web' ? { 'aria-haspopup': 'dialog' } : {}) as object;

export interface CalendarTitleProps {
  theme: Theme;
  /** „KW 45“ */
  kw: string;
  /** „November 2026“; absent where the head is tight (tablet, phone). */
  month?: string;
  /** The open-arrow after the title (the phone: from 390 px on; the wide head: until its last level). */
  chevron: boolean;
  /** The phone's head: the hover face reaches only 4 px beyond the text and lies over the row's gaps (the row is full there). */
  snug?: boolean;
  /**
   * r13-gk5 (R7-E6 a): the title's fixed place, px – as wide as the widest case of its level (twelve months, KW 53), its text left:
   * paging never moves what stands after it (core/layout/calendarHead headTitleWidth, phoneTitleWidth).
   */
  width?: number;
  mode: CalendarJumpMode;
  anchor: IsoDate;
  today: IsoDate;
  touch: boolean;
  /** The columns the calendar shows: only their items dot a day. */
  columns: ReadonlySet<Id>;
  /**
   * r14-fm2 (DURCHSICHT §3 „Neu gefunden“): the button's corner – RADIUS.part where the title stands in the phone's bar (across),
   * beside the view switcher's parts; absent: RADIUS.control.
   */
  radius?: number;
  /** The new anchor (KK1-E1). */
  onJump: (date: IsoDate) => void;
}

interface Open {
  rect: AnchorRect;
  el: HTMLElement | null;
  seed?: string;
}

export function CalendarTitle({ theme, kw, month, chevron, snug, width, mode, anchor, today, touch, columns, radius, onJump }: CalendarTitleProps) {
  useRenderProbe('CalendarTitle');
  const ref = useRef<View | null>(null);
  const titleRef = useWebTitleRef(ref, CALENDAR_TITLE_ACTION);
  const [open, setOpen] = useState<Open | null>(null);
  const close = useCallback(() => setOpen(null), []);
  // the latest view and anchor for a pick (the window may stay open while the calendar renders under it, e.g. at midnight)
  const latest = useRef({ mode, anchor, onJump });
  useLayoutEffect(() => {
    latest.current = { mode, anchor, onJump };
  });
  const pick = useCallback((v: PickValue) => {
    setOpen(null);
    const { mode: m, anchor: a, onJump: jump } = latest.current;
    const next = jumpAnchor(m, a, v);
    if (next === undefined) return;
    haptics.tick();
    jump(next);
  }, []);
  // read once per opening (and per month inside it), not subscribed
  const marks = useMemo(() => (open ? busyDays(undefined, columns) : undefined), [open, columns]);
  const shown = jumpPickerValue(mode, anchor);
  const show = (seed?: string) => anchorOf(ref.current, (rect, el) => setOpen({ rect, el, seed }));
  // web: ↓ and a typed character open the window (G27-E1); Enter and Space are the press's own
  const onKeyDown = (e: { key?: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean; preventDefault: () => void }) => {
    if (open) return;
    const ch = typedCharacter(e);
    if (e.key !== 'ArrowDown' && ch === undefined) return;
    e.preventDefault();
    show(ch);
  };
  const webKeys = Platform.OS === 'web' ? { onKeyDown } : {};
  const label = month ? `${kw} · ${month}` : kw;
  return (
    <>
      <Pressable
        ref={titleRef}
        onPress={() => show()}
        accessibilityRole="button"
        accessibilityLabel={`${CALENDAR_TITLE_ACTION}: ${label}`}
        aria-expanded={!!open}
        {...HAS_POPUP_DIALOG}
        {...webKeys}
        style={({ hovered, pressed }: HoverState) => [
          styles.button,
          snug ? styles.snug : styles.roomy,
          width !== undefined && { width, flexShrink: 0 },
          radius !== undefined && { borderRadius: radius },
          { height: headControl(touch), backgroundColor: pressed ? theme.c.controlPressed : hovered || open ? theme.c.controlHover : 'transparent' },
        ]}
      >
        {({ hovered }: HoverState) => (
          <>
            <Text numberOfLines={1} style={[styles.kw, { fontFamily: FONT.monoSemibold, color: theme.c.ink }]}>
              {kw}
            </Text>
            {month ? (
              <Text numberOfLines={1} style={[styles.month, { fontFamily: FONT.uiMedium, color: theme.c.ink }]}>
                {month}
              </Text>
            ) : null}
            {chevron ? <ChevronDown size={CALENDAR_HEAD.titleChevron} color={hovered || open ? theme.c.ink : theme.c.ink2} strokeWidth={2} /> : null}
          </>
        )}
      </Pressable>
      {open ? (
        <JumpPicker anchor={open.rect} label={CALENDAR_TITLE_ACTION} mode={mode} today={today} value={shown.value} week={shown.week} marks={marks} touch={touch} seed={open.seed} returnTo={open.el} onPick={pick} onClose={close} />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  // the hover face reaches 8 px beyond the text on both sides (the head's rule reckons with it: headTitleWidth)
  button: { flexDirection: 'row', alignItems: 'center', gap: CALENDAR_HEAD.titleGap, borderRadius: RADIUS.control, flexShrink: 1, minWidth: 0 },
  roomy: { paddingHorizontal: CALENDAR_HEAD.titlePad },
  // the phone: the same width as the plain title (its head row is full), never shrunk over its neighbours
  snug: { paddingHorizontal: 4, marginHorizontal: -4, flexShrink: 0 },
  kw: { fontSize: TYPE.h3, lineHeight: LINE.h3, fontVariant: ['tabular-nums'], flexShrink: 0 },
  month: { fontSize: TYPE.h3, lineHeight: LINE.h3, flexShrink: 1 },
});
