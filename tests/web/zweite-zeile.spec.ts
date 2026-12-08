// Zweite Zeile der Elemente (Paket r14-zz; Auftrag runde14-1.1-marke-1 Paket ZZ; KE14, KE15; Robin N300): nie ein halbes Zeichen, nie
// eine halbe Uhrzeit, kein Rest wie „mor…“ neben der Leiste. Was bei welcher Breite wegfällt, rechnet core/layout/secondLine (Vitest
// secondLine.test.ts); hier steht, dass die gezeichnete App genau das zeigt.
// - Werbe-Daten im Wochenboard und Kalender bei 1440 (Maus), 1180t und 820t (iPad), 390 und 360 (Handy), mit und ohne Details-Leiste
//   (links und rechts), in der Zeitbereichs- und der Stundenansicht: keine Fundstelle (Helfer zweiteZeile.ts).
// - Gegenprobe: dieselbe Seite mit eng gemachten Kasterln und Blöcken meldet Fundstellen – der Helfer sieht, was er sehen soll.
// - Eigene Szene (Donnerstag, 3. Dezember 2026): die feste Reihenfolge am Kasterl und am Block Wort für Wort.
// - Strich bei Erledigtem: er endet am letzten Buchstaben jeder Zeile, und kein Titel bricht dadurch anders um.
// - „~2 h“: schmales Leerzeichen in der Grundschrift.

import type { Locator, Page } from '@playwright/test';

import { kalenderModus } from './ansicht';
import { expect, fixClock, gotoReady, test } from './fixtures';
import { demoMarker, type Device, openRow, type StateRow, STATES, stepsFor } from './gestaltungZustaende';
import { expectLesbar } from './lesbarkeit';
import { lineReport, type LineReport } from './zweiteZeile';

const SCENE = '[data-tabscene="active"]';

/** A clean report that saw something; its lines go into the test's annotations. */
async function expectClean(page: Page, what: string, least: { texts: number; signs?: number }): Promise<LineReport> {
  let report: LineReport = { findings: [], elements: 0, texts: 0, signs: 0, lines: [], ranges: [] };
  // the columns and days glide to their widths (≈ 300 ms): the page is read once it stands
  await expect
    .poll(
      async () => {
        report = await lineReport(page, SCENE);
        return report.findings;
      },
      { message: what, timeout: 5_000 },
    )
    .toEqual([]);
  test.info().annotations.push({ type: what, description: JSON.stringify(report.lines) });
  expect(report.texts, `${what}: Tage und Uhrzeiten gesehen`).toBeGreaterThanOrEqual(least.texts);
  expect(report.signs, `${what}: Zeichen gesehen`).toBeGreaterThanOrEqual(least.signs ?? 1);
  return report;
}

const row = (view: StateRow['view'], state: string): StateRow => {
  const found = STATES.find((r) => r.view === view && r.state === state);
  if (!found) throw new Error(`Zustand ${view} ${state} fehlt`);
  return found;
};

/** Opens a row of the picture sheet's table with the demo data and runs its first step. */
async function open(page: Page, view: StateRow['view'], state: string, device: Device): Promise<void> {
  const r = row(view, state);
  if (r.panelSide) {
    await page.addInitScript((s) => {
      const g = globalThis as unknown as Record<string, unknown>;
      g.__APP_PANEL_SIDE__ = { ...((g.__APP_PANEL_SIDE__ ?? {}) as object), ...s };
    }, r.panelSide);
  }
  await openRow(page, r);
  const [step] = stepsFor(r, device);
  await step.run({ page, device });
}

/** The hour view of the calendar (the time ranges are the demo's own view). */
const hours = (page: Page) => kalenderModus(page, 'Stunden');

/** Narrows what is drawn by hand: the line no longer fits its box – the helper must see it. */
async function expectSeen(page: Page, selector: string, width: number, what: string): Promise<void> {
  const touched = await page.locator(`${SCENE} ${selector}`).evaluateAll((all, w) => {
    const on = all.filter((el) => el.getBoundingClientRect().width > 0) as HTMLElement[];
    for (const el of on) {
      el.style.setProperty('max-width', `${w}px`, 'important');
      el.style.setProperty('overflow', 'hidden', 'important');
    }
    return on.length;
  }, width);
  expect(touched, `${what}: Gegenprobe hat etwas verändert`).toBeGreaterThan(0);
  const seen = await lineReport(page, SCENE);
  expect(seen.findings.length, `${what}: die Gegenprobe ist rot`).toBeGreaterThan(0);
}

/**
 * r14-bf (Auftrag runde14-1.1-marke-1 Paket BF requirement 7, KE17, P69): a category's name with fewer than four of its letters is no
 * name („F…“) – its symbol stands alone then. Every shown name in `scope`: how many letters its box holds beside the „…“.
 */
