// Touch variants on the three surfaces a finger meets most (r14-gf12, Auftrag runde14-1.0.1 Paket GF12 requirement 4; Methodik
// M5; Robin N214-2 „manchmal, wenn ich einfach in ein leeres Feld drücke … kommt es einfach nicht“, N215-2 „man bekommt es
// nicht hin, das in die nächste oder in die letzte Kalenderwoche zu schieben“, N215-3 „wenn man dann das wieder loslässt …
// dann ist er automatisch in der Detail-View der Aufgabe. Das ist auch komplett unerwünscht“). Helpers: tests/web/touchVarianten.ts.
//
// iPad upright (820, touch), every variant of TAP_VARIANTS (short 60 ms and long 0.8 s, middle and 8 px above the lower edge,
// still and with 6 px wobble) on:
// - an empty cell of the board: its add field shows, nothing is created (N214-2: any press on the field);
// - a card: a short one chooses it (details open); a long one lifts it, and letting go without a target is a cancel (E1, N215-3):
//   nothing chosen, no details;
// - the calendar's free area: the preview shows, nothing is created (N214-5).
// The phone (390): a card held at the right edge for 1.5 s turns exactly one week (GF3: one week per visit of the edge).
// The pinboard (R14-GF3-B1, E1 there too), iPad and phone, the still middle variants: a short tap chooses the card (the phone opens
// its page); held until it lifts and let go without a move it glides back – nothing chosen, the phone stays on the pinboard.
// Known deviations run as test.fail with the package or question that settles them: the calendar's long press (knownCalendar).
// Fixed by r14-gf3 (its test.fail removed): letting go after the lift opened the details (rule D4, now E1), and the edge turned a
// week every 350 ms while the finger rested. Fixed by r14-gf5: the cell's field rested at opacity 0 (iOS missed it, the iOS hit
// rule of fixtures.ts reported it) and a Tap ended after 500 ms.

import type { Locator, Page } from '@playwright/test';

import { boxOf, CURRENT_WEEK, expect, gotoReady, onScreen, SEED_COLUMNS, test } from './fixtures';
import { boardPanelRight } from './leisteSeite';
import { EDGE_DWELL_MS, edgeDwell, TAP_LONG_MS, TAP_VARIANTS, type TapVariant, touchTap } from './touchVarianten';

const SCENE = '[data-tabscene="active"]';
const W41 = '2026-W41';

/** The first cell of KW 41 (its key „<week>/<column>“) and its free area: from below the last card to the cell's lower edge. */
async function emptyCell(page: Page): Promise<{ key: string; box: { x: number; y: number; width: number; height: number } }> {
  return page.evaluate(
    ({ scene, week }) => {
      const cell = [...document.querySelectorAll<HTMLElement>(`${scene} [data-boardweek="${week}"] [data-boardcell][data-addcell]`)].sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left)[0];
      const key = cell.getAttribute('data-addcell') ?? '';
      const r = cell.getBoundingClientRect();
      const row = cell.closest('[data-boardweek]')!;
      let lowest = r.top;
      for (const c of row.querySelectorAll<HTMLElement>('[data-itemid]')) {
        const b = c.getBoundingClientRect();
        if (b.width > 0 && b.left >= r.left - 1 && b.right <= r.right + 1) lowest = Math.max(lowest, b.bottom);
      }
      return { key, box: { x: r.left + 8, y: lowest + 4, width: r.width - 16, height: r.bottom - lowest - 4 } };
    },
    { scene: SCENE, week: W41 },
  );
}

/** Whether the cell's add field shows (its face at opacity > 0.5; the face lies in the delete zone's previous sibling, r14-gf5). */
async function fieldShown(page: Page, key: string): Promise<boolean> {
  return page.evaluate(
    ({ scene, k }) => {
      const zone = document.querySelector(`${scene} [data-deletezone="${k}"]`) as HTMLElement | null;
      const face = zone?.previousElementSibling?.querySelector<HTMLElement>('[data-addface]') ?? null;
      return !!face && Number(getComputedStyle(face).opacity) > 0.5;
    },
    { scene: SCENE, k: key },
  );
}

