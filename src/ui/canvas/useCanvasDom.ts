// Natively there is no keyboard focus walk, clipboard event or right click on the pinboard: the card menu comes from the „⋯“ of
// the chosen card, a long press lifts. Web variant: useCanvasDom.web.ts.

import type { RefObject } from 'react';
import type { View } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';

import type { Id } from '@/core/domain/types';

export interface CanvasDomOptions {
  surfaceRef: RefObject<View | null>;
  active: boolean;
  pointer: { current: { x: number; y: number } | undefined };
  spaceHeld: SharedValue<number>;
  focusCardRef: { current: (id: Id) => void };
  order: () => readonly Id[];
  /** The middle mouse button pans (web). */
  middlePan: { begin(): void; move(dx: number, dy: number): void; end(): void };
}

export function useCanvasDom(_options: CanvasDomOptions): void {}
