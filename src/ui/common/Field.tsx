// Eingabefeld (Plan §7.2): 40 px, Fläche surface, Rand controlEdge, corner RADIUS.control (4; überholt: Radius 6), Fokusring Akzent (Web: 3-px-Ring accentSoft).
// Der Rand in Ruhe ist die Feldgrenze und braucht ≥ 3:1 gegen die Umgebung (WCAG 1.4.11) – die border-Hairline lag bei 1,3–1,4:1.
// Eine Feldhöhe für Zeit, Kurznotiz und Zeitbereich-Editor – keine drei verschiedenen Höhen mehr; am Touch 44 px (D7).
// Esc (Entscheidung D18, Web und Hardware-Tastatur): mit `onCancel` verwirft das Feld den Entwurf und gibt den Fokus ab – das
// onBlur dieses Abgebens geht NICHT an den Aufrufer, sonst speicherte es genau den verworfenen Entwurf. Ohne onCancel bleibt Esc
// beim Feld wirkungslos (kein stilles Speichern per Blur).
// Dazu normalizeTimeInput: übliche Schreibweisen einer Uhrzeit („930“, „0930“, „9.30“, „9“) → „09:30“ bzw. „09:00“.

import { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import { Platform, StyleSheet, type TextInputProps } from 'react-native';

import { TextInput } from '@/ui/common/AppText';
import { isTouchPointer } from '@/ui/common/IconButton';
import { GROW_FIELD } from '@/ui/common/scrollArea';
import { TOUCH_TARGET_MIN } from '@/ui/state/density';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

/** Feldhöhe mit feinem Zeiger; am Touch TOUCH_TARGET_MIN. */
export const FIELD_HEIGHT = 40;

const TIME_RE = /^(\d{1,2})(?:[:.,h ]?(\d{2}))?$/;

/**
 * Uhrzeit-Eingabe auf `HH:MM` bringen, sonst `null`. Erlaubt: „9“, „09“ (volle Stunde), „930“, „0930“, „9:30“, „9.30“,
 * „9,30“, „9h30“, „21 30“, mit oder ohne „Uhr“ dahinter. Drei Ziffern = H:MM, vier = HH:MM. Stunden 0–23, Minuten 0–59;
 * „24:00“ gibt es im Modell nicht (Zeitbereiche enden ≤ 23:59, Plan §13 Nr. 7). Rein und deterministisch.
 */
export function normalizeTimeInput(raw: string): string | null {
  const s = raw
    .trim()
    .toLowerCase()
    .replace(/\s*uhr$/, '')
    .trim();
  if (!s) return null;
  let h: string;
  let m: string;
  if (/^\d{3,4}$/.test(s)) {
    h = s.slice(0, s.length - 2);
    m = s.slice(-2);
  } else {
    const match = TIME_RE.exec(s);
    if (!match) return null;
    h = match[1];
    m = match[2] ?? '00';
  }
  const hours = Number(h);
  const minutes = Number(m);
  if (hours > 23 || minutes > 59) return null;
  return `${String(hours).padStart(2, '0')}:${m.padStart(2, '0')}`;
}

export interface FieldProps extends TextInputProps {
  theme: Theme;
  mono?: boolean;
  width?: number;
  center?: boolean;
  /** Mehrzeilig (Editor): Mindesthöhe statt fester Höhe. */
  minHeight?: number;
  /**
   * Height with a mouse instead of FIELD_HEIGHT (r14-gf8: a row of the repeat editor – its chips, switches and fields one height,
   * 32 px); at the touch the field stays TOUCH_TARGET_MIN.
   */
  height?: number;
  /** Esc: Entwurf verwerfen (Aufrufer setzt den gespeicherten Wert zurück); danach gibt das Feld den Fokus ab, ohne onBlur. */
  onCancel?: () => void;
}

export const Field = forwardRef<TextInput, FieldProps>(function Field({ theme, mono, width, center, minHeight, height: mouseHeight, style, onFocus, onBlur, onKeyPress, onCancel, multiline, ...rest }, ref) {
  const [focused, setFocused] = useState(false);
  const inner = useRef<TextInput>(null);
  useImperativeHandle(ref, () => inner.current as TextInput, []);
  // Das Blur nach Esc gehört zum Verwerfen, nicht zum Speichern
  const cancelling = useRef(false);
  const webFocus = Platform.OS === 'web' ? ({ outlineStyle: 'none', boxShadow: focused ? `0 0 0 3px ${theme.c.accentSoft}` : undefined } as object) : null;
  const height = isTouchPointer() ? TOUCH_TARGET_MIN : (mouseHeight ?? FIELD_HEIGHT);
  return (
    <TextInput
      ref={inner}
      // R13-GK1-B6: a multi-line field stays checked by the design guard (GROW_FIELD, not a scroll area)
      {...(multiline ? GROW_FIELD : null)}
      {...rest}
      multiline={multiline}
      placeholderTextColor={rest.placeholderTextColor ?? theme.c.muted}
      selectionColor={theme.c.accent}
      onFocus={(e) => {
        cancelling.current = false;
        setFocused(true);
        onFocus?.(e);
      }}
      onBlur={(e) => {
        setFocused(false);
        if (cancelling.current) {
          cancelling.current = false;
          return;
        }
        onBlur?.(e);
      }}
      onKeyPress={(e) => {
        onKeyPress?.(e);
        if (!onCancel || e.nativeEvent.key !== 'Escape') return;
        (e as unknown as { preventDefault?: () => void }).preventDefault?.();
        cancelling.current = true;
        onCancel();
        inner.current?.blur();
      }}
      textAlignVertical={multiline ? 'top' : 'center'}
      style={[
        styles.field,
        multiline ? [{ minHeight: minHeight ?? 120, paddingVertical: 10 }, SCROLL_FIELD] : { height },
        {
          width,
          textAlign: center ? 'center' : 'left',
          fontFamily: mono ? FONT.mono : FONT.ui,
          fontVariant: mono ? ['tabular-nums'] : undefined,
          fontSize: TYPE.input,
          lineHeight: multiline ? LINE.input : undefined,
          color: theme.c.ink,
          backgroundColor: theme.c.surface,
          borderColor: focused ? theme.c.accent : theme.c.controlEdge,
        },
        webFocus,
        // r13-gk1 (N187, SPEZ §8.3): a one-line text longer than its field ends in „…“ at rest; with the focus it scrolls in the field
        !multiline && !focused ? CUT_AT_REST : null,
        style,
      ]}
    />
  );
});

/**
 * r13-gk1 (N187 R9): a multiline field is a writing area for long text – past its height it scrolls on purpose (a wanted scroll
 * area: data-scrollarea, thin bar), said explicitly instead of the textarea's own overflow auto.
 */
const SCROLL_FIELD = (Platform.OS === 'web' ? { overflowY: 'auto', overflowX: 'hidden' } : {}) as object;
/** Web: Chrome draws text-overflow in an input without the focus. */
const CUT_AT_REST = (Platform.OS === 'web' ? { textOverflow: 'ellipsis' } : {}) as object;

const styles = StyleSheet.create({
  field: { paddingHorizontal: 12, borderRadius: RADIUS.control, borderWidth: 1 },
});
