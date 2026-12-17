// r14-gf11 (Auftrag runde14-1.0.1 Paket GF11 requirements 1 and 2; N222): the rules
// (four, since r14-gl7 five with mixed-animated-style) of the static guards (scripts/statische-wachen.mjs, npm run check:statisch) on small sources in memory. Each rule has a
// counter-probe that must be red (a new violation) and fine cases that must stay silent; the known list may only shrink.

// TypeScript 6 no longer includes @types/node by itself (types: []); the guard reads files.
/// <reference types="node" />

import { describe, expect, it } from 'vitest';

import { checkSource, compareKnown, KNOWN, RULES } from '../../scripts/statische-wachen.mjs';

const GH = `import { Gesture } from 'react-native-gesture-handler';\n`;
const REA = `import Animated, { useFrameCallback } from 'react-native-reanimated';\n`;
const RN = `import { FlatList, ScrollView } from 'react-native';\n`;

type Finding = { rule: string; file: string; line: number; at: string; allowed?: string; badReason?: string };
const rulesOf = (file: string, text: string, opts?: { holdHomes: Set<string> }): string[] => (checkSource(file, text, opts) as Finding[]).map((f) => f.rule);

describe('static guards: one counter-probe per rule is red, the fine cases stay silent', () => {
  it('tap-max-duration: a tap without maxDuration is found, with maxDuration anywhere in its chain it is not', () => {
    const bad = `${GH}export const tap = Gesture.Tap()\n  .maxDistance(10)\n  .onEnd(() => undefined);\n`;
    const fine = `${GH}export const a = Gesture.Tap().maxDistance(10).maxDuration(60_000);\nexport const b = Gesture.Tap().numberOfTaps(2).maxDuration(450).onEnd(() => undefined);\n`;
    expect(checkSource('src/ui/a.tsx', bad)).toMatchObject([{ rule: 'tap-max-duration', line: 2, at: 'tap' }]);
    expect(rulesOf('src/ui/b.tsx', fine)).toEqual([]);
  });

  it('frame-callback-inline: an arrow or function expression is found, a stable callback is not', () => {
    const bad = `${REA}export function useA() {\n  const frame = useFrameCallback((f) => {\n    'worklet';\n  }, false);\n  const other = useFrameCallback(function onFrame() {\n    'worklet';\n  });\n  return [frame, other];\n}\n`;
    const fine = `${REA}import { useCallback } from 'react';\nexport function useB() {\n  const onFrame = useCallback(() => {\n    'worklet';\n  }, []);\n  return useFrameCallback(onFrame, false);\n}\n`;
    expect(checkSource('src/ui/a.ts', bad)).toMatchObject([
      { rule: 'frame-callback-inline', line: 3, at: 'useA/frame' },
      { rule: 'frame-callback-inline', line: 6, at: 'useA/other' },
    ]);
    expect(rulesOf('src/ui/b.ts', fine)).toEqual([]);
  });

  it('scroll-persist-taps: every scroll surface needs its own attribute (a spread does not count), Animated and gesture-handler kinds too', () => {
    const bad = [
      RN,
      `import { ScrollView as GhScroll } from 'react-native-gesture-handler';`,
      REA,
      `const props = { keyboardShouldPersistTaps: 'handled' as const };`,
      `export function A() {`,
      `  return (<>`,
      `    <ScrollView {...props} />`,
      `    <Animated.ScrollView horizontal />`,
      `    <FlatList data={[]} renderItem={() => null} />`,
      `    <GhScroll>{null}</GhScroll>`,
      `  </>);`,
      `}`,
    ].join('\n');
    const fine = `${RN}${REA}export function B() {\n  return (<>\n    <ScrollView keyboardShouldPersistTaps="handled" />\n    <Animated.ScrollView keyboardShouldPersistTaps="always" />\n  </>);\n}\n`;
    // a component of the app that is only called ScrollView is no scroll surface of React Native
    const own = `function ScrollView(p: { children?: unknown }) {\n  return p.children;\n}\nexport function C() {\n  return <ScrollView />;\n}\n`;
    expect((checkSource('src/ui/a.tsx', bad) as Finding[]).map((f) => [f.rule, f.line])).toEqual([
      ['scroll-persist-taps', 9],
      ['scroll-persist-taps', 10],
      ['scroll-persist-taps', 11],
      ['scroll-persist-taps', 12],
    ]);
    expect(rulesOf('src/ui/b.tsx', fine)).toEqual([]);
    expect(rulesOf('src/ui/c.tsx', own)).toEqual([]);
  });

  it('hold-gesture: activateAfterLongPress outside the shared hold gesture is found, inside it is not', () => {
    const text = `${GH}export const pan = Gesture.Pan().activateAfterLongPress(250).minDistance(0);\n`;
    expect(rulesOf('src/ui/drag/a.ts', text)).toEqual(['hold-gesture']);
    expect(rulesOf('src/ui/drag/holdGesture.ts', text, { holdHomes: new Set(['src/ui/drag/holdGesture.ts']) })).toEqual([]);
  });

  it('mixed-animated-style (r14-gl7, KP-1): layout and fast-path values in one style are found, two styles and other hooks are not', () => {
    const ANIM = `import { useAnimatedStyle, useDerivedValue } from 'react-native-reanimated';\n`;
    const bad = [
      ANIM,
      `export function Box({ w, x, c }: { w: { value: number }; x: { value: number }; c: { value: string } }) {`,
      `  const style = useAnimatedStyle(() => ({ width: w.value, transform: [{ translateX: x.value }] }));`,
      `  const tint = useAnimatedStyle(() => {`,
      `    const top = x.value;`,
      `    return { top, backgroundColor: c.value };`,
      `  });`,
      `  return [style, tint];`,
      `}`,
    ].join('\n');
    const fine = [
      ANIM,
      `export function Box({ w, x }: { w: { value: number }; x: { value: number } }) {`,
      `  const size = useAnimatedStyle(() => ({ width: w.value, height: w.value }));`,
      `  const motion = useAnimatedStyle(() => ({ opacity: 1, zIndex: 2, transform: [{ translateX: x.value }] }));`,
      `  const both = useDerivedValue(() => ({ width: w.value, opacity: 1 }));`,
      `  return [size, motion, both];`,
      `}`,
    ].join('\n');
    // a hook of the app that is only called useAnimatedStyle is none of Reanimated
    const own = `const useAnimatedStyle = (f: () => object) => f();\nexport const s = useAnimatedStyle(() => ({ width: 1, opacity: 1 }));\n`;
    expect(checkSource('src/ui/a.tsx', bad)).toMatchObject([
      { rule: 'mixed-animated-style', line: 4, at: 'Box/style' },
      { rule: 'mixed-animated-style', line: 5, at: 'Box/tint' },
    ]);
    expect(rulesOf('src/ui/b.tsx', fine)).toEqual([]);
    expect(rulesOf('src/ui/c.tsx', own)).toEqual([]);
  });
});

