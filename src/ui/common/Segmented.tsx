// Segmented Control (Plan §7.1) in zwei Lautstärken:
//   primary – nur Board | Kalender: eingelassene Spur (navTrack) ohne Rahmen, das aktive Segment ist eine gehobene Fläche
//             (navActive + shadow1) mit Label in ink semibold und Symbol in accent – Google-ruhig, der Akzent als thesoR-Zug.
//             Kein Kasten im Kasten, kein Unterstrich. Inaktiv: Label ink2, gedrückt controlPressed,
//             Hover tabHover (r12fs/halt-fs1, FS1-HELL-B4: in Lite ist controlHover der Ton der Spur; in Deep derselbe Ton).
//   quiet   – every other switch (Tag | 3 Tage | Woche, Zeitbereiche | Stunden, Lesen | Schreiben, Aufgabe | Termin, the settings).
//             r13-gk2 (Robin N187 „Zeitbereiche, Stunden komplett hässlich … vom Design abweichen“; SPEZ §4.1, Q1): ONE recipe –
//             the track in navTrack (2 px padding, 2 px between the faces), the chosen face RAISED in navActive with
//             shadow1 (no frame), its label ink semibold; at rest ink2 medium, hover segmentHover with label and symbol
//             in ink (R13-GK2-G4: half a step between track and chosen face, never a second chosen one), pressed controlPressed.
//             In the dark the chosen face is lighter than its track (1.40:1), never pressed in; no accent (it belongs to the main
//             navigation), symbols ink2 and ink. Every label keeps its semibold width (`boldReserve`): choosing moves nothing.
//             Two sizes (core/layout/segmented): 'm' the head size – track 34 with a mouse, 44 at the touch, Inter 14/20, faces
//             padded 12 (touch 14, phone 10) – and 's' the small one (menus, the details): track 28, Inter 13/18, padded 10. A
//             bare symbol's face is a square (track − 4) with a mouse and 44 wide at the touch, its symbol 18.
//             Überholt durch N187: Spur hover1, gewählt surface mit border (im Dunkeln dunkler als die Spur, „eingedrückt“) und
//             die Größe 'l' des Kopfzeilen-Reiters (fs6) – die Wahl „Zeitbereiche | Stunden“ steht im Kalenderkopf.
//             r13-gk5 (R7-E2, fashion b): the track of both variants has a 1-px frame in controlBorder (TRACK_FRAME); überholt
//             durch N195: „the track … no frame“.
// Touch-Ziel (Entscheidung D7, Plan §7.2): jedes Segment ist eine Zelle der Spur – die Taste reicht bis an den Spurrand, die
// sichtbare Fläche sitzt darin mit dem Innenabstand der Spur. Am Touch ist die Zelle mindestens 44 × 44 px; mit feinem Zeiger
// bleibt die Spur so flach wie Größe und Dichte sagen. Kein hitSlop: react-native-web 0.21 wertet es an Pressable nicht aus.
// Stretched at the touch (P08-B8, Sammel-Nachbesserung Los B): when the cells do not fit beside each other at 44 px – the day row's
// eight in the 320-px details overlay needed 352 px, „Sa“ was cut and „So“ outside – the track wraps into balanced rows (four and
// four), each cell still 44 px tall and at least 44 px wide. Measured before the paint on the web (no second look of the row).
// r14-gf8 (Robin N218-1, Bild 9: „Sa 21 und So 22“ over the heading „ZEIT“ in the iPad app): the rows are Views of their own, the
// cells share a row by flex 1 – no flex wrapping with percentage bases, which Yoga resolved natively only in its second pass (six
// cells in the first line, two outside the track). The width comes from `useRowWidth` (web before the paint, native onLayout) and
// until then from `widthHint`, so the first native frame already stands in rows. With a mouse a stretched cell needs its widest
// text (cellMinWidth), at the touch also 44 px; a short last row keeps the columns by empty cells.
// Two lines (r12c/p18, Robin N025 „die tage mit zahlen zu MO Di Mi darunter/darüber“): an option with `sub` shows its label over
// the sub line (weekday over day number) in every width; the cell around it is 44 px at the touch like every cell.
// fs6 (FS6-KOPFZEILE-B4, G3 „in Leisten nie muted“): primary's symbols rest in ink2 like its labels, ink on hover; the active one
// stays accent (the main navigation's accent, G4).
// r13-kz1 (KZ1-E2 h2): every primary label reserves its semibold width (`boldReserve` as its least width, core/layout/textWidth) –
// choosing a segment never moves its neighbours (before: up to 1.2 px at 1440). r13-gk3 (N187 „dieser Übergang nach unten, weg
// mit dem“, SPEZ §2.8): the prop `activeBackdrop` (the chosen view as a tab of the page) is gone with the topbar's tabs.
// r14-fm2 (form language B, ME12; Robin N309 „maßvoll aber denken wo überalle zu ändern vorsicht.“, N287 „darf es nicht rund
// sein“): both variants take the corners of the view choice – the track RADIUS.control (4), the chosen face RADIUS.part (2);
// sizes, place, type, tones and shadows stay (not E64 b). Überholt: quiet 8 and 6, primary 11 and 8.

