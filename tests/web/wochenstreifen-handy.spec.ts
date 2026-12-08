// The phone's week strips only while dragging, and the week title as the way to any week (Paket r14-hw, Auftrag runde14-1.0.2-teil-d
// E38, E43; Robin N215-7: „Generell diese KW-Geschichte … dass das permanent hier angezeigt wird, wo es in die nächste KW geht
// … ist beim Scrollen ständig im Weg und … nimmt auch was von der wertvollen Breite oft vielleicht weg“ – „… eine andere
// Kalenderwoche ziehen willst, dann … brauche ich diese vertikalen Ansichten“; N273: „diese hässliche vertikale Linie KW 97, und
// KW 49 auf der rechten Seite“; N305: „links vorherige Woche, rechts nächste Woche“). Phone 390 × 844, touch; the clock stands on
// Fri 9 Oct 2026 (KW 41).
// - At rest no strip: both wholly beyond the page, transparent; nothing lies over the page – its sections free to their edges
//   (before 20 px of each strip stood at 30 % over the page, 4 px of it over every section). The cards keep their width (measured;
//   the page's edge stays 16 px – R14-HW-B1, a deviation from E38 that Robin decides).
// - Lifted and dragged beyond HOLD_SLOP: both strips slide in over the edges (the page stands ± 1 px), the right one names the next
//   week (r14-nf, N305); dropped: out again. Held without a move: the menu opens, no strip ever shows (E26).
// - Over the right edge into the next week, over the left one into the previous week – one week per visit, the card lands there.
// - Render probe: the strips' motion and the drag's frames render nothing (counter case: the drop renders the page).
// - The week title is a button „Woche wählen: KW 41 …“ (44 px, readable): a tap opens the calendar's window as a sheet; a day picked
//   ten weeks on shows that week; Esc closes it and the focus goes back to the title (E43).
// - The title carries the calendar title's ˅ (r14-nf, E63): 16 px, 10 px after the text or the dot, in ink2; beside „Aktuelle KW“ it
//   stays at 390 and gives way at 360; the group stays in the middle.

import type { CDPSession, Locator, Page } from '@playwright/test';

import { FAB_MARGIN } from '../../src/core/layout/fabCorner';
import { boxOf, expect, gotoReady, holdUntilLifted, installRenderCounter, type Point, readRenderCount, startRenderCount, test } from './fixtures';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const SCENE = '[data-tabscene="active"]';
const W41 = '2026-W41';
/** Before r14-hw a strip stood 20 px over the page at rest (EDGE.restWidth). */
const OLD_REST_COVER = 20;
/** The phone page's edge (MobilePage content, the „+“ corner FAB_MARGIN): unchanged by r14-hw (R14-HW-B1, Robin decides). */
const PAGE_EDGE = FAB_MARGIN;

async function touch(cdp: CDPSession, type: 'touchStart' | 'touchMove' | 'touchEnd', p?: Point): Promise<void> {
  await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' || !p ? [] : [{ x: p.x, y: p.y, id: 1 }] });
}

async function slide(page: Page, cdp: CDPSession, from: Point, to: Point, steps: number): Promise<void> {
  for (let i = 1; i <= steps; i++) {
    await touch(cdp, 'touchMove', { x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps });
    await page.waitForTimeout(16);
  }
}

/** The KW of the phone's head (read from the DOM: during a drag the head is out of the a11y tree). */
const headWeek = (page: Page): Promise<string> =>
  page.evaluate(() => /KW \d+/.exec(document.querySelector<HTMLElement>('[role="button"][aria-label="Vorwoche"]')?.parentElement?.innerText ?? '')?.[0] ?? '');

interface Strip {
  side: string;
  left: number;
  right: number;
  opacity: number;
  text: string;
}
const strips = (page: Page): Promise<Strip[]> =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[data-tabscene="active"] [data-weekstrip]')].map((e) => {
      const r = e.getBoundingClientRect();
      return { side: e.dataset.weekstrip ?? '', left: r.left, right: r.right, opacity: Number(getComputedStyle(e).opacity), text: e.innerText.replace(/\s+/g, ' ').trim() };
    }),
  );

/**
 * A card of KW 41 wholly in view, away from the head and the „+“: its label, its title (the label of a dated card changes with the
 * week – „heute“; the phone's cards carry no element id at the touch), a press point in its left part.
 */
