// Chip (Plan §7.1 Zustandsleiter): Ruhe als leise Taste (Lite weiß mit Hairline, Deep transparent mit Kante),
// Hover controlHover, gedrückt controlPressed (hover1 war in Deep auf surface2 mit 1,06:1 nicht zu sehen).
// Aktiv = Rand in accent (≥ 3:1 gegen controlBg und surface2): Auswahl hängt an der Kante, nicht an einer Fläche (§7.1, §11).
// r14-fa (ME4, Robin N292 „Bengara ruhig“): no wash under a chosen chip any more – an outline in accent on controlBg; `filled`
// is a dialog's main button, the face in accentFill with its label in accentContrast. Toggle-Chips zusätzlich mit Haken = Form.
// tone 'label' = reine Beschriftung ohne Akzent (KW-Label, Zähler) – Akzent bleibt echter Auswahl vorbehalten.
// disabled = bleibt als Knopf erkennbar (Rolle button, Zustand „deaktiviert“), 45 % wie der Icon-Knopf, ohne Druck und Hover.
// Sichtbare Höhe: komfortabel 44 px, kompakt 32 px; size 's' 28 px (Filter, Dauer); height setzt sie fest (Kopfzeilen-Reiter:
// auf Linie mit der Ansichts-Spur). r14-fm1 (N309): the face has the control's corner (RADIUS.control, 4); the prop `radius`
// that nobody used is gone.
// Touch-Ziel (Entscheidung D7, Plan §7.2): Taste (Pressable) und Fläche sind zwei Ebenen. Am Touch ist die Taste mindestens
// 44 × 44 px, die Fläche behält ihre Höhe und sitzt mittig darin – ein Filter-Chip bleibt 28 px hoch, trifft aber auf 44 px.
// Kein hitSlop: react-native-web 0.21 wertet es an Pressable nicht aus. Mit feinem Zeiger ist die Taste so groß wie die Fläche.
// r12fs/fs6 (Robin N056 point 3, V285; KZ-2, G2, G3): the topbar tab's buttons (size 'l') draw their symbol through `glyph` –
// ink2 at rest, ink on hover and while active – and a toggle's check takes the symbol's own box (`glyphSize`), so the width
// never changes when it toggles; `badge` adds the count pill, `chevron` the ▾ of a menu, `popup` its aria state (the face
// shows while the menu is open), `hoverFill` the tab's hover tone, `reserve` the width of another state with the content
// centered (Bearbeiten ↔ Fertig), `title` the web tooltip of a bare symbol, `labelMax` the widest a menu's value may be.
// `align` is gone (no reserved holes).
// r14-gf8 (Überläufe Fund 5; Robin N222 „brutale Schlitzer“): a chip is at most as wide as its place – the button and the face take
// at most 100 % of the row, the label shrinks and ends in „…“ (before, chips of long names reached up to 56 px over the details
// panel). `trail` is a second text after the label that never shrinks (a time range's bounds: only its name is cut).

import { Check, ChevronDown } from 'lucide-react-native';
import { forwardRef, type ReactNode } from 'react';
import { Platform, Pressable, type PressableStateCallbackType, StyleSheet, View } from 'react-native';

import { Text } from '@/ui/common/AppText';
import { controlSize, isTouchPointer } from '@/ui/common/IconButton';
import { useWebTitleRef } from '@/ui/common/webTitle';
import { TOUCH_TARGET_MIN, useTouchTarget } from '@/ui/state/density';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

/** Web: a menu opener for assistive technology (RN has no aria-haspopup prop; RN-Web passes it through). */
const HAS_POPUP_MENU = (Platform.OS === 'web' ? { 'aria-haspopup': 'menu' } : {}) as object;
/** r13-g29: the opener of a dialog (the date picker of „+ Datum“). */
const HAS_POPUP_DIALOG = (Platform.OS === 'web' ? { 'aria-haspopup': 'dialog' } : {}) as object;

type HoverState = PressableStateCallbackType & { hovered?: boolean };

