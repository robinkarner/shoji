// Kalender: Zeitbereiche als Streifen, Woche in jedem Format, eine Zeile im Querformat (r14-ka1; Auftrag runde14-1.0.2-teil-b
// Paket KA1; Robin N215 „Oder man automatisch einen Kürzel hat für diese Sachen“, N224 „Das Problem heute sieht man quer vom
// Kalender nichts.“, N235 Ansatz A, Fragen 1 und 2; E12, E13, E14). Abnahme in Zahlen:
// - (b) the strip is 44 px at the touch (ipad, mobile) and 36 px with a mouse (desktop, tablet), ± 0.5; every band at least as
//   long as its turned label and 16 px; its short name drawn, the full name in its assistive name;
// - (c) edge, divider, band, the shown „+ Bereich“ of a gap and „+ Bereich“ (R14-KA1-B7: in the date bar's cell above the strip)
//   are 44-px targets at 820 and 390;
// - (d) a day = (grid − strip − 1 px) / days ± 1 (Tag, 3 Tage, Woche), all-day cells as wide as their days (V291);
// - (e) 390 starts with 3 days, the desktop and 844 × 390 with the week; turning 390 → 844 × 390 without a choice gives the week;
//   the week can be chosen at 390 and the choice holds over a view switch and a turn;
// - (f) the week at 390 and 360 (profile „voll“): every block title broken only at words and syllables – no hard cut, no word cut in
//   the middle without its hyphen; a row the platform cuts with „…“ is one syllable that does not fit alone;
// - (g) 844 × 390: the calendar's head stands in the bar's one row (no row of its own), at most 60 px; the day heads one line of at
//   most 32 px; nothing in the row cut.
// Clock: Fri 9 Oct 2026 10:00 (KW 41, fixtures.ts); the default seed (Vormittag 08–12, Nachmittagsschicht 13–17, Abendaktivität 18–22).

import type { Locator, Page } from '@playwright/test';

import { ansicht } from './ansicht';
import { boxOf, expect, gotoReady, test } from './fixtures';
import { loadFullProfile } from './gestaltungZustaende';
import { expectLesbar, expectTouchZiel, messeText } from './lesbarkeit';

const SCENE = '[data-tabscene="active"]';
const CUR = `${SCENE} [data-calpage="current"]`;
const axis = (page: Page) => page.locator(`${SCENE} [data-calaxis="1"]`);
const bandLabel = (page: Page, name: string) => page.locator(`${SCENE} [aria-label^="${name}, "][aria-label$=" – bearbeiten"]`);
const viewButton = (page: Page, name: 'Tag' | '3 Tage' | 'Woche') => page.locator(SCENE).getByRole('button', { name, exact: true });
const zone = (page: Page, label: string) => page.getByLabel(label, { exact: true });

/** The view the calendar shows (the pressed segment of Tag | 3 Tage | Woche). */
async function shownView(page: Page): Promise<string> {
  for (const v of ['Tag', '3 Tage', 'Woche'] as const) if ((await viewButton(page, v).first().getAttribute('aria-pressed')) === 'true') return v;
  return '';
}

/** A range's start through its window (a tap on its band at the touch, its name kept). */
async function setStart(page: Page, name: string, from: string): Promise<void> {
  const band = await boxOf(bandLabel(page, name));
  await page.touchscreen.tap(band.x + band.width / 2, band.y + band.height / 2);
  const dialog = page.getByRole('dialog', { name: new RegExp(`Zeitbereich ${name}`) });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Von', { exact: true }).fill(from);
  await dialog.getByText('Übernehmen', { exact: true }).tap();
  await expect(dialog).toHaveCount(0);
  await expect(bandLabel(page, name)).toHaveAttribute('aria-label', new RegExp(`^${name}, ${from}–`));
  await page.waitForTimeout(800);
}

async function press(page: Page, target: Locator): Promise<void> {
  if (await page.evaluate(() => navigator.maxTouchPoints > 0)) await target.tap();
  else await target.click();
}