async function cardOfW41(page: Page): Promise<{ label: string; title: string; at: Point; card: Locator }> {
  const cards = page.locator(`${SCENE} [data-mpage="${W41}"] [role="button"]:has([data-cardtitle])`).filter({ visible: true });
  await cards.first().waitFor({ state: 'visible' });
  const vp = page.viewportSize()!;
  for (const c of await cards.all()) {
    const b = await c.boundingBox();
    if (b && b.x >= 0 && b.x + b.width <= vp.width && b.y >= 180 && b.y + b.height <= vp.height - 160) {
      const title = await c.locator('[data-cardtitle]').first().evaluate((el) => (el.textContent ?? '').replace(/­/g, '').trim());
      return { label: (await c.getAttribute('aria-label')) ?? '', title, at: { x: b.x + 40, y: b.y + b.height / 2 }, card: c };
    }
  }
  throw new Error('no card of KW 41 in view');
}

/** How many cards titled `title` stand on the page of `week`. */
const cardsIn = (page: Page, week: string, title: string) =>
  page.evaluate(
    ([scene, w, t]) => [...document.querySelectorAll<HTMLElement>(`${scene} [data-mpage="${w}"] [data-cardtitle]`)].filter((e) => (e.textContent ?? '').replace(/­/g, '').trim() === t).length,
    [SCENE, week, title] as const,
  );

