// Dichte (Plan §7.2): auto = kompakt bei Breite ≥ 1024 px UND feinem Zeiger, sonst komfortabel.

import { Dimensions, Platform, useWindowDimensions } from 'react-native';

import type { Density } from '@/core/layout/density';
import { BREAKPOINT_DESKTOP } from '@/core/layout/breakpoints';
import { useAppStore } from '@/ui/state/appStore';

export function hasFinePointer(): boolean {
  if (Platform.OS !== 'web') return false;
  const w = globalThis as unknown as { matchMedia?: (q: string) => { matches: boolean } };
  return !!w.matchMedia?.('(pointer: fine)').matches;
}

function densityFor(setting: string, width: number): Density {
  if (setting === 'compact' || setting === 'comfortable') return setting;
  return width >= BREAKPOINT_DESKTOP && hasFinePointer() ? 'compact' : 'comfortable';
}

export function useDensity(): Density {
  const setting = useAppStore((s) => s.settings.density);
  const { width } = useWindowDimensions();
  return densityFor(setting, width);
}

/** The density at the moment of the call, outside a render (r14-pt: the heights of a pinboard that is not shown). */
export function densityNow(): Density {
  return densityFor(useAppStore.getState().settings.density, Dimensions.get('window').width);
}

/**
 * Mindestgröße eines Touch-Ziels (Plan §7.2): komfortabel 44 px, kompakt 32 px + hitSlop, sodass das Ziel ≥ 44 px wird.
 * TouchTarget carries no hitSlop: it has no effect on RN-Web's Pressable (L-10), so controls reach the target through
 * minSize/controlSize instead (D7).
 */
export const TOUCH_TARGET_MIN = 44;

interface TouchTarget {
  minSize: number;
}

function touchTargetFor(density: Density): TouchTarget {
  return { minSize: density === 'comfortable' ? TOUCH_TARGET_MIN : 32 };
}

export function useTouchTarget(): TouchTarget {
  return touchTargetFor(useDensity());
}
