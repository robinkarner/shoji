// Testumgebung (Plan §11): Reanimated 4, Worklets und Gesture Handler 2.x laufen in Jest über ihre offiziellen Mocks.
// Sichert ab, dass künftige Tests für Bauteile mit Animationen oder Gesten (Board, Kalender) überhaupt rendern können.

import { describe, expect, it } from '@jest/globals';
import { render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

function Probe() {
  const offset = useSharedValue(12);
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: offset.get() }], opacity: 0.5 }));
  const pan = Gesture.Pan()
    .activeOffsetX([-8, 8])
    .failOffsetY([-12, 12])
    .onEnd((e) => {
      offset.set(withSpring(0, { stiffness: 400, damping: 30, mass: 1, velocity: e.velocityY, energyThreshold: 6e-9 }));
    });
  return (
    <GestureHandlerRootView>
      <GestureDetector gesture={pan}>
        <Animated.View testID="probe" style={style}>
          <Text>Kasterl</Text>
        </Animated.View>
      </GestureDetector>
    </GestureHandlerRootView>
  );
}

describe('Testumgebung', () => {
  it('Animated.View mit useAnimatedStyle rendert im GestureDetector', async () => {
    await render(<Probe />);
    expect(screen.getByText('Kasterl')).toBeOnTheScreen();
    expect(screen.getByTestId('probe')).toHaveStyle({ opacity: 0.5, transform: [{ translateY: 12 }] });
  });

  it('scheduleOnRN ruft die Funktion mit den Argumenten auf – wie nativ nicht sofort, sondern als Mikrotask (Worklets-Mock)', async () => {
    const calls: number[][] = [];
    scheduleOnRN((a: number, b: number) => calls.push([a, b]), 1, 2);
    expect(calls).toEqual([]);
    await Promise.resolve();
    expect(calls).toEqual([[1, 2]]);
  });
});
