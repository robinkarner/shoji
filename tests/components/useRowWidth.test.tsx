// useRowWidth (r14-gf8, Nachbesserung R14-GF8-B3): on the web the width is read once before the first paint and then only when the
// element changes its size (ResizeObserver) – a render of the switch (a chosen day, a theme) reads no layout any more (before:
// getBoundingClientRect after every render of every stretched switch). Natively onLayout; until a measurement the caller's hint.

import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, renderHook } from '@testing-library/react-native';
import { Platform, type View } from 'react-native';

import { useRowWidth } from '@/ui/common/useRowWidth';

type Callback = () => void;
let observers: { cb: Callback; observed: unknown[]; disconnected: boolean }[] = [];

class FakeResizeObserver {
  private entry: { cb: Callback; observed: unknown[]; disconnected: boolean };
  constructor(cb: Callback) {
    this.entry = { cb, observed: [], disconnected: false };
    observers.push(this.entry);
  }
  observe(el: unknown) {
    this.entry.observed.push(el);
  }
  disconnect() {
    this.entry.disconnected = true;
  }
}

/** An element of the given width whose reads are counted. */
function element(width: number) {
  const el = { width, reads: 0, getBoundingClientRect: () => ({ width: (el.reads++, el.width) }) };
  return el;
}

describe('useRowWidth', () => {
  beforeEach(() => {
    observers = [];
    (globalThis as { ResizeObserver?: unknown }).ResizeObserver = FakeResizeObserver;
  });
  afterEach(() => {
    delete (globalThis as { ResizeObserver?: unknown }).ResizeObserver;
    jest.restoreAllMocks();
  });

  it('web: reads once at the mount, a re-render reads nothing, a change of size reads again', async () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    const el = element(288);
    const ref = { current: el as unknown as View };
    const { result, rerender } = await renderHook(({ hint }: { hint: number }) => useRowWidth(ref, true, hint), { initialProps: { hint: 300 } });
    expect(result.current.width).toBe(288);
    expect(el.reads).toBe(1);
    // renders of the caller (a chosen day, the theme) read no layout
    await rerender({ hint: 300 });
    await rerender({ hint: 301 });
    expect(el.reads).toBe(1);
    expect(observers).toHaveLength(1);
    expect(observers[0].observed).toEqual([el]);
    // the panel got narrower: the observer reads the new width
    el.width = 277;
    await act(async () => observers[0].cb());
    expect(result.current.width).toBe(277);
    expect(el.reads).toBe(2);
    // a sub-pixel change keeps the width (no render)
    el.width = 277.4;
    await act(async () => observers[0].cb());
    expect(result.current.width).toBe(277);
  });

  it('inactive: no observer, the hint stands; becoming inactive disconnects', async () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    const el = element(288);
    const ref = { current: el as unknown as View };
    const { result, rerender } = await renderHook(({ active }: { active: boolean }) => useRowWidth(ref, active, 320), { initialProps: { active: false } });
    expect(result.current.width).toBe(320);
    expect(el.reads).toBe(0);
    expect(observers).toHaveLength(0);
    await rerender({ active: true });
    expect(result.current.width).toBe(288);
    await rerender({ active: false });
    expect(observers[0].disconnected).toBe(true);
  });

  it('native (Jest runs as iOS): no reading at all, onLayout gives the width', async () => {
    const el = element(288);
    const ref = { current: el as unknown as View };
    const { result } = await renderHook(() => useRowWidth(ref, true, 300));
    expect(result.current.width).toBe(300);
    expect(el.reads).toBe(0);
    await act(async () => result.current.onLayout?.({ nativeEvent: { layout: { width: 277, height: 44, x: 0, y: 0 } } } as never));
    expect(result.current.width).toBe(277);
  });
});
