// The tray's handle in the calendar's head (r13-gk5, Robin N195 „das Ablage offen Folgewoche, das ist komplett sinnlos … das musst
// du bitte bei der Seitenleiste machen und nicht da oben“; SPEZ-N195 §4, §5.2, §7.1, K5): it stands only where the tray bar is
// shut into the head (place `head` of a window with a sidebar) and shows its symbol and the count of open items – never „Ablage“,
// „offen“ or a week. Its left edge is the edge of „Ablage einklappen“ in the open bar's head (16 px: open and shut at the same
// spot, K5). As wide as two digits need (R7-E6 h), so the title and the week control after it never move when the count changes;
// it shows „0“ too (SPEZ §4 drew the symbol alone, a narrower button – the place group would jump when the last item leaves).
// Tooltip and accessible name „Ablage ausklappen · 4 offen“. While the tray
// is in the head the whole head is the drop target „zurück in die Ablage“: while a drag of the calendar hovers it, a ring in
// `accent` marks the handle (only opacity, worklet with single SharedValues).
// r14-ka2 (E15, requirement 2): the handle of every tray that is not the open bar – in the calendar's head beside the shut bar
// and for the drawer (chosen while the drawer stands open), in the phone's operation left in the phone's bar (topbarInline lead).
// It stays the drop target „zurück in die Ablage“ while dragging (the whole head, on the phone the band of bar and head).
// Überholt durch N195: der Knopf „Ablage · 4 offen“ mit den Zustands-Symbolen in jedem Fenster über 820 px (r13-gk2, P08-B15) –
// die Ablage-Zeile trägt ihren Pfeil jetzt in jeder Breite, die offene Leiste ihren Knopf „Ablage einklappen“ selbst.

import { PanelLeftOpen } from 'lucide-react-native';
import type { Ref } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';

import { CALENDAR_HEAD, handleIconInset, handleWidth, headControl } from '@/core/layout/calendarHead';
import { CAL_TRAY } from '@/core/physics/calendarHit';
import { ToolButton } from '@/ui/common/ToolButton';
import { isDragActive, useDragShared } from '@/ui/drag/DragContext';
import { RADIUS } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

import type { CalendarDragController } from './useCalendarDrag';

/** Web: `data-trayring` on the drop ring (tests read its opacity), `data-trayhandle` on the handle. */
const RING_MARK: object = Platform.OS === 'web' ? { dataSet: { trayring: '1' } } : {};

/**
 * „Ablage ausklappen · 4 offen“ – the handle's name and tooltip; r14-ka2: „Ablage einklappen · 4 offen“ while the drawer it opened
 * stands open (the drawer's own head names its button „Ablage einklappen“ without the count).
 */
export function trayHandleName(count: number, open = false): string {
  return `${open ? 'Ablage einklappen' : 'Ablage ausklappen'} · ${count} offen`;
}

export interface TrayToggleProps {
  theme: Theme;
  /** Open items of the tray's week. */
  count: number;
  touch: boolean;
  onPress: () => void;
  drag: CalendarDragController;
  /**
   * r14-ka2 (requirement 2, Attrappe A 820 × 1180): the drawer stands open – the handle shows it chosen (accentSoft, as a chosen
   * tool) and its name says it closes. Absent: the handle of a closed tray, exactly as before.
   */
  open?: boolean;
  /** r14-ka2: the handle's own view (the phone's bar measures it as the drop target „zurück in die Ablage“). */
  hostRef?: Ref<View>;
  onLayout?: () => void;
  /**
   * Nachbesserung r14-ka2 (R14-KA2-G3): the symbol alone, a 44-px square – the phone's bar where the count would cut the
   * switcher's name (360 px); its name keeps the count.
   */
  bare?: boolean;
  /**
   * r14-fm2 (DURCHSICHT §3 „Neu gefunden“): the button's corner – RADIUS.part in the phone's bar (beside the view switcher's
   * parts), its drop ring the corner plus the 2-px gap (4); absent: RADIUS.control as in the calendar's head (ring 6).
   */
  radius?: number;
}

export function TrayToggle({ theme, count, touch, onPress, drag, open, hostRef, onLayout, bare, radius = RADIUS.control }: TrayToggleProps) {
  const size = CALENDAR_HEAD.buttonIcon;
  const { phase } = useDragShared();
  const { owner, snapKind } = drag;
  const ring = useAnimatedStyle(() => ({ opacity: owner.value === 1 && isDragActive(phase.value) && snapKind.value === CAL_TRAY ? 1 : 0 }));
  const name = trayHandleName(count, !!open);
  return (
    <View ref={hostRef} onLayout={onLayout} style={styles.wrap}>
      <ToolButton
        theme={theme}
        height={headControl(touch)}
        icon={(c) => <PanelLeftOpen size={size} color={c} />}
        label={bare ? undefined : String(count)}
        // closed: no `selected` at all – the face, its width and its name stay exactly as before (Gleichheitsprobe)
        selected={open ? true : undefined}
        // R13-GK5-G3: the symbol where „Ablage einklappen“ draws its own, the second digit's room on the right
        start={bare ? undefined : true}
        padLeft={bare ? undefined : handleIconInset(touch)}
        gap={CALENDAR_HEAD.handleGap}
        padRight={bare ? undefined : CALENDAR_HEAD.handlePad}
        minWidth={bare ? headControl(touch) : handleWidth(touch)}
        accessibilityLabel={name}
        title={name}
        webData={{ trayhandle: '1' }}
        radius={radius}
        onPress={onPress}
      />
      <Animated.View style={[styles.ring, { borderColor: theme.c.accent, borderRadius: radius + RING_GAP }, ring]} {...RING_MARK} />
    </View>
  );
}

/** The drop ring stands this far around the button; its corner is the button's plus this gap (DURCHSICHT §2, Zusatz 2). */
const RING_GAP = 2;

const styles = StyleSheet.create({
  wrap: { flexShrink: 0, justifyContent: 'center' },
  // the target ring round the button; its corner (the button's plus RING_GAP) is set in the element
  ring: { position: 'absolute', left: -RING_GAP, right: -RING_GAP, top: -RING_GAP, bottom: -RING_GAP, borderWidth: 2, pointerEvents: 'none' },
});