async function shortNames(page: Page, scope: string): Promise<{ names: number; bare: number; short: string[] }> {
  return page.evaluate((sel) => {
    const out = { names: 0, bare: 0, short: [] as string[] };
    const canvas = document.createElement('canvas').getContext('2d')!;
    for (const tag of document.querySelectorAll<HTMLElement>(`${sel} [data-label]`)) {
      if (tag.getBoundingClientRect().width === 0 || !tag.checkVisibility()) continue;
      const text = tag.querySelector<HTMLElement>('[dir="auto"]');
      if (!text) {
        out.bare++;
        continue;
      }
      out.names++;
      const name = text.textContent ?? '';
      const cs = getComputedStyle(text);
      canvas.font = `${cs.fontSize} ${cs.fontFamily}`;
      const least = Math.min(canvas.measureText(name).width, canvas.measureText(`${[...name].slice(0, 4).join('')}…`).width);
      if (text.getBoundingClientRect().width < least - 1) out.short.push(`„${name}“ ${text.getBoundingClientRect().width.toFixed(1)} statt ${least.toFixed(1)} px`);
    }
    return out;
  }, scope);
}

for (const [label, tags, device] of [
  ['Maus 1440', ['@desktop'], 'maus'],
  ['iPad', ['@ipad'], 'touch'],
] as const) {
  test.describe(`Kategorie in der zweiten Zeile und in der Ablage (${label})`, { tag: [...tags, '@board', '@kalender'] }, () => {
    test('nie weniger als vier Buchstaben des Namens, sonst steht das Symbol allein', async ({ page }) => {
      // the iPad across: the tray stands beside the week there (upright it is a drawer)
      if (device === 'touch') await page.setViewportSize({ width: 1180, height: 820 });
      await demoMarker(page);
      let names = 0;
      let bare = 0;
      for (const [view, state] of [
        ['kalender', 'Z1'],
        ['wochenboard', 'Z1'],
        ['wochenboard', 'Z2'],
      ] as const) {
        await open(page, view, state, device);
        const seen = await shortNames(page, SCENE);
        expect(seen.short, `${view} ${state}`).toEqual([]);
        names += seen.names;
        bare += seen.bare;
      }
      expect(names, 'Namen gesehen').toBeGreaterThan(0);
      expect(bare, 'Symbole allein gesehen').toBeGreaterThan(0);
    });
  });
}

test.describe('zweite Zeile mit den Werbe-Daten (1440, Maus)', { tag: ['@desktop', '@board', '@kalender'] }, () => {
  test('Wochenboard ohne und mit Details links und rechts: kein „…“ in Tag oder Uhrzeit, kein Zeichen über dem Rand; Gegenprobe', async ({ page }) => {
    await demoMarker(page);
    await open(page, 'wochenboard', 'Z1', 'maus');
    await expectClean(page, 'Wochenboard 1440 ohne Leiste', { texts: 10, signs: 5 });
    await open(page, 'wochenboard', 'Z2', 'maus');
    await expectClean(page, 'Wochenboard 1440 Leiste links', { texts: 10, signs: 5 });
    await open(page, 'wochenboard', 'Z2b', 'maus');
    await expectClean(page, 'Wochenboard 1440 Leiste rechts', { texts: 10, signs: 5 });
    await expectSeen(page, '[data-metatime]', 60, 'Wochenboard');
  });

  test('Kalender (Zeitbereiche und Stunden) ohne und mit Details: kein „…“ in einer Uhrzeit, kein Zeichen über dem Rand; Gegenprobe', async ({ page }) => {
    await demoMarker(page);
    await open(page, 'kalender', 'Z1', 'maus');
    await expectClean(page, 'Kalender 1440 ohne Leiste', { texts: 5, signs: 3 });
    await open(page, 'kalender', 'Z2', 'maus');
    await expectClean(page, 'Kalender 1440 Leiste rechts', { texts: 5, signs: 3 });
    await expectSeen(page, '[data-blocktime]', 50, 'Kalender');
    await open(page, 'kalender', 'Z1', 'maus');
    await hours(page);
    await expectClean(page, 'Kalender 1440 Stunden', { texts: 1 });
  });

  test('Kalender bei 1024: „Laufen“ behält Herz und Notiz-Zeichen, mindestens 4 px vor dem Rand (R14-ZZ-G3)', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await demoMarker(page);
    await open(page, 'kalender', 'Z1', 'maus');
    const runs = page.locator(`${SCENE} [data-calpage="current"] [data-itemid][aria-label^="Laufen"]`).filter({ visible: true });
    await expect(runs).toHaveCount(3);
    for (let i = 0; i < 3; i++) {
      await expect(runs.nth(i).locator('[data-blocktime]')).toHaveText('18:30–19:15');
      expect(await signsOf(runs.nth(i)), `„Laufen“ ${i + 1}`).toBe('ln');
    }
    await expectClean(page, 'Kalender 1024', { texts: 5, signs: 6 });
  });
});

