// The date field's trigger (r13-g26, G26-E2 and G26-E6; V431): a button in the look of `Field` – 40 px high (44 at the touch),
// surface, the field's edge, its radius – with the day as „Mi, 28.10.2026“ (mono) and a calendar symbol; empty it shows its
// placeholder in muted; the caller's error draws the edge in `bad`. A press opens the date picker under it (DatePickerLayer with
// DatePicker); a picked day closes the window and goes to the caller (`onPick`), natively with a tick; Esc, a press beside and
// Android's back close it without a change. The open window is this component's own state: opening it renders neither the
// editor nor the details around it. As a button there is no stray typing any more – typing comes inside the window (G27).
// Web: `role="button"`, `aria-haspopup="dialog"`, `aria-expanded`, `aria-invalid` with the caller's error, the name „<field>: <the
// day spoken>“; mark `data-datebutton`. The focus ring is the app's ring of every button (`:focus-visible`, after keys only): as a
// field's accent edge after each click it would look still open once the window has handed the focus back.
// r13-g27 (G27-E1, G27-E4): Enter, Space or ↓ on the focused trigger open the window; a printable character opens it with that
// character in its text field (`data-typeopens`: the app's shortcuts leave such keys to the trigger). The first focus: the text
// field with the mouse and the keyboard, its content marked; at the touch the day (no on-screen keyboard over the month) – unless
// a hardware keyboard typed the character.

import { CalendarDays } from 'lucide-react-native';
import { useCallback, useRef, useState } from 'react';
import { Platform, Pressable, type PressableStateCallbackType, StyleSheet, View } from 'react-native';

import { dateA11yLabel, dateButtonLabel, type PickValue, quickChoicesOf } from '@/core/domain/datePick';
import type { IsoDate } from '@/core/domain/types';
import type { AnchorRect } from '@/core/layout/menuPlacement';
import { haptics } from '@/platform/haptics';
import { anchorOf } from '@/ui/board/popupFocus';
import { Text } from '@/ui/common/AppText';
import { DatePicker, type DatePickerProps } from '@/ui/common/DatePicker';
import { DatePickerLayer } from '@/ui/common/DatePickerLayer';
import { FIELD_HEIGHT } from '@/ui/common/Field';
import { isTouchPointer } from '@/ui/common/IconButton';
import { TOUCH_TARGET_MIN } from '@/ui/state/density';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

type HoverState = PressableStateCallbackType & { hovered?: boolean };

/** The trigger is never narrower than this (G26-E2): „Mi, 28.10.2026“ and the symbol. */
export const DATE_BUTTON_MIN_WIDTH = 136;

export interface DateButtonProps {
  theme: Theme;
  /** The field's name („Beginn“): the start of the accessible name and the heading of the phone's sheet. */
  label: string;
  value?: IsoDate;
  /** Shown without a value (muted). */
  placeholder?: string;
  today: IsoDate;
  onPick: (value: PickValue) => void;
  /** The caller's error: the edge in `bad` (the reason stands at the caller). */
  invalid?: boolean;
  /** What the window allows: min, max, the caller's reasons, the band's start, marks, the kind of quick choices (G27). */
  picker?: Omit<DatePickerProps, 'today' | 'value' | 'onPick'>;
  /** Height with a mouse instead of FIELD_HEIGHT (r14-gf8: one height in a row of the repeat editor); at the touch 44 px. */
  height?: number;
}

/** The trigger's accessible name: „Beginn: Freitag, 9. Oktober 2026, KW 41“. */
export function dateButtonName(label: string, value: IsoDate | undefined, placeholder?: string): string {
  return `${label}: ${value ? dateA11yLabel(value) : (placeholder ?? 'kein Datum')}`;
}

const POPUP_DIALOG = (Platform.OS === 'web' ? { 'aria-haspopup': 'dialog' } : {}) as object;
const INVALID = (Platform.OS === 'web' ? { 'aria-invalid': true } : {}) as object;

