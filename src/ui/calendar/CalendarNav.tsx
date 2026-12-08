// Wochen- bzw. Tagesnavigation des Kalenders (Design-Runde 10): EIN Steuerelement ‹ Aktuelle KW ›, dezent über dem Raster –
// es steht dort, wo vorher das Wochen-Menü „Vorwoche | diese | Folgewoche“ der Ablage saß (Eigentümer 2026-10-10). Die Pfeile
// blättern um die Schrittweite der Ansicht (Woche, 3 Tage, Tag); Wischen blättert ebenso.
// r13-kk1 (Robin N025 „Hute oben rechts zu Akutelle KW“, V090, V418): the middle reads „Aktuelle KW“ – in the week it goes to the
// current week, in „Tag“ and „3 Tage“ to today; both scroll to the now line (Calendar `goToToday`, the same as T). The arrows
// (Robin N017 „auch pfeile nächste vorherige woche größer“, V085, KK1-E2): the chevron 20 px.
// r13-gk2 (N187, docs/runde13/n187/SPEZ.md §4.2): the recipe of the calendar head's surfaces – one group as high as every surface
// of the head (34 with the mouse, 44 at the touch), frame controlBorder with the corner of a control (4; überholt: 8), ‹ and › square, the middle symbol 16 and
// „Aktuelle KW“ in Inter 600 14/20 (padding 0 10, gap 6), dividers 1 px controlBorder; where the head is tight the middle is a
// square with its symbol (core/layout/calendarHead level 2). The frame is drawn over the cells, so every cell keeps the full
// height as its target (D7: 44 px at the touch). Überholt durch N187: 32 px hoch mit 40 px breiten Pfeilen, Text 13 px medium.
// Tastatur (KAL-07): ← / T / → tun dasselbe (calendarCommands.ts); im Web nennen Tooltip und aria-keyshortcuts die Taste.
// r14-gf17 (GF17 requirement 7, Konsistenz K16): in „Tag“ and „3 Tage“ the middle reads „Heute“ (name „Zu heute“) – where it goes;
// in the week „Aktuelle KW“ (core/layout/calendarHead navJumpText). The middle is as wide as „Aktuelle KW“ in every view, its
// content centred (navMiddleWidth): a switch of the view moves nothing in the head (N198, Lage Δ 0).

import { CalendarCheck, ChevronLeft, ChevronRight } from 'lucide-react-native';
import { type ReactNode, useEffect, useRef } from 'react';
import { Platform, Pressable, type PressableStateCallbackType, StyleSheet, View } from 'react-native';

import { CALENDAR_HEAD, headControl, navMiddleWidth } from '@/core/layout/calendarHead';
import { Text } from '@/ui/common/AppText';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

type HoverState = PressableStateCallbackType & { hovered?: boolean };

export interface CalendarNavProps {
  theme: Theme;
  onPrev: () => void;
  onNext: () => void;
  onToday: () => void;
  /** Schrittweite für die Beschriftung der Pfeile: 'Woche' | 'Tag' | '3 Tage'. */
  stepLabel: string;
  /** r14-gf17: the middle's word and name by the view (core navJumpText: „Aktuelle KW“, in „Tag“ and „3 Tage“ „Heute“). */
  jump: { text: string; name: string };
  /** Nur Symbol statt „Aktuelle KW“ (wenig Platz). */
  iconOnly?: boolean;
  /** Touch-Bedienung: Zellen 44 px (D7). */
  touch?: boolean;
  /**
   * r14-tp2: the keys ← T → act on this group (default) – tooltip and aria-keyshortcuts name them; false where no key steps yet (the
   * day plan's head until its keys come, TP9): then the tooltip is the bare name.
   */
  shortcuts?: boolean;
}

/** The arrows' chevron (KK1-E2). */
const CHEVRON = 20;

interface NavCellProps {
  theme: Theme;
  onPress: () => void;
  label: string;
  /** Taste mit derselben Wirkung (KAL-07): Name nach aria-keyshortcuts („ArrowLeft“, „T“) und Zeichen im Tooltip; absent: none. */
  shortcut?: { aria: string; shown: string };
  height: number;
  style: object;
  children: (hovered: boolean) => ReactNode;
}