/** The times of the calendar's blocks in view, with the width of their blocks. */
const blockTimes = (page: Page): Promise<{ name: string; time: string }[]> =>
  page.locator(`${SCENE} [data-calpage="current"] [data-itemid]`).evaluateAll((all) =>
    all.flatMap((el) => {
      const time = el.querySelector('[data-blocktime]')?.textContent?.trim();
      return time && el.getBoundingClientRect().width > 0 ? [{ name: el.getAttribute('aria-label') ?? '', time }] : [];
    }),
  );

test.describe('zweite Zeile mit den Werbe-Daten (iPad, Finger)', { tag: ['@ipad', '@board', '@kalender'] }, () => {
  for (const size of [
    { key: '820t', width: 820, height: 1180 },
    { key: '1180t', width: 1180, height: 820 },
  ]) {
    test(`${size.key}: Wochenboard ohne und mit Leiste, Kalender ohne und mit Leiste und in Stunden; Gegenprobe`, async ({ page }) => {
      await page.setViewportSize({ width: size.width, height: size.height });
      await demoMarker(page);
      await open(page, 'wochenboard', 'Z1', 'touch');
      await expectClean(page, `Wochenboard ${size.key} ohne Leiste`, { texts: 5 });
      await open(page, 'wochenboard', 'Z2', 'touch');
      await expectClean(page, `Wochenboard ${size.key} mit Leiste`, { texts: 3 });
      await open(page, 'kalender', 'Z1', 'touch');
      await expectClean(page, `Kalender ${size.key} ohne Leiste`, { texts: 5 });
      // R14-ZZ-B2, R14-ZZ-G1: every block of the week shows its whole time – `Repeat` gives way before the end („10:00 ↻“)
      const times = await blockTimes(page);
      expect(times.length).toBeGreaterThan(5);
      expect(times.filter((t) => !/^\d{2}:\d{2}–\d{2}:\d{2}$/.test(t.time)), `Kalender ${size.key}: überall die ganze Uhrzeit`).toEqual([]);
      expect(times.some((t) => t.name.startsWith('Wocheneinkauf') && t.time === '10:00–11:00')).toBe(true);
      await open(page, 'kalender', 'Z2', 'touch');
      await expectClean(page, `Kalender ${size.key} mit Leiste`, { texts: 1 });
      await open(page, 'kalender', 'Z1', 'touch');
      await expectSeen(page, '[data-blocktime]', 30, `Kalender ${size.key}`);
      await open(page, 'kalender', 'Z1', 'touch');
      await hours(page);
      // R14-ZZ-G2: the range's name below the title in the row „TAG“ takes the circle's column and stands whole
      await expect.poll(async () => (await lineReport(page, SCENE)).ranges, `Kalender ${size.key}: Zeitbereiche in der Zeile TAG`).toContain('Nachmittag');
      await expectClean(page, `Kalender ${size.key} Stunden`, { texts: 1 });
      await expectSeen(page, '[data-blockmeta]', 30, `Zeile TAG ${size.key}`);
    });
  }
});

test.describe('zweite Zeile mit den Werbe-Daten (Handy, Finger)', { tag: ['@mobile', '@handy', '@kalender'] }, () => {
  for (const width of [390, 360]) {
    test(`${width}: Wochenboard, Kalender in drei Tagen und in der Woche; Gegenprobe`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await demoMarker(page);
      await open(page, 'wochenboard', 'Z1', 'handy');
      await expectClean(page, `Wochenboard ${width}`, { texts: 3 });
      await open(page, 'kalender', 'Z1', 'handy');
      await expectClean(page, `Kalender ${width} drei Tage`, { texts: 2 });
      await open(page, 'kalender', 'Z1w', 'handy');
      // a day of the week on the phone shows no time and no signs (r14-ka1) – nothing half either
      const week = await lineReport(page, SCENE);
      expect(week.findings, `Kalender ${width} Woche`).toEqual([]);
      await open(page, 'kalender', 'Z1', 'handy');
      await expectSeen(page, '[data-blocktime]', 24, `Kalender ${width}`);
      await open(page, 'kalender', 'Z1', 'handy');
      await hours(page);
      const inHours = await lineReport(page, SCENE);
      expect(inHours.findings, `Kalender ${width} Stunden`).toEqual([]);
    });
  }
});

// -------------------------------------------------------------------------------------------------------------- own scene

const T = new Date('2026-10-01T10:00:00+02:00').getTime();
const THURSDAY = new Date('2026-12-03T10:00:00+01:00').getTime();
const W49 = '2026-W49';
const COL = 'col-alltag';
const LABEL = 'lab-kunde';

