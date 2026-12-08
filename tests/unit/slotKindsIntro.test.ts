// The introduction „Möchtest du sehen, wie Fächer funktionieren?“ (r13-u10, worded so since r13-g3; U10 requirements 1–3; Robin N061 V355): when the question is due
// (once per device – the flag; a column without compartments; never where a column already has another kind than „Eigene“, old
// all-days columns included) and the loops of the kind cards (U10 requirement 2: about 3 s, transform and opacity only; every
// channel ends where it starts, the card stays in its scene, each scene ends where its kind says; the still images of reduced
// motion show the card in its place).

import { describe, expect, it } from 'vitest';

import { introSeenFrom, kindsInUse, SLOT_KINDS_INTRO_FLAG, slotKindsIntroDue } from '../../src/core/domain/slotKindsIntro';
import { daySlot, plainSlot, type SlotModeView } from '../../src/core/domain/slots';
import { defaultStages } from '../../src/core/domain/stages';
import type { Column } from '../../src/core/domain/types';
import { KIND_LOOP_MS, KIND_LOOP_STILL, KIND_SCENE, KIND_SCENES, keyAt, kindLoopPose, type LoopKeys, sceneCardTop, sceneCardW, sceneRowHeight, sceneRowTop } from '../../src/core/layout/kindLoops';

let n = 0;
const ids = () => `s${++n}`;
const column = (over: Partial<Column> = {}): Column => ({ id: `c${++n}`, name: 'Uni', colorKey: 'blue', order: 0, createdAt: 1, updatedAt: 1, ...over });
const KINDS: readonly SlotModeView[] = ['stages', 'weekdays', 'free', 'today'];

describe('slotKindsIntroDue: once per device, at a column without compartments, not where the kinds are known', () => {
  it('asks for a column without compartments when the flag is read and not set, and no column has another kind', () => {
    const fresh = column();
    const others = [fresh, column({ slots: [plainSlot('a', 'Lesen')] })];
    expect(kindsInUse(others)).toBe(false);
    expect(slotKindsIntroDue(false, fresh, kindsInUse(others))).toBe(true);
  });

  it('never before the flag is read, never after it is set (also after „Später“: the flag is written when it shows)', () => {
    const fresh = column();
    expect(slotKindsIntroDue(undefined, fresh, false)).toBe(false);
    expect(slotKindsIntroDue(true, fresh, false)).toBe(false);
  });

  it('never for a column with compartments, and not without a column', () => {
    expect(slotKindsIntroDue(false, column({ slots: [plainSlot('a', 'Lesen')] }), false)).toBe(false);
    expect(slotKindsIntroDue(false, undefined, false)).toBe(false);
  });

  it('a project or a weekdays column anywhere in the data means the kinds are known – also an old all-days column without a stored kind', () => {
    expect(kindsInUse([column(), column({ slots: defaultStages(ids), slotMode: 'stages' })])).toBe(true);
    expect(kindsInUse([column({ slots: [daySlot('mo', 1), daySlot('mi', 3)], slotMode: 'weekdays' })])).toBe(true);
    // Altbestand (U7: slotModeOf) – every compartment on a day
    expect(kindsInUse([column({ slots: [daySlot('mo', 1), daySlot('di', 2)] })])).toBe(true);
    // mixed old compartments read as „Eigene“; a stored kind without compartments is no kind (storedSlotMode)
    expect(kindsInUse([column({ slots: [daySlot('mo', 1), plainSlot('x', 'Sonstiges')] })])).toBe(false);
    expect(kindsInUse([column({ slotMode: 'weekdays' })])).toBe(false);
    expect(slotKindsIntroDue(false, column(), true)).toBe(false);
    // r13-g17: a „Heute“ column counts as a kind as well
    expect(kindsInUse([column(), column({ slots: [plainSlot('h', 'Heute')], slotMode: 'today' })])).toBe(true);
  });

  it('the flag: any non-empty value is „seen“; its key is no setting (a key of the flag store)', () => {
    expect(introSeenFrom(undefined)).toBe(false);
    expect(introSeenFrom('')).toBe(false);
    expect(introSeenFrom('1761800000000')).toBe(true);
    expect(SLOT_KINDS_INTRO_FLAG).not.toBe('settings');
  });
});

