// A press of the calendar that is a tap (Tipp-Regel, D4): a click after a way from 10 px is none, nor is the click the browser still
// sends after a drag (`consume`). Shared by the free areas (DayColumn useFreeAreaPress) and the day's head (TodayMark, r14-kr3).

import { useRef } from 'react';
import { type GestureResponderEvent, Platform } from 'react-native';

import { pressTravelled } from '@/core/physics/calendarHit';

/** Weg, bis zu dem Loslassen noch ein Tipp ist (D4, wie TAP_SLOP_PX im Drag-Controller). */
export const TAP_SLOP_PX = 10;

/** Seitenkoordinaten eines Zeiger-Ereignisses (Druck bzw. Klick); ohne Zeiger (Tastatur) null. */
export function pagePoint(e: { nativeEvent?: unknown } | null | undefined): { x: number; y: number } | null {
  const ne = e?.nativeEvent as { pageX?: unknown; pageY?: unknown } | undefined;
  return ne && typeof ne.pageX === 'number' && typeof ne.pageY === 'number' ? { x: ne.pageX, y: ne.pageY } : null;
}

/**
 * A press without a pointer (Enter, space, assistive technology). Web: the browser turns a key on a `<button>` into a click with
 * `detail` 0 (its point is the button's corner or 0/0, no place anyone pressed); other roles hand over the raw key event.
 */
export function pressedByKeys(e: { nativeEvent?: unknown } | null | undefined): boolean {
  if (Platform.OS !== 'web') return false;
  const ne = e?.nativeEvent as { detail?: unknown } | undefined;
  return !ne || ne.detail === 0;
}

interface TapHandlers {
  /** Web: where the press began. */
  onPointerDown?: (e: { nativeEvent?: unknown }) => void;
  /** Natively the same. */
  onPressIn?: (e: GestureResponderEvent) => void;
  onPress: (e: GestureResponderEvent) => void;
}

/** The handlers of a Pressable whose press must be a tap; a press by the keyboard always is one (a drag before it left its point). */
export function useTapPress(onPress: (e: GestureResponderEvent) => void, consume?: () => boolean): TapHandlers {
  const pressAt = useRef<{ x: number; y: number } | null>(null);
  const note = (e: { nativeEvent?: unknown }) => {
    pressAt.current = pagePoint(e);
  };
  return {
    ...(Platform.OS === 'web' ? { onPointerDown: note } : { onPressIn: note }),
    onPress: (e: GestureResponderEvent) => {
      if (consume?.()) return;
      const down = pressAt.current;
      pressAt.current = null;
      const up = pressedByKeys(e) ? null : pagePoint(e);
      if (down && up && pressTravelled(up.x - down.x, up.y - down.y, TAP_SLOP_PX)) return;
      onPress(e);
    },
  };
}