const column = (id: string, name: string, order: number, colorKey: string) => ({ id, name, colorKey, order, createdAt: T, updatedAt: T });
let seq = 0;
const item = (id: string, title: string, extra: Record<string, unknown> = {}) => {
  seq++;
  return { id, title, columnId: COL, week: W49, sortKey: `a0${seq.toString(36).padStart(3, '0')}1`, createdAt: T, updatedAt: T, ...extra };
};
const RANGES = [
  { id: 'r-vm', name: 'Vormittag', from: '08:00', to: '12:00', order: 0 },
  { id: 'r-nm', name: 'Nachmittag', from: '12:00', to: '18:00', order: 1 },
  { id: 'r-ab', name: 'Abend', from: '18:00', to: '22:00', order: 2 },
];
const ITEMS = [
  item('z-bereich', 'Rechnung zahlen', { date: '2026-11-30', timeRangeId: 'r-ab', durationMin: 15 }),
  item('z-morgen', 'Wohnung putzen', { date: '2026-12-04', durationMin: 90 }),
  item('z-heute', 'Reisekosten', { date: '2026-12-03', timeRangeId: 'r-nm', durationMin: 120 }),
  item('z-zeit', 'Konzert', { date: '2026-12-04', start: '12:30', end: '13:00', labelId: LABEL, note: 'Karten am Eingang' }),
  item('z-mi', 'Zahnarzt', { date: '2026-12-02', start: '09:30', end: '10:15' }),
  item('z-laufen', 'Laufen', { date: '2026-12-01', start: '18:30', end: '19:30', labelId: LABEL, note: 'Runde im Park' }),
  item('z-fertig', 'Konzept schreiben und an alle im Team verschicken', { date: '2026-12-02', timeRangeId: 'r-vm', doneAt: T, durationMin: 120 }),
  item('z-doppelt', 'Konzept  schreiben und an  alle im Team verschicken', { date: '2026-12-01', timeRangeId: 'r-nm', doneAt: T }),
  item('z-dauer', 'Korrektur lesen', { durationMin: 120 }),
];

async function scene(page: Page, columns: number, path: string): Promise<void> {
  await fixClock(page, THURSDAY);
  await gotoReady(page, '/');
  const more = [...Array(columns - 1).keys()].map((i) => column(`col-${i}`, `Spalte ${i + 2}`, i + 1, ['blue', 'green', 'petrol', 'pink', 'olive', 'violet', 'blue'][i]));
  await page.evaluate(
    (a) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const stores = ['columns', 'items', 'labels', 'time_ranges', 'recurrences', 'recurrence_days'];
          const tx = db.transaction(stores, 'readwrite');
          for (const s of stores) tx.objectStore(s).clear();
          for (const r of a.items) tx.objectStore('items').put(r);
          for (const c of a.columns) tx.objectStore('columns').put(c);
          for (const r of a.ranges) tx.objectStore('time_ranges').put(r);
          tx.objectStore('labels').put(a.label);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    { items: ITEMS, columns: [column(COL, 'Alltag', 0, 'violet'), ...more], ranges: RANGES, label: { id: LABEL, name: 'Kunde', icon: 'briefcase', columnId: COL, order: 0, createdAt: T, updatedAt: T } },
  );
  await gotoReady(page, path);
}

const card = (page: Page, id: string) => page.locator(`${SCENE} [data-itemid="${id}"]`).filter({ visible: true }).first();
/** The second line of a card as it reads: its texts below the title without the category's name. */
const lineOf = (target: Locator): Promise<string> =>
  target.evaluate((el) => {
    const title = el.querySelector('[data-cardtitle]');
    const out: string[] = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const host = n.parentElement;
      if (!host || title?.contains(host) || host.closest('[data-label]')) continue;
      out.push(n.textContent ?? '');
    }
    return out.join('').replace(/\s+/g, ' ').trim();
  });
/** The signs of a card's line: l (category), n (note). */
const signsOf = (target: Locator): Promise<string> => target.evaluate((el) => `${el.querySelector('[data-label]') ? 'l' : ''}${el.querySelector('[data-notesign]') ? 'n' : ''}`);
const reads = async (target: Locator): Promise<string> => `${await lineOf(target)} [${await signsOf(target)}]`;