describe('keyAt: a channel eased between its keys', () => {
  const k: LoopKeys = { at: [0, 0.5, 1], v: [0, 10, 0] };
  it('hits every key exactly, clamps outside, eases in between (monotone within a segment)', () => {
    expect(keyAt(0, k)).toBe(0);
    expect(keyAt(0.5, k)).toBe(10);
    expect(keyAt(1, k)).toBe(0);
    expect(keyAt(-1, k)).toBe(0);
    expect(keyAt(2, k)).toBe(0);
    expect(keyAt(0.25, k)).toBeCloseTo(5, 6);
    // smoothstep: slow at the keys, fast in the middle
    expect(keyAt(0.05, k)).toBeLessThan(1);
    let last = -1;
    for (let t = 0; t <= 0.5; t += 0.01) {
      const v = keyAt(t, k);
      expect(v).toBeGreaterThanOrEqual(last - 1e-9);
      last = v;
    }
  });
  it('an empty or one-key channel is constant', () => {
    expect(keyAt(0.3, { at: [], v: [] })).toBe(0);
    expect(keyAt(0.3, { at: [0], v: [4] })).toBe(4);
  });
});

describe('the loops of the kind cards (U10 requirement 2)', () => {
  it('about 3 s per loop', () => {
    expect(KIND_LOOP_MS).toBeGreaterThanOrEqual(2500);
    expect(KIND_LOOP_MS).toBeLessThanOrEqual(3500);
  });

  it('every channel: keys from 0 to 1, increasing, one value per key, and it ends where it starts (the loop joins)', () => {
    for (const kind of KINDS) {
      for (const [name, keys] of Object.entries(KIND_SCENES[kind].tracks)) {
        const label = `${kind}.${name}`;
        expect(keys.at.length, label).toBe(keys.v.length);
        expect(keys.at[0], label).toBe(0);
        expect(keys.at[keys.at.length - 1], label).toBe(1);
        for (let i = 1; i < keys.at.length; i++) expect(keys.at[i], label).toBeGreaterThan(keys.at[i - 1]);
        expect(keys.v[keys.v.length - 1], `${label} joins`).toBe(keys.v[0]);
      }
      expect(kindLoopPose(kind, 0)).toEqual(kindLoopPose(kind, 1));
    }
  });

  it('the card stays inside its scene (sideways always, below the top once visible) and opacities stay within 0…1', () => {
    for (const kind of KINDS) {
      // r13-g23: „Heute“ has a wide card of its own (sceneCardW)
      const cardW = sceneCardW(KIND_SCENES[kind]);
      for (let t = 0; t <= 1; t += 0.005) {
        const p = kindLoopPose(kind, t);
        const w = cardW * p.scale;
        expect(p.x - (w - cardW) / 2, `${kind} left at ${t}`).toBeGreaterThanOrEqual(0);
        expect(p.x + (w + cardW) / 2, `${kind} right at ${t}`).toBeLessThanOrEqual(KIND_SCENE.width);
        expect(p.y + KIND_SCENE.cardH, `${kind} bottom at ${t}`).toBeLessThanOrEqual(KIND_SCENE.height);
        if (p.opacity > 0.5) expect(p.y, `${kind} top at ${t}`).toBeGreaterThanOrEqual(-KIND_SCENE.cardH / 4);
        for (const o of [p.opacity, p.arrow, p.done, p.target, p.meta, p.swap]) {
          expect(o).toBeGreaterThanOrEqual(0);
          expect(o).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it('the rows fit the scene; the names end before the card', () => {
    const last = sceneRowTop(2) + KIND_SCENE.rowH;
    expect(last).toBeLessThanOrEqual(KIND_SCENE.height - KIND_SCENE.pad);
    expect(KIND_SCENE.cardLeft + KIND_SCENE.cardW).toBeLessThanOrEqual(KIND_SCENE.width - KIND_SCENE.pad);
    // r13-g23: every compartment ends inside the scene, a covering one („Heute“, two rows) too
    for (const kind of KINDS) KIND_SCENES[kind].rows.forEach((r, i) => expect(sceneRowTop(i) + sceneRowHeight(r.span), `${kind} row ${i}`).toBeLessThanOrEqual(KIND_SCENE.height - KIND_SCENE.pad));
  });

  it('Projekt: the card starts in „Plan“, the arrow moves it through „Do“ to „Done“, where it is checked', () => {
    const s = KIND_SCENES.stages;
    expect(s.rows.map((r) => r.label)).toEqual(defaultStages(ids).map((x) => x.label));
    const ys = Array.from({ length: 101 }, (_, i) => kindLoopPose('stages', i / 100)).filter((p) => p.opacity > 0.99);
    expect(ys[0].y).toBe(sceneCardTop(0));
    expect(ys.some((p) => p.y === sceneCardTop(1) && p.arrow === 1)).toBe(true);
    const end = ys[ys.length - 1];
    expect(end.y).toBe(sceneCardTop(2));
    expect(end.done).toBe(1);
    expect(end.arrow).toBe(0);
    // the arrow is pressed before each step down
    const pressed = Array.from({ length: 101 }, (_, i) => i / 100).filter((t) => kindLoopPose('stages', t).press > 1.2);
    expect(pressed.length).toBeGreaterThan(0);
    expect(Math.min(...pressed)).toBeLessThan(0.24);
  });

  it('Wochentage: a lifted card falls into Wednesday („Mi 28.“), the edge marks it on the way; Eigene: a card goes from the free area into „Einkauf“', () => {
    const w = KIND_SCENES.weekdays;
    expect(w.rows[w.target].weekday).toBe(3);
    const wLanded = kindLoopPose('weekdays', 0.7);
    expect(wLanded).toMatchObject({ x: KIND_SCENE.cardLeft, y: sceneCardTop(1), scale: 1, opacity: 1 });
    expect(kindLoopPose('weekdays', 0.15).scale, 'lifted').toBeGreaterThan(1);
    expect(Math.max(...Array.from({ length: 101 }, (_, i) => kindLoopPose('weekdays', i / 100).target))).toBe(1);
    const f = KIND_SCENES.free;
    expect(f.rows[0].free).toBe(true);
    expect(f.rows[f.target].label).toBe('Einkauf');
    expect(kindLoopPose('free', 0.12)).toMatchObject({ x: KIND_SCENE.labelLeft, y: sceneCardTop(0), opacity: 1 });
    expect(kindLoopPose('free', 0.7)).toMatchObject({ x: KIND_SCENE.cardLeft, y: sceneCardTop(2), scale: 1, opacity: 1 });
  });

  it('still images (reduced motion): the card fully shown in its telling place, no target edge', () => {
    expect(kindLoopPose('stages', KIND_LOOP_STILL.stages)).toMatchObject({ y: sceneCardTop(1), opacity: 1, arrow: 1, done: 0, press: 1 });
    expect(kindLoopPose('weekdays', KIND_LOOP_STILL.weekdays)).toMatchObject({ y: sceneCardTop(1), opacity: 1, scale: 1, target: 0 });
    expect(kindLoopPose('free', KIND_LOOP_STILL.free)).toMatchObject({ y: sceneCardTop(2), opacity: 1, scale: 1, target: 0 });
    // r13-g23: „Heute“ after the day turned – „Heute · Di“, the card in „Heute“ with „seit Mo“
    expect(kindLoopPose('today', KIND_LOOP_STILL.today)).toMatchObject({ x: KIND_SCENE.labelLeft, y: sceneCardTop(1), opacity: 1, scale: 1, target: 0, meta: 1, swap: 1 });
  });

  it('„Heute“ (r13-g23, G23-E3; a still image since r13-g17): lifted from the free area into „Heute · Mo“, it gets its day, the day turns to „Di“ and the card stays with „seit Mo“', () => {
    const t = KIND_SCENES.today;
    const row = t.rows[t.target];
    expect([row.label, row.next, row.span]).toEqual(['Heute · Mo', 'Heute · Di', 2]);
    expect(t.cardDays).toEqual(['Mo', 'seit Mo']);
    // the card inside the compartment's second row (under its name) once it landed
    const inside = (y: number) => y >= sceneRowTop(0) + KIND_SCENE.rowH && y + KIND_SCENE.cardH <= sceneRowTop(0) + sceneRowHeight(2);
    const poses = Array.from({ length: 201 }, (_, i) => ({ t: i / 200, ...kindLoopPose('today', i / 200) })).filter((p) => p.opacity > 0.99);
    // first in the free area below „Heute“, without its day and before the day turns
    expect(poses[0]).toMatchObject({ y: sceneCardTop(2), meta: 0, swap: 0 });
    // landed: its day shows before the day turns; afterwards „seit Mo“, still in „Heute“, nothing moves any more
    const landed = poses.filter((p) => inside(p.y) && p.scale === 1);
    const dayFirst = landed.find((p) => p.meta === 1 && p.swap === 0);
    const turned = landed.filter((p) => p.swap === 1);
    expect(dayFirst, 'its day („Mo“) before the day turns').toBeDefined();
    expect(turned.length, 'stays in „Heute“ after the day turned').toBeGreaterThan(20);
    expect(new Set(turned.map((p) => `${p.x}/${p.y}/${p.scale}`)).size, 'stays where it is').toBe(1);
    expect(Math.min(...turned.map((p) => p.t))).toBeGreaterThan(dayFirst!.t);
    // the edge marks „Heute“ on the way
    expect(Math.max(...poses.map((p) => p.target))).toBe(1);
  });

  it('r13-g23: the other scenes turn no day (meta and swap at rest)', () => {
    for (const kind of ['stages', 'weekdays', 'free'] as const) {
      for (const at of [0, 0.3, 0.6, 0.9]) expect(kindLoopPose(kind, at)).toMatchObject({ meta: 0, swap: 0 });
      expect(KIND_SCENES[kind].rows.every((r) => r.next === undefined && (r.span ?? 1) === 1)).toBe(true);
    }
  });
});