/** How many items the browser data hold (the app's IndexedDB „boardy“, as kalender-anlegen.spec.ts reads it). */
async function itemCount(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const c = db.transaction('items').objectStore('items').count();
          c.onsuccess = () => {
            db.close();
            resolve(c.result);
          };
          c.onerror = () => reject(c.error);
        };
      }),
  );
}

/** A card of KW 41 on the board, clear of the head and the details (the first column's third card). */
function boardCard(page: Page): Locator {
  return page.locator(`${SCENE} [data-boardweek="${W41}"] [data-itemid][data-inline="1"]`).nth(2);
}

/** The open details (the Inspector's mark; over the board it sits inside the overlay). */
const details = (page: Page) => page.locator(`${SCENE} [data-panel="details"]`).filter({ visible: true });

/** A free point of the calendar's page: in the section „Vormittag“ of Tuesday (the default seed's ranges). */
async function calendarFree(page: Page): Promise<{ x: number; y: number; width: number; height: number }> {
  const day = await boxOf(page.locator(`${SCENE} [data-calpage="current"] [aria-label^="Di 6"]`).first());
  const sec = await boxOf(page.locator(`${SCENE} [data-calpage="current"] [aria-label="Vormittag"]`).first());
  const x = day.x + day.width / 2;
  // the largest free stretch of the section in Tuesday's column
  let best = { top: 0, bottom: 0 };
  let start: number | null = null;
  for (let y = sec.y + 2; y <= sec.y + sec.height - 2; y += 4) {
    const free = await page.evaluate(({ px, py }) => !!document.elementFromPoint(px, py)?.closest('[data-calfree]'), { px: x, py: y });
    if (free && start === null) start = y;
    if ((!free || y + 4 > sec.y + sec.height - 2) && start !== null) {
      if (y - start > best.bottom - best.top) best = { top: start, bottom: y };
      start = null;
    }
  }
  expect(best.bottom - best.top, 'a free stretch in „Vormittag“ on Tuesday').toBeGreaterThan(30);
  return { x: x - 10, y: best.top, width: 20, height: best.bottom - best.top };
}

/**
 * Known deviations per surface and variant (Auftrag runde14-1.0.1): the package that fixes it and why. Measured in the first run
 * of this spec (Nachweis r14-gf12, „Zahlen“).
 */
// r14-gf5 fixed the cell's two (its test.fail removed): a tap over 500 ms ended in Gesture Handler's limit (CellBackground/TableTap
// now without one) and 8 px above the lower edge the field rested at opacity 0, which iOS leaves out of the hit test (only its face
// fades now)
function knownCell(_v: TapVariant): string | null {
  return null;
}
// Sammelrunde Los 1.0.1 (R14-GF5-B5; Leitung 2026-11-18 after N215-3 and N222, as the week board): a long press (0.8 s) into the
// calendar's empty area, let go without a pull, shows the preview as a tap does and creates nothing (createFlow pressAt) – its
// test.fail is removed; a pull after the hold still draws a span and creates
function knownCalendar(_v: TapVariant): string | null {
  return null;
}