import { type ReactNode, useRef } from 'react';
import { Platform, Pressable, type PressableStateCallbackType, StyleSheet, View } from 'react-native';

import { QUIET_GAP, QUIET_PAD, quietIconFace, quietPadX, quietTrackHeight, quietType } from '@/core/layout/segmented';
import { cellMinWidth, rowCells, splitRows } from '@/core/layout/segmentRows';
import { boldReserve, MONO_EM } from '@/core/layout/textWidth';
import { Text } from '@/ui/common/AppText';
import { isTouchPointer } from '@/ui/common/IconButton';
import { usePhoneLayout } from '@/ui/common/usePhoneLayout';
import { useRowWidth } from '@/ui/common/useRowWidth';
import { setWebTitle } from '@/ui/common/webTitle';
import { TOUCH_TARGET_MIN, useTouchTarget } from '@/ui/state/density';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

type HoverState = PressableStateCallbackType & { hovered?: boolean };

export interface SegmentedProps<T extends string> {
  options: {
    value: T;
    label: string;
    /** Second line under the label (a day's number): the segment shows two lines. */
    sub?: string;
    /** r14-kw (R14-MW-G5): the label in the mono face – „KW 46“ as everywhere else in the app. */
    mono?: boolean;
    accessibilityLabel?: string;
    icon?: (color: string) => ReactNode;
    /** r14-kg1 (N319, ME13): shown dimmed and takes no press (a stage an item may not take). */
    disabled?: boolean;
  }[];
  value: T;
  onChange: (value: T) => void;
  theme: Theme;
  variant?: 'primary' | 'quiet';
  /** quiet: 'm' the head size (track 34 / 44, Inter 14/20), 's' the small one (menus, the details: track 28, Inter 13/18). */
  size?: 'm' | 's';
  /**
   * quiet: the track's height instead of the size's – a page head sets the height of all its surfaces (34 with a mouse whatever
   * the density, 44 at the touch), so two switches of one row are equally high.
   */
  height?: number;
  /** quiet: horizontal padding of a face instead of the size's. */
  padX?: number;
  /**
   * The drawn track sits this far inside the cells' outer edge on every side – at the touch the 44-px cells hold a smaller track
   * like an IconButton its face (r13-g10, R13-G8-B2: the cells keep their 44 px at the touch, the track is drawn smaller).
   */
  inset?: number;
  /** Segmente füllen die Breite gleichmäßig (z. B. Tag-Wahl, Zeit-Modus); reicht die Breite nicht, in ausgewogenen Zeilen. */
  stretch?: boolean;
  /**
   * stretch: the width the rows are laid out for until the track is measured (r14-gf8: the details' content width) – natively
   * the first frame stands in its rows before onLayout comes.
   */
  widthHint?: number;
  /** In Spalten-Layouts linksbündig statt über die ganze Breite (in Zeilen nicht setzen – dort zentriert die Zeile). */
  start?: boolean;
  /** Nur Symbole zeigen (Handy); das Label bleibt der Name für Bedienhilfen. */
  iconOnly?: boolean;
  /** @deprecated entspricht size 's' */
  compact?: boolean;
  /**
   * r13-gk3 (SPEZ N187 §3.1): the switch inside a menu row („Details-Seite Links | Rechts“) – its segments are the menu's radio
   * items (web role menuitemradio with aria-checked), so the menu's arrow keys reach them and the menu stays one list.
   */
  itemRole?: 'menuitemradio';
}

