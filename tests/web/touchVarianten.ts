// Touch variants (r14-gf12, Auftrag runde14-1.0.1 Paket GF12 requirement 4; Systemanalyse methodik M5; Robin N214-2 „manchmal,
// wenn ich einfach in ein leeres Feld drücke … kommt es einfach nicht“, N215-2 „man bekommt es nicht hin, das in die nächste
// oder in die letzte Kalenderwoche zu schieben“). The specs tapped short and in the middle and drove edges in a fixed beat –
// a finger does neither: it rests 0.8 s, hits the lower edge of a field, wobbles a few pixels and lingers at an edge.
//
//   for (const v of TAP_VARIANTS) await touchTap(page, await boxOf(target), v);   // short 60 ms or long 800 ms; middle or 8 px
//                                                                                   // above the lower edge; still or with 6 px
//   const r = await edgeDwell(page, from, edge, { dwellMs: EDGE_DWELL_MS, sample }); // a held drag lingers 1.5 s at an edge, the
//                                                                                   // week changes are counted (r.changes)
//
// Every touch is a CDP touch event stamped with the moment it stands for (`timestamp`), sent no earlier than that moment – like
// timedMouse (fixtures.ts, L-42): a hold lasts as long as it says however long the page takes for the events before, and no
// waitForTimeout is the clock. The surfaces of the variants: an empty cell of the board, a card, the calendar's free area; the
// specs that use them: tests/web/touch-varianten.spec.ts.

import type { Page } from '@playwright/test';

/** One tap variant: how long the finger rests, where it lands, how far it wobbles meanwhile. */
export interface TapVariant {
  key: string;
  title: string;
  holdMs: number;
  at: 'mitte' | 'unten';
  wobblePx: number;
}

/** A quick tap (a finger's usual 60 ms) and a resting one (0.8 s, longer than RNGH's 500-ms limit of a Tap). */
export const TAP_SHORT_MS = 60;
export const TAP_LONG_MS = 800;
/** How far above the lower edge the lower variant lands (N214-2: the lower part of an empty cell was dead on the iPad). */
export const LOWER_INSET_PX = 8;
/** How far the finger wobbles while it rests (below the 10-px slop of a tap). */
export const WOBBLE_PX = 6;
/** How long a held drag lingers at an edge (N215-2). */
export const EDGE_DWELL_MS = 1500;

/** All eight variants: short and long × middle and lower edge × still and wobbling. */
export const TAP_VARIANTS: readonly TapVariant[] = [TAP_SHORT_MS, TAP_LONG_MS].flatMap((holdMs) =>
  (['mitte', 'unten'] as const).flatMap((at) =>
    [0, WOBBLE_PX].map((wobblePx) => ({
      key: `${holdMs === TAP_SHORT_MS ? 'kurz' : 'lang'}-${at}${wobblePx ? '-wackeln' : ''}`,
      title: `${holdMs === TAP_SHORT_MS ? `kurz (${holdMs} ms)` : `lang (${holdMs / 1000} s)`}, ${at === 'mitte' ? 'mittig' : `${LOWER_INSET_PX} px über dem unteren Rand`}${wobblePx ? `, ${wobblePx} px Wackeln` : ''}`,
      holdMs,
      at,
      wobblePx,
    })),
  ),
);

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The point a variant lands on in `box`. */
export function variantPoint(box: Box, v: Pick<TapVariant, 'at'>): { x: number; y: number } {
  return { x: box.x + box.width / 2, y: v.at === 'mitte' ? box.y + box.height / 2 : box.y + box.height - LOWER_INSET_PX };
}

/** Touch events stamped with their moment, each sent no earlier than it (timedMouse's rule for touch). */
export interface TimedTouch {
  start(x: number, y: number, at: number): Promise<void>;
  move(x: number, y: number, at: number): Promise<void>;
  end(at: number): Promise<void>;
  detach(): Promise<void>;
}

