// When a pinboard card changes its gestures for the tool „Pfeil“ (src/ui/canvas/toolGate.ts; Sammelrunde Los 1.0.2-D, R14-PT-B2):
// never before the frame in which Gesture Handler finishes attaching the ones it has.

import { describe, expect, it } from 'vitest';

import { createToolGate } from '@/ui/canvas/toolGate';

/** A tool, its listeners and the frames that wait; `step` runs the frames asked for so far. */
function world(arrow = false) {
  const listeners = new Set<() => void>();
  let frames: (() => void)[] = [];
  const state = { arrow };
  const gate = createToolGate(
    () => state.arrow,
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    (fn) => frames.push(fn),
  );
  return {
    gate,
    listeners,
    set(next: boolean) {
      state.arrow = next;
      for (const fn of [...listeners]) fn();
    },
    step() {
      const now = frames;
      frames = [];
      for (const fn of now) fn();
    },
  };
}

describe('the gestures of a card follow the tool „Pfeil“', () => {
  it('a card that has just appeared keeps its gestures for a frame, then changes once', () => {
    const w = world();
    const seen: boolean[] = [];
    w.gate.subscribe(() => seen.push(w.gate.get()));
    w.set(true);
    expect(w.gate.get()).toBe(false);
    expect(seen).toEqual([]);
    w.step();
    expect(seen).toEqual([true]);
    w.step();
    expect(seen).toEqual([true]);
  });

  it('later it changes at once', () => {
    const w = world();
    const seen: boolean[] = [];
    w.gate.subscribe(() => seen.push(w.gate.get()));
    w.step();
    w.set(true);
    expect(seen).toEqual([true]);
  });

  it('on and off again within a frame: the second change waits', () => {
    const w = world();
    const seen: boolean[] = [];
    w.gate.subscribe(() => seen.push(w.gate.get()));
    w.step();
    w.set(true);
    w.set(false);
    expect(seen).toEqual([true]);
    w.step();
    expect(seen).toEqual([true, false]);
  });

  it('on and off again before the first frame changes nothing', () => {
    const w = world();
    const seen: boolean[] = [];
    w.gate.subscribe(() => seen.push(w.gate.get()));
    w.set(true);
    w.set(false);
    w.step();
    expect(seen).toEqual([]);
  });

  it('a change between the first render and the mount is caught up with; a card that went changes nothing', () => {
    const w = world();
    w.set(true);
    const seen: boolean[] = [];
    const end = w.gate.subscribe(() => seen.push(w.gate.get()));
    expect(w.gate.get()).toBe(false);
    w.step();
    expect(seen).toEqual([true]);
    end();
    expect(w.listeners.size).toBe(0);
    w.set(false);
    w.step();
    expect(seen).toEqual([true]);
  });
});
