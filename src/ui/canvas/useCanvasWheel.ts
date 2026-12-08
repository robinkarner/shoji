// Natively there is no wheel on the pinboard: two fingers zoom (the pinch of the surface). Web variant: useCanvasWheel.web.ts.

import type { RefObject } from 'react';
import type { View } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';

export interface CanvasWheelOptions {
  active: boolean;
  targetRef: RefObject<View | null>;
  camX: SharedValue<number>;
  camY: SharedValue<number>;
  camZ: SharedValue<number>;
  onWheel: (kind: 'wheel-pan' | 'wheel-zoom') => void;
}

export function useCanvasWheel(_options: CanvasWheelOptions): void {}
