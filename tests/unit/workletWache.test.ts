// r14-gf1 (Auftrag runde14-1.0.1 Paket GF1 requirement 3; Robin N214 „Pinwand stürzt einfach die App ab.“): the rules of the
// worklet guard (scripts/worklet-wache.mjs, npm run check:worklets) on a small project in memory, transformed with the project's
// Babel config as for an iOS release build. Each scenario is one file; the guard must report exactly the files whose worklet
// would throw on the UI runtime – the class of the pinboard crash (deleteZoneRect without 'worklet') and of L-01 (a module value
// as a parameter default) – and nothing in the files where the call is fine (runOnJS gestures, scheduleOnRN, hook objects of
// worklets, SharedValue methods, data methods, props whose every definition is a worklet).

// TypeScript 6 no longer includes @types/node by itself (types: []); the guard runs Babel.
/// <reference types="node" />

import { beforeAll, describe, expect, it } from 'vitest';

import { checkWorklets, createProject, nativeSources } from '../../scripts/worklet-wache.mjs';

const RN = `import { scheduleOnRN } from 'react-native-worklets';\n`;
const REA = `import { useAnimatedStyle, useDerivedValue, useSharedValue, withSpring, interpolate } from 'react-native-reanimated';\n`;
const GH = `import { Gesture } from 'react-native-gesture-handler';\n`;

const FILES: Record<string, string> = {
  'src/core/plain.ts': `export function plain(n: number): number {\n  return n + 1;\n}\n`,
  'src/core/work.ts': [
    `export const LIMIT = 4;`,
    `export function work(n: number): number {\n  'worklet';\n  return n + 1;\n}`,
    `export function withDefault(n: number, m: number = LIMIT): number {\n  'worklet';\n  return n + m;\n}`,
    `export function inBody(n: number, m?: number): number {\n  'worklet';\n  return n + (m ?? LIMIT);\n}`,
  ].join('\n'),
  'src/core/index.ts': `export { work as reexported } from './work';\n`,
  'src/ui/useTools.ts': `import { useCallback, useMemo } from 'react';\nexport function useTools() {\n  const fine = useCallback((n: number) => {\n    'worklet';\n    return n;\n  }, []);\n  const bad = useCallback((n: number) => n, []);\n  const memo = useMemo(() => ({ alsoFine: fine }), [fine]);\n  return { fine, bad, memo };\n}\n`,
  'src/ui/store.ts': `import { create } from 'zustand';\nexport const useThing = create(() => ({ a: 1 }));\n`,
  // the pinboard crash: a worklet's style calls a plain function (line 4)
  'src/ui/callsPlain.tsx': `${REA}import { plain } from '@/core/plain';\nexport function A() {\n  return useAnimatedStyle(() => ({ opacity: plain(1) }));\n}\n`,
  'src/ui/callsWork.tsx': `${REA}import { work } from '@/core/work';\nimport { reexported } from '@/core';\nexport function B() {\n  return useAnimatedStyle(() => ({ opacity: work(1) + reexported(2) }));\n}\n`,
  'src/ui/gestureJs.tsx': `${GH}import { plain } from '@/core/plain';\nexport const before = Gesture.Tap().runOnJS(true).onEnd(() => {\n  plain(1);\n});\nexport const after = Gesture.Tap().onEnd(() => {\n  plain(1);\n}).runOnJS(true);\n`,
  'src/ui/gestureUi.tsx': `${GH}import { plain } from '@/core/plain';\nexport const g = Gesture.Tap().onEnd(() => {\n  plain(1);\n});\n`,
  'src/ui/toRN.tsx': `${GH}${RN}import { plain } from '@/core/plain';\nexport const g = Gesture.Tap().onEnd(() => {\n  scheduleOnRN(plain, 1);\n});\n`,
  'src/ui/hookFine.tsx': `${REA}import { useTools } from './useTools';\nexport function C() {\n  const { fine, memo } = useTools();\n  const alsoFine = memo.alsoFine;\n  return useAnimatedStyle(() => ({ a: fine(1) + alsoFine(2) }));\n}\n`,
  'src/ui/hookBad.tsx': `${REA}import { useTools } from './useTools';\nexport function D() {\n  const tools = useTools();\n  const bad = tools.bad;\n  return useDerivedValue(() => bad(1));\n}\n`,
  'src/ui/storeHook.tsx': `${REA}import { useThing } from './store';\nexport function E() {\n  return useAnimatedStyle(() => ({ a: useThing.getState().a }));\n}\n`,
  'src/ui/defaults.tsx': `${REA}import { withDefault, inBody } from '@/core/work';\nexport function F() {\n  return useAnimatedStyle(() => ({ a: withDefault(1) + inBody(1) }));\n}\n`,
  'src/ui/libs.tsx': `${REA}import { getRelativeCoords } from 'react-native-reanimated';\nexport function G() {\n  return useAnimatedStyle(() => ({ a: withSpring(interpolate(1, [0, 1], [0, 2])), b: getRelativeCoords }));\n}\nexport function H() {\n  return useDerivedValue(() => getRelativeCoords(null as never, 0, 0));\n}\n`,
  'src/ui/propsBad.tsx': `${GH}function Child({ onHit }: { onHit: () => void }) {\n  return Gesture.Tap().onEnd(() => {\n    onHit();\n  });\n}\nexport function Parent() {\n  const handleHit = () => undefined;\n  return <Child onHit={handleHit} />;\n}\n`,
  'src/ui/propsFine.tsx': `${GH}import { work } from '@/core/work';\nfunction Child({ onLand }: { onLand: (n: number) => number }) {\n  return Gesture.Tap().onEnd(() => {\n    onLand(1);\n  });\n}\nexport function Parent() {\n  return <Child onLand={work} />;\n}\n`,
  'src/ui/values.tsx': `${REA}${GH}export function I({ carried, shared }: { carried: string; shared: { set(v: number): void } }) {\n  const own = useSharedValue(0);\n  return Gesture.Tap().onEnd(() => {\n    if (carried.indexOf('|a|') >= 0) shared.set(1);\n    own.set(2);\n  });\n}\n`,
  'src/ui/callback.tsx': `${REA}export function J() {\n  const v = useSharedValue(0);\n  const done = () => undefined;\n  return useAnimatedStyle(() => ({ a: (v.value = withSpring(1, {}, done)) }));\n}\n`,
  // web only: never in a native bundle, never checked
  'src/ui/webOnly.web.tsx': `${REA}import { plain } from '@/core/plain';\nexport function K() {\n  return useAnimatedStyle(() => ({ opacity: plain(1) }));\n}\n`,
};