/** Widths of the visible page's day heads and all-day cells, the grid and the axis (one frame). */
async function dayWidths(page: Page) {
  return page.evaluate(() => {
    const pages = document.querySelectorAll('[data-tabscene="active"] [data-calpage="current"]');
    const heads = Array.from(pages[0]?.children ?? []).map((c) => c.getBoundingClientRect().width);
    const cells = Array.from(pages[1]?.children ?? []).map((c) => c.getBoundingClientRect().width);
    const axisEl = document.querySelector('[data-tabscene="active"] [data-calaxis="1"]') as HTMLElement | null;
    const clip = (pages[0]?.parentElement?.parentElement as HTMLElement | null)?.getBoundingClientRect().width ?? 0;
    return { heads, cells, axis: axisEl?.getBoundingClientRect().width ?? 0, clip };
  });
}

test.describe('Streifen der Zeitbereiche (E12, E13)', { tag: ['@kalender'] }, () => {
  test('mit Maus 36 px, jeder Bereich mindestens so lang wie sein gedrehtes Kürzel und 16 px; Kürzel gezeichnet, voller Name in der Bedienhilfe', { tag: ['@desktop', '@tablet'] }, async ({ page }) => {
    await gotoReady(page, '/calendar');
    await expect(bandLabel(page, 'Vormittag')).toBeVisible();
    expect(Math.abs((await boxOf(axis(page))).width - 36)).toBeLessThanOrEqual(0.5);
    for (const [name, short] of [
      ['Vormittag', 'Vormittag'],
      ['Nachmittagsschicht', 'Nachmit.'],
      ['Abendaktivität', 'Abendakti.'],
    ]) {
      const band = bandLabel(page, name);
      const label = band.locator('[data-rangelabel]');
      await expect(label).toContainText(short);
      const b = await boxOf(band);
      const l = await boxOf(label);
      // turned: the label stands upright in the strip (taller than wide) and inside its band with at least 8 px at either end
      expect(l.height).toBeGreaterThan(l.width);
      expect(b.height, `${name}: band ≥ label + 16`).toBeGreaterThanOrEqual(l.height - 2 + 16 - 0.5);
      expect(l.y).toBeGreaterThanOrEqual(b.y + 7.5);
      expect(l.y + l.height).toBeLessThanOrEqual(b.y + b.height - 7.5);
      // the start time after the short name, the full name in the assistive name and the hover hint
      await expect(label).toContainText(/\d\d:\d\d/);
      await expect(band).toHaveAttribute('title', new RegExp(`^${name} · `));
    }
    // „+ Bereich“. Nachbesserung R14-KA1-B1 (grobes Kriterium (d) „Blöcke wie vorher“) with R14-KL-B2 („Zeitbereiche“ with the
    // mouse fits its body at rest): the bands fill the body to its foot as before and nothing scrolls – with the mouse the button
    // stands at the strip's head, in the date bar's cell above the strip (28 px), in the picture
    const add = page.locator(`${SCENE} [data-rangeadd="1"]`);
    const a = await boxOf(add);
    const strip = await boxOf(axis(page));
    const first = await boxOf(bandLabel(page, 'Vormittag'));
    const last = await boxOf(bandLabel(page, 'Abendaktivität'));
    const foot = page.viewportSize()!.height;
    expect(last.y + last.height, 'the last band reaches the body’s foot').toBeGreaterThanOrEqual(foot - 4 - 0.5);
    expect(a.x, 'over the strip').toBeGreaterThanOrEqual(strip.x - 0.5);
    expect(a.x + a.width, 'over the strip').toBeLessThanOrEqual(strip.x + strip.width + 0.5);
    expect(a.y + a.height, 'above the bands').toBeLessThanOrEqual(first.y);
    expect(a.height).toBeGreaterThanOrEqual(28 - 0.5);
    await expect(add).toBeInViewport();
    const scrolls = await add.evaluate((el) => {
      let n: HTMLElement | null = el.parentElement;
      while (n && !/(auto|scroll)/.test(getComputedStyle(n).overflowY)) n = n.parentElement;
      return n ? n.scrollHeight - n.clientHeight : -1;
    });
    expect(scrolls, 'at rest the ranges fit the body (R14-KL-B2)').toBeLessThanOrEqual(1);
    await expect(add).toHaveAttribute('aria-label', 'Zeitbereich hinzufügen');
  });

  test('am Touch 44 px; Kante, Teiler, Band, „+ Bereich“ in der Lücke und über dem Streifen sind 44-px-Ziele', { tag: ['@ipad', '@mobile'] }, async ({ page }) => {
    await gotoReady(page, '/calendar');
    await expect(bandLabel(page, 'Vormittag')).toBeVisible();
    expect(Math.abs((await boxOf(axis(page))).width - 44)).toBeLessThanOrEqual(0.5);
    await expectTouchZiel(zone(page, 'Beginn von Vormittag ziehen'), 44, { name: 'Kante' });
    await expectTouchZiel(bandLabel(page, 'Vormittag'), 44, { name: 'Band' });
    // Sammelrunde Los 1.0.2-B (R14-KA1-B7, V098 „+bereich unten nicht im sichtfeld“; L-78): in the date bar's cell above the strip
    // as with the mouse – seen at rest, over the strip, above the bands (before: below the last band, under the window's edge)
    const add = page.locator(`${SCENE} [data-rangeadd="1"]`);
    await expect(add).toBeInViewport();
    await expectTouchZiel(add, 44, { name: '+ Bereich über dem Streifen' });
    const a = await boxOf(add);
    const strip = await boxOf(axis(page));
    expect(Math.abs(a.x - strip.x), 'over the strip').toBeLessThanOrEqual(0.5);
    expect(a.y + a.height, 'above the bands').toBeLessThanOrEqual((await boxOf(bandLabel(page, 'Vormittag'))).y);
    // a gap's first tap shows „+ Bereich“ over its middle, reaching over the first day (the strip is narrower than the text) – the
    // lunch gap widened to two hours first (the window), so its middle lies clear of both lines' 44-px zones
    await setStart(page, 'Nachmittagsschicht', '14:00');
    const gap = await boxOf(page.locator(`${SCENE} [data-rangegap="720-840"]`).first());
    await page.touchscreen.tap(gap.x + gap.width / 2, gap.y + gap.height / 2);
    const plus = page.locator(`${SCENE} [data-rangeplus="1"]`);
    await expect(plus).toBeVisible();
    await expectTouchZiel(plus, 44, { name: '+ Bereich in der Lücke' });
    // a divider: the Nachmittagsschicht from 12:00 meets the Vormittag
    await setStart(page, 'Nachmittagsschicht', '12:00');
    await expectTouchZiel(zone(page, 'Grenze zwischen Vormittag und Nachmittagsschicht ziehen'), 44, { name: 'Teiler' });
  });
});