test.describe('Touch-Varianten · iPad hoch (820)', { tag: ['@ipad', '@board', '@kalender'] }, () => {
  for (const v of TAP_VARIANTS) {
    test(`leere Zelle, ${v.title}: das Anlege-Feld erscheint, nichts wird angelegt`, async ({ page }) => {
      const known = knownCell(v);
      test.fail(!!known, known ?? '');
      await boardPanelRight(page);
      await gotoReady(page, '/');
      const { key, box } = await emptyCell(page);
      expect(box.height, 'free area below the cards').toBeGreaterThan(20);
      expect(await fieldShown(page, key), 'at rest the field is hidden').toBe(false);
      const before = await itemCount(page);
      await touchTap(page, box, v);
      await expect.poll(() => fieldShown(page, key), { timeout: 3000 }).toBe(true);
      expect(await itemCount(page), 'nothing created').toBe(before);
    });

    test(`Kasterl, ${v.title}: ${v.holdMs >= TAP_LONG_MS ? 'gehoben und ohne Ziel losgelassen ist ein Abbruch – nichts gewählt, keine Details' : 'gewählt, die Details öffnen'}`, async ({ page }) => {
      await boardPanelRight(page);
      await gotoReady(page, '/');
      const card = boardCard(page);
      await card.scrollIntoViewIfNeeded();
      const id = await card.getAttribute('data-itemid');
      // the card's text area (left of its check, clear of the details on the right)
      const b = await boxOf(card);
      await touchTap(page, { x: b.x, y: b.y, width: Math.min(b.width * 0.5, 120), height: b.height }, v);
      if (v.holdMs >= TAP_LONG_MS) {
        await page.waitForTimeout(600);
        await expect(details(page), 'no details after a lift let go').toHaveCount(0);
        // r14-mt (E26, Robin N235; L-78): held still and let go, the card's menu opens beside it (a wobble may pass HOLD_SLOP)
        if (v.wobblePx === 0) await expect(page.getByRole('menu', { name: /^Element:/ }), 'the card’s menu after the hold').toBeVisible();
      } else {
        await expect(details(page)).toHaveCount(1);
        await expect(details(page).first()).toHaveAttribute('data-detailsitem', id ?? '');
      }
    });

    test(`Kalenderfläche, ${v.title}: die Vorschau erscheint, nichts wird angelegt`, async ({ page }) => {
      const known = knownCalendar(v);
      test.fail(!!known, known ?? '');
      await gotoReady(page, '/calendar');
      const box = await calendarFree(page);
      const before = await itemCount(page);
      await touchTap(page, box, v);
      await expect(page.locator(`${SCENE} [data-createspot]`)).toHaveCount(1);
      await page.waitForTimeout(300);
      expect(await itemCount(page), 'nothing created').toBe(before);
    });
  }
});

/** The pinboard's still variants in the middle: a short tap and a long one (it lifts the card after GESTURE.holdMs). */
const PINBOARD_VARIANTS = TAP_VARIANTS.filter((v) => v.at === 'mitte' && v.wobblePx === 0);

/**
 * Opens the pinboard and finds a card on screen: its id and a 40-px strip across its head (below the page's head, inside the
 * screen) for touchTap. A wobble would move a lifted card for real (the pinboard places freely), so the variants hold still.
 */
async function pinboardCard(page: Page): Promise<{ id: string; card: Locator; box: { x: number; y: number; width: number; height: number } }> {
  await page.goto('/pinnwand');
  const find = () =>
    page.locator(`${SCENE} [data-canvascard]`).evaluateAll((els) => {
      for (const el of els) {
        const r = el.getBoundingClientRect();
        if (r.width < 60 || r.height < 30 || r.bottom < 160 || r.top > innerHeight - 160) continue;
        const left = Math.max(r.left, 0);
        const width = Math.min(r.right, innerWidth) - left;
        const top = Math.max(r.top, 120);
        const at = document.elementFromPoint(left + width / 2, top + 20);
        if (!at || !el.contains(at)) continue;
        return { id: (el as HTMLElement).dataset.canvascard ?? '', box: { x: left, y: top, width, height: 40 } };
      }
      return null;
    });
  const seen: { card: Awaited<ReturnType<typeof find>> } = { card: null };
  // the same card at the same place over two frames: the fit and the first culling have settled
  await expect
    .poll(
      async () => {
        const a = await find();
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        const b = await find();
        seen.card = b;
        return !!a && !!b && a.id === b.id && Math.abs(a.box.x - b.box.x) + Math.abs(a.box.y - b.box.y) < 0.5;
      },
      { timeout: 60_000, message: 'a pinboard card on screen, at rest' },
    )
    .toBe(true);
  const { id, box } = seen.card!;
  return { id, card: page.locator(`${SCENE} [data-canvascard="${id}"]`), box };
}

