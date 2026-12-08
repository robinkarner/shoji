// General render window of renderProbe (r12c/p15-mess, Auftrag runde12-los-c Paket 15-mess Anf. 1; early check (a)):
// probeWindowStart(label)/probeWindowStop() count renders per useRenderProbe name outside a drag while the measurement is
// on, and nothing while it is off; the drag windows "Lift" and "Ziehen" stay unchanged; on the web the window is reachable
// as window.__appRenderWindow only while the measurement is on. Three set-ups: renderProbe with a stub of perfProbe
// (the extension contract), with the web variant of the global access, and with the real perfProbe (Reanimated and
// Worklets replaced by plain-JS stand-ins) so setPerfEnabled itself switches the window.

import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ProbeExtension } from '../../src/dev/perfProbe';
import type { ProbeRaw } from '../../src/dev/perfStats';
import type { RenderWindowAccess } from '../../src/dev/renderWindowAccess';

type RenderProbeModule = typeof import('../../src/dev/renderProbe');

const noop = (): void => undefined;

/** renderProbe freshly loaded against a stub of perfProbe that keeps the registered extension. */
async function withStub(opts: { webAccess?: boolean } = {}): Promise<{ mod: RenderProbeModule; ext: ProbeExtension }> {
  vi.resetModules();
  let ext: ProbeExtension | undefined;
  vi.doMock('../../src/dev/perfProbe', () => ({
    registerProbeExtension: (e: ProbeExtension) => {
      ext = e;
      return noop;
    },
    probeAnimEnd: noop,
    probeAnimStart: noop,
    probeViewAnimEnd: noop,
    probeViewAnimStart: noop,
  }));
  // Metro picks renderWindowAccess.web.ts on the web; Vitest resolves the base file, so the web case maps it explicitly
  if (opts.webAccess) vi.doMock('../../src/dev/renderWindowAccess', () => import('../../src/dev/renderWindowAccess.web'));
  try {
    const mod = await import('../../src/dev/renderProbe');
    if (!ext) throw new Error('renderProbe did not register its probe extension');
    return { mod, ext };
  } finally {
    vi.doUnmock('../../src/dev/perfProbe');
    vi.doUnmock('../../src/dev/renderWindowAccess');
  }
}

function rawSample(): ProbeRaw {
  return {
    at: '2026-10-22T00:00:00.000Z',
    view: 'board',
    gesture: 0,
    dropKind: -1,
    frameDeltas: [],
    workMs: [],
    workFrameMs: [],
    startFrameMs: -1,
    ghostFrameMs: -1,
    targetChanges: 0,
    targetToDeltaFrames: [],
    targetUnresolved: 0,
    overflow: 0,
    animatedMax: null,
    dbWriteMs: null,
    releaseFrames: -1,
    pausedMs: -1,
  };
}

function contributed(ext: ProbeExtension): ProbeRaw {
  const r = rawSample();
  ext.contribute?.(r);
  return r;
}

/** Renders of one light/dark switch on the board as the components report them (Topbar button, board, two cards). */
function lightDarkSwitch(count: (name: string) => void): void {
  count('Topbar');
  count('Board');
  count('Card');
  count('Card');
}

const globalWindow = (): RenderWindowAccess | undefined => (globalThis as unknown as { __appRenderWindow?: RenderWindowAccess }).__appRenderWindow;

afterEach(() => {
  delete (globalThis as unknown as { __appRenderWindow?: unknown }).__appRenderWindow;
});

