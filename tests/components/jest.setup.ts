// Jest-Umgebung für die Komponententests (Plan §11).
// Worklets und Reanimated 4 über ihre offiziellen Mocks: ohne native Laufzeit führen beide beim Import sonst
// Worklet-Initialisierung über JSI aus, die es in Jest nicht gibt. Der Gesture-Handler-Mock steht in jest.config.js (setupFiles).
// babel-jest hebt die jest.mock-Aufrufe über die Importe – der Import unten bekommt schon das gemockte Reanimated.

import { jest } from '@jest/globals';
import { setUpTests } from 'react-native-reanimated';

jest.mock('react-native-worklets', () => jest.requireActual('react-native-worklets/src/mock'));
// Gaps of the official Reanimated mock („ADD ME IF NEEDED“) that the native views reach (r14-gf1, diagnoses nativ-pruefweg,
// pinnwand-absturz and ansichtswechsel under .werkstatt/r16/diagnose): useReducedMotion, useFrameCallback (an inactive frame
// callback – nothing runs per frame in Jest), getStaticFeatureFlag (the perf HUD). Stable SharedValues: the mock made a new value
// on every render, so a value written in one render was gone in the next and every effect depending on one ran again; natively
// a SharedValue lives as long as its component. makeMutable gave the initial value itself, so a module SharedValue (the drag
// tuning in @/dev/tuning) had no `.value`. The mock module is a plain object (react-native-reanimated/mock.js): the gaps are set
// on it, everything else stays the official mock.
jest.mock('react-native-reanimated', () => {
  const mock = jest.requireActual<Record<string, unknown>>('react-native-reanimated/mock');
  const { useState } = jest.requireActual<typeof import('react')>('react');
  return Object.assign(mock, {
    makeMutable: mockMutable,
    useSharedValue: <T>(init: T) => useState(() => mockMutable(init))[0],
    useAnimatedRef: () => useState(() => ({ current: null }))[0],
    useDerivedValue: <T>(processor: () => T) => {
      const [derived] = useState(() => mockMutable<T | undefined>(undefined));
      derived.value = processor();
      return derived;
    },
    useReducedMotion: () => false,
    useFrameCallback: () => useState(() => ({ setActive: () => undefined, isActive: false, callbackId: -1 }))[0],
    getStaticFeatureFlag: () => false,
  });
});

/** A SharedValue as in Reanimated 4 (value, get, set with a value or an updater, modify), kept in plain JS. */
type MockMutable<T> = { value: T; get: () => T; set: (next: T | ((prev: T) => T)) => void; modify: (fn?: (prev: T) => T) => void };
// a function declaration (hoisted): the factory above runs when the setup's import below loads Reanimated; `mock…` so jest-hoist
// lets the factory name it
function mockMutable<T>(init: T): MockMutable<T> {
  let current = init;
  return {
    get value() {
      return current;
    },
    set value(next: T) {
      current = next;
    },
    get: () => current,
    set: (next) => {
      current = typeof next === 'function' ? (next as (prev: T) => T)(current) : next;
    },
    modify: (fn) => {
      if (fn) current = fn(current);
    },
  };
}
// Lucide-Icons mit testID „icon-<Name>“ (siehe lucideMock.ts)
jest.mock('lucide-react-native', () => jest.requireActual<typeof import('./lucideMock')>('./lucideMock').createLucideMock());

// Matcher wie toHaveAnimatedStyle und die Reanimated-Zeitsteuerung (withReanimatedTimer, advanceAnimationByTime)
setUpTests();

// Test environment only (Leitung, 2026-11-14, R13-ST1 Abschluss): test-renderer 1.3.0 (used by RNTL 14) bundles
// react-reconciler 0.34, which reads `transition.types` in its startTransition hook (React 19.3). React 19.2.3 leaves the field
// undefined, and the reconciler then throws "Cannot read properties of undefined (reading 'length')" in queueTransitionTypes
// whenever a transition lane is pending (webTransition.test.tsx, useValueAfterPaint with `transition`). The app is not affected:
// react-dom and the React Native renderer are the versions that match React 19.2.3. Every transition gets `types: null`, as
// React 19.3 does; the assertions of the tests stay as they are.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const reactExports = require('react') as {
  startTransition: (scope: () => unknown) => void;
  __CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE: { T: { types?: unknown } | null };
};
const reactInternals = reactExports.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
const startTransition192 = reactExports.startTransition;
reactExports.startTransition = (scope) =>
  startTransition192(() => {
    const t = reactInternals.T;
    if (t && t.types === undefined) t.types = null;
    return scope();
  });