export async function timedTouch(page: Page): Promise<TimedTouch> {
  const cdp = await page.context().newCDPSession(page);
  const t0 = Date.now();
  const send = async (type: 'touchStart' | 'touchMove' | 'touchEnd', points: { x: number; y: number }[], at: number) => {
    const ahead = t0 + at - Date.now();
    if (ahead > 0) await new Promise((r) => setTimeout(r, ahead));
    await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p) => ({ x: p.x, y: p.y, id: 1 })), timestamp: (t0 + at) / 1000 });
  };
  return {
    start: (x, y, at) => send('touchStart', [{ x, y }], at),
    move: (x, y, at) => send('touchMove', [{ x, y }], at),
    end: (at) => send('touchEnd', [], at),
    detach: () => cdp.detach(),
  };
}

/** One tap of the variant on `box`: down, (wobble: out by wobblePx and back while it rests), up after holdMs. */
export async function touchTap(page: Page, box: Box, v: TapVariant): Promise<void> {
  const p = variantPoint(box, v);
  const touch = await timedTouch(page);
  try {
    await touch.start(p.x, p.y, 0);
    if (v.wobblePx) {
      await touch.move(p.x + v.wobblePx, p.y, Math.round(v.holdMs / 3));
      await touch.move(p.x + v.wobblePx / 2, p.y - v.wobblePx / 2, Math.round((2 * v.holdMs) / 3));
    }
    await touch.end(v.holdMs);
  } finally {
    await touch.detach();
  }
}

/** What a dwell saw: the values of `sample` in order (one per frame it changed) and how often it changed. */
export interface DwellResult {
  seen: string[];
  changes: number;
}

/**
 * A held drag that lingers at an edge (N215-2): press at `from`, rest `liftMs` (the lift), move out of the edge zones first
 * (`via`, the zones arm only after that), then to `edge`, rest there `dwellMs` with a finger's tremor (±1 px every 50 ms) while
 * `sample` (the shown week) is read every frame in the page, then back to `back` and up. `changes` counts the week changes the
 * dwell made (since r14-gf3 one per visit of the edge; before, Plan §5.6 paged every 350 ms).
 */
export async function edgeDwell(
  page: Page,
  path: { from: { x: number; y: number }; via?: { x: number; y: number }; edge: { x: number; y: number }; back: { x: number; y: number } },
  opts: { liftMs?: number; dwellMs?: number; sample: () => string | null },
): Promise<DwellResult> {
  const liftMs = opts.liftMs ?? 600;
  const dwellMs = opts.dwellMs ?? EDGE_DWELL_MS;
  const touch = await timedTouch(page);
  // the week the page shows, read every frame from now on (in the page, so no change is missed between two of our calls)
  await page.evaluate((src: string) => {
    const read = new Function(`return (${src})()`) as () => string | null;
    const w = globalThis as unknown as { __dwellSeen?: string[]; __dwellStop?: boolean };
    w.__dwellSeen = [];
    w.__dwellStop = false;
    const tick = () => {
      const v = read();
      const seen = w.__dwellSeen!;
      if (v !== null && seen[seen.length - 1] !== v) seen.push(v);
      if (!w.__dwellStop) requestAnimationFrame(tick);
    };
    tick();
  }, opts.sample.toString());
  const glide = async (a: { x: number; y: number }, b: { x: number; y: number }, start: number, steps = 10) => {
    for (let i = 1; i <= steps; i++) await touch.move(a.x + ((b.x - a.x) * i) / steps, a.y + ((b.y - a.y) * i) / steps, start + i * 16);
    return start + steps * 16;
  };
  let t = 0;
  try {
    await touch.start(path.from.x, path.from.y, 0);
    t = liftMs;
    let at = path.from;
    if (path.via) {
      t = await glide(at, path.via, t);
      at = path.via;
    }
    t = await glide(at, path.edge, t);
    // rest at the edge with a finger's tremor
    const until = t + dwellMs;
    for (let k = 1; t + 50 <= until; k++) {
      t += 50;
      await touch.move(path.edge.x + (k % 2 ? 1 : -1), path.edge.y, t);
    }
    t = await glide(path.edge, path.back, until);
    await touch.end(t + 300);
  } finally {
    await touch.detach();
  }
  const seen = await page.evaluate(() => {
    const w = globalThis as unknown as { __dwellSeen?: string[]; __dwellStop?: boolean };
    w.__dwellStop = true;
    return w.__dwellSeen ?? [];
  });
  return { seen, changes: Math.max(0, seen.length - 1) };
}