describe('renderProbe – general measuring window', () => {
  it('counts the renders of a light/dark switch per name while the measurement is on', async () => {
    const { mod, ext } = await withStub();
    ext.onEnabledChange?.(true);
    expect(mod.probeWindowStart('light-dark')).toBe(true);
    lightDarkSwitch(mod.useRenderProbe);
    const counts = mod.probeWindowStop();
    expect(counts).toEqual({ Board: 1, Card: 2, Topbar: 1 });
    expect(Object.keys(counts)).toEqual(['Board', 'Card', 'Topbar']); // sorted by name
    expect(Object.values(counts).reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
  });

  it('measurement off: the window does not open and nothing is counted', async () => {
    const { mod, ext } = await withStub();
    expect(mod.probeWindowStart('before-any-switch')).toBe(false); // never switched on
    lightDarkSwitch(mod.useRenderProbe);
    expect(mod.probeWindowStop()).toEqual({});
    ext.onEnabledChange?.(false);
    expect(mod.probeWindowStart('off')).toBe(false);
    lightDarkSwitch(mod.useRenderProbe);
    expect(mod.probeWindowStop()).toEqual({});
  });

  it('switching the measurement off discards an open window; switched on again it starts empty', async () => {
    const { mod, ext } = await withStub();
    ext.onEnabledChange?.(true);
    expect(mod.probeWindowStart('a')).toBe(true);
    mod.useRenderProbe('Board');
    ext.onEnabledChange?.(false);
    mod.useRenderProbe('Board');
    expect(mod.probeWindowStop()).toEqual({});
    expect(mod.probeWindowStart('b')).toBe(false);
    ext.onEnabledChange?.(true);
    expect(mod.probeWindowStart('c')).toBe(true);
    mod.useRenderProbe('Calendar');
    expect(mod.probeWindowStop()).toEqual({ Calendar: 1 });
  });

  it('a new start restarts with empty counts; a stop without a window is empty', async () => {
    const { mod, ext } = await withStub();
    ext.onEnabledChange?.(true);
    expect(mod.probeWindowStop()).toEqual({});
    mod.probeWindowStart('first');
    mod.useRenderProbe('Board');
    mod.probeWindowStart('second');
    mod.useRenderProbe('DayColumn');
    expect(mod.probeWindowStop()).toEqual({ DayColumn: 1 });
    expect(mod.probeWindowStop()).toEqual({});
    mod.useRenderProbe('Board'); // closed: not counted anywhere
    mod.probeWindowStart('third');
    expect(mod.probeWindowStop()).toEqual({});
  });

  it('runs beside a drag: the drag windows report the same as without it, the general window counts all', async () => {
    const drag = (mod: RenderProbeModule, ext: ProbeExtension): ProbeRaw => {
      mod.useRenderProbe('Board'); // before the lift: outside the drag windows
      ext.onDragBegin?.();
      mod.useRenderProbe('Card');
      mod.useRenderProbe('DragLayer');
      ext.onGhostReady?.();
      mod.useRenderProbe('Board');
      ext.onDragEnd?.();
      mod.useRenderProbe('Card'); // drop commit: not part of "Ziehen"
      return contributed(ext);
    };
    const plain = await withStub();
    plain.ext.onEnabledChange?.(true);
    const withoutWindow = drag(plain.mod, plain.ext);

    const both = await withStub();
    both.ext.onEnabledChange?.(true);
    both.mod.probeWindowStart('drag');
    const withWindow = drag(both.mod, both.ext);
    expect(withWindow).toEqual(withoutWindow);
    expect(withWindow).toMatchObject({ rendersLift: { Card: 1, DragLayer: 1 }, renders: { Board: 1 } });
    expect(both.mod.probeWindowStop()).toEqual({ Board: 2, Card: 2, DragLayer: 1 });
  });

  it('the drag windows still count while the measurement is on and no general window is open', async () => {
    const { mod, ext } = await withStub();
    ext.onEnabledChange?.(true);
    ext.onDragBegin?.();
    mod.useRenderProbe('Card');
    ext.onGhostReady?.();
    mod.useRenderProbe('Card');
    ext.onDragEnd?.();
    expect(contributed(ext)).toMatchObject({ rendersLift: { Card: 1 }, renders: { Card: 1 } });
    expect(mod.probeWindowStop()).toEqual({});
  });
});

describe('renderProbe – window.__appRenderWindow (web)', () => {
  it('exists only while the measurement is on and drives the same window', async () => {
    const { mod, ext } = await withStub({ webAccess: true });
    expect(globalWindow()).toBeUndefined();
    ext.onEnabledChange?.(true);
    const access = globalWindow();
    expect(access).toBeDefined();
    expect(access?.start('light-dark')).toBe(true);
    lightDarkSwitch(mod.useRenderProbe);
    expect(access?.stop()).toEqual({ Board: 1, Card: 2, Topbar: 1 });

    // a script holding the reference while the measurement goes off gets nothing counted
    access?.start('then-off');
    mod.useRenderProbe('Board');
    ext.onEnabledChange?.(false);
    expect(globalWindow()).toBeUndefined();
    mod.useRenderProbe('Board');
    expect(access?.stop()).toEqual({});
    expect(access?.start('off')).toBe(false);
  });

  it('native variant exposes nothing', async () => {
    const { ext } = await withStub();
    ext.onEnabledChange?.(true);
    expect(globalWindow()).toBeUndefined();
  });
});

describe('renderProbe – with the real perfProbe (setPerfEnabled switches the window)', () => {
  /** perfProbe and renderProbe freshly loaded; Reanimated and Worklets as plain-JS stand-ins (worklets run synchronously). */
  async function withRealProbe(): Promise<{ probe: typeof import('../../src/dev/perfProbe'); mod: RenderProbeModule }> {
    vi.resetModules();
    vi.doMock('react-native-reanimated', () => ({
      makeMutable: <T>(value: T) => ({
        value,
        modify(fn: (v: T) => T) {
          this.value = fn(this.value);
        },
      }),
    }));
    vi.doMock('react-native-worklets', () => ({
      scheduleOnRN: (fn: (...a: unknown[]) => void, ...args: unknown[]) => fn(...args),
      scheduleOnUI: (fn: (...a: unknown[]) => void, ...args: unknown[]) => fn(...args),
    }));
    try {
      const probe = await import('../../src/dev/perfProbe');
      const mod = await import('../../src/dev/renderProbe');
      return { probe, mod };
    } finally {
      vi.doUnmock('react-native-reanimated');
      vi.doUnmock('react-native-worklets');
    }
  }

  it('counts only between setPerfEnabled(true) and setPerfEnabled(false)', async () => {
    const { probe, mod } = await withRealProbe();
    expect(mod.probeWindowStart('off')).toBe(false);
    lightDarkSwitch(mod.useRenderProbe);
    expect(mod.probeWindowStop()).toEqual({});

    probe.setPerfEnabled(true);
    expect(mod.probeWindowStart('light-dark')).toBe(true);
    lightDarkSwitch(mod.useRenderProbe);
    expect(mod.probeWindowStop()).toEqual({ Board: 1, Card: 2, Topbar: 1 });

    mod.probeWindowStart('switched-off-meanwhile');
    mod.useRenderProbe('Board');
    probe.setPerfEnabled(false);
    mod.useRenderProbe('Board');
    expect(mod.probeWindowStop()).toEqual({});
    expect(mod.probeWindowStart('off-again')).toBe(false);
  });

  it('a measured drag keeps its own render numbers while the general window is open', async () => {
    const { probe, mod } = await withRealProbe();
    probe.setPerfEnabled(true);
    mod.probeWindowStart('drag');
    probe.probeDragStart('board');
    mod.useRenderProbe('Card'); // lift commit
    probe.probeGhostReady();
    mod.useRenderProbe('Board'); // during the drag
    probe.probeDragEnd(1, false);
    mod.useRenderProbe('Card'); // after release
    probe.probeFrame(16.7, true); // phase idle: the measurement ends and is collected
    expect(probe.getLastSample()).toMatchObject({ rendersLiftTotal: 1, rendersTotal: 1 });
    expect(mod.probeWindowStop()).toEqual({ Board: 1, Card: 2 });
  });
});