test.describe('Wochenstreifen am Handy nur beim Ziehen (E38, N305)', { tag: ['@mobile', '@handy'] }, () => {
  test('in Ruhe kein Streifen: beide ganz außerhalb der Seite und durchsichtig, die Abschnitte frei bis an ihren Rand', async ({ page }) => {
    await gotoReady(page, '/');
    const pageBox = await boxOf(page.locator(`${SCENE} [data-mpage="${W41}"]`));
    const s = await strips(page);
    expect(s.map((x) => x.side).sort()).toEqual(['left', 'right']);
    for (const x of s) {
      expect(x.opacity, `${x.side}: transparent at rest`).toBe(0);
      if (x.side === 'left') expect(x.right, 'left strip beyond the left edge').toBeLessThanOrEqual(pageBox.x + 0.5);
      else expect(x.left, 'right strip beyond the right edge').toBeGreaterThanOrEqual(pageBox.x + pageBox.width - 0.5);
    }
    // Nachbesserung (R14-HW-B1: the former check compared the page's width with itself): the cards measured. Nothing lies over them
    // and nothing over the page's edge – before, each strip stood OLD_REST_COVER px over it (16 px of edge and 4 px of every section's
    // frame); the cards keep their width: the page's edge stays the phone's one edge (16 px, as the „+“ corner FAB_MARGIN and every
    // phone page). That they do not grow is a deviation from E38/acceptance (b) that Robin decides (Handliste, E38): a 12-px edge
    // would give them 8 px (probe of the Nachbesserung).
    const cards = await page.locator(`${SCENE} [data-mpage="${W41}"] [role="button"]:has([data-cardtitle])`).filter({ visible: true }).all();
    expect(cards.length).toBeGreaterThan(2);
    const seen = s.filter((x) => x.opacity > 0);
    const boxes = await Promise.all(cards.slice(0, 6).map((c) => boxOf(c)));
    for (const b of boxes) expect(seen.reduce((sum, x) => sum + Math.max(0, Math.min(x.right, b.x + b.width) - Math.max(x.left, b.x)), 0), 'no strip over a card').toBe(0);
    // a card of a section without compartment (the widest: one in a compartment stands beside its label strip)
    const wide = boxes.reduce((a, b) => (b.width > a.width ? b : a));
    expect(Math.round(wide.x - pageBox.x), 'card from the page edge: 16 px edge + the section frame 15 px').toBe(PAGE_EDGE + 15);
    expect(Math.round(wide.width), 'card width at 390: 336 as before r14-hw (the strips lay over the edge, never beside the cards)').toBe(pageBox.width - 2 * PAGE_EDGE - 15 - 7);
    const over = Math.max(0, ...seen.map((x) => Math.max(0, x.side === 'left' ? x.right - pageBox.x : pageBox.x + pageBox.width - x.left)));
    expect(over, `nothing over the page's edge (before ${OLD_REST_COVER} px each side)`).toBe(0);
  });

  test('gehoben und gezogen: beide Streifen gleiten über den Rand herein, die Seite steht; rechts die Folgewoche; nach dem Ablegen hinaus', async ({ page }) => {
    await gotoReady(page, '/');
    const { at, label } = await cardOfW41(page);
    // another card of the page: it keeps its place sideways while the strips come (the gap moves cards up and down only)
    const other = page.locator(`${SCENE} [data-mpage="${W41}"] [role="button"]:has([data-cardtitle]):not([aria-label="${label}"])`).filter({ visible: true }).first();
    const otherBefore = await boxOf(other);
    const cdp = await page.context().newCDPSession(page);
    try {
      await touch(cdp, 'touchStart', at);
      expect(await holdUntilLifted(page), 'the hold lifts the card').toBe(true);
      await slide(page, cdp, at, { x: at.x + 30, y: at.y + 40 }, 6);
      await expect.poll(async () => (await strips(page)).map((x) => [x.side, x.opacity]), { message: 'both strips opaque' }).toEqual(expect.arrayContaining([['left', 1], ['right', 1]]));
      await expect.poll(async () => (await strips(page)).map((x) => Math.round(x.side === 'left' ? x.left : 390 - x.right))).toEqual([0, 0]);
      const s = await strips(page);
      // r14-nf (Robin N305; L-78): the right edge is the next week, the left one the previous
      expect(s.find((x) => x.side === 'right')?.text).toContain('KW 42');
      expect(s.find((x) => x.side === 'left')?.text).toContain('KW 40');
      const otherDuring = await boxOf(other);
      expect(Math.abs(otherDuring.x - otherBefore.x) + Math.abs(otherDuring.width - otherBefore.width), 'the page stands sideways (the strips lie over it)').toBeLessThanOrEqual(1);
      // back to the place it came from and let go: no change, the strips glide out
      await slide(page, cdp, { x: at.x + 30, y: at.y + 40 }, { x: at.x + 30, y: at.y + 160 }, 6);
      await touch(cdp, 'touchEnd');
    } finally {
      await cdp.detach();
    }
    await expect.poll(async () => (await strips(page)).map((x) => x.opacity), { message: 'out again after the drop' }).toEqual([0, 0]);
    expect(await headWeek(page)).toBe('KW 41');
  });

  test('Halten ohne Bewegen: das Menü des Kasterls öffnet sich, kein Streifen erscheint (E26)', async ({ page }) => {
    await gotoReady(page, '/');
    const { at } = await cardOfW41(page);
    const cdp = await page.context().newCDPSession(page);
    let most = 0;
    try {
      await touch(cdp, 'touchStart', at);
      expect(await holdUntilLifted(page), 'the hold lifts the card').toBe(true);
      // a resting finger, a few px of tremor below HOLD_SLOP, watched frame by frame for 400 ms
      await touch(cdp, 'touchMove', { x: at.x + 3, y: at.y + 2 });
      most = await page.evaluate(
        () =>
          new Promise<number>((resolve) => {
            const t0 = performance.now();
            let max = 0;
            const step = () => {
              for (const e of document.querySelectorAll<HTMLElement>('[data-tabscene="active"] [data-weekstrip]')) max = Math.max(max, Number(getComputedStyle(e).opacity));
              if (performance.now() - t0 > 400) resolve(max);
              else requestAnimationFrame(step);
            };
            requestAnimationFrame(step);
          }),
      );
      await touch(cdp, 'touchEnd');
    } finally {
      await cdp.detach();
    }
    expect(most, 'no strip while held').toBe(0);
    await expect(page.getByRole('menu', { name: /^Element:/ })).toBeVisible();
    expect((await strips(page)).map((x) => x.opacity)).toEqual([0, 0]);
    await page.keyboard.press('Escape');
  });

  for (const way of [
    { name: 'über die rechte Kante in die Folgewoche (Vorgabe rechts = nächste Woche, N305)', edgeX: 385, week: 'KW 42', iso: '2026-W42' },
    { name: 'über die linke Kante in die Vorwoche', edgeX: 5, week: 'KW 40', iso: '2026-W40' },
  ]) {
    test(`Ziehen ${way.name}: eine Woche je Besuch, das Kasterl landet dort`, async ({ page }) => {
      await gotoReady(page, '/');
      const { title, at } = await cardOfW41(page);
      const before41 = await cardsIn(page, W41, title);
      expect(before41, `„${title}“ in KW 41`).toBeGreaterThan(0);
      // the neighbour's page is mounted ahead (the pager's stock): counted before the lift (during it its gap draws the card too)
      await page.locator(`${SCENE} [data-mpage="${way.iso}"]`).waitFor({ state: 'attached' });
      const beforeThere = await cardsIn(page, way.iso, title);
      const cdp = await page.context().newCDPSession(page);
      try {
        await touch(cdp, 'touchStart', at);
        expect(await holdUntilLifted(page), 'the hold lifts the card').toBe(true);
        await slide(page, cdp, at, { x: way.edgeX, y: at.y }, 12);
        await page.waitForFunction((w) => /KW \d+/.exec(document.querySelector<HTMLElement>('[role="button"][aria-label="Vorwoche"]')?.parentElement?.innerText ?? '')?.[0] === w, way.week, { polling: 'raf', timeout: 3000 });
        // out of the zone at once, into the middle of the new week
        await slide(page, cdp, { x: way.edgeX, y: at.y }, { x: 195, y: at.y }, 6);
        await page.waitForTimeout(300);
        expect(await headWeek(page), 'one week per visit').toBe(way.week);
        await touch(cdp, 'touchEnd');
        await expect.poll(() => cardsIn(page, way.iso, title), { message: `the card lands in ${way.week}` }).toBe(beforeThere + 1);
      } finally {
        await cdp.detach();
      }
      expect(await cardsIn(page, W41, title), 'and has left KW 41').toBe(before41 - 1);
      await expect.poll(async () => (await strips(page)).map((x) => x.opacity)).toEqual([0, 0]);
    });
  }

  test('Render-Probe: Hereingleiten der Streifen und die Frames des Ziehens rendern nichts; das Ablegen rendert die Seite (Gegenfall)', async ({ page }) => {
    const names = ['WeekEdgeImpl', 'MobileBoard', 'WeekTitleButton', 'MobilePageImpl'];
    await installRenderCounter(page, names);
    await gotoReady(page, '/');
    const { at } = await cardOfW41(page);
    const cdp = await page.context().newCDPSession(page);
    let during: Record<string, number> = {};
    try {
      await touch(cdp, 'touchStart', at);
      expect(await holdUntilLifted(page), 'the hold lifts the card').toBe(true);
      // the lift renders the board once (ghost, hidden source) – count from here on
      await page.waitForTimeout(300);
      expect(await startRenderCount(page), 'tracked components mounted').toBeGreaterThan(3);
      // beyond HOLD_SLOP – the strips slide in – and on, down the page
      await slide(page, cdp, at, { x: at.x + 20, y: at.y + 60 }, 10);
      await expect.poll(async () => (await strips(page)).map((x) => x.opacity)).toEqual([1, 1]);
      await slide(page, cdp, { x: at.x + 20, y: at.y + 60 }, { x: at.x + 20, y: at.y + 140 }, 10);
      during = await readRenderCount(page);
      await touch(cdp, 'touchEnd');
    } finally {
      await cdp.detach();
    }
    expect(during, `renders while dragging ${JSON.stringify(during)}`).toEqual(Object.fromEntries([['commits', 0], ...names.map((n) => [n, 0])]));
    await expect.poll(async () => (await readRenderCount(page)).commits, 'the drop renders').toBeGreaterThan(0);
  });
});