test.describe('Tagesbreite (Anf. 4, V291)', { tag: ['@kalender'] }, () => {
  const cases: { name: string; tag: string; size?: { width: number; height: number } }[] = [
    { name: '1440', tag: '@desktop' },
    { name: '1180 quer', tag: '@ipad', size: { width: 1180, height: 820 } },
    { name: '820 hoch', tag: '@ipad' },
    { name: '780 (Split View ⅔)', tag: '@ipad', size: { width: 780, height: 820 } },
    { name: '590 (Split View ½)', tag: '@ipad', size: { width: 590, height: 820 } },
    { name: '844 × 390 (iPhone quer)', tag: '@mobile', size: { width: 844, height: 390 } },
    { name: '390', tag: '@mobile' },
  ];
  for (const c of cases) {
    test(`${c.name}: Tag = (Raster − Streifen − 1 px) / Tage ± 1 in Tag, 3 Tage und Woche; Ganztägig je Tag gleich breit`, { tag: c.tag }, async ({ page }) => {
      if (c.size) await page.setViewportSize(c.size);
      await gotoReady(page, '/calendar');
      await expect(bandLabel(page, 'Vormittag')).toBeVisible();
      for (const v of ['Tag', '3 Tage', 'Woche'] as const) {
        await press(page, viewButton(page, v).first());
        const n = v === 'Tag' ? 1 : v === '3 Tage' ? 3 : 7;
        await expect.poll(async () => (await dayWidths(page)).heads.length).toBe(n);
        const w = await dayWidths(page);
        const want = (w.clip - 1) / n;
        for (const h of w.heads) expect(Math.abs(h - want), `${v}: Tageskopf ${h} statt ${want}`).toBeLessThanOrEqual(1);
        for (const cell of w.cells) expect(Math.abs(cell - w.heads[0]), `${v}: Ganztägig wie der Tag (V291)`).toBeLessThanOrEqual(1);
        expect(Math.abs(w.axis - (c.tag === '@desktop' ? 36 : 44))).toBeLessThanOrEqual(0.5);
      }
    });
  }
});