/** primary: Rahmen der Spur oben und unten je 3 px – der Innenabstand der Zelle; quiet: QUIET_PAD (2). */
const INSET_PRIMARY = 3;
/**
 * r13-gk5 (Robin N195 „Tag, 3 Tage, Woche, da passt das Layout nicht, das ist genauso hässlich wie Zeitbereiche und Stunden“; R7-E2,
 * docs/runde13/n195/umschalter/NOTIZ.md fashion b): every track – quiet and primary – carries a 1-px frame in controlBorder inside
 * its edge, the frame of the week control and the create buttons: five boxes of one family, the track 2.32 : 1 against the ground
 * in the dark instead of 1.08 : 1. The frame takes 1 px of the padding (1 + 1 instead of 2), so the outer size, the faces' place and
 * core/layout/segmented's widths stay; no accent.
 */
const TRACK_FRAME = 1;

/** Halber Abstand zwischen zwei Flächen: quiet 1 px (QUIET_GAP / 2), primary 1.5 px – je zur Hälfte Innenabstand der beiden Zellen. */
const HALF_GAP = { quiet: QUIET_GAP / 2, primary: 1.5 } as const;

/** Web: a row of a stretched track in rows is marked for the tests (r14-gf8). */
const ROW_MARK = (Platform.OS === 'web' ? { dataSet: { segrow: '1' } } : { testID: 'segmented-row' }) as object;

/** Symbol of a quiet switch's bare face (SPEZ §4.1); beside a text the option draws its own size. */
export const SEGMENT_ICON = 18;

/** A stretched face's padding beside its text (the day row: „Mo“ and „1.12.“ in 36-px cells of the 320-px panel). */
const STRETCH_FACE_PAD = 1;

/** Semibold width of a stretched option's widest line: the label, and the sub line under it (the day's number, „1.12.“). */
function optionTextWidth(o: { label: string; sub?: string; mono?: boolean }, labelSize: number): number {
  const label = (size: number) => (o.mono ? Math.ceil(Array.from(o.label).length * MONO_EM * size) : boldReserve(o.label, size));
  if (o.sub === undefined) return label(labelSize);
  return Math.max(label(TYPE.eyebrow), boldReserve(o.sub, TYPE.chip));
}