test.describe('zweite Zeile am Kasterl: die feste Reihenfolge (1440)', { tag: ['@desktop', '@board'] }, () => {
  test('vier Spalten: alles steht; acht Spalten: erst die Dauer, dann der Zeitbereich; „morgen“ wird „Fr“; Tag und Uhrzeit ganz', async ({ page }) => {
    await scene(page, 4, '/');
    await expect.poll(() => reads(card(page, 'z-bereich'))).toBe('Mo · Abend · ~15 min []');
    await expect.poll(() => reads(card(page, 'z-morgen'))).toBe('morgen · ~1 h 30 []');
    await expect.poll(() => reads(card(page, 'z-heute'))).toBe('heute · Nachmittag · ~2 h []');
    await expect.poll(() => reads(card(page, 'z-zeit'))).toBe('morgen · 12:30–13:00 [ln]');
    await expect.poll(() => reads(card(page, 'z-mi'))).toBe('Mi 09:30–10:15 []');
    await expectClean(page, 'vier Spalten', { texts: 5 });
    // eight columns in a narrower window: every column at its least width, the text area of a card about 93 px
    await page.setViewportSize({ width: 1200, height: 900 });
    await scene(page, 8, '/');
    await expect.poll(() => reads(card(page, 'z-bereich'))).toBe('Mo · Abend []');
    await expect.poll(() => reads(card(page, 'z-morgen'))).toBe('morgen []');
    await expect.poll(() => reads(card(page, 'z-heute'))).toBe('heute []');
    await expect.poll(() => reads(card(page, 'z-zeit'))).toBe('Fr 12:30 [ln]');
    await expect.poll(() => reads(card(page, 'z-mi'))).toMatch(/^Mi 09:30(–10:15)? \[\]$/);
    await expectClean(page, 'acht Spalten', { texts: 5 });
    // the spoken name keeps everything
    await expect(card(page, 'z-heute')).toHaveAttribute('aria-label', /heute · Nachmittag, Dauer etwa 2 h/);
  });

  test('die Details-Leiste auf und zu: die Zeile wird kürzer und danach wieder ganz', async ({ page }) => {
    await scene(page, 5, '/');
    await expect.poll(() => reads(card(page, 'z-heute'))).toBe('heute · Nachmittag · ~2 h []');
    await card(page, 'z-dauer').click();
    await expect(page.locator(`${SCENE} [data-panel="details"]`)).toBeVisible();
    await expect.poll(() => reads(card(page, 'z-heute'))).not.toContain('~2 h');
    await expectClean(page, 'Leiste offen', { texts: 5 });
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(page.locator(`${SCENE} [data-panel="details"]`)).toHaveCount(0);
    await expect.poll(() => reads(card(page, 'z-heute'))).toBe('heute · Nachmittag · ~2 h []');
  });
});

interface StruckTitle {
  starts: number[];
  overrun: number;
  struck: boolean;
  /** Per line where its first letter stands and its last letter ends – so far reaches the strike. */
  lines: { left: number; right: number; top: number }[];
}

/** The lines of a title: the character each line starts with, and how far the space at each line's end reaches (the strike's overrun). */
const titleLines = (target: Locator, style?: string): Promise<StruckTitle> =>
  target.evaluate((el: Element, css) => {
    const t = el as HTMLElement;
    const before = t.style.whiteSpace;
    if (css) t.style.setProperty('white-space', css, 'important');
    const nodes: Text[] = [];
    const walker = document.createTreeWalker(t, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n as Text);
    const starts: number[] = [];
    const lines: { left: number; right: number; top: number }[] = [];
    let overrun = 0;
    let at = 0;
    let top = Number.NEGATIVE_INFINITY;
    let space: DOMRect | null = null;
    for (const n of nodes)
      for (let i = 0; i < n.data.length; i++, at++) {
        const r = document.createRange();
        r.setStart(n, i);
        r.setEnd(n, i + 1);
        const box = r.getBoundingClientRect();
        if (/\s/.test(n.data[i])) {
          space = box;
          continue;
        }
        if (n.data[i] === '­') continue;
        if (box.top > top + 4) {
          starts.push(at);
          // the space before the first letter of a new line hangs at the end of the line before
          if (space && starts.length > 1) overrun = Math.max(overrun, space.width);
          top = box.top;
          lines.push({ left: box.left, right: box.right, top: box.top });
        }
        lines[lines.length - 1].right = box.right;
        space = null;
      }
    const struck = getComputedStyle(t).textDecorationLine.includes('line-through');
    if (css) t.style.whiteSpace = before;
    return { starts, overrun, struck, lines };
  }, style);

/** A struck title of several lines once it stands: no space under the strike; the same lines as without the rule, which hangs over (counter-case). */
async function expectStruck(target: Locator, what: string): Promise<StruckTitle> {
  await expect(target, what).toBeVisible();
  let last = '';
  await expect
    .poll(
      async () => {
        const was = last;
        last = JSON.stringify((await titleLines(target)).lines);
        return last === was;
      },
      { message: `${what}: steht still`, intervals: [120] },
    )
    .toBe(true);
  const now = await titleLines(target);
  const preWrap = await titleLines(target, 'pre-wrap');
  expect(now.struck, what).toBe(true);
  expect(now.starts.length, `${what}: mehrere Zeilen`).toBeGreaterThan(1);
  expect(now.overrun, `${what}: kein Leerzeichen am Zeilenende unter dem Strich`).toBe(0);
  expect(preWrap.overrun, `${what}: Gegenprobe, sonst hinge es darunter`).toBeGreaterThan(2);
  expect(now.starts, `${what}: dieselben Zeilen`).toEqual(preWrap.starts);
  return now;
}