for (const [device, tag] of [
  ['iPad hoch (820)', '@ipad'],
  ['Handy (390)', '@mobile'],
] as const) {
  const phone = tag === '@mobile';
  test.describe(`Touch-Varianten · Pinnwand, ${device}`, { tag: [tag, '@pinnwand'] }, () => {
    for (const v of PINBOARD_VARIANTS) {
      const long = v.holdMs >= TAP_LONG_MS;
      const tapped = phone ? 'die Seite der Karte öffnet' : 'gewählt';
      // r14-pt (E26, E61; L-78): let go without moving, the card's menu opens – still nothing is chosen and no page opens
      test(`Pinnwand-Karte, ${v.title}: ${long ? 'gehoben und ohne Ziel losgelassen öffnet das Kartenmenü – nichts gewählt, keine Seite, die Karte an ihrem Platz (N215-3)' : tapped}`, async ({ page }) => {
        const { card, box } = await pinboardCard(page);
        const before = await boxOf(card);
        await touchTap(page, box, v);
        if (long) {
          // R14-GF3-B1 (E1, Robin N215-3): before, the hold's release in place was a tap – chosen on the iPad, the card's page on the phone
          await page.waitForTimeout(600);
          expect(new URL(page.url()).pathname, 'no page after a lift let go').toBe('/pinnwand');
          await expect(page.getByRole('menu', { name: /^Karte/ }), 'the card’s menu (E61)').toBeVisible();
          await expect(card, 'nothing chosen after a lift let go').toHaveAttribute('data-chosen', '0');
          const after = await boxOf(card);
          expect(Math.abs(after.x - before.x) + Math.abs(after.y - before.y), 'the card glided back to its place').toBeLessThanOrEqual(1);
        } else if (phone) await expect.poll(() => new URL(page.url()).pathname, { message: 'a short tap opens the card’s page' }).not.toBe('/pinnwand');
        else await expect(card, 'a short tap chooses the card').toHaveAttribute('data-chosen', '1');
      });
    }
  });
}

test.describe('Touch-Varianten · Handy (390): Kante', { tag: ['@mobile', '@handy'] }, () => {
  // r14-nf (Robin N305; L-78): the right edge is the next week by default, as before r14-hw
  test('ein gehaltenes Kasterl 1,5 s an der rechten Kante blättert genau eine Woche weiter (je Besuch der Kante eine)', async ({ page }) => {
    await gotoReady(page, '/');
    // r14-ks (E22, L-78): held at the body's left part (no grip any more) – the finger starts outside the edge zones, no way out first
    const card = await onScreen(page.locator(`[data-mpage="${W41}"] [role="button"][aria-label$=", ${SEED_COLUMNS[0]}"]`), { inset: { top: 160, bottom: 140 } });
    const b = await boxOf(card);
    const from = { x: b.x + 40, y: b.y + b.height / 2 };
    const r = await edgeDwell(
      page,
      { from, edge: { x: 385, y: from.y }, back: { x: 200, y: from.y } },
      {
        dwellMs: EDGE_DWELL_MS,
        sample: () => /KW \d+/.exec(document.querySelector<HTMLElement>('[role="button"][aria-label="Vorwoche"]')?.parentElement?.innerText ?? '')?.[0] ?? null,
      },
    );
    test.info().annotations.push({ type: 'Wochen an der Kante', description: r.seen.join(' → ') });
    expect(r.seen[0], 'the dwell starts in the current week').toBe(CURRENT_WEEK);
    expect(r.changes, `one week per visit of the edge (${r.seen.join(' → ')})`).toBe(1);
    expect(r.seen[r.seen.length - 1], 'right = the next week').toBe('KW 42');
  });
});