export interface ChipProps {
  label?: string;
  /** Text after the label that is never cut (r14-gf8: „06:00–08:00“ after a range's name; the label ends in „…“ first). */
  trail?: string;
  /**
   * The chip takes its place's whole width, the label at its start and `trail` at its end (r14-gf8 Nachbesserung, R14-GF8-G4: a
   * list of time ranges – equal chips, the bounds in one column).
   */
  spread?: boolean;
  theme: Theme;
  active?: boolean;
  /** Toggle-Chip: aktiv zeigt zusätzlich einen Haken (with `glyph` in the symbol's box, only beside a label). */
  toggle?: boolean;
  color?: string;
  onPress?: () => void;
  icon?: ReactNode;
  tone?: 'default' | 'danger' | 'label';
  /** 's' 28 px (Filter, Dauer), 'm' Standard, 'l' Kopfzeile: Beschriftung 14 px wie die Ansichts-Spur. */
  size?: 's' | 'm' | 'l';
  mono?: boolean;
  /** Deaktiviert: sichtbar, aber ohne Druck (Opacity 0,45, accessibilityState.disabled) – etwa im Inspector. */
  disabled?: boolean;
  accessibilityLabel?: string;
  /** 'ghost' = leise Taste ohne Rahmen und Fläche in Ruhe (Nebenaktionen in Kopfzeilen); Hover/Druck/aktiv wie gewohnt. */
  variant?: 'outline' | 'ghost';
  /** Feste sichtbare Höhe statt der Dichte-Höhe; am Touch bleibt die Taste trotzdem mindestens 44 px hoch. */
  height?: number;
  /**
   * false: `active` shows only visually, without aria-pressed – for a button whose label itself changes with the state
   * (Bearbeiten ↔ Fertig); a toggle button has to keep its name (WAI-ARIA APG, Button pattern). Default true.
   */
  announceActive?: boolean;
  /**
   * Space between the button's side edges and the face, px (default 0). Where the button is larger than the face (touch, D7) the
   * face sits centered horizontally too, like the face of an `IconButton`: the bar's tab keeps equal visible gaps (V128).
   */
  inset?: number;
  /**
   * r14-sz: the face's padding beside its label, px (default by size: 's' 8, 'm' 10, 'l' 9) – the duration's chips in a column of
   * the two-column details stand in one row with less (DurationChips `fit`).
   */
  pad?: number;
  /** The symbol in the state's color (rest ink2, hover and active ink); drawn in place of `icon`. */
  glyph?: (color: string) => ReactNode;
  /** Box of `glyph`: a toggle's check takes the same box while active, so the width stays (default 16). */
  glyphSize?: number;
  /** A count beside the text as a pill (0 or absent: none). */
  badge?: number;
  /** ▾ after the value: the chip opens a menu. */
  chevron?: boolean;
  /** The chip opens a menu (r13-g29: or, `kind: 'dialog'`, a dialog); `open` = it is open (aria-expanded, the face shows while open). */
  popup?: { open: boolean; kind?: 'menu' | 'dialog' };
  /** Hover fill instead of controlHover (the topbar tab: tabHover). */
  hoverFill?: string;
  /**
   * Content of other states whose width the chip keeps (Bearbeiten ↔ Fertig, zoom „400 %“): laid out as invisible zero-height
   * lines under the content, so the face is exactly as wide as its widest state from the first frame, the content centered –
   * no estimate, no measurement after the paint (the hidden-twin pattern of bold-on-hover labels).
   */
  reserve?: readonly { text: string; glyph: boolean }[];
  /** Widest the label may be, px: beyond it ends in „…“ (a menu's value in the topbar tab, fs6). */
  labelMax?: number;
  /** Web tooltip (a bare symbol names itself, G3). */
  title?: string;
  /** Web: data attributes on the button. */
  webData?: Record<string, string>;
  /** With `chevron`: the menu's dot after ▾ – something is hidden (r13-u13, „Ansicht ▾•“); it never changes the chip's width. */
  dot?: boolean;
  /**
   * r14-dz (E45): the face's edge at rest is an input field's (`controlEdge`, ≥ 3:1, WCAG 1.4.11) instead of the button hairline –
   * a choice („45 min ˅“, „Nicht wiederholen ˅“) in a row of the details beside the clock fields, one build for every control there.
   */
  fieldEdge?: boolean;
  /** r14-dz Nachbesserung (R14-DZ-G7): the label in ink2 – a choice whose value is „none“ („Dauer: ohne“) says it quietly. */
  muted?: boolean;
  /**
   * r14-fa (ME4): a dialog's main button – the face filled in `accentFill`, its label in `accentContrast` (white, ≥ 4.5:1 in both
   * themes). Not a state: no aria-pressed. A danger chip ignores it (Löschen stays in `bad`).
   */
  filled?: boolean;
}