/** The same lines at the same place (± 0,5 px). */
function expectSamePlace(a: StruckTitle, b: StruckTitle, what: string): void {
  expect(a.starts, `${what}: dieselben Zeilen`).toEqual(b.starts);
  a.lines.forEach((l, i) => {
    expect(Math.abs(l.left - b.lines[i].left), `${what}: Zeile ${i + 1} beginnt an derselben Stelle`).toBeLessThanOrEqual(0.5);
    expect(Math.abs(l.right - b.lines[i].right), `${what}: Zeile ${i + 1} endet an derselben Stelle`).toBeLessThanOrEqual(0.5);
    expect(Math.abs(l.top - b.lines[i].top), `${what}: Zeile ${i + 1} auf derselben Höhe`).toBeLessThanOrEqual(0.5);
  });
}

/** The drawn title over an open field (the second child: the marking, the title, the caret). */
const layerText = (page: Page): Locator => page.locator('[data-titlelayer] > :nth-child(2)').filter({ visible: true });
const openField = (page: Page): Locator => page.getByRole('textbox', { name: 'Titel bearbeiten' });
const struckBlock = (page: Page): Locator => page.locator(`${SCENE} [data-calpage="current"] [data-itemid="z-fertig"]`).filter({ visible: true }).first();
/** The deepest text that holds the whole title. */
const titleIn = (host: Locator): Locator => host.locator('div, span').filter({ hasText: /^Konzept/ }).last();

test.describe('Strich bei Erledigtem: in Ruhe, gewählt und in den Details an derselben Stelle (R14-ZZ-B1, Maus)', { tag: ['@desktop', '@board', '@kalender', '@details', '@pinnwand'] }, () => {
  test('Wochenboard und Details: der Strich springt beim Anklicken nicht; Tippen zeigt das Feld; der Cursor steht am Zeilenende', async ({ page }) => {
    await scene(page, 8, '/');
    // the details are open already: the columns keep their width
    await card(page, 'z-dauer').click();
    const side = page.locator(`${SCENE} [data-side="details"]`);
    await expect(side).toHaveAttribute('data-sidestate', 'open');
    const rest = await expectStruck(card(page, 'z-fertig').locator('[data-cardtitle]').first(), 'Kasterl in Ruhe');
    await card(page, 'z-fertig').click({ position: { x: 24, y: 12 } });
    await expect(openField(page)).toBeFocused();
    const chosen = await expectStruck(layerText(page), 'Kasterl gewählt');
    expectSamePlace(chosen, rest, 'Kasterl gewählt gegen in Ruhe');
    // the details' title, at rest and open
    const titleButton = side.getByRole('button', { name: /^Titel ändern/ });
    const inDetails = await expectStruck(titleButton.locator('div[dir]').first(), 'Details in Ruhe');
    // the keys follow the drawn lines: Pos1 of the second line stands after the space its break hides, Ende of the first before it –
    // a typed character lands there, in the plain field
    const at = () => openField(page).evaluate((el) => [(el as HTMLTextAreaElement).selectionStart, (el as HTMLTextAreaElement).selectionEnd]);
    await page.keyboard.press('Control+Home');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Home');
    await expect.poll(at, 'Pos1 der zweiten Zeile').toEqual([8, 8]);
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('End');
    await expect.poll(at, 'Ende der ersten Zeile').toEqual([7, 7]);
    await page.keyboard.type('!');
    await expect(page.locator('[data-titlelayer]').filter({ visible: true })).toHaveCount(0);
    await expect(openField(page)).toHaveValue(/^Konzept! schreiben und an alle im Team verschicken$/);
    // R14-ZZ-B3: typed, the field shows itself – it has no strike until saved (it would run on over the space of each break), the
    // muted ink of a done title stays
    const typed = await openField(page).evaluate((el) => getComputedStyle(el).textDecorationLine);
    expect(typed, 'getippt: kein Strich bis zum Speichern').toBe('none');
    await page.keyboard.press('Escape');
    await expect(openField(page)).toHaveCount(0);
    expectSamePlace(await expectStruck(card(page, 'z-fertig').locator('[data-cardtitle]').first(), 'Kasterl danach'), rest, 'Kasterl danach');
    await titleButton.locator('div[dir]').first().click({ position: { x: 10, y: 8 } });
    await expect(side.getByRole('textbox', { name: 'Titel', exact: true })).toBeFocused();
    expectSamePlace(await expectStruck(layerText(page), 'Details offen'), inDetails, 'Details offen gegen in Ruhe');
  });

  test('ein Titel mit doppelten Leerzeichen behält sein Feld', async ({ page }) => {
    await scene(page, 8, '/');
    await card(page, 'z-doppelt').click({ position: { x: 24, y: 12 } });
    await expect(openField(page)).toBeFocused();
    await expect(page.locator('[data-titlelayer]').filter({ visible: true })).toHaveCount(0);
  });

  test('Kalender: am gewählten Block und in seiner Karte wie in Ruhe', async ({ page }) => {
    await scene(page, 8, '/calendar');
    const rest = await expectStruck(titleIn(struckBlock(page)), 'Block in Ruhe');
    await struckBlock(page).click({ position: { x: 30, y: 12 } });
    await expect(openField(page)).toBeFocused();
    expectSamePlace(await expectStruck(layerText(page), 'Block gewählt'), rest, 'Block gewählt gegen in Ruhe');
    // Esc: the writing ends, the card at the block shows its whole title
    await page.keyboard.press('Escape');
    await expect(openField(page)).toHaveCount(0);
    await expectStruck(page.locator('[data-cardtitle="full"]').filter({ visible: true }), 'Karte am Block');
    expectSamePlace(await expectStruck(titleIn(struckBlock(page)), 'Block danach'), rest, 'Block danach');
  });

  test('Pinnwand: am gewählten Element wie in Ruhe', async ({ page }) => {
    await scene(page, 4, '/');
    await card(page, 'z-fertig').click({ position: { x: 24, y: 12 } });
    await page.keyboard.press('Escape');
    await page.locator('[data-actionlist]').getByRole('button', { name: 'Auf Pinnwand legen …', exact: true }).click();
    await expect(page.getByRole('alert').getByRole('button', { name: 'Rückgängig' })).toBeVisible();
    await page.goto('/pinnwand');
    const onBoard = page.locator(`${SCENE} [data-canvascard]`).filter({ has: page.locator('[data-cardtitle]') }).filter({ hasText: 'Konzept schreiben' }).first();
    const text = onBoard.locator('[data-cardtitle]').first();
    const rest = await expectStruck(text, 'Pinnwand in Ruhe');
    const id = await onBoard.getAttribute('data-canvascard');
    await text.click({ position: { x: 10, y: 8 } });
    await expect(page.locator(`${SCENE} [data-canvascard="${id}"] textarea`).first()).toBeFocused();
    const chosen = await expectStruck(layerText(page), 'Pinnwand gewählt');
    expect(chosen.starts).toEqual(rest.starts);
  });
});

