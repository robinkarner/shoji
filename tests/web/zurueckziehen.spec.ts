// Zurückziehen an den Start (r14-na, Auftrag runde14-1.0.2-teil-a Paket NA Anf. 2 and 4 (b); R14-L2; Robin N222 „eindeutige
// Fehler … gleich verbessern“). The probe of r14-gf3's Prüfung 1 (.werkstatt/r16/r14-gf3-Pruefung1/probe-hinzurueck.spec.ts) as a
// spec: a lifted card dragged past the card below it and back to exactly where it started lands at its place – no reorder, no
// „Umsortiert“ in the undo; 30 px (not past the neighbour) as before. Before r14-na the 80-px way reordered with the mouse
// (1440) and the finger (iPad 820): the insertion rule compared the ghost with the neighbour's middle after it had moved into the
// card's place (core: hitTest backAtStart, Vitest tests/unit/backToStart.test.ts, also for the phone). R14-NA-B2: nothing opens
// with the mouse either – the click rule counts the farthest way, not the release point (core liftRelease).

import type { CDPSession, Locator, Page } from '@playwright/test';

import { boxOf, expect, gotoReady, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
/** The probe's hand: 8-px steps away to `dist` and back to 0, 32 ms apart. */
const way = (dist: number): number[] => {
  const out: number[] = [];
  for (let s = 8; s < dist; s += 8) out.push(s);
  out.push(dist);
  for (let s = dist - 8; s > 0; s -= 8) out.push(s);
  out.push(0);
  return out;
};

interface Pair {
  card: string;
  below: string;
}

/**
 * A card with another directly below it in the same column (same left edge, one card gap apart), both well inside the view –
 * away from the auto-scroll bands –, and so close that 80 px take the card's centre past the neighbour's middle (the dead zone
 * included). Without one the scene does not fit the case: the test fails with a message.
 */
async function pickPair(page: Page): Promise<Pair> {
  const pair = await page.evaluate((scene) => {
    const cards = [...document.querySelectorAll<HTMLElement>(`${scene} [data-itemid]`)]
      .map((el) => ({ el, id: el.getAttribute('data-itemid') ?? '', r: el.getBoundingClientRect() }))
      .filter(({ el, r }) => {
        if (r.width === 0 || r.height < 30 || !el.querySelector('[data-cardtitle]')) return false;
        const at = document.elementFromPoint(r.left + 20, r.top + r.height / 2);
        return !!at && el.contains(at);
      });
    for (const a of cards) {
      if (a.r.top < 220 || a.r.left < 0 || a.r.right > innerWidth) continue;
      const b = cards.find((c) => c !== a && Math.abs(c.r.left - a.r.left) < 1 && c.r.top - a.r.bottom >= 4 && c.r.top - a.r.bottom <= 12);
      if (!b || b.r.bottom + 100 > innerHeight - 160) continue;
      const need = a.r.height / 2 + (b.r.top - a.r.bottom) + b.r.height / 2 + 4;
      if (need < 76) return { card: a.id, below: b.id };
    }
    return null;
  }, SCENE);
  expect(pair, 'ein Kasterl mit einem Nachbarn direkt darunter in der Mitte der Ansicht').not.toBeNull();
  return pair!;
}

async function undoLabel(page: Page): Promise<string> {
  return (await page.locator('button[aria-label^="Rückgängig"]').first().getAttribute('aria-label').catch(() => null)) ?? '-';
}

const touch = (cdp: CDPSession, type: 'touchStart' | 'touchMove' | 'touchEnd', p?: { x: number; y: number }) =>
  cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p.x, y: p.y, id: 1 }] : [] } as never);

