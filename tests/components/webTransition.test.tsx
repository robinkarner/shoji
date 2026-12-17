// useValueAfterPaint (webTransition.ts): the target of a glide is taken one painted frame after the commit that changes it.
// R13-H2-N1 (Abnahme Los H2, r12-p04 under load): a value asked for in that frame and given up before its (deferred) render
// committed must not commit later – the details hull glided open after Esc had closed it, and shut again.

import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, render } from '@testing-library/react-native';
import { useEffect, useLayoutEffect, useState } from 'react';
import { Platform } from 'react-native';

type Hook = typeof import('@/ui/theme/webTransition').useValueAfterPaint;
let useValueAfterPaint: Hook;
let glidesFromWhereDrawn: typeof import('@/ui/theme/webTransition').glidesFromWhereDrawn;
let useValueAfterGlide: typeof import('@/ui/theme/webTransition').useValueAfterGlide;
let whenGlideValuesCommitted: typeof import('@/ui/theme/webTransition').whenGlideValuesCommitted;
let useValueAsTransition: typeof import('@/ui/theme/webTransition').useValueAsTransition;
let heldGlideStart: typeof import('@/ui/theme/webTransition').heldGlideStart;
let heldGlideDuration: typeof import('@/ui/theme/webTransition').heldGlideDuration;
let whenHeldGlidesStart: typeof import('@/ui/theme/webTransition').whenHeldGlidesStart;

const platform = Platform as { OS: string };
const realOS = platform.OS;
const realRaf = globalThis.requestAnimationFrame;
const realCaf = globalThis.cancelAnimationFrame;

/** Frames run by hand: the test decides what happens before and after a frame. */
let frames: (FrameRequestCallback | null)[] = [];
const runFrame = (time = 0) => {
  const i = frames.findIndex((f) => f !== null);
  if (i < 0) throw new Error('no frame requested');
  const f = frames[i]!;
  frames[i] = null;
  f(time);
};
const pendingFrames = () => frames.filter((f) => f !== null).length;

beforeAll(() => {
  // the module decides when it loads whether it runs (web only, no reduced motion): loaded here, after the platform is set
  platform.OS = 'web';
  ({ useValueAfterPaint, glidesFromWhereDrawn, useValueAfterGlide, whenGlideValuesCommitted, useValueAsTransition, heldGlideStart, heldGlideDuration, whenHeldGlidesStart } =
    jest.requireActual<typeof import('@/ui/theme/webTransition')>('@/ui/theme/webTransition'));
  platform.OS = realOS;
  globalThis.requestAnimationFrame = (cb: FrameRequestCallback) => frames.push(cb);
  globalThis.cancelAnimationFrame = (id?: number | null) => {
    if (id) frames[id - 1] = null;
  };
});

afterAll(() => {
  globalThis.requestAnimationFrame = realRaf;
  globalThis.cancelAnimationFrame = realCaf;
});

beforeEach(() => {
  frames = [];
});

/** A hull width as useSidePanel takes it (deferWidth: as a transition); records every render and every committed value. */
function setup() {
  const renders: number[] = [];
  const committed: number[] = [];
  let setValue!: (v: number) => void;
  function Probe() {
    const [value, set] = useState(0);
    setValue = set;
    const shown = useValueAfterPaint(value, true);
    renders.push(shown);
    useEffect(() => {
      committed.push(shown);
    }, [shown]);
    return null;
  }
  return { Probe, renders, committed, set: (v: number) => setValue(v) };
}

describe('useValueAfterPaint', () => {
  it('takes the target one frame after the commit, opening and closing, with one render per change', async () => {
    const p = setup();
    await render(<p.Probe />);
    await act(async () => p.set(346));
    expect(p.committed).toEqual([0]);
    expect(pendingFrames()).toBe(1);
    await act(async () => runFrame());
    expect(p.committed).toEqual([0, 346]);
    await act(async () => p.set(0));
    await act(async () => runFrame());
    expect(p.committed).toEqual([0, 346, 0]);
    // mount, value 346, its frame, value 0, its frame – no extra render for the bookkeeping
    expect(p.renders).toHaveLength(5);
    expect(pendingFrames()).toBe(0);
  });

  it('R13-H2-N1: a value asked for in the frame and given up before its render committed never commits', async () => {
    const p = setup();
    await render(<p.Probe />);
    await act(async () => p.set(346));
    await act(async () => {
      // the frame hands 346 over as a transition; the close comes before that render has committed
      runFrame();
      p.set(0);
    });
    expect(p.committed).toEqual([0]);
    expect(p.renders).not.toContain(346);
    // and nothing is left to glide shut
    expect(pendingFrames()).toBe(0);
  });

  it('a new target while the frame’s value is pending: the last one wins', async () => {
    const p = setup();
    await render(<p.Probe />);
    await act(async () => p.set(346));
    await act(async () => {
      runFrame();
      p.set(400);
    });
    await act(async () => runFrame());
    expect(p.committed[p.committed.length - 1]).toBe(400);
    expect(pendingFrames()).toBe(0);
  });
});