test.describe('Strich bei Erledigtem: gewählt wie in Ruhe (R14-ZZ-B1, Finger)', { tag: ['@ipad', '@board', '@kalender'] }, () => {
  test('1180t: Wochenboard und Kalender; ganz lesbar', async ({ page }) => {
    await page.setViewportSize({ width: 1180, height: 820 });
    await scene(page, 8, '/');
    // the details are open already: the columns keep their width
    await card(page, 'z-dauer').tap();
    await expect(openField(page)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(openField(page)).toHaveCount(0);
    const cardTitle = card(page, 'z-fertig').locator('[data-cardtitle]').first();
    await cardTitle.scrollIntoViewIfNeeded();
    const rest = await expectStruck(cardTitle, 'Kasterl in Ruhe');
    const box = (await cardTitle.boundingBox())!;
    await page.touchscreen.tap(box.x + 8, box.y + 6);
    await expect(openField(page)).toBeFocused();
    expectSamePlace(await expectStruck(layerText(page), 'Kasterl gewählt'), rest, 'Kasterl gewählt gegen in Ruhe');
    await page.keyboard.press('Escape');
    await expect(openField(page)).toHaveCount(0);
    await gotoReady(page, '/calendar');
    const blockRest = await expectStruck(titleIn(struckBlock(page)), 'Block in Ruhe');
    const b = (await struckBlock(page).boundingBox())!;
    await page.touchscreen.tap(b.x + 24, b.y + 14);
    await expect(page.getByRole('textbox', { name: /^Titel bearbeiten$/ })).toBeFocused();
    // the open title writes in the block, its card or the details, as its day leaves room (r14-gf6): the strike is the same everywhere
    const blockChosen = await expectStruck(layerText(page), 'Block gewählt');
    test.info().annotations.push({ type: 'Block', description: JSON.stringify({ rest: blockRest.starts, gewaehlt: blockChosen.starts }) });
  });
});

test.describe('Strich bei Erledigtem', { tag: ['@desktop', '@board', '@kalender'] }, () => {
  test('am Kasterl und am Block endet er am letzten Buchstaben jeder Zeile; kein Titel bricht anders um; Gegenprobe', async ({ page }) => {
    await scene(page, 8, '/');
    for (const [id, what] of [['z-fertig', 'ein Titel mit einfachen Leerzeichen'], ['z-doppelt', 'ein Titel mit doppelten Leerzeichen']] as const) {
      const title = card(page, id).locator('[data-cardtitle]').first();
      const now = await titleLines(title);
      const preWrap = await titleLines(title, 'pre-wrap');
      expect(now.struck, what).toBe(true);
      expect(now.starts.length, `${what}: mehrere Zeilen`).toBeGreaterThan(1);
      expect(now.starts, `${what}: dieselben Zeilen wie ohne die Regel`).toEqual(preWrap.starts);
      if (id === 'z-fertig') {
        expect(now.overrun, 'kein Leerzeichen am Zeilenende unter dem Strich').toBe(0);
        // counter-case: as it was, the space hangs over the line's end and carries the strike
        expect(preWrap.overrun, 'Gegenprobe: vorher hing es darunter').toBeGreaterThan(2);
      }
    }
    await gotoReady(page, '/calendar');
    const block = card(page, 'z-fertig');
    await expect(block).toBeVisible();
    const title = block.locator('div, span').filter({ hasText: /^Konzept/ }).last();
    const now = await titleLines(title);
    expect(now.struck).toBe(true);
    expect(now.overrun, 'am Block ebenso').toBe(0);
    expect(now.starts).toEqual((await titleLines(title, 'pre-wrap')).starts);
  });
});

test.describe('„~2 h“', { tag: ['@desktop', '@board'] }, () => {
  test('zwischen Zahl und Einheit steht ein schmales Leerzeichen der Grundschrift; die Zeile ist so hoch wie zuvor', async ({ page }) => {
    await scene(page, 2, '/');
    const sign = card(page, 'z-dauer').locator('[data-duration]');
    await expect(sign).toHaveText('~2 h');
    const m = await sign.evaluate((el) => {
      const texts: Text[] = [];
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) texts.push(n as Text);
      const box = (n: Text, i: number) => {
        const r = document.createRange();
        r.setStart(n, i);
        r.setEnd(n, i + 1);
        return r.getBoundingClientRect();
      };
      const digit = box(texts[0], texts[0].data.length - 1);
      const unit = box(texts[2], 0);
      return { gap: unit.left - digit.right, width: el.getBoundingClientRect().width, height: el.getBoundingClientRect().height, font: getComputedStyle(texts[1].parentElement!).fontFamily, level: Math.abs(unit.top - digit.top) };
    });
    // Inter's narrow no-break space: 0.1816 em of 12 px; in mono every space was 7.2 px wide
    expect(m.gap).toBeGreaterThan(1.5);
    expect(m.gap).toBeLessThan(3);
    expect(m.font).toMatch(/Inter/);
    expect(m.width).toBeCloseTo(3 * 7.2 + 2.18, 0);
    expect(m.height).toBe(16);
    expect(m.level, 'auf einer Linie').toBeLessThan(0.5);
  });
});