/** A key that types a character (no Strg, Cmd or Alt; Space opens without one, as a button's press); r13-g30: the details' week too. */
export function typedCharacter(e: { key?: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean }): string | undefined {
  const k = e.key ?? '';
  return k.length === 1 && k !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey ? k : undefined;
}

export function DateButton({ theme, label, value, placeholder = 'Datum wählen', today, onPick, invalid, picker, height }: DateButtonProps) {
  const ref = useRef<View>(null);
  // the open window: where the trigger stood, (web) the element the focus goes back to, the character that opened it
  const [open, setOpen] = useState<{ rect: AnchorRect; el: HTMLElement | null; seed?: string } | null>(null);
  const close = useCallback(() => setOpen(null), []);
  const pick = useCallback(
    (v: PickValue) => {
      setOpen(null);
      haptics.tick();
      onPick(v);
    },
    [onPick],
  );
  const touch = isTouchPointer();
  const show = (seed?: string) => anchorOf(ref.current, (rect, el) => setOpen({ rect, el, seed }));
  // the quick choices' labels: their rows count into the window's height (the frame places it before it is drawn)
  const quick = open && picker?.quick ? quickChoicesOf(picker.quick, { today, from: picker.rangeFrom, min: picker.min, max: picker.max, disabled: picker.disabled }).map((c) => c.label) : undefined;
  // web: ↓ and a typed character open the window (G27-E1); Enter and Space are the press's own
  const onKeyDown = (e: { key?: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean; preventDefault: () => void }) => {
    if (open) return;
    const ch = typedCharacter(e);
    if (e.key !== 'ArrowDown' && ch === undefined) return;
    e.preventDefault();
    show(ch);
  };
  const web = Platform.OS === 'web' ? { dataSet: { datebutton: label, typeopens: '1' }, onKeyDown } : {};
  return (
    <>
      <Pressable
        ref={ref}
        role="button"
        accessibilityLabel={dateButtonName(label, value, placeholder)}
        aria-expanded={!!open}
        {...POPUP_DIALOG}
        {...(invalid ? INVALID : null)}
        {...web}
        onPress={() => show()}
        style={({ hovered }: HoverState) => [
          styles.button,
          {
            height: touch ? TOUCH_TARGET_MIN : (height ?? FIELD_HEIGHT),
            backgroundColor: hovered && !open ? theme.c.controlHover : theme.c.surface,
            // open: the look of a focused field (accent edge, the soft ring); an error keeps its edge
            borderColor: invalid ? theme.c.bad : open ? theme.c.accent : theme.c.controlEdge,
          },
          open && Platform.OS === 'web' ? ({ boxShadow: `0 0 0 3px ${theme.c.accentSoft}` } as object) : null,
        ]}
      >
        <Text numberOfLines={1} style={[styles.text, { fontFamily: FONT.mono, color: value ? theme.c.ink : theme.c.muted }]}>
          {value ? dateButtonLabel(value) : placeholder}
        </Text>
        <CalendarDays size={14} color={theme.c.ink2} />
      </Pressable>
      {open ? (
        <DatePickerLayer anchor={open.rect} title={label} label={`${label}: Datum wählen`} onClose={close} returnTo={open.el} quick={quick} focusTo={touch && open.seed === undefined ? 'day' : 'field'}>
          <DatePicker {...picker} today={today} value={value} onPick={pick} onClose={close} seed={open.seed} />
        </DatePickerLayer>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  button: { flexDirection: 'row', alignItems: 'center', gap: 8, minWidth: DATE_BUTTON_MIN_WIDTH, paddingHorizontal: 12, borderRadius: RADIUS.control, borderWidth: 1 },
  text: { flexGrow: 1, fontSize: TYPE.chip, lineHeight: LINE.chip, fontVariant: ['tabular-nums'] },
});
