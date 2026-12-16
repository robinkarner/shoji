// useValueAfterPaint (webTransition.ts): the target of a glide is taken one painted frame after the commit that changes it.
// R13-H2-N1 (Abnahme Los H2, r12-p04 under load): a value asked for in that frame and given up before its (deferred) render
// committed must not commit later – the details hull glided open after Esc had closed it, and shut again.

import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, render } from '@testing-library/react-native';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

type Hook = typeof import('@/ui/theme/webTransition').useValueAfterPaint;
let useValueAfterPaint: Hook;
let glidesFromWhereDrawn: typeof import('@/ui/theme/webTransition').glidesFromWhereDrawn;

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
  ({ useValueAfterPaint, glidesFromWhereDrawn } = jest.requireActual<typeof import('@/ui/theme/webTransition')>('@/ui/theme/webTransition'));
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
});