test.describe('Woche in jedem Format, Start nach der Tagesbreite (E14)', { tag: ['@kalender'] }, () => {
  test('Desktop startet mit der Woche', { tag: '@desktop' }, async ({ page }) => {
    await gotoReady(page, '/calendar');
    await expect.poll(() => shownView(page)).toBe('Woche');
  });

  test('390 startet mit 3 Tagen; gedreht auf 844 × 390 ohne Wahl die Woche, zurück wieder 3 Tage', { tag: '@mobile' }, async ({ page }) => {
    await gotoReady(page, '/calendar');
    await expect.poll(() => shownView(page)).toBe('3 Tage');
    await page.setViewportSize({ width: 844, height: 390 });
    await expect.poll(() => shownView(page)).toBe('Woche');
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => shownView(page)).toBe('3 Tage');
  });

  test('844 × 390 startet mit der Woche', { tag: '@mobile' }, async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await gotoReady(page, '/calendar');
    await expect.poll(() => shownView(page)).toBe('Woche');
  });

  test('Woche bei 390 wählbar; die Wahl bleibt beim Ansichtswechsel und beim Drehen', { tag: '@mobile' }, async ({ page }) => {
    await gotoReady(page, '/calendar');
    await press(page, viewButton(page, 'Woche').first());
    await expect.poll(() => shownView(page)).toBe('Woche');
    await expect.poll(async () => (await dayWidths(page)).heads.length).toBe(7);
    await ansicht(page, 'Wochenboard');
    await ansicht(page, 'Kalender');
    await expect.poll(() => shownView(page)).toBe('Woche');
    // a choice of 3 days holds when the phone turns (without it the week would come)
    await press(page, viewButton(page, '3 Tage').first());
    await expect.poll(() => shownView(page)).toBe('3 Tage');
    await page.setViewportSize({ width: 844, height: 390 });
    await expect.poll(async () => (await dayWidths(page)).heads.length).toBe(3);
    await expect.poll(() => shownView(page)).toBe('3 Tage');
  });
});