export function Segmented<T extends string>({ options, value, onChange, theme, variant = 'quiet', size, height, padX, inset = 0, stretch, widthHint, start, compact, iconOnly, itemRole }: SegmentedProps<T>) {
  const target = useTouchTarget();
  const touch = isTouchPointer();
  const phone = usePhoneLayout();
  const primary = variant === 'primary';
  const small = !primary && (size === 's' || (size === undefined && !!compact));
  const quietSize = small ? 's' : 'm';
  const pad = primary ? INSET_PRIMARY : QUIET_PAD;
  const half = primary ? HALF_GAP.primary : HALF_GAP.quiet;
  // quiet: the track as high as the size says – 44 where the pointer or the density wants a touch target; `height` sets it outright
  const trackH = primary ? 0 : (height ?? quietTrackHeight(quietSize, touch || target.minSize >= TOUCH_TARGET_MIN));
  // the face: inside the drawn track (the cells reach `inset` beyond it); primary as before from the density
  const faceMinHeight = primary ? Math.max(34 - 2 * inset, (touch ? TOUCH_TARGET_MIN : target.minSize) - 2 * INSET_PRIMARY - 2 * inset) : trackH - 2 * inset - 2 * QUIET_PAD;
  const type = primary ? { fontSize: TYPE.control, lineHeight: LINE.control } : quietType(quietSize);
  const facePad = padX ?? quietPadX(quietSize, touch, phone);
  // stretched: the track's width decides how many cells share a row (P08-B8 at the touch; r14-gf8 with a mouse too)
  const wraps = !!stretch;
  const trackRef = useRef<View>(null);
  const track = useRowWidth(trackRef, wraps, widthHint);
  const minCell = wraps ? cellMinWidth(options.map((o) => optionTextWidth(o, type.fontSize)), STRETCH_FACE_PAD, 2 * half, touch ? TOUCH_TARGET_MIN : 0) : 0;
  const perRow = wraps && track.width > 0 ? rowCells(options.length, track.width - 2 * (pad - half), minCell) : options.length;
  const rows = perRow < options.length ? splitRows(options.length, perRow) : null;

  const cell = (o: SegmentedProps<T>['options'][number], i: number, place: { first: boolean; last: boolean; minWidth?: number }) => {
    const active = o.value === value;
    const bare = iconOnly && !!o.icon;
    return (
      <Pressable
        key={o.value}
        // a bare symbol names itself in a web tooltip (G3); the attribute goes again once the text is back
        ref={(node: View | null) => setWebTitle(node, bare ? o.label : undefined)}
        onPress={() => onChange(o.value)}
        disabled={o.disabled}
        accessibilityRole={itemRole ? 'radio' : 'button'}
        accessibilityLabel={o.accessibilityLabel ?? (bare ? o.label : undefined)}
        accessibilityState={itemRole ? { checked: active, disabled: !!o.disabled } : { selected: active, disabled: !!o.disabled }}
        // RN-Web 0.21 übersetzt accessibilityState nicht: im Web als aria-pressed (role=button bleibt für die Selektoren); in einem
        // Menü als menuitemradio mit aria-checked (r13-gk3)
        {...((Platform.OS === 'web' ? (itemRole ? { role: itemRole, 'aria-checked': active } : { 'aria-pressed': active }) : {}) as object)}
        style={[
          styles.cell,
          rows
            ? // a row of cells (P08-B8, r14-gf8): each cell its full target height, the outer ones over the track's frame like below
              {
                paddingLeft: half + (place.first ? TRACK_FRAME : 0),
                paddingRight: half + (place.last ? TRACK_FRAME : 0),
                paddingVertical: pad,
                marginLeft: place.first ? -TRACK_FRAME : 0,
                marginRight: place.last ? -TRACK_FRAME : 0,
              }
            : {
                // R13-G8-B2: the cells reach past the drawn track by `inset` on every side (their hit area stays 44 px);
                // r13-gk5: and over the frame – a cell keeps the track's full height as its target (44 at the touch), the face
                // its place `pad` inside the track's outer edge
                paddingLeft: half + (i === 0 ? inset + TRACK_FRAME : 0),
                paddingRight: half + (i === options.length - 1 ? inset + TRACK_FRAME : 0),
                paddingVertical: pad + inset,
                marginVertical: -inset - TRACK_FRAME,
                marginLeft: i === 0 ? -inset - TRACK_FRAME : 0,
                marginRight: i === options.length - 1 ? -inset - TRACK_FRAME : 0,
              },
          { minWidth: place.minWidth ?? (touch ? TOUCH_TARGET_MIN : undefined) },
          o.disabled && styles.cellOff,
          stretch && styles.cellStretch,
        ]}
      >
        {({ hovered, pressed }: HoverState) => (
          <View
            style={[
              styles.item,
              primary ? styles.itemPrimary : [styles.itemQuiet, { paddingHorizontal: facePad }],
              o.sub !== undefined && styles.itemTwoLines,
              iconOnly && (primary ? [styles.itemIconOnly, { minWidth: Math.max(40, target.minSize) }] : { minWidth: quietIconFace(trackH - 2 * inset, touch), paddingHorizontal: 0 }),
              stretch && styles.itemStretch,
              {
                minHeight: faceMinHeight,
                // R13-GK2-G4: the quiet switch hovers in segmentHover – in the dark clearly below the chosen face
                backgroundColor: active ? theme.c.navActive : pressed ? theme.c.controlPressed : hovered ? (primary ? theme.c.tabHover : theme.c.segmentHover) : 'transparent',
                boxShadow: active ? theme.c.shadow1 : undefined,
              },
            ]}
          >
            {/* primary: the chosen view's symbol in accent; quiet: never accent, never muted (G3) */}
            {o.icon ? o.icon(primary ? (active ? theme.c.accent : hovered ? theme.c.ink : theme.c.ink2) : active || hovered ? theme.c.ink : theme.c.ink2) : null}
            {iconOnly && o.icon ? null : (
              <Text
                numberOfLines={1}
                style={[
                  styles.label,
                  // quiet: a hovered label turns ink like a hovered symbol (the face only takes half a step, R13-GK2-G4)
                  { fontSize: type.fontSize, lineHeight: type.lineHeight, fontFamily: o.mono ? (active ? FONT.monoSemibold : FONT.mono) : active ? FONT.uiSemibold : FONT.uiMedium, color: active || (hovered && !primary) ? theme.c.ink : theme.c.ink2 },
                  // a label reserves its semibold width – choosing a segment moves none of its neighbours (r13-kz1; r13-gk2: quiet
                  // too). Stretched cells share the width evenly and move nothing either way
                  !stretch && o.sub === undefined && { minWidth: optionTextWidth(o, type.fontSize) },
                  o.sub !== undefined && { fontSize: TYPE.eyebrow, lineHeight: 15 },
                ]}
              >
                {o.label}
              </Text>
            )}
            {o.sub !== undefined ? (
              <Text numberOfLines={1} style={[styles.sub, { fontFamily: active ? FONT.uiSemibold : FONT.uiMedium, color: active ? theme.c.ink : theme.c.ink2 }]}>
                {o.sub}
              </Text>
            ) : null}
          </View>
        )}
      </Pressable>
    );
  };

  return (
    <View
      ref={trackRef}
      onLayout={track.onLayout}
      // r13-gk1 (N187, SPEZ §8.2): the design guard finds every switch (expectSwitchesUniform in tests/web/gestaltung.ts)
      {...(Platform.OS === 'web' ? { dataSet: { segmented: variant } } : null)}
      style={[
        styles.wrap,
        { paddingHorizontal: pad - half - TRACK_FRAME, margin: inset, backgroundColor: theme.c.navTrack, borderWidth: TRACK_FRAME, borderColor: theme.c.controlBorder },
        rows && styles.wrapRows,
        stretch && styles.wrapStretch,
        start && styles.wrapStart,
        primary ? styles.wrapPrimary : styles.wrapQuiet,
      ]}
    >
      {rows
        ? rows.map((row, r) => (
            // one row of cells: the first over the track's top frame, the next 2·pad − gap up (2 px between the faces, as
            // beside each other), the last over the bottom frame; empty cells keep the columns of a short last row
            <View
              key={r}
              {...ROW_MARK}
              style={[styles.row, { marginTop: r === 0 ? -TRACK_FRAME : -(2 * pad - 2 * half), marginBottom: r === rows.length - 1 ? -TRACK_FRAME : 0 }]}
            >
              {row.map((i, j) => cell(options[i], i, { first: j === 0, last: j === perRow - 1, minWidth: minCell }))}
              {Array.from({ length: perRow - row.length }, (_, k) => (
                <View
                  key={`fill-${k}`}
                  style={[styles.cellStretch, { minWidth: minCell, paddingLeft: half, ...(k === perRow - row.length - 1 ? { paddingRight: half + TRACK_FRAME, marginRight: -TRACK_FRAME } : { paddingRight: half }) }]}
                />
              ))}
            </View>
          ))
        : options.map((o, i) => cell(o, i, { first: i === 0, last: i === options.length - 1 }))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row' },
  // r14-fm2 (ME12): the track a control (4), the chosen face an inner part (2) – 2 px inside the track, so inner never rounder
  wrapQuiet: { borderRadius: RADIUS.control },
  wrapPrimary: { borderRadius: RADIUS.control },
  // r14-gf8: rows of their own under each other (never flex wrapping, see the head)
  wrapRows: { flexDirection: 'column', paddingVertical: 0 },
  row: { flexDirection: 'row' },
  wrapStretch: { alignSelf: 'stretch' },
  wrapStart: { alignSelf: 'flex-start' },
  // Zelle = Taste: reicht bis an den Spurrand, die Fläche füllt sie bis auf den Innenabstand der Spur
  cell: { justifyContent: 'center', alignItems: 'stretch' },
  cellStretch: { flex: 1 },
  cellOff: { opacity: 0.45 },
  item: { flexGrow: 1, justifyContent: 'center', alignItems: 'center' },
  // quiet: no frame; a symbol beside its text 6 px before it
  itemQuiet: { paddingVertical: 0, flexDirection: 'row', gap: 6, borderRadius: RADIUS.part },
  itemPrimary: { paddingHorizontal: 14, paddingVertical: 4, flexDirection: 'row', gap: 7, borderRadius: RADIUS.part, borderWidth: 1, borderColor: 'transparent' },
  itemIconOnly: { paddingHorizontal: 9 },
  // two lines: the label's line is tight (15), the number under it 16 – stacked, 1 px above and below
  itemTwoLines: { flexDirection: 'column', gap: 0, paddingVertical: 1 },
  // r14-gf8: proportional figures – each number centred in its own cell needs no tabular width, and „1.12.“ keeps one row of
  // eight in the 320-px panel with a mouse (tabular it needed 34 of 33.75 px and was cut)
  sub: { fontSize: TYPE.chip, lineHeight: 16, textAlign: 'center' },
  // gestreckte Segmente (Tag-Wahl mit 8 Feldern): schmaler Innenabstand, damit „Mo“ bei 36 px Breite nicht abgeschnitten wird
  // (r14-gf8: 1 px, „1.12.“ in tabular figures needs 34 px of the 36)
  itemStretch: { paddingHorizontal: STRETCH_FACE_PAD },
  label: { textAlign: 'center' },
});