/** Eine Zelle der Leiste; im Web mit Tooltip „Woche vor (→)“ – RN-Web 0.21 reicht `title` am Pressable nicht durch. */
function NavCell({ theme, onPress, label, shortcut, height, style, children }: NavCellProps) {
  const ref = useRef<View | null>(null);
  const tooltip = shortcut ? `${label} (${shortcut.shown})` : label;
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const el = ref.current as unknown as HTMLElement | null;
    if (el) el.title = tooltip;
  }, [tooltip]);
  return (
    <Pressable
      ref={ref}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      {...(Platform.OS === 'web' && shortcut ? { 'aria-keyshortcuts': shortcut.aria } : {})}
      style={({ hovered, pressed }: HoverState) => [styles.cell, { height }, style, { backgroundColor: pressed ? theme.c.controlPressed : hovered ? theme.c.controlHover : 'transparent' }]}
    >
      {({ hovered }: HoverState) => children(!!hovered)}
    </Pressable>
  );
}

const KEY_PREV = { aria: 'ArrowLeft', shown: '←' };
const KEY_TODAY = { aria: 'T', shown: 'T' };
const KEY_NEXT = { aria: 'ArrowRight', shown: '→' };

export function CalendarNav({ theme, onPrev, onNext, onToday, stepLabel, jump, iconOnly, touch, shortcuts = true }: CalendarNavProps) {
  // every cell as high as the head's surfaces; the arrows and the bare middle are squares of that height
  const h = headControl(!!touch);
  const divider = <View style={[styles.divider, { height: h - 12, backgroundColor: theme.c.controlBorder }]} />;
  return (
    <View accessibilityRole="toolbar" accessibilityLabel="Navigation" style={[styles.wrap, { height: h, backgroundColor: theme.c.controlBg }]}>
      <NavCell theme={theme} onPress={onPrev} label={`${stepLabel} zurück`} shortcut={shortcuts ? KEY_PREV : undefined} height={h} style={{ width: h }}>
        {(hv) => <ChevronLeft size={CHEVRON} color={hv ? theme.c.ink : theme.c.ink2} strokeWidth={2.2} />}
      </NavCell>
      {divider}
      <NavCell theme={theme} onPress={onToday} label={jump.name} shortcut={shortcuts ? KEY_TODAY : undefined} height={h} style={{ width: iconOnly ? h : navMiddleWidth() }}>
        {(hv) => (
          <>
            <CalendarCheck size={CALENDAR_HEAD.buttonIcon} color={hv ? theme.c.ink : theme.c.ink2} />
            {iconOnly ? null : (
              <Text numberOfLines={1} style={[styles.label, { fontFamily: FONT.uiSemibold, color: theme.c.ink }]}>
                {jump.text}
              </Text>
            )}
          </>
        )}
      </NavCell>
      {divider}
      <NavCell theme={theme} onPress={onNext} label={`${stepLabel} vor`} shortcut={shortcuts ? KEY_NEXT : undefined} height={h} style={{ width: h }}>
        {(hv) => <ChevronRight size={CHEVRON} color={hv ? theme.c.ink : theme.c.ink2} strokeWidth={2.2} />}
      </NavCell>
      {/* the frame over the cells: they keep the group's full height (and their hover reaches its edge) */}
      <View style={[styles.frame, { borderColor: theme.c.controlBorder }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  // the clip and the frame over it share one corner, or the fill shows at the corner
  wrap: { flexDirection: 'row', alignItems: 'center', borderRadius: RADIUS.control, overflow: 'hidden', flexShrink: 0 },
  cell: { alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: CALENDAR_HEAD.buttonGap },
  divider: { width: CALENDAR_HEAD.navDivider },
  frame: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, borderWidth: 1, borderRadius: RADIUS.control, pointerEvents: 'none' },
  label: { fontSize: TYPE.control, lineHeight: LINE.control },
});
