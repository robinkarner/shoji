// Weeks in the week board: their labels and their reach (r14-gf15, Auftrag runde14-1.0.1 Paket GF15; Systemanalyse K19, F-10,
// Überläufe 1 and 12, Navigation N3; N222, N222-2
//).
// - The KW cell (requirements 1 and 2): at the turn of the year (test profile „voll“: KW 52, 53 and 1 at the fixture clock) each
//   range is the stage the core chose for the cell's width (core/layout/kwLabel), on at most two lines broken after the dash (the
//   narrow column: always two whole dates), „1.“ never apart from its month, and the whole range inside its row – at 1440 and
//   1024 with the mouse (KW column 88 px) and at the iPad held upright (56 px).
// - The same stages elsewhere (requirement 3): the phone's week title beside „Aktuelle KW“ and the week bar of the sheet
//   „Verschieben nach“ (r14-mw; before the list „Verschieben nach … › Woche“) stand whole – no „…“ inside a date.
// - The reach (requirement 4): the board from 768 px begins 52 weeks back (2025-W41 at the fixture clock, KW 41 2026) and still
//   starts at the current week; a jump to an element older than that (a deep link) widens the window and brings it into view.

import type { Locator, Page } from '@playwright/test';

import { isoWeekOf, weekRangeForms } from '../../src/core/domain/isoWeek';
import type { IsoDate, IsoWeek } from '../../src/core/domain/types';
import { boardMetricsFor } from '../../src/core/layout/breakpoints';
import { kwRangeLabel, kwYearBeside, kwYearLabel } from '../../src/core/layout/kwLabel';
import { boxOf, currentWeekButton, expect, gotoReady, test } from './fixtures';
import { type Device, loadFullProfile, openRow, stepsFor, VOLL_STATES } from './gestaltungZustaende';
import { expectLesbar } from './lesbarkeit';

const SCENE = '[data-tabscene="active"]';
const YEAR_TURN = ['2026-W52', '2026-W53', '2027-W01'] as const;

/** What a KW cell's range shows in the page: its text, its line boxes and its place against the row and the cell. */
interface DrawnRange {
  text: string;
  lines: string[];
  top: number;
  bottom: number;
  rowTop: number;
  rowBottom: number;
  clipped: boolean;
}

/** The range of `week`'s KW cell: the text node next to „KW n“ – its lines as the browser broke them (character rectangles). */
async function drawnRange(page: Page, week: string): Promise<DrawnRange | null> {
  return page.evaluate(
    ({ scene, week }) => {
      const row = document.querySelector(`${scene} [data-boardweek="${week}"]`);
      if (!row) return null;
      const label = [...row.querySelectorAll('*')].find((e) => e.childElementCount === 0 && /^KW \d+$/.test((e.textContent ?? '').trim()));
      const cell = label?.parentElement?.parentElement;
      const rangeEl = cell ? [...cell.children].find((e) => e !== label?.parentElement && (e.textContent ?? '').includes('–')) : undefined;
      const node = rangeEl ? document.createTreeWalker(rangeEl, NodeFilter.SHOW_TEXT).nextNode() : null;
      if (!rangeEl || !node) return null;
      const text = node.textContent ?? '';
      const lines: string[] = [];
      let lastTop = -Infinity;
      const r = document.createRange();
      for (let i = 0; i < text.length; i++) {
        r.setStart(node, i);
        r.setEnd(node, i + 1);
        const box = r.getBoundingClientRect();
        if (box.width === 0 && /\s/.test(text[i])) {
          if (lines.length) lines[lines.length - 1] += text[i];
          continue;
        }
        if (box.top > lastTop + 4) {
          lines.push('');
          lastTop = box.top;
        }
        lines[lines.length - 1] += text[i];
      }
      const rb = (rangeEl as HTMLElement).getBoundingClientRect();
      const rowBox = row.getBoundingClientRect();
      const el = rangeEl as HTMLElement;
      return {
        text,
        lines: lines.map((l) => l.trim()),
        top: rb.top,
        bottom: rb.bottom,
        rowTop: rowBox.top,
        rowBottom: rowBox.bottom,
        clipped: el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1,
      };
    },
    { scene: SCENE, week },
  );
}