test.describe('Woche wählen am Handy über den Wochentitel (E43)', { tag: ['@mobile', '@handy'] }, () => {
  test('der Titel ist ein Knopf (44 px, ganz lesbar); ein Tipp öffnet „Springen zu“ als Blatt; ein Tag zehn Wochen weiter zeigt dessen Woche', async ({ page }) => {
    await gotoReady(page, '/');
    const title = page.locator(SCENE).getByRole('button', { name: /^Woche wählen: KW 41/ });
    await expectTouchZiel(title, 44, { name: 'Wochentitel' });
    // its two lines, each whole (the button holds them as two texts)
    await expectLesbar(title.getByText('KW 41', { exact: true }), { name: 'Wochentitel KW' });
    await expectLesbar(title.getByText(/Okt/), { name: 'Wochentitel Bereich' });
    await title.tap();
    const sheet = page.getByRole('dialog', { name: 'Woche wählen' });
    await expect(sheet).toBeVisible();
    await expect(page.locator('[data-datepicker="sheet"]')).toBeVisible();
    await expect(sheet.getByText('SPRINGEN ZU')).toBeVisible();
    // ten weeks on: KW 51 (14–20 Dec 2026) – page to December and pick Wednesday 16th
    await sheet.getByRole('button', { name: 'Nächster Monat' }).tap();
    await sheet.getByRole('button', { name: 'Nächster Monat' }).tap();
    // web: the grid's days are grid cells (natively buttons)
    await sheet.getByRole('gridcell', { name: /^Mittwoch, 16\. Dezember 2026/ }).tap();
    await expect(sheet).toBeHidden();
    await expect.poll(() => headWeek(page)).toBe('KW 51');
    const pageBox = await boxOf(page.locator(`${SCENE} [data-mpage="2026-W51"]`));
    expect(Math.abs(pageBox.x), 'its page in view').toBeLessThanOrEqual(1);
  });

  // r14-nf (E63): the calendar title's ˅ after the text; beside „Aktuelle KW“ the sign gives way first, never the text
  for (const [width, beside] of [
    [390, true],
    [360, false],
  ] as const) {
    test(`der Titel trägt das ˅ des Kalendertitels, mittig; neben „Aktuelle KW“ bei ${width} ${beside ? 'steht es' : 'weicht es'}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await gotoReady(page, '/');
      const title = page.locator(SCENE).getByRole('button', { name: /^Woche wählen: KW / });
      const chevron = title.locator('[data-weekchevron="title"] svg');
      const look = (l: Locator) => l.evaluate((el) => ({ size: el.getBoundingClientRect().width, stroke: el.getAttribute('stroke'), strokeWidth: el.getAttribute('stroke-width') }));
      const mine = await look(chevron);
      const dot = await boxOf(title.locator('[aria-label="Heute"]'));
      const c = await boxOf(chevron);
      const kw = await boxOf(title.getByText('KW 41', { exact: true }));
      expect(mine.size, 'as the calendar title`s').toBe(16);
      expect(mine.strokeWidth).toBe('2');
      expect(Math.abs(c.x - (dot.x + dot.width) - 10), 'titleGap after the dot').toBeLessThanOrEqual(0.5);
      expect(Math.abs(c.y + c.height / 2 - (kw.y + kw.height / 2)), 'on the text`s middle line').toBeLessThanOrEqual(0.5);
      expect(Math.abs((kw.x + c.x + c.width) / 2 - width / 2), 'the group in the middle').toBeLessThanOrEqual(0.5);
      await expectTouchZiel(title, 44, { name: 'Wochentitel' });
      // beside „Aktuelle KW“
      await page.getByRole('button', { name: 'Folgewoche' }).tap();
      const pill = page.locator(SCENE).getByRole('button', { name: /^Aktuelle KW 41/ });
      await expect(pill).toBeVisible();
      await expect(chevron).toHaveCount(beside ? 1 : 0);
      const kw42 = await boxOf(title.getByText('KW 42', { exact: true }));
      await expectLesbar(title.getByText('KW 42', { exact: true }), { name: 'Wochentitel KW' });
      const face = await boxOf(title);
      const p = await boxOf(pill);
      expect(face.x - (p.x + p.width), 'the title`s face clear of the pill').toBeGreaterThanOrEqual(4);
      if (beside) {
        const c42 = await boxOf(chevron);
        expect(Math.abs(c42.x - (kw42.x + kw42.width) - 10), 'titleGap after the text').toBeLessThanOrEqual(0.5);
        expect(Math.abs((kw42.x + c42.x + c42.width) / 2 - width / 2), 'the group in the middle').toBeLessThanOrEqual(0.5);
      } else expect(Math.abs(kw42.x + kw42.width / 2 - width / 2), 'the text in the middle').toBeLessThanOrEqual(0.5);
      // the calendar's own title on this phone (390: with its arrow)
      if (beside) {
        await gotoReady(page, '/calendar');
        const theirs = await look(page.locator(SCENE).getByRole('button', { name: /^Woche oder Tag wählen/ }).locator('svg').first());
        expect(theirs, 'the calendar title`s arrow: same size, colour, stroke').toEqual(mine);
      }
    });
  }

  // r14-kw (R14-NF-B3): at 320 the title had 40 px beside „Aktuelle KW“, „KW 50“ broke into two lines and stuck out of the head
  test('320 px: neben „Aktuelle KW“ bleibt „KW n“ in einer Zeile im Kopf, der Bereich ganz – auf beiden Seiten; ab 360 px bleibt der Titel in der Mitte', async ({ page }) => {
    for (const width of [320, 360] as const) {
      await page.setViewportSize({ width, height: 640 });
      await gotoReady(page, '/');
      const title = page.locator(SCENE).getByRole('button', { name: /^Woche wählen: KW / });
      const pill = page.locator(SCENE).getByRole('button', { name: /^Aktuelle KW 41/ });
      const prev = page.getByRole('button', { name: 'Vorwoche' });
      const next = page.getByRole('button', { name: 'Folgewoche' });
      /** The title beside the pill: one line each, whole, inside the head, clear of the pill and of both arrows. */
      const check = async (label: string) => {
        await expect.poll(() => headWeek(page)).toBe(label);
        await expect(pill).toBeVisible();
        const kw = title.getByText(label, { exact: true });
        const line = await boxOf(kw);
        expect(line.height, `${width}, ${label}: eine Zeile`).toBeLessThanOrEqual(26);
        await expectLesbar(kw, { name: `Wochentitel ${label}` });
        const range = title.locator('div').filter({ hasText: /\d+\.\d*\.?.*\d/ }).last();
        expect(await range.evaluate((el) => el.scrollWidth - el.clientWidth), `${width}, ${label}: der Bereich ganz`).toBeLessThanOrEqual(0);
        const face = await boxOf(title);
        const [p, a, b] = [await boxOf(pill), await boxOf(prev), await boxOf(next)];
        expect(line.y, 'im Kopf').toBeGreaterThanOrEqual(face.y - 0.5);
        expect(face.y + face.height).toBeLessThanOrEqual(a.y + a.height + 6);
        const left = p.x < width / 2 ? p.x + p.width : a.x + a.width;
        const right = p.x < width / 2 ? b.x : p.x;
        expect(line.x, `${width}, ${label}: nach links frei`).toBeGreaterThanOrEqual(left);
        expect(line.x + line.width, `${width}, ${label}: nach rechts frei`).toBeLessThanOrEqual(right);
        await expectTouchZiel(title, 44, { name: 'Wochentitel' });
        if (width === 360) expect(Math.abs(line.x + line.width / 2 - width / 2), 'ab 360 in der Mitte').toBeLessThanOrEqual(0.5);
      };
      await next.tap();
      await check('KW 42');
      await title.tap();
      const sheet = page.getByRole('dialog', { name: 'Woche wählen' });
      await sheet.locator('[data-dpinput]').fill('kw 53');
      await sheet.locator('[data-dpinput]').press('Enter');
      await check('KW 53');
      await pill.tap();
      await expect.poll(() => headWeek(page)).toBe('KW 41');
      await prev.tap();
      await check('KW 40');
    }
  });

  // Nachbesserung r14-nf (R14-NF-B2): at 360 „KW 1“ (shorter) showed the ˅ beside „Aktuelle KW“, „KW 53“ did not
  for (const [width, beside] of [
    [390, 1],
    [360, 0],
  ] as const) {
    test(`neben „Aktuelle KW“ bei ${width}: über den Jahreswechsel (KW 52, 53, 1, 2) ${beside ? 'bleibt' : 'fehlt'} das ˅ in jeder Woche`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await gotoReady(page, '/');
      const title = page.locator(SCENE).getByRole('button', { name: /^Woche wählen: KW / });
      // from KW 41 to KW 52 through the window (Wed 23 Dec 2026), then week by week
      await title.tap();
      const sheet = page.getByRole('dialog', { name: 'Woche wählen' });
      await sheet.getByRole('button', { name: 'Nächster Monat' }).tap();
      await sheet.getByRole('button', { name: 'Nächster Monat' }).tap();
      await sheet.getByRole('gridcell', { name: /^Mittwoch, 23\. Dezember 2026/ }).tap();
      await expect(sheet).toBeHidden();
      for (const label of ['KW 52', 'KW 53', 'KW 1', 'KW 2']) {
        if (label !== 'KW 52') await page.getByRole('button', { name: 'Folgewoche' }).tap();
        await expect.poll(() => headWeek(page)).toBe(label);
        await expect(page.locator(SCENE).getByRole('button', { name: /^Aktuelle KW 41/ })).toBeVisible();
        await expect(title.locator('[data-weekchevron="title"]'), label).toHaveCount(beside);
        await expectLesbar(title.getByText(label, { exact: true }), { name: `Wochentitel ${label}` });
      }
    });
  }

  test('Tastatur: Enter auf dem Titel öffnet, Esc schließt, der Fokus kehrt zum Titel zurück', async ({ page }) => {
    await gotoReady(page, '/');
    const title = page.locator(SCENE).getByRole('button', { name: /^Woche wählen: KW 41/ });
    await title.focus();
    await page.keyboard.press('Enter');
    const sheet = page.getByRole('dialog', { name: 'Woche wählen' });
    await expect(sheet).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(title).toBeFocused();
    expect(await headWeek(page)).toBe('KW 41');
  });
});