// r14-gl1 Nachbesserung (R14-GL1-B3): the columns' glides of a new board width are held at their start through the long frame that
// draws the commit and start in the next one – from where they are drawn, no jump
describe('glidesFromWhereDrawn', () => {
  /** A running animation as the browser lists it: a CSS transition names its property; `inCard` – its target sits in a card. */
  function anim(transitionProperty: string | undefined, inCard = false) {
    const a = {
      ...(transitionProperty ? { transitionProperty } : {}),
      effect: { target: { closest: (sel: string) => (inCard && sel === '[data-itemid]' ? {} : null) } },
      playState: 'running',
      currentTime: 40 as number | null,
      startTime: 10 as number | null,
      playbackRate: 1,
      pause() {
        a.playState = 'paused';
      },
      play() {
        a.playState = 'running';
      },
    };
    return a;
  }

  function rootWith(list: ReturnType<typeof anim>[]) {
    const asked: ({ subtree?: boolean } | undefined)[] = [];
    return { asked, root: { getAnimations: (o?: { subtree?: boolean }) => (asked.push(o), list) } };
  }

  it('holds the left/width glides outside the cards at their start for one frame and starts them in the next', () => {
    const [left, width] = [anim('left'), anim('width')];
    const [opacity, cardLeft, waapi] = [anim('opacity'), anim('left', true), anim(undefined)];
    const { root, asked } = rootWith([left, width, opacity, cardLeft, waapi]);
    glidesFromWhereDrawn(root, '[data-itemid]');
    // nothing before the frame that draws the commit
    expect(asked).toEqual([]);
    runFrame(1000);
    expect(asked).toEqual([{ subtree: true }]);
    for (const a of [left, width]) {
      expect(a.playState).toBe('paused');
      expect(a.currentTime).toBe(0);
    }
    for (const a of [opacity, cardLeft, waapi]) {
      expect(a.playState).toBe('running');
      expect(a.currentTime).toBe(40);
    }
    runFrame(1180);
    for (const a of [left, width]) expect(a.startTime).toBe(1180);
    for (const a of [opacity, cardLeft, waapi]) expect(a.startTime).toBe(10);
    expect(pendingFrames()).toBe(0);
  });

  it('a newer commit before the second frame starts what is held at once and asks for no frame any more', () => {
    const left = anim('left');
    const { root } = rootWith([left]);
    const cancel = glidesFromWhereDrawn(root, '[data-itemid]');
    runFrame(1000);
    expect(left.playState).toBe('paused');
    cancel();
    expect(left.playState).toBe('running');
    expect(pendingFrames()).toBe(0);
  });

  it('does nothing where the browser lists no animations', () => {
    glidesFromWhereDrawn({}, '[data-itemid]')();
    glidesFromWhereDrawn(null, '[data-itemid]')();
    expect(pendingFrames()).toBe(0);
  });

  // 1.1-WN-GP1 (N370): the board's publish and its reveal scroll of the same new width start in the held glides' frame and time
  it('what waits for the held start runs in its frame with its time; heldGlideStart answers null until then', () => {
    expect(whenHeldGlidesStart(() => undefined)).toBeUndefined();
    const left = anim('left');
    const { root } = rootWith([left]);
    glidesFromWhereDrawn(root, '[data-itemid]');
    const got: number[] = [];
    expect(whenHeldGlidesStart((t) => got.push(t))).toBeInstanceOf(Function);
    expect(heldGlideStart(1000)).toBeNull();
    runFrame(1000);
    expect(heldGlideStart(1100)).toBeNull();
    expect(got).toEqual([]);
    runFrame(1180);
    expect(got).toEqual([1180]);
    expect(left.startTime).toBe(1180);
    // within two frames of the start a movement joins it; later it takes its own start and the whole glide
    expect(heldGlideStart(1200)).toEqual({ at: 1180, ms: 260, held: true });
    expect(heldGlideStart(1400)).toEqual({ at: 1400, ms: 260, held: false });
    expect(heldGlideDuration()).toBe(260);
  });

  it('a cancelled waiter is not run; a cancelled hold hands the waiters to the next frame', () => {
    const { root } = rootWith([anim('left')]);
    const cancel = glidesFromWhereDrawn(root, '[data-itemid]');
    const got: string[] = [];
    whenHeldGlidesStart(() => got.push('dropped'))!();
    whenHeldGlidesStart((t) => got.push(`next ${t}`));
    runFrame(1000);
    cancel();
    expect(got).toEqual([]);
    runFrame(1016);
    expect(got).toEqual(['next 1016']);
    expect(pendingFrames()).toBe(0);
  });

  // 1.1-WN-GP2 (N046, N367): opening – the panel glides from the tap on; the columns end with it instead of after it
  it('with a panel already gliding the view’s glides end with it (faster, never under 120 ms); a panel standing leaves them their time', () => {
    const left = anim('left');
    const { root } = rootWith([left]);
    const panel = Object.assign(anim('width'), { playbackRate: 1, effect: { target: null, getComputedTiming: () => ({ endTime: 260, localTime: 130 }) } });
    glidesFromWhereDrawn(root, '[data-itemid]', { hull: { getAnimations: () => [panel] }, together: false });
    runFrame(1000);
    expect(panel.playState).toBe('running');
    runFrame(1180);
    expect(left.playbackRate).toBe(2);
    expect(heldGlideStart(1180)).toEqual({ at: 1180, ms: 130, held: true });
    // the panel nearly done: the columns still take 120 ms
    const left2 = anim('left');
    const late = Object.assign(anim('width'), { playbackRate: 1, effect: { target: null, getComputedTiming: () => ({ endTime: 260, localTime: 250 }) } });
    glidesFromWhereDrawn(rootWith([left2]).root, '[data-itemid]', { hull: { getAnimations: () => [late] }, together: false });
    runFrame(2000);
    runFrame(2016);
    expect(left2.playbackRate).toBeCloseTo(260 / 120, 6);
    // no panel glide: the whole glide at its own rate
    const left3 = anim('left');
    glidesFromWhereDrawn(rootWith([left3]).root, '[data-itemid]', { hull: { getAnimations: () => [] }, together: false });
    runFrame(3000);
    runFrame(3016);
    expect(left3.playbackRate).toBe(1);
  });

  // 1.1-WN-GP1: a new stage while open – the panel's new width is held for the board's layout and starts with the columns
  it('a panel glide not started yet is held with the view’s and starts in the same frame, at its own rate', () => {
    const left = anim('left');
    const fresh = Object.assign(anim('width'), { playbackRate: 1, startTime: null as number | null });
    glidesFromWhereDrawn(rootWith([left]).root, '[data-itemid]', { hull: { getAnimations: () => [fresh] }, together: true });
    runFrame(1000);
    expect(fresh.playState).toBe('paused');
    runFrame(1180);
    expect(fresh.startTime).toBe(1180);
    expect(left.startTime).toBe(1180);
    expect(fresh.playbackRate).toBe(1);
    expect(left.playbackRate).toBe(1);
  });
});