test.describe('zweite Zeile am Block: die feste Reihenfolge (iPad)', { tag: ['@ipad', '@kalender'] }, () => {
  test('1180t und 820t: „18:30–19:30“ ganz oder „18:30“; erst das Notiz-Zeichen weg, dann die Kategorie; lesbar', async ({ page }) => {
    await page.setViewportSize({ width: 1180, height: 820 });
    await scene(page, 2, '/calendar');
    const facts = async () => {
      const b = card(page, 'z-laufen');
      await expect(b).toBeVisible();
      const time = b.locator('[data-blocktime]');
      return { time: (await time.textContent())?.trim(), signs: await signsOf(b), width: (await b.boundingBox())!.width };
    };
    const wide = await facts();
    test.info().annotations.push({ type: '1180t', description: JSON.stringify(wide) });
    // inside 1180t's day the whole time and one sign fit: the note's sign is gone, the category stands whole
    expect(wide.time).toBe('18:30–19:30');
    expect(wide.signs).toBe('l');
    await expectLesbar(card(page, 'z-laufen').locator('[data-blocktime]'));
    await expectClean(page, 'Szene 1180t', { texts: 3 });
    await page.setViewportSize({ width: 820, height: 1180 });
    await scene(page, 2, '/calendar');
    const upright = await facts();
    test.info().annotations.push({ type: '820t', description: JSON.stringify(upright) });
    expect(['18:30–19:30', '18:30']).toContain(upright.time);
    // the order: without the whole time no category and no note either
    if (upright.time === '18:30') expect(upright.signs).toBe('');
    // (upright no sign has room beside a whole time)
    await expectClean(page, 'Szene 820t', { texts: 3, signs: 0 });
  });
});

test.describe('zweite Zeile am Handy: Wort, Tag und Uhrzeit lesbar', { tag: ['@mobile', '@handy'] }, () => {
  test('390: am Kasterl steht alles; der Tag und die Uhrzeit sind lesbar', async ({ page }) => {
    await scene(page, 2, '/');
    const phone = (title: string) => page.locator(`${SCENE} [data-mpage="${W49}"] [role="button"][aria-label^="${title}"]`).first();
    await expect.poll(() => reads(phone('Konzert'))).toBe('morgen · 12:30–13:00 [ln]');
    await expect.poll(() => reads(phone('Reisekosten'))).toBe('heute · Nachmittag · ~2 h []');
    await expectLesbar(phone('Konzert').locator('[data-metapart="day"]'));
    await expectLesbar(phone('Konzert').locator('[data-metapart="start"]'));
    await expectClean(page, 'Szene 390', { texts: 4 });
  });
});