/** The board of the profile „voll“ scrolled to the year's turn (the state table's step V1j: KW 52 near the top). */
async function atYearTurn(page: Page, device: Device): Promise<void> {
  await loadFullProfile(page);
  const row = VOLL_STATES.find((r) => r.view === 'wochenboard' && r.state === 'Vj')!;
  await openRow(page, row);
  await stepsFor(row, device).find((s) => s.key === 'V1j')!.run({ page, device });
}

/** The page's today as an ISO week (the fixture clock: KW 41 2026). */
async function pageWeek(page: Page): Promise<IsoWeek> {
  const day = await page.evaluate(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  return isoWeekOf(day as IsoDate);
}

/** The short year beside a week's KW label (R14-GL5-G1, `data-kwyear`): its text and whether it ends inside the KW cell. */
async function drawnYear(page: Page, week: string, kwWidth: number): Promise<{ text: string; inside: boolean } | null> {
  return page.evaluate(
    ({ scene, week, kwWidth }) => {
      const row = document.querySelector(`${scene} [data-boardweek="${week}"]`);
      const el = row?.querySelector('[data-kwyear]');
      if (!row || !el) return null;
      const right = el.getBoundingClientRect().right;
      return { text: (el.textContent ?? '').trim(), inside: right <= row.getBoundingClientRect().left + kwWidth + 0.5 };
    },
    { scene: SCENE, week, kwWidth },
  );
}

/**
 * The KW cells of the year's turn: the core's stage, at most two lines – a week outside today's ISO year (2027-W01 at the fixture
 * clock) three in the narrow column, its year on the last line (r14-gl5 requirement 8; R14-GL5-B1: the spec asked the core without
 * today) –, broken only after the dash, inside the row; in the wide column the year beside the label („KW 1 ’27“, R14-GL5-G1).
 */
async function expectYearTurnCells(page: Page, touch: boolean): Promise<void> {
  const width = page.viewportSize()!.width;
  const kwWidth = boardMetricsFor(width, touch).kwWidth;
  const today = await pageWeek(page);
  for (const week of YEAR_TURN) {
    const want = kwRangeLabel(week, kwWidth, today);
    await expect.poll(async () => (await drawnRange(page, week))?.text, `${week}: the stage of the core at KW ${kwWidth} px`).toBe(want.text);
    const got = (await drawnRange(page, week))!;
    expect(got.lines, `${week}: the lines as the browser broke them`).toHaveLength(want.lines);
    if (got.lines.length >= 2) {
      expect(got.lines[0].endsWith('–'), `${week}: the first line ends with the dash: ${JSON.stringify(got.lines)}`).toBe(true);
      expect(got.lines[1].startsWith('–'), `${week}: no line begins with the dash`).toBe(false);
    }
    const year = kwYearLabel(week, kwWidth, today);
    const beside = await drawnYear(page, week, kwWidth);
    expect(beside?.text, `${week}: the short year beside the label (${kwYearBeside(kwWidth) ? 'wide' : 'narrow'} column)`).toBe(year);
    if (beside) expect(beside.inside, `${week}: the short year ends inside the KW cell`).toBe(true);
    // „1.“ never apart from its month: the space between a day and its month is a no-break space
    expect(got.text, week).not.toMatch(/\d\. [A-ZÄ]/);
    expect(got.clipped, `${week}: nothing cut`).toBe(false);
    expect(got.top, `${week}: inside its row (top)`).toBeGreaterThanOrEqual(got.rowTop - 0.5);
    expect(got.bottom, `${week}: inside its row (bottom)`).toBeLessThanOrEqual(got.rowBottom + 0.5);
  }
  // the week across the turn names its year where the column holds it
  expect((await drawnRange(page, '2026-W53'))!.text).toMatch(/27$/);
}

test.describe('Wochen im Wochenboard · KW-Zelle am Jahreswechsel (Maus)', { tag: ['@desktop', '@tablet', '@board'] }, () => {
  test('KW 52, 53 und 1: die Stufe des Kerns, höchstens zwei Zeilen, nur nach dem Strich getrennt, ganz in ihrer Zeile', async ({ page }) => {
    test.setTimeout(120_000);
    await atYearTurn(page, 'maus');
    await expectYearTurnCells(page, false);
  });

  // r14-mw (E25; L-78 – before the week list of the submenu „Woche“): the sheet's week bar across the turn of the year – five weeks,
  // each „KW n“ over its Monday whole, KW 53 named with its range and the year for assistive technology
  test('Blatt „Verschieben nach“, Woche am Jahreswechsel: jede Zelle ganz, KW 53 mit dem Jahr', async ({ page }) => {
    test.setTimeout(120_000);
    await atYearTurn(page, 'maus');
    // a card of KW 52 (the profile's cards there): its bar runs KW 50 … KW 1, across the turn of the year
    const card = page.locator(`${SCENE} [data-boardweek="2026-W52"] [data-itemid]`).first();
    await card.click({ button: 'right', position: { x: 12, y: 12 } });
    await page.getByRole('menuitem', { name: 'Verschieben nach …' }).click();
    const bar = page.getByRole('dialog', { name: 'Verschieben nach', exact: true }).locator('[data-placepart="week"]');
    const rows = bar.getByRole('button', { name: /^KW \d+ ·/ });
    await expect(rows).toHaveCount(5);
    const kw53 = bar.getByRole('button', { name: /^KW 53 ·/ });
    await expect(kw53).toHaveCount(1);
    await expect(kw53).toContainText('28.12.');
    expect(await kw53.getAttribute('aria-label')).toContain('2027');
    expect((await kw53.innerText()).replaceAll(' ', ' ')).toContain('KW 53');
    // every cell's lines stand whole: no „…“ (each line's box as wide as its text)
    const cut = await rows.evaluateAll((els) =>
      els.flatMap((row) => [...row.querySelectorAll<HTMLElement>('div[dir="auto"], span')].filter((t) => t.scrollWidth > t.clientWidth + 1).map((t) => `${t.textContent} ${t.clientWidth}/${t.scrollWidth}`)),
    );
    expect(cut).toEqual([]);
  });
});

test.describe('Wochen im Wochenboard · KW-Zelle am Jahreswechsel (iPad hoch)', { tag: ['@ipad', '@board'] }, () => {
  test('KW 52, 53 und 1 in der schmalen KW-Spalte: ganze Daten auf zwei Zeilen, ganz in ihrer Zeile, lesbar', async ({ page }) => {
    test.setTimeout(120_000);
    await atYearTurn(page, 'touch');
    await expectYearTurnCells(page, true);
    const range = page.locator(`${SCENE} [data-boardweek="2026-W53"]`).getByText(/^28\.12\.–\s*3\.1\.27$/);
    await expectLesbar(range, {
      name: 'KW 53 (schmale KW-Spalte)',
      ausnahme: [
        { pruefung: 'breite', grund: 'die KW-Spalte ist am iPad hoch 56 px breit (Runde 11 D8); jeder Bereich steht dort auf zwei Zeilen „28.12.–“ / „3.1.27“' },
        { pruefung: 'zeichen', grund: 'je Zeile ein ganzes Datum (6 bis 7 Zeichen) – so gewollt (r14-gf15), nie ein Tag ohne Monat' },
      ],
    });
  });
});

test.describe('Wochen im Wochenboard · Wochentitel am Handy', { tag: ['@mobile', '@board'] }, () => {
  test('KW 49 und KW 53 neben „Aktuelle KW“: der Bereich steht ganz, am Jahreswechsel mit dem Jahr', async ({ page }) => {
    test.setTimeout(120_000);
    await gotoReady(page, '/');
    const next = page.getByRole('button', { name: 'Folgewoche' });
    const title = (kw: number) => page.getByText(`KW ${kw}`, { exact: true }).first();
    for (let kw = 42; kw <= 53; kw++) {
      await next.tap();
      await expect(title(kw)).toBeVisible();
      if (kw === 49 || kw === 53) {
        const week = `2026-W${kw}`;
        // a regular expression meets the text as drawn – a no-break space or, normalised, a space
        const stages = weekRangeForms(week).map((f) => f.text.replace(/\./g, '\\.').replace(/[\u00A0 ]/g, '\\s'));
        const shown = page.getByText(new RegExp(`^(${stages.join('|')})$`)).first();
        await expect(shown).toBeVisible();
        await expectLesbar(shown, { name: `Wochentitel KW ${kw}` });
        if (kw === 53) expect(await shown.innerText()).toBe('28.12.–3.1.27');
        if (kw === 49) expect((await shown.innerText()).replaceAll(' ', ' ')).toBe('30. Nov – 6. Dez');
      }
    }
  });
});

test.describe('Wochen im Wochenboard · Reichweite', { tag: ['@desktop', '@ipad', '@board'] }, () => {
  test('das Board reicht 52 Wochen zurück (2025-W41) und beginnt doch bei der aktuellen Woche', async ({ page }) => {
    await gotoReady(page, '/');
    const head = await boxOf(page.locator(`${SCENE} [data-colhead]`).first());
    const current = await boxOf(page.locator(`${SCENE} [data-boardweek="2026-W41"]`));
    expect(current.y, 'KW 41 at the top').toBeGreaterThanOrEqual(head.y + head.height - 1);
    expect(current.y).toBeLessThan(head.y + head.height + 60);
    // all the way up: the board's scroll area to 0 – the row under the heads is 52 weeks back. r14-nf (L-78 with E43, SA-N3): since
    // r14-hw the window grows there and the row in view keeps its place, so an earlier row is mounted above the view (until then the
    // first mounted row was this one)
    await page.evaluate((scene) => {
      const el = [...document.querySelector(scene)!.querySelectorAll<HTMLElement>('div')].find((e) => /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 10)!;
      el.scrollTop = 0;
    }, SCENE);
    await expect
      .poll(() =>
        page.evaluate((scene) => {
          const heads = document.querySelector(`${scene} [data-colhead]`)!.getBoundingClientRect().bottom;
          const rows = [...document.querySelectorAll(`${scene} [data-boardweek]`)].map((r) => ({ week: r.getAttribute('data-boardweek') ?? '', rect: r.getBoundingClientRect() }));
          rows.sort((a, b) => a.rect.top - b.rect.top);
          return rows.find((r) => r.rect.bottom > heads + 2)?.week;
        }, SCENE),
      )
      .toBe('2025-W41');
    await expect(currentWeekButton(page)).toBeVisible();
  });

  test('ein Sprung zu einem älteren Element (Deep-Link, KW 30 2024) erweitert das Fenster und holt es ins Bild', async ({ page }) => {
    await gotoReady(page, '/');
    const it = await page.evaluate(
      () =>
        new Promise<Record<string, unknown>>((resolve, reject) => {
          const req = indexedDB.open('boardy');
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            const db = req.result;
            const all = db.transaction('items', 'readonly').objectStore('items').getAll();
            all.onsuccess = () => {
              const rows = (all.result as Record<string, unknown>[]).filter((i) => i.week === '2026-W41' && !i.recurrenceId && !i.doneAt && !i.kind);
              rows.sort((a, b) => (String(a.id) < String(b.id) ? -1 : 1));
              db.close();
              resolve(rows[0]);
            };
            all.onerror = () => reject(all.error);
          };
        }),
    );
    expect(it, 'a plain seed task of KW 41').toBeDefined();
    // the same task 115 weeks back, without a day (a day belongs to its week)
    const old: Record<string, unknown> = { ...it, id: 'gf15-alt', title: 'GF15 alt', week: '2024-W30', sortKey: 'a0' };
    for (const k of ['date', 'start', 'end']) delete old[k];
    await page.evaluate(
      (row) =>
        new Promise<void>((resolve, reject) => {
          const req = indexedDB.open('boardy');
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            const db = req.result;
            const tx = db.transaction('items', 'readwrite');
            tx.objectStore('items').put(row);
            tx.oncomplete = () => {
              db.close();
              resolve();
            };
            tx.onerror = () => reject(tx.error);
          };
        }),
      old,
    );
    await gotoReady(page, '/?item=gf15-alt');
    const card: Locator = page.locator(`${SCENE} [data-boardweek="2024-W30"] [data-itemid="gf15-alt"]`).first();
    await expect(card).toBeInViewport({ timeout: 10_000 });
    await expect(page.locator(`${SCENE} [data-boardweek="2024-W30"]`)).toHaveCount(1);
  });
});