// r14-gl7 Nachbesserung (R14-GL7-B2): the details' heavy content (Inspector useSettledAfterGlide) waits for the board's width that
// useValueAfterGlide handed over as a transition – in a task after that commit, never inside it (at CPU ×4 both committed in one
// long frame)
describe('whenGlideValuesCommitted', () => {
  it('runs at once while nothing waits; with a handed-over value, in the task after its commit', async () => {
    jest.useFakeTimers();
    try {
      const log: string[] = [];
      function Probe({ value }: { value: number }) {
        const shown = useValueAfterGlide(value);
        useLayoutEffect(() => {
          log.push(`commit ${shown}`);
        }, [shown]);
        return null;
      }
      const view = await render(<Probe value={0} />);
      whenGlideValuesCommitted(() => log.push('at once'));
      expect(log).toEqual(['commit 0', 'at once']);
      await view.rerender(<Probe value={384} />);
      // the glide's timer hands the value over; the waiter comes in before React renders it (act flushes at its end)
      await act(async () => {
        jest.advanceTimersByTime(260);
        whenGlideValuesCommitted(() => log.push('settled'));
      });
      expect(log).toEqual(['commit 0', 'at once', 'commit 384']);
      await act(async () => {
        jest.advanceTimersByTime(0);
      });
      expect(log).toEqual(['commit 0', 'at once', 'commit 384', 'settled']);
      // counter case: nothing pending any more – at once again
      whenGlideValuesCommitted(() => log.push('again'));
      expect(log[log.length - 1]).toBe('again');
      await view.unmount();
    } finally {
      jest.useRealTimers();
    }
  });

  // 1.1-WN-GP1/GP2 (N370, N367): the board takes the panel's width at once (no wait for the hull), still as a transition –
  // the details' content waits for that commit as before
  it('useValueAsTransition hands the value on at once; the details wait for its commit, then run in the next task', async () => {
    jest.useFakeTimers();
    try {
      const log: string[] = [];
      function Probe({ value }: { value: number }) {
        const shown = useValueAsTransition(value);
        useLayoutEffect(() => {
          log.push(`commit ${shown}`);
        }, [shown]);
        return null;
      }
      // the details' content asks after the board's handover in the same commit (a later sibling's effect, as the Inspector's)
      function Waiter({ value }: { value: number }) {
        useEffect(() => {
          if (value > 0) whenGlideValuesCommitted(() => log.push(`settled ${value}`));
        }, [value]);
        return null;
      }
      const both = (value: number) => (
        <>
          <Probe value={value} />
          <Waiter value={value} />
        </>
      );
      const view = await render(both(0));
      await view.rerender(both(384));
      // no glide's wait: committed in the same act, no timer advanced; the waiter after that commit
      expect(log).toEqual(['commit 0', 'commit 384']);
      await act(async () => {
        jest.advanceTimersByTime(0);
      });
      expect(log).toEqual(['commit 0', 'commit 384', 'settled 384']);
      // counter case: nothing pending any more – at once again
      whenGlideValuesCommitted(() => log.push('at once'));
      expect(log[log.length - 1]).toBe('at once');
      await view.unmount();
    } finally {
      jest.useRealTimers();
    }
  });
});
