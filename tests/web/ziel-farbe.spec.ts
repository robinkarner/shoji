// The target's wash while dragging (Paket r14-fa, ME3; Robin N292 „dass definitiv Bengara ruhig, also B, wenn es um die Farbe
// geht“): the cell or section under a dragged element takes `accentWash` – the wash that says something alone – in every kind of
// week (past, current, future) and in both themes; never the quiet `accentSoft` (in Bengara B nearly the lane's own tone: Deep
// 1.01:1 against the past weeks).
// - desktop (mouse) and ipad (820 × 1180, touch, hold 250 ms): a card of the week dragged over another column's cell of the same
//   week – the element under the pointer whose face is accentWash, none in accentSoft.
// - mobile (390 × 844, touch): a card dragged into the next section – the phone draws every week on the same lane, so its one
//   case stands for every kind of week.
// Colours are read from src/ui/theme/tokens.ts (the module itself needs react-native), never copied.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Page } from '@playwright/test';

import { expect, gotoReady, holdPointOf, mouseDrag, type Point, SEED_COLUMNS, test, touchDrag } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const WEEKS = { vergangen: '2026-W40', aktuell: '2026-W41', kommend: '2026-W42' } as const;
const SCHEMES = ['light', 'dark'] as const;
type Scheme = (typeof SCHEMES)[number];

/** accentWash and accentSoft per theme from the source of tokens.ts (PALETTES: Deep first, then Lite). */
function washes(): Record<Scheme, { wash: string; soft: string }> {
  const src = readFileSync(join(__dirname, '..', '..', 'src', 'ui', 'theme', 'tokens.ts'), 'utf8');
  const body = src.slice(src.indexOf('export const PALETTES'));
  const liteAt = body.indexOf('lite: {');
  const read = (name: string) => {
    const hits = [...body.matchAll(new RegExp(`\\n\\s*${name}: '(#[0-9a-f]{6})'`, 'g'))];
    expect(hits, `${name}: one value per theme`).toHaveLength(2);
    const at = (lite: boolean) => hits.find((h) => (h.index! > liteAt) === lite)![1];
    return { dark: at(false), light: at(true) };
  };
  const wash = read('accentWash');
  const soft = read('accentSoft');
  return { light: { wash: wash.light, soft: soft.light }, dark: { wash: wash.dark, soft: soft.dark } };
}
const WASH = washes();

/** `#rrggbb` → `rgb(r, g, b)` as getComputedStyle writes it. */
const rgbOf = (hex: string) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;

/** What lies under `p` in the active scene: the faces (opaque backgrounds) of every element whose box holds the point. */
async function facesAt(page: Page, p: Point): Promise<{ colors: string[] }> {
  return page.evaluate(
    ({ x, y, scene }) => {
      const root = document.querySelector(scene)!;
      const colors: string[] = [];
      for (const el of root.querySelectorAll<HTMLElement>('*')) {
        if (el.closest('[data-dragghost]')) continue;
        const r = el.getBoundingClientRect();
        if (x < r.left || x > r.right || y < r.top || y > r.bottom) continue;
        const cs = getComputedStyle(el);
        if (cs.backgroundColor === 'rgba(0, 0, 0, 0)' || cs.backgroundColor === 'transparent' || Number(cs.opacity) < 0.01) continue;
        colors.push(cs.backgroundColor);
      }
      return { colors };
    },
    { x: p.x, y: p.y, scene: SCENE },
  );
}

/** Asserts the wash under `p`: accentWash there, accentSoft nowhere. */
async function expectWashAt(page: Page, p: Point, scheme: Scheme, what: string): Promise<void> {
  const { colors } = await facesAt(page, p);
  const want = rgbOf(WASH[scheme].wash);
  expect(colors, `${what}: the target's face is accentWash ${WASH[scheme].wash} (${scheme}) – faces under the pointer: ${colors.join(' · ')}`).toContain(want);
  expect(colors, `${what}: no accentSoft under the pointer`).not.toContain(rgbOf(WASH[scheme].soft));
}