/** Web: the dot is marked for the tests (r13-u13). */
const DOT_MARK = (Platform.OS === 'web' ? { dataSet: { menudot: '1' } } : {}) as object;

/**
 * The menu's dot (r13-u13, U9a VORGABE §4): 6 × 6 in `accent`, 3 px after the stroke of ▾ and 4 px above its middle – laid over
 * the face's padding, so it shows and goes without moving anything (BM-08).
 */
function MenuDot({ theme }: { theme: Theme }) {
  return <View {...DOT_MARK} style={[styles.dot, { backgroundColor: theme.c.accent }]} />;
}

/** Ref zeigt auf die Taste (Pressable) – etwa um nach einer Rückfrage den Fokus auf den auslösenden Chip zurückzugeben. */
export const Chip = forwardRef<View, ChipProps>(function Chip(
  { label, trail, spread, theme, active, toggle, color, onPress, icon, tone = 'default', size = 'm', mono, disabled, accessibilityLabel, variant = 'outline', height, announceActive = true, inset, pad, glyph, glyphSize = 16, badge, chevron, popup, hoverFill, reserve, labelMax, title, webData, dot, fieldEdge, muted, filled },
  ref,
) {
  const ghost = variant === 'ghost';
  const danger = tone === 'danger';
  const isLabel = tone === 'label';
  const fill = !!filled && !danger;
  const labelColor = danger ? theme.c.bad : fill ? theme.c.accentContrast : muted ? theme.c.ink2 : theme.c.ink;
  const target = useTouchTarget();
  const hostRef = useWebTitleRef(ref, title);
  const faceHeight = height ?? (size === 's' ? 28 : target.minSize);
  // deaktiviert = Knopf ohne Druck, keine Beschriftung: Rolle und Zustand bleiben für Screenreader
  const button = (!!onPress || !!disabled) && !isLabel;
  const pressable = button && !disabled;
  const iconOnly = !label && !badge && !chevron;
  // Taste am Touch ≥ 44 × 44 (D7); Beschriftungen (tone 'label', ohne onPress) sind keine Ziele und bleiben so groß wie ihre Fläche
  const touch = button && isTouchPointer();
  const hitHeight = controlSize(faceHeight, touch);
  return (
    <Pressable
      ref={hostRef}
      onPress={pressable ? onPress : undefined}
      disabled={!pressable}
      accessibilityRole={button ? 'button' : undefined}
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected: announceActive && !!active, disabled: !pressable, expanded: popup?.open }}
      // RN-Web 0.21 übersetzt accessibilityState nicht: Auswahl-/Toggle-Zustand im Web als aria-pressed (gültig an role=button)
      {...(Platform.OS === 'web' && button && announceActive && active !== undefined ? { 'aria-pressed': !!active } : {})}
      aria-expanded={popup ? popup.open : undefined}
      {...(popup ? (popup.kind === 'dialog' ? HAS_POPUP_DIALOG : HAS_POPUP_MENU) : null)}
      {...(webData && Platform.OS === 'web' ? { dataSet: webData } : null)}
      style={[styles.hit, spread && styles.hitSpread, { minHeight: hitHeight, minWidth: touch ? TOUCH_TARGET_MIN : undefined, paddingHorizontal: inset }, disabled && styles.disabled]}
    >
      {({ hovered, pressed }: HoverState) => {
        const lit = (pressable && hovered) || !!active || !!popup?.open;
        const glyphColor = lit ? theme.c.ink : theme.c.ink2;
        const fillFace = pressable && pressed ? theme.c.accentFillPressed : pressable && hovered ? theme.c.accentFillHover : theme.c.accentFill;
        const content = (
          <>
            {glyph ? (
              // the check of an active toggle stands in the symbol's own box beside its text: the chip keeps its width (fs6); a bare
              // symbol stays itself and its face carries the state (FS6-KOPFZEILE-B6: a lone ✓ would not say what is on)
              toggle && active && label ? (
                <Check size={glyphSize} color={theme.c.ink} strokeWidth={2.5} />
              ) : (
                glyph(glyphColor)
              )
            ) : toggle && active ? (
              <Check size={12} color={theme.c.ink} strokeWidth={2.5} />
            ) : null}
            {color ? <View style={[styles.square, { backgroundColor: color }]} /> : null}
            {icon}
            {label ? (
              <Text
                numberOfLines={1}
                style={[
                  styles.label,
                  size === 'l' && styles.labelLarge,
                  { fontFamily: mono ? FONT.mono : FONT.uiMedium, fontVariant: mono ? ['tabular-nums'] : undefined, color: labelColor },
                  labelMax !== undefined && { maxWidth: labelMax },
                ]}
              >
                {label}
              </Text>
            ) : null}
            {trail ? (
              <Text
                numberOfLines={1}
                style={[styles.label, styles.trail, size === 'l' && styles.labelLarge, { fontFamily: mono ? FONT.mono : FONT.uiMedium, fontVariant: ['tabular-nums'], color: danger ? theme.c.bad : fill ? theme.c.accentContrast : theme.c.ink }]}
              >
                {trail}
              </Text>
            ) : null}
            {badge ? (
              <View {...BADGE_MARK} style={[styles.badge, { backgroundColor: theme.c.surface, borderColor: theme.c.border }]}>
                <Text style={[styles.badgeText, { fontFamily: FONT.mono, color: lit ? theme.c.ink : theme.c.ink2 }]}>{badge}</Text>
              </View>
            ) : null}
            {chevron ? (
              <View style={styles.chevron}>
                <ChevronDown size={14} color={glyphColor} strokeWidth={2} />
                {dot ? <MenuDot theme={theme} /> : null}
              </View>
            ) : null}
          </>
        );
        const row = { gap: size === 's' ? 5 : 6 };
        return (
          <View
            style={[
              styles.chip,
              size === 's' && styles.chipSmall,
              size === 'l' && styles.chipLarge,
              // r14-ko: a symbol and its label with nothing at the end (no trail, no ▾) stand together at the start
              spread && (glyph && !trail && !chevron ? styles.chipStart : styles.chipSpread),
              pad !== undefined && { paddingHorizontal: pad },
              iconOnly && { width: faceHeight, paddingHorizontal: 0, alignSelf: 'center' },
              {
                minHeight: faceHeight,
                // r14-fa (ME4): the main button filled; a chosen chip is its edge alone on the button's own face. Sammelrunde 1.1-M
                // (R14-FA-G1): the filled face answers the mouse and the press like every other chip
                backgroundColor: fill
                  ? fillFace
                  : active
                    ? theme.c.controlBg
                    : danger
                    ? theme.c.badSoft
                    : pressable && pressed
                      ? theme.c.controlPressed
                      : (pressable && hovered) || popup?.open
                        ? (hoverFill ?? theme.c.controlHover)
                        : isLabel || ghost
                          ? 'transparent'
                          : theme.c.controlBg,
                borderColor: fill ? fillFace : active ? theme.c.accent : danger ? theme.c.bad : isLabel || ghost ? 'transparent' : fieldEdge ? theme.c.controlEdge : theme.c.controlBorder,
              },
            ]}
          >
            {reserve?.length ? (
              // the content over invisible zero-height twins of the other states: the face takes the widest, the content centered
              <View style={styles.stack}>
                <View style={[styles.row, row]}>{content}</View>
                {reserve.map((r) => (
                  <View key={r.text} aria-hidden style={[styles.row, row, styles.twin]}>
                    {r.glyph ? <View style={{ width: glyphSize }} /> : null}
                    <Text numberOfLines={1} style={[styles.label, size === 'l' && styles.labelLarge, styles.twinText, { fontFamily: mono ? FONT.mono : FONT.uiMedium }]}>
                      {r.text}
                    </Text>
                  </View>
                ))}
              </View>
            ) : (
              content
            )}
          </View>
        );
      }}
    </Pressable>
  );
});