/** Lift (mouse: the first step; touch: hold 500 ms), the way down and back, the neighbour's top at the far end, release. */
async function dragAndBack(page: Page, card: Locator, below: Locator, dist: number, input: 'maus' | 'touch'): Promise<{ belowAtFar: number }> {
  const b = await boxOf(card);
  const at = { x: b.x + Math.min(30, b.width * 0.25), y: b.y + b.height / 2 };
  let belowAtFar = Number.NaN;
  const steps = way(dist);
  if (input === 'maus') {
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    for (const s of steps) {
      await page.mouse.move(at.x, at.y + s);
      await page.waitForTimeout(32);
      if (s === dist) {
        await page.waitForTimeout(250);
        belowAtFar = (await boxOf(below)).y;
      }
    }
    await page.waitForTimeout(200);
    await page.mouse.up();
  } else {
    const cdp = await page.context().newCDPSession(page);
    await touch(cdp, 'touchStart', at);
    await page.waitForTimeout(500);
    for (const s of steps) {
      await touch(cdp, 'touchMove', { x: at.x, y: at.y + s });
      await page.waitForTimeout(32);
      if (s === dist) {
        await page.waitForTimeout(250);
        belowAtFar = (await boxOf(below)).y;
      }
    }
    await page.waitForTimeout(200);
    await touch(cdp, 'touchEnd');
    await cdp.detach();
  }
  await page.waitForTimeout(800);
  return { belowAtFar };
}

async function backToStart(page: Page, dist: number, input: 'maus' | 'touch'): Promise<void> {
  await gotoReady(page, '/');
  const pair = await pickPair(page);
  const card = page.locator(`${SCENE} [data-itemid="${pair.card}"]`).first();
  const below = page.locator(`${SCENE} [data-itemid="${pair.below}"]`).first();
  const a0 = await boxOf(card);
  const b0 = await boxOf(below);
  const u0 = await undoLabel(page);
  const r = await dragAndBack(page, card, below, dist, input);
  const a1 = await boxOf(card);
  const b1 = await boxOf(below);
  const u1 = await undoLabel(page);
  test.info().annotations.push({ type: 'Weg', description: `${pair.card} über ${pair.below}, ${dist} px: Nachbar ${b0.y.toFixed(0)} → ${r.belowAtFar.toFixed(0)} (weit weg) → ${b1.y.toFixed(0)}; Kasterl ${a0.y.toFixed(0)} → ${a1.y.toFixed(0)}; ${u0} → ${u1}` });
  // the way: at 80 px the neighbour moved up into the gap (the card was past it), at 30 px it stayed
  if (dist >= 80) expect(r.belowAtFar, 'weit weg: der Nachbar ist in die Lücke gerückt').toBeLessThan(b0.y - 20);
  else expect(Math.abs(r.belowAtFar - b0.y), '30 px: der Nachbar bleibt').toBeLessThanOrEqual(1);
  // back at the start: the card at its place, the neighbour at its, nothing in the undo
  expect(Math.abs(a1.y - a0.y), 'das Kasterl steht an seinem Platz').toBeLessThanOrEqual(1);
  expect(Math.abs(b1.y - b0.y), 'der Nachbar steht an seinem Platz').toBeLessThanOrEqual(1);
  expect(u1, 'kein „Umsortiert“ im Rückgängig').toBe(u0);
  expect(u1).not.toContain('Umsortiert');
  // at the touch a release at the own place after the lift glides back, nothing opens (r14-gf3 E1); with the mouse too once it
  // travelled: out and back is a drag, not a slow click (Sammelrunde Los 1.0.2-A, R14-NA-B2 – before, the details opened)
  await expect(page).not.toHaveURL(/item=/);
}

test.describe('Zurückziehen an den Start · Maus', { tag: ['@desktop', '@board'] }, () => {
  for (const dist of [80, 30]) {
    test(`R14-L2: heben, ${dist} px weg, genau zurück, loslassen – am Platz, kein „Umsortiert“ (1440)`, async ({ page }) => {
      await backToStart(page, dist, 'maus');
    });
  }
});

test.describe('Zurückziehen an den Start · Touch', { tag: ['@ipad', '@board'] }, () => {
  for (const dist of [80, 30]) {
    test(`R14-L2: halten, ${dist} px weg, genau zurück, loslassen – am Platz, kein „Umsortiert“ (iPad 820)`, async ({ page }) => {
      await backToStart(page, dist, 'touch');
    });
  }
});