type Finding = { file: string; line: number | null; worklet: string; name: string; why: string };
let findings: Finding[] = [];
const files = (list: Finding[]) => [...new Set(list.map((f) => f.file))].sort();
const of = (file: string) => findings.filter((f) => f.file === file);

beforeAll(() => {
  const project = createProject({ files: Object.keys(FILES), read: (rel: string) => FILES[rel] });
  findings = checkWorklets(project).findings;
}, 120_000);

describe('worklet guard (npm run check:worklets)', () => {
  it('reports exactly the files whose worklet would throw on the UI runtime', () => {
    expect(files(findings)).toEqual(['src/core/work.ts', 'src/ui/callback.tsx', 'src/ui/callsPlain.tsx', 'src/ui/gestureUi.tsx', 'src/ui/hookBad.tsx', 'src/ui/libs.tsx', 'src/ui/propsBad.tsx', 'src/ui/storeHook.tsx']);
  });

  it('a plain function called in a worklet (the pinboard crash), with the line of the call', () => {
    expect(of('src/ui/callsPlain.tsx')).toMatchObject([{ name: 'plain', line: 4, why: expect.stringContaining('keine Worklet-Funktion') }]);
    expect(of('src/ui/gestureUi.tsx')).toMatchObject([{ name: 'plain', line: 4 }]);
    expect(of('src/ui/hookBad.tsx')).toMatchObject([{ name: 'bad' }]);
  });

  it('a module value as a parameter default is no part of the closure (L-01); read in the body it is', () => {
    expect(of('src/core/work.ts')).toMatchObject([{ worklet: 'withDefault', name: 'LIMIT', line: 6, why: expect.stringContaining('ReferenceError') }]);
  });

  it('a member of a plain function (a store hook’s getState) and a library function not known as a worklet', () => {
    expect(of('src/ui/storeHook.tsx')).toMatchObject([{ name: 'useThing.getState', why: expect.stringContaining('ist eine Funktion') }]);
    expect(of('src/ui/libs.tsx')).toMatchObject([{ name: 'getRelativeCoords', why: expect.stringContaining('react-native-reanimated:getRelativeCoords') }]);
  });

  it('a prop with a plain definition at a call site, and a plain callback handed to withSpring', () => {
    expect(of('src/ui/propsBad.tsx')).toMatchObject([{ name: 'onHit', why: expect.stringContaining('nicht jede Definition von „onHit“') }]);
    expect(of('src/ui/callback.tsx')).toMatchObject([{ name: 'done', why: expect.stringContaining('Rückruf von withSpring') }]);
  });

  it('fine: worklets across modules and re-exports, runOnJS gestures (before or after the callback), scheduleOnRN, hook objects, props of worklets, SharedValue and data methods; .web files are not checked', () => {
    for (const file of ['src/ui/callsWork.tsx', 'src/ui/gestureJs.tsx', 'src/ui/toRN.tsx', 'src/ui/hookFine.tsx', 'src/ui/defaults.tsx', 'src/ui/propsFine.tsx', 'src/ui/values.tsx', 'src/ui/webOnly.web.tsx']) {
      expect(of(file)).toEqual([]);
    }
  });
});

describe('native sources', () => {
  it('no .web and .d.ts files; a plain file only where no .native (or .ios and .android) replaces it', () => {
    const list = ['src/a.ts', 'src/a.web.ts', 'src/b.ts', 'src/b.native.ts', 'src/c.ts', 'src/c.native.tsx', 'src/c.ios.ts', 'src/c.android.ts', 'src/d.d.ts', 'src/e.json'];
    expect(nativeSources(list)).toEqual(['src/a.ts', 'src/b.native.ts', 'src/c.ios.ts', 'src/c.android.ts']);
  });
});