/** Web: the count pill is marked for the topbar's measurement (tests/web/r12-fs-kopfzeile.spec.ts). */
const BADGE_MARK = (Platform.OS === 'web' ? { dataSet: { tabbadge: '1' } } : {}) as object;

const styles = StyleSheet.create({
  // Taste: unsichtbar, so groß wie die Fläche – am Touch mindestens 44 px. Die Fläche füllt die Breite der Taste (wie vorher
  // der Chip selbst, auch wenn ein Elternteil streckt) und sitzt senkrecht mittig; Nur-Symbol-Chips bleiben quadratisch.
  // r14-gf8: button and face at most as wide as their place (Überläufe Fund 5)
  hit: { justifyContent: 'center', alignItems: 'stretch', maxWidth: '100%' },
  // `spread`: the place's whole width, the label at the start and the trail at the end (the gap between them at least the face's)
  hitSpread: { alignSelf: 'stretch' },
  chipSpread: { justifyContent: 'space-between' },
  chipStart: { justifyContent: 'flex-start' },
  chip: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 4, borderRadius: RADIUS.control, borderWidth: 1, maxWidth: '100%' },
  chipSmall: { paddingHorizontal: 8, paddingVertical: 2, gap: 5 },
  // the topbar tab (fs6, KZ-3): content 10 px from the face's edge (border 1 + 9), symbol ↔ text 6
  chipLarge: { paddingHorizontal: 9, gap: 6 },
  square: { width: 8, height: 8, borderRadius: RADIUS.part },
  disabled: { opacity: 0.45 },
  // the label gives way first (r14-gf8): it shrinks and ends in „…“, the trail and the symbols keep their width
  label: { fontSize: TYPE.chip, lineHeight: LINE.chip, flexShrink: 1 },
  trail: { flexShrink: 0 },
  labelLarge: { fontSize: TYPE.control, lineHeight: LINE.control },
  // count pill: 18 high (16 + border), radius 9, mono 12 px with tabular digits; at least 18 high (r14-rb1: with the system's
  // text size up to MAX_FONT_SCALE its line is 19.2 and the pill grows with it instead of cutting the digits – 18 at the normal size)
  badge: { minHeight: 18, minWidth: 18, borderRadius: 9, borderWidth: 1, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontSize: 12, lineHeight: 16, fontVariant: ['tabular-nums'] },
  // ▾ stands 4 px after the value (the face's gap is 6)
  chevron: { marginLeft: -2, width: 14, height: 14 },
  // r13-u13: ▾'s stroke ends about 3 px before its 14-px box (lucide: x 6–18 of 24, stroke 2) – the dot starts at the box's end
  // (3 px after the stroke) and at its top (4 px above ▾'s middle); it ends 6 px into the face's 10-px padding
  dot: { position: 'absolute', left: 14, top: 0, width: 6, height: 6, borderRadius: 3 },
  // `reserve`: the content and its twins stacked, centered; a twin lays out its width but has no height and paints nothing
  stack: { alignItems: 'center' },
  row: { flexDirection: 'row', alignItems: 'center' },
  twin: { height: 0, overflow: 'hidden' },
  twinText: { height: 0 },
});