describe('exception with a reason', () => {
  it('a guard-ok comment on the line, above it or above its statement allows the place; a thin reason does not', () => {
    const text = [
      GH,
      `// guard-ok(tap-max-duration): a long press on the slider is still a tap, nothing competes here`,
      `export const a = Gesture.Tap().maxDistance(10);`,
      `export const b = Gesture.Tap(); // guard-ok(tap-max-duration): web-only stand-in for a click, no hold on it`,
      `export const c = [`,
      `  // guard-ok(tap-max-duration): ok`,
      `  Gesture.Tap(),`,
      `];`,
      `// guard-ok(scroll-persist-taps): wrong rule, does not allow a tap`,
      `export const d = Gesture.Tap();`,
    ].join('\n');
    const found = checkSource('src/ui/a.tsx', text) as Finding[];
    expect(found.map((f) => [f.line, f.allowed !== undefined, f.badReason])).toEqual([
      [4, true, undefined],
      [5, true, undefined],
      [8, false, 'ok'],
      [11, false, undefined],
    ]);
    const result = compareKnown(found, []);
    expect(result.allowed).toHaveLength(2);
    expect(result.bad).toMatchObject([{ line: 8 }]);
    expect(result.fresh.map((f: { lines: number[] }) => f.lines)).toEqual([[8], [11]]);
  });
});

describe('known list: only shrinks', () => {
  const tap = (n: number) => `${GH}export function Thing() {\n${Array.from({ length: n }, (_, i) => `  const t${i} = Gesture.Tap();`).join('\n')}\n  return 0;\n}\n`;
  const findings = (text: string) => checkSource('src/ui/x.tsx', text) as Finding[];

  it('the known number passes; one more is new (all lines of the place), one less asks to lower the entry', () => {
    const known = [
      { rule: 'tap-max-duration', file: 'src/ui/x.tsx', at: 'Thing/t0', count: 1, pkg: 'GF5' },
      { rule: 'tap-max-duration', file: 'src/ui/x.tsx', at: 'Thing/t1', count: 1, pkg: 'GF5' },
    ];
    expect(compareKnown(findings(tap(2)), known)).toMatchObject({ fresh: [], stale: [] });
    expect(compareKnown(findings(tap(3)), known)).toMatchObject({ fresh: [{ at: 'Thing/t2', lines: [5], known: 0 }], stale: [] });
    expect(compareKnown(findings(tap(1)), known)).toMatchObject({ fresh: [], stale: [{ at: 'Thing/t1', count: 1, found: 0 }] });
  });

  it('a violation that moves to another place counts as new there and stale where it was', () => {
    const known = [{ rule: 'tap-max-duration', file: 'src/ui/x.tsx', at: 'Thing/t0', count: 1, pkg: 'GF5' }];
    const moved = `${GH}export function Other() {\n  const t0 = Gesture.Tap();\n  return t0;\n}\n`;
    expect(compareKnown(findings(moved), known)).toMatchObject({ fresh: [{ at: 'Other/t0' }], stale: [{ at: 'Thing/t0' }] });
  });

  it('every known entry names a rule, a package and a positive count', () => {
    for (const k of KNOWN) {
      expect(Object.keys(RULES)).toContain(k.rule);
      // a package (GF…) or, for mixed styles beyond the board (r14-gl7), the item of the core study that removes them (KP-1)
      expect(k.pkg).toMatch(/^(GF\d+|KP-\d+)$/);
      expect(k.count).toBeGreaterThan(0);
    }
  });
});