/** Scrolls the board so the row of `week` stands 40 px under the scroll area's top; waits until it rests. */
async function showWeek(page: Page, week: string): Promise<void> {
  await page.locator(`${SCENE} [data-boardweek="${week}"]`).evaluate((row) => {
    let n = row.parentElement;
    while (n && !(n.scrollHeight > n.clientHeight + 10 && /(auto|scroll)/.test(getComputedStyle(n).overflowY))) n = n.parentElement;
    if (n) n.scrollTop += row.getBoundingClientRect().top - n.getBoundingClientRect().top - 40;
  });
  await page.waitForFunction(
    (w) =>
      new Promise<boolean>((resolve) => {
        const row = document.querySelector(`[data-tabscene="active"] [data-boardweek="${w}"]`);
        let last = NaN;
        let still = 0;
        const step = () => {
          const top = row ? Math.round(row.getBoundingClientRect().top) : NaN;
          still = top === last ? still + 1 : 0;
          last = top;
          if (still >= 6) return resolve(true);
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
    week,
  );
}

/** A card of `week` in view and the middle of another column's cell of the same week (its free part under the cards). */
async function dragPair(page: Page, week: string): Promise<{ card: string; to: Point }> {
  const pair = await page.locator(`${SCENE} [data-boardweek="${week}"]`).evaluate((row) => {
    const vh = innerHeight;
    const cards = [...row.querySelectorAll<HTMLElement>('[data-itemid]')].filter((c) => {
      const r = c.getBoundingClientRect();
      return r.width > 40 && r.top > 120 && r.bottom < vh - 80;
    });
    const cells = [...row.querySelectorAll<HTMLElement>('[data-boardcell]')].map((c) => c.getBoundingClientRect()).filter((r) => r.width > 40 && r.left >= 0 && r.right <= innerWidth);
    for (const card of cards) {
      const cr = card.getBoundingClientRect();
      const mid = cr.left + cr.width / 2;
      const other = cells.find((r) => mid < r.left || mid > r.right);
      if (!other) continue;
      const y = Math.min(other.bottom - 12, Math.max(other.top + 12, cr.top + cr.height / 2), vh - 80);
      return { card: card.dataset.itemid!, to: { x: other.left + other.width / 2, y } };
    }
    return null;
  });
  expect(pair, `${week}: a card in view and another column's cell beside it`).not.toBeNull();
  return pair!;
}

for (const scheme of SCHEMES) {
  test.describe(`Ziel beim Ziehen: accentWash in jeder Wochenart (r14-fa, ME3; ${scheme})`, { tag: ['@desktop', '@ipad', '@board'] }, () => {
    for (const [kind, week] of Object.entries(WEEKS)) {
      test(`${kind}e Woche (${week}): die Zelle unter dem gezogenen Kasterl trägt accentWash, nirgends accentSoft (${scheme})`, async ({ page }, info) => {
        const touch = info.project.name === 'ipad';
        await page.emulateMedia({ colorScheme: scheme });
        await gotoReady(page, '/');
        await showWeek(page, week);
        const { card, to } = await dragPair(page, week);
        const from = await holdPointOf(page.locator(`${SCENE} [data-itemid="${card}"]`).first());
        const during = () => expectWashAt(page, to, scheme, `${info.project.name} ${week}`);
        if (touch) await touchDrag(page, from, to, { hold: true, steps: 20, during });
        else await mouseDrag(page, from, to, { steps: 20, during });
        // dropped elsewhere: the wash goes with the drag
        await expect.poll(async () => (await facesAt(page, to)).colors.includes(rgbOf(WASH[scheme].wash))).toBe(false);
      });
    }
  });

  test.describe(`Ziel beim Ziehen am Handy: accentWash im Abschnitt (r14-fa, ME3; ${scheme})`, { tag: ['@mobile', '@handy'] }, () => {
    test(`der Abschnitt unter dem gezogenen Kasterl trägt accentWash, nirgends accentSoft (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await gotoReady(page, '/');
      const pageSel = `[data-mpage="${WEEKS.aktuell}"]`;
      // the second section's title at 450 px: the end of the first section above it, its cards below
      await page.locator(`${pageSel} [role="button"][aria-label="${SEED_COLUMNS[1]}, ausgeklappt"]`).evaluate((el) => {
        let n = el.parentElement;
        while (n && !(n.scrollHeight > n.clientHeight + 10 && /(auto|scroll)/.test(getComputedStyle(n).overflowY))) n = n.parentElement;
        if (n) n.scrollTop += el.getBoundingClientRect().top - 450;
      });
      await page.waitForTimeout(300);
      const cards = await page.locator(`${pageSel} [role="button"][aria-label]`).evaluateAll(
        (els, cols) =>
          els
            .map((e) => {
              const r = e.getBoundingClientRect();
              const label = e.getAttribute('aria-label') ?? '';
              const col = cols.findIndex((c) => label.endsWith(`, ${c}`) || label.includes(`, ${c}, `));
              return { col, x: r.left + 40, y: r.top + r.height / 2, ok: r.top > 160 && r.bottom < innerHeight - 140 && r.width > 0 && !/(aus|ein)geklappt$/.test(label) };
            })
            .filter((c) => c.ok && c.col >= 0),
        [...SEED_COLUMNS],
      );
      const first = cards.filter((c) => c.col === 0).sort((a, b) => b.y - a.y)[0];
      const second = cards.filter((c) => c.col === 1).sort((a, b) => a.y - b.y)[0];
      expect(first && second, 'a card of each of the first two sections in view').toBeTruthy();
      const to = { x: 200, y: second.y };
      await touchDrag(page, { x: first.x, y: first.y }, to, { hold: true, steps: 20, during: () => expectWashAt(page, to, scheme, `mobile ${WEEKS.aktuell}`) });
    });
  });
}