test.describe('Eine Zeile im Querformat (Anf. 7)', { tag: ['@kalender'] }, () => {
  test('844 × 390: der Kalenderkopf steht in der Zeile der Kopfzeile (höchstens 60 px), Tageskopf einzeilig (höchstens 32 px), nichts abgeschnitten; Zeitbereiche/Stunden im Menü', { tag: '@mobile' }, async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await gotoReady(page, '/calendar');
    const bar = page.locator(SCENE).getByRole('toolbar', { name: 'Kopfzeile' });
    const inline = bar.locator('[data-calheadinline="1"]');
    await expect(inline).toBeVisible();
    // no head row of its own
    await expect(page.locator(`${SCENE} [data-calhead]`)).toHaveCount(0);
    const row = await boxOf(bar);
    expect(row.height).toBeLessThanOrEqual(60);
    // in the row: the KW title, „Heute“ and the three views; nothing cut, every control 44 px
    for (const name of ['Tag', '3 Tage', 'Woche'] as const) {
      const b = inline.getByRole('button', { name, exact: true });
      await expectLesbar(b, { name });
      await expectTouchZiel(b, 44, { name });
    }
    await expectTouchZiel(inline.getByRole('button', { name: /^Woche oder Tag wählen: / }), 44, { name: 'KW-Titel' });
    // the day heads in one line
    const head = page.locator(CUR).first().locator(':scope > *').first();
    expect((await boxOf(head)).height).toBeLessThanOrEqual(32);
    // the order of Attrappe A: switcher, KW, Heute … views, then the tools
    const xs = await Promise.all([bar.getByRole('button', { name: /^Ansicht wechseln/ }).first(), inline.getByRole('button', { name: /^Woche oder Tag wählen: / }), inline.getByRole('button', { name: 'Woche', exact: true })].map(async (l) => (await boxOf(l)).x));
    expect(xs[0]).toBeLessThan(xs[1]);
    expect(xs[1]).toBeLessThan(xs[2]);
    // Zeitbereiche | Stunden in the menu „Ansicht“
    await bar.locator('[data-viewmenu]').tap();
    const menu = page.getByRole('menu', { name: 'Ansicht', exact: true });
    await expect(menu.getByRole('menuitemradio', { name: 'Stunden anzeigen', exact: true })).toBeVisible();
  });
});

test.describe('Schmale Tage: Woche am Handy (Anf. 6, Profil „voll“)', { tag: ['@kalender'] }, () => {
  for (const width of [390, 360]) {
    test(`${width}: Titel nur an Wörtern und Silben getrennt, kein harter Schnitt, kein Wort mitten ohne Bindestrich`, { tag: '@mobile' }, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await loadFullProfile(page);
      await gotoReady(page, '/calendar');
      await press(page, viewButton(page, 'Woche').first());
      await expect.poll(async () => (await dayWidths(page)).heads.length).toBe(7);
      const blocks = page.locator(`${CUR} [data-titlerows="1"]`);
      await expect.poll(() => blocks.count()).toBeGreaterThan(3);
      const n = await blocks.count();
      let rowsSeen = 0;
      for (let i = 0; i < n; i++) {
        const rows = blocks.nth(i).locator(':scope > *');
        const texts = (await rows.allTextContents()).map((t) => t.trim());
        for (let r = 0; r < texts.length; r++) {
          rowsSeen++;
          const { messung } = await messeText(rows.nth(r));
          // a hard cut: the text runs over its row without „…“
          expect(messung.cut.overflow && !messung.cut.ellipsis, `„${texts[r]}“ hart geschnitten`).toBe(false);
          // cut with „…“ by the platform: only one syllable (or word) that does not fit its row alone
          if (messung.cut.ellipsis) expect(/\s/.test(texts[r].replace(/…$/, '')), `„${texts[r]}“: mehr als eine Silbe abgeschnitten`).toBe(false);
          // single rows: readable with the narrow week's width (N235 Frage 1)
          await expectLesbar(rows.nth(r), { name: texts[r], ausnahme: [{ pruefung: 'breite', grund: 'Woche am Handy, N235 Frage 1' }, ...(messung.cut.ellipsis ? [{ pruefung: 'abgeschnitten' as const, grund: 'eine Silbe, die allein nicht passt, endet mit „…“ (Anf. 6)' }] : [])] });
        }
        // the rows put together are the title's beginning: a row that goes on ends at a syllable (its hyphen) or between two words –
        // never in the middle of a word without a hyphen (that would put a space into the word)
        const joined = texts
          .map((t, k) => (k < texts.length - 1 ? (t.endsWith('‐') ? t.slice(0, -1) : `${t} `) : t.replace(/…$/, '').replace(/‐$/, '')))
          .join('')
          .trim();
        const title = (await blocks.nth(i).evaluate((el) => el.closest('[aria-label]')?.getAttribute('aria-label') ?? '')) ?? '';
        expect(title.replace(/\s+/g, ' ').startsWith(joined.replace(/\s+/g, ' ')), `„${texts.join(' | ')}“ in „${title}“`).toBe(true);
      }
      expect(rowsSeen).toBeGreaterThan(3);
    });
  }
});
