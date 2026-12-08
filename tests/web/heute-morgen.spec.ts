// „heute“ und „morgen“ im Wochenboard (Paket r14-gf9; Auftrag runde14-1.0.1 Paket GF9; Robin N220: „in so einer Ansicht wie
// Wochenboard will ich nicht Montag, sondern heute, wenn das heute ist“). Feste Uhren nach M7 (drei Anker): Montag 2. November 2026
// 10:00 (KW 45), Sonntag 8. November 2026 23:59:30 (die Tagesuhr dreht zur nächsten vollen Minute) und Montag 28. Dezember 2026
// 10:00 (KW 53, über den Jahreswechsel).
// - Board (Maus 1440): das Kasterl von heute zeigt „heute · 09:00–10:00“, das von morgen „morgen“, gestern und übermorgen ihren
//   Wochentag; der Name für Bedienhilfen sagt dasselbe; die Details behalten den Wochentag mit Datum, der Kalender seine Uhrzeit.
// - Mitternacht ohne Neuladen: „heute“ wird „So“, „morgen“ wird „heute“, der Dienstag wird „morgen“ (dieselbe Tagesuhr wie das
//   Fach „Heute“, H-88).
// - Überlauf (Anforderung 5): mit langem Kategorienamen, Uhrzeit und Notiz gibt erst der Name nach, dann die Endzeit, dann der Tag;
//   die Uhrzeit selbst steht immer ganz (nie „12:1…“). Am Handy (390) und am iPad (820, Finger) mit Lesbarkeit und Bildern.
//   Nachbesserung R14-GF9-B1: passt das Wort nicht mehr neben die Uhrzeit, steht der Wochentag an seiner Stelle („Mo 09:00“ statt
//   „09:00“) – 1440 ab acht Spalten; am Touch seit r14-ks (Mindestbreite 208) an der Mindestbreite mit Kategorie und Notiz. Der Wochentag steht dafür verborgen im Baum: Specs lesen die sichtbaren
//   Teile (`shownMeta`), nicht den ganzen Text des Kasterls.
// - Nachbesserung R14-GF9-B2 (Anforderung 7): Kalender (Detailkarte zu, KW 46) und Bibliothek („vor 1 h“ → „gestern“) über
//   Mitternacht ohne Neuladen.

import type { Locator, Page } from '@playwright/test';

import { boxOf, expect, fixClock, gotoReady, test } from './fixtures';
import { expectLesbar } from './lesbarkeit';

const SCENE = '[data-tabscene="active"]';
const PAGE = (week: string) => `${SCENE} [data-mpage="${week}"]`;
const card = (id: string) => `${SCENE} [data-itemid="${id}"][data-inline="1"]`;

const T = new Date('2026-10-01T10:00:00+02:00').getTime();
const MONDAY = new Date('2026-11-02T10:00:00+01:00').getTime();
const SUNDAY_LATE = new Date('2026-11-08T23:59:30+01:00').getTime();
const DEC_28 = new Date('2026-12-28T10:00:00+01:00').getTime();

const ALLTAG = 'col-alltag';
const UNI = 'col-uni';
const LABEL = 'lab-lang';
const LONG_LABEL = 'Wochenendvorbereitung';

const column = (id: string, name: string, order: number, colorKey: string) => ({ id, name, colorKey, order, createdAt: T, updatedAt: T });
let seq = 0;
const item = (id: string, columnId: string, week: string, title: string, extra: Record<string, unknown> = {}) => {
  seq++;
  return { id, title, columnId, week, sortKey: `a0${seq.toString(36).padStart(3, '0')}1`, createdAt: T, updatedAt: T, ...extra };
};

interface Scene {
  columns: Record<string, unknown>[];
  items: Record<string, unknown>[];
  labels?: Record<string, unknown>[];
}

/** Columns, items and labels replaced in the database on the clock `now`, then the board loads again (as tests/web/heute.ts). */
async function scene(page: Page, now: number, data: Scene, week: string, firstTitle: string): Promise<void> {
  await fixClock(page, now);
  await gotoReady(page, '/');
  await page.evaluate(
    (a) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['columns', 'items', 'labels'], 'readwrite');
          tx.objectStore('items').clear();
          for (const r of a.items) tx.objectStore('items').put(r);
          tx.objectStore('columns').clear();
          for (const c of a.columns) tx.objectStore('columns').put(c);
          tx.objectStore('labels').clear();
          for (const l of a.labels ?? []) tx.objectStore('labels').put(l);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    data,
  );
  await gotoReady(page, '/');
  if ((page.viewportSize()?.width ?? 1440) < 768) await expect(page.locator(PAGE(week)).getByRole('button', { name: new RegExp(`^${firstTitle}, `) }).first()).toBeVisible();
  else await expect(page.locator(`${SCENE} [data-colhead="${ALLTAG}"]`)).toBeVisible();
}

/** Monday 2 Nov (KW 45): today with a time, tomorrow, Wednesday with a time, Sunday before (KW 44), one without a date. */
function mondayScene(): Scene {
  return {
    columns: [column(ALLTAG, 'Alltag', 0, 'violet'), column(UNI, 'Uni', 1, 'blue')],
    items: [
      item('m-heute', ALLTAG, '2026-W45', 'Steuer abgeben', { date: '2026-11-02', start: '09:00', end: '10:00' }),
      item('m-morgen', ALLTAG, '2026-W45', 'Wäsche waschen', { date: '2026-11-03' }),
      item('m-mi', ALLTAG, '2026-W45', 'Zahnarzt', { date: '2026-11-04', start: '14:00', end: '15:00' }),
      item('m-frei', ALLTAG, '2026-W45', 'Bücher zurück'),
      item('m-gestern', ALLTAG, '2026-W44', 'Rad putzen', { date: '2026-11-01' }),
      item('u-heute', UNI, '2026-W45', 'Skript lesen', { date: '2026-11-02', kind: 'event', start: '12:15', end: '13:45' }),
    ],
  };
}

/** The meta line of a card as drawn: which of its parts stand in the line (MetaLineText) – „ganz“, „weg“ or „angeschnitten“. */
interface MetaState {
  /** The box's whole text. */
  text: string;
  /** The text of the parts that stand whole in the visible line – what the card shows („heute · 09:00“, „Mo 09:00“). */
  shown: string;
  parts: Record<string, 'ganz' | 'weg' | 'angeschnitten'>;
  /** A part in the visible line whose own text ends in „…“ (scrollWidth over its box). */
  cutInside: string[];
  /** Width of the shown category's name beside it (null: no category in the line). */
  labelName: number | null;
  /** Width of the time's box (MetaTime), px. */
  width: number;
}

async function metaState(target: Locator): Promise<MetaState> {
  return target.locator('[data-metatime]').first().evaluate((box: Element) => {
    const b = box.getBoundingClientRect();
    // r14-zz (KE15, L-78): a part that has no room is not drawn any more (before, a wrapping box hid it)
    const parts: MetaState['parts'] = { day: 'weg', weekday: 'weg', start: 'weg', end: 'weg' };
    const cutInside: string[] = [];
    const shown: string[] = [];
    for (const p of box.querySelectorAll<HTMLElement>('[data-metapart]')) {
      const r = p.getBoundingClientRect();
      const inside = r.left >= b.left - 0.5 && r.right <= b.right + 0.5 && r.top >= b.top - 0.5 && r.bottom <= b.bottom + 0.5;
      const outside = r.bottom <= b.top + 0.5 || r.top >= b.bottom - 0.5 || r.left >= b.right - 0.5;
      const part = p.dataset.metapart ?? '?';
      parts[part] = inside ? 'ganz' : outside ? 'weg' : 'angeschnitten';
      if (inside) shown.push(p.textContent ?? '');
      if (inside && p.scrollWidth > p.clientWidth + 0.5) cutInside.push(part);
    }
    const label = box.parentElement?.querySelector('[data-label]');
    const name = label ? [...label.children].find((c) => (c.textContent ?? '').trim().length > 0) : undefined;
    const plain = (s: string) => s.replace(/\s+/g, ' ').trim();
    return { text: plain(box.textContent ?? ''), shown: plain(shown.join('')), parts, cutInside, labelName: name ? name.getBoundingClientRect().width : label ? 0 : null, width: Math.round(b.width * 10) / 10 };
  });
}

/** What the meta line of a card shows (the parts in its visible line), for expect.poll. */
const shownMeta = async (target: Locator): Promise<string> => (await metaState(target)).shown;

/**
 * Requirement 5: the time is never cut, no part half shown; the end goes before the day; both only after the category's name.
 * R14-GF9-B1: a word's weekday shows only where the word does not.
 */
function expectMetaOrder(s: MetaState, what: string): void {
  expect(s.parts.start, `${what}: the start time stands whole (${s.text})`).toBe('ganz');
  expect(Object.values(s.parts), `${what}: no part half shown`).not.toContain('angeschnitten');
  expect(s.cutInside, `${what}: no shown part ends in „…“`).toEqual([]);
  if (s.parts.end === 'ganz') expect(s.parts.day, `${what}: the end only with the day`).toBe('ganz');
  if (s.parts.weekday === 'ganz') expect(s.parts.day, `${what}: the weekday only in place of the word`).toBe('weg');
  if (s.labelName !== null && (s.parts.end === 'weg' || s.parts.day === 'weg')) expect(s.labelName, `${what}: the category's name gave way first`).toBeLessThanOrEqual(1);
}

test.describe('„heute“ und „morgen“ im Wochenboard (Maus 1440)', { tag: ['@desktop', '@board'] }, () => {
  test('Montag: „heute · 09:00–10:00“, „morgen“, gestern und übermorgen mit Wochentag; Name für Bedienhilfen; Details und Kalender mit Wochentag', async ({ page }) => {
    await scene(page, MONDAY, mondayScene(), '2026-W45', 'Steuer abgeben');
    // the shown parts of the line (the weekday of a word stands hidden in the tree, R14-GF9-B1)
    await expect.poll(() => shownMeta(page.locator(card('m-heute')))).toBe('heute · 09:00–10:00');
    await expect(page.locator(card('m-heute'))).toHaveAttribute('aria-label', /^Steuer abgeben, heute · 09:00–10:00/);
    await expect(page.locator(card('m-morgen'))).toContainText('morgen');
    await expect(page.locator(card('m-morgen'))).toHaveAttribute('aria-label', /^Wäsche waschen, morgen/);
    await expect.poll(() => shownMeta(page.locator(card('m-mi')))).toBe('Mi 14:00–15:00');
    await expect.poll(() => shownMeta(page.locator(card('u-heute')))).toBe('heute · 12:15–13:45');
    await expect(page.locator(card('m-gestern'))).toHaveAttribute('aria-label', /^Rad putzen, So/);
    expect(await page.locator(card('m-frei')).getAttribute('aria-label'), 'no date, no word').not.toMatch(/heute|morgen/);
    for (const id of ['m-heute', 'm-mi', 'u-heute']) expectMetaOrder(await metaState(page.locator(card(id))), id);
    await page.locator(card('m-heute')).screenshot({ path: test.info().outputPath('heute-board-1440.png') });
    // requirement 3: the details keep the weekday with its date (the day chip „Montag, 2. November“ is the chosen one)
    await page.locator(card('m-heute')).click();
    const details = page.locator('[data-panel="details"]');
    await expect(details.getByRole('button', { name: 'Montag, 2. November' })).toHaveAttribute('aria-pressed', 'true');
    await expect(details).not.toContainText('heute ·');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(details).toHaveCount(0);
    // requirement 3: the calendar draws no word – the block shows its time
    await gotoReady(page, '/calendar');
    const block = page.locator(`${SCENE} [data-calpage="current"] [data-itemid="m-heute"]`).filter({ visible: true }).first();
    await expect(block).toContainText('09:00');
    await expect(block).not.toContainText('heute');
  });

  test('Mitternacht ohne Neuladen (Sonntag 23:59): „heute“ wird „So“, „morgen“ wird „heute“, der Dienstag „morgen · 18:00–19:00“', async ({ page }) => {
    const data: Scene = {
      columns: [column(ALLTAG, 'Alltag', 0, 'violet'), column(UNI, 'Uni', 1, 'blue')],
      items: [
        item('s-so', ALLTAG, '2026-W45', 'Laufen', { date: '2026-11-08' }),
        item('s-mo', ALLTAG, '2026-W46', 'Wochenplan', { date: '2026-11-09', start: '08:00', end: '08:30' }),
        item('s-di', ALLTAG, '2026-W46', 'Training', { date: '2026-11-10', start: '18:00', end: '19:00' }),
      ],
    };
    await scene(page, SUNDAY_LATE, data, '2026-W45', 'Laufen');
    await expect(page.locator(card('s-so'))).toContainText('heute');
    await expect.poll(() => shownMeta(page.locator(card('s-mo')))).toBe('morgen · 08:00–08:30');
    await expect.poll(() => shownMeta(page.locator(card('s-di')))).toBe('Di 18:00–19:00');
    // the day clock turns at the next full minute (at most 30 s after the load) – no reload in between
    await expect.poll(() => shownMeta(page.locator(card('s-mo'))), { timeout: 45_000 }).toBe('heute · 08:00–08:30');
    await expect(page.locator(card('s-so'))).toHaveAttribute('aria-label', /^Laufen, So/);
    await expect(page.locator(card('s-so'))).not.toContainText('heute');
    await expect.poll(() => shownMeta(page.locator(card('s-di')))).toBe('morgen · 18:00–19:00');
    await expect(page.locator(card('s-di'))).toHaveAttribute('aria-label', /^Training, morgen · 18:00–19:00/);
  });

  test('28. Dezember (KW 53): „heute“, „morgen“, der 1. Jänner in derselben Woche mit Wochentag', async ({ page }) => {
    const data: Scene = {
      columns: [column(ALLTAG, 'Alltag', 0, 'violet'), column(UNI, 'Uni', 1, 'blue')],
      items: [
        item('d-heute', ALLTAG, '2026-W53', 'Jahresrückblick', { date: '2026-12-28', start: '10:00', end: '11:00' }),
        item('d-morgen', ALLTAG, '2026-W53', 'Belege sortieren', { date: '2026-12-29' }),
        item('d-neujahr', ALLTAG, '2026-W53', 'Neujahrskonzert', { date: '2027-01-01', start: '11:15', end: '13:30' }),
      ],
    };
    await scene(page, DEC_28, data, '2026-W53', 'Jahresrückblick');
    await expect.poll(() => shownMeta(page.locator(card('d-heute')))).toBe('heute · 10:00–11:00');
    await expect(page.locator(card('d-morgen'))).toContainText('morgen');
    await expect.poll(() => shownMeta(page.locator(card('d-neujahr')))).toBe('Fr 11:15–13:30');
  });

  // R14-GF9-B1 (Prüfung 1): at 1440 from eight columns on a card with category, time and note showed „⚑ 12:15“ – the day had gone
  test('acht Spalten: Kategorie, Uhrzeit und Notiz – „Di 12:15“ statt „12:15“; ohne Kategorie „heute · 09:00“', async ({ page }) => {
    await scene(page, MONDAY, fullScene(6), '2026-W45', 'Steuer abgeben');
    await expect.poll(() => shownMeta(page.locator(card('m-voll')))).toBe('Di 12:15');
    await expect.poll(() => shownMeta(page.locator(card('m-heute')))).toBe('heute · 09:00');
    const states: Record<string, MetaState> = {};
    for (const id of ['m-heute', 'm-mi', 'u-heute', 'm-voll', 'm-voll-mi']) {
      states[id] = await metaState(page.locator(card(id)));
      expectMetaOrder(states[id], id);
    }
    test.info().annotations.push({ type: 'meta 1440 acht Spalten', description: JSON.stringify(states) });
    expect(states['m-voll'].labelName, 'the name gave way first').toBeLessThanOrEqual(1);
    await page.locator(card('m-voll')).screenshot({ path: test.info().outputPath('heute-board-acht-1440.png') });
  });
});

/** One row of the app's database changed in place (`patch` over the stored row), before the next load reads it. */
async function patchRow(page: Page, store: string, id: string, patch: Record<string, unknown>): Promise<void> {
  await page.evaluate(
    (a) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(a.store, 'readwrite');
          const os = tx.objectStore(a.store);
          const get = os.get(a.id);
          get.onsuccess = () => {
            if (!get.result) return reject(new Error(`${a.store}: no row ${a.id}`));
            os.put({ ...get.result, ...a.patch });
          };
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    { store, id, patch },
  );
}

/** The clock of the page is still Sunday (the day clock has not turned yet – each load sets it back to the anchor, fixClock). */
const stillSunday = (page: Page) => page.evaluate(() => new Date().getDate() === 8);

// R14-GF9-B2 (Prüfung 1; Auftrag GF9 requirement 7, Systemanalyse Z-11): the other relative places turn over midnight without a
// reload as well – the calendar's day change (anchor on today) closes the detail card and moves to the new week like paging, the
// library's „vor 1 h“ becomes „gestern“. Sunday 23:59:30: the day clock turns at the next full minute.
test.describe('Tageswechsel in Kalender und Bibliothek (Maus 1440)', { tag: ['@desktop', '@kalender', '@dokument'] }, () => {
  test('Kalender: Sonntag 23:59 mit offener Detailkarte – nach Mitternacht ist sie zu, KW 46 steht, kein „heute“ im Kalender', async ({ page }) => {
    await fixClock(page, SUNDAY_LATE);
    await gotoReady(page, '/');
    await page.evaluate(
      (a) =>
        new Promise<void>((resolve, reject) => {
          const req = indexedDB.open('boardy');
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            const db = req.result;
            const tx = db.transaction(['columns', 'items'], 'readwrite');
            tx.objectStore('items').clear();
            tx.objectStore('items').put(a.item);
            tx.objectStore('columns').clear();
            tx.objectStore('columns').put(a.column);
            tx.oncomplete = () => {
              db.close();
              resolve();
            };
            tx.onerror = () => reject(tx.error);
          };
        }),
      { column: column(ALLTAG, 'Alltag', 0, 'violet'), item: item('k-so', ALLTAG, '2026-W45', 'Abendlauf', { date: '2026-11-08', start: '20:00', end: '21:00' }) },
    );
    // the last load sets the clock to 23:59:30 again (fixClock): from here 30 s until midnight
    await gotoReady(page, '/calendar');
    await expect(page.locator(SCENE).getByText('KW 45', { exact: true })).toBeVisible();
    const block = page.locator(`${SCENE} [data-calpage="current"] [data-itemid="k-so"]`).filter({ visible: true }).first();
    await expect(block).toBeVisible();
    // a click at the block's foot opens the detail card (a click on its title would start writing it – G23-E1 then lets the day
    // clock wait, which is wanted); if writing started anyway, Esc ends it and the card stays
    const bb = await boxOf(block);
    await block.click({ position: { x: Math.max(4, bb.width - 12), y: Math.max(4, bb.height - 6) } });
    const detail = page.locator('[data-detailcard]').filter({ visible: true });
    await expect(detail).toHaveCount(1);
    if (await page.evaluate(() => /^(TEXTAREA|INPUT)$/.test(document.activeElement?.tagName ?? ''))) await page.keyboard.press('Escape');
    await expect(detail).toHaveCount(1);
    expect(await stillSunday(page), 'the card is open before midnight').toBe(true);
    // midnight: the anchor stood on today – it moves like paging, card and preview go with the old day
    await expect(detail).toHaveCount(0, { timeout: 45_000 });
    expect(await stillSunday(page)).toBe(false);
    await expect(page.locator(SCENE).getByText('KW 46', { exact: true })).toBeVisible({ timeout: 5_000 });
    // requirement 3: the calendar names no day by its word
    expect(await page.locator(`${SCENE} [data-calpage="current"]`).first().textContent()).not.toMatch(/\b(heute|morgen) ·/);
  });

  test('Bibliothek: ein Dokument von 22:00 heißt „vor 1 h“, nach Mitternacht ohne Neuladen „gestern“', async ({ page }) => {
    await fixClock(page, SUNDAY_LATE);
    await gotoReady(page, '/');
    const at22 = new Date('2026-11-08T22:00:00+01:00').getTime();
    for (const store of ['documents', 'document_meta']) await patchRow(page, store, 'lib-4', { updatedAt: at22 });
    // the last load sets the clock to 23:59:30 again (fixClock)
    await page.goto('/dateien');
    const row = page.locator(`${SCENE} [data-library] [data-docrow="lib-4"] [role="button"]`).first();
    await expect(row).toHaveAttribute('aria-label', /, geändert vor 1 h/, { timeout: 60_000 });
    await expect(page.locator(`${SCENE} [data-library] [data-docrow="lib-4"]`)).toContainText('vor 1 h');
    expect(await stillSunday(page), 'the row read before midnight').toBe(true);
    await expect(row).toHaveAttribute('aria-label', /, geändert gestern/, { timeout: 45_000 });
    await expect(page.locator(`${SCENE} [data-library] [data-docrow="lib-4"]`)).toContainText('gestern');
  });
});

/** Columns after Alltag and Uni (`fullScene`'s `more`). */
const MORE_COLUMNS = [
  ['col-sport', 'Sport', 'green'],
  ['col-haus', 'Haushalt', 'petrol'],
  ['col-arbeit', 'Arbeit', 'pink'],
  ['col-freunde', 'Freunde', 'olive'],
  ['col-lesen', 'Lesen', 'violet'],
  ['col-garten', 'Garten', 'blue'],
] as const;

/**
 * Monday's scene with cards that fill their meta line: a long category, a time of tomorrow or Wednesday and a short note (its
 * sign). `more` columns after the two: at the iPad's 820 px from four columns on every column is at its least width (150 px
 * touch), the cards as narrow as on the board with many columns (Robin's „Fr 12:1…“); at 1440 from eight on.
 */
function fullScene(more = 0): Scene {
  const data = mondayScene();
  data.labels = [{ id: LABEL, name: LONG_LABEL, icon: 'flag', columnId: ALLTAG, order: 0, createdAt: T, updatedAt: T }];
  data.items.push(
    item('m-voll', ALLTAG, '2026-W45', 'Einkauf', { date: '2026-11-03', start: '12:15', end: '13:00', labelId: LABEL, note: 'Liste am Kühlschrank' }),
    item('m-voll-mi', ALLTAG, '2026-W45', 'Elternabend', { date: '2026-11-04', start: '19:30', end: '21:00', labelId: LABEL, note: 'Fragen notieren' }),
  );
  MORE_COLUMNS.slice(0, more).forEach(([id, name, colorKey], i) => data.columns.push(column(id, name, 2 + i, colorKey)));
  return data;
}

test.describe('„heute“ und „morgen“ am Handy (390, Finger)', { tag: ['@mobile', '@handy'] }, () => {
  test('dieselben Wörter auf der Seite der Woche; eine volle Meta-Zeile gibt erst den Namen, dann Ende und Tag ab – nie die Uhrzeit; lesbar', async ({ page }) => {
    await scene(page, MONDAY, fullScene(), '2026-W45', 'Steuer abgeben');
    const phone = (title: string) => page.locator(`${PAGE('2026-W45')} [role="button"][aria-label^="${title}"]`).first();
    await expect.poll(() => shownMeta(phone('Steuer abgeben'))).toBe('heute · 09:00–10:00');
    await expect(phone('Wäsche waschen')).toContainText('morgen');
    await expect.poll(() => shownMeta(phone('Zahnarzt'))).toBe('Mi 14:00–15:00');
    for (const title of ['Steuer abgeben', 'Zahnarzt', 'Einkauf', 'Elternabend']) expectMetaOrder(await metaState(phone(title)), title);
    // the phone's card is wide enough for the whole line beside the category: everything stands (the name ends in „…“ if needed),
    // the word's weekday stays hidden (R14-GF9-B1)
    const full = await metaState(phone('Einkauf'));
    test.info().annotations.push({ type: 'meta 390', description: JSON.stringify(full) });
    expect(full.parts).toEqual({ day: 'ganz', weekday: 'weg', start: 'ganz', end: 'ganz' });
    expect(full.shown).toBe('morgen · 12:15–13:00');
    await expectLesbar(phone('Steuer abgeben').locator('[data-metapart="day"]'));
    await expectLesbar(phone('Steuer abgeben').locator('[data-metapart="start"]'));
    await expectLesbar(phone('Einkauf').locator('[data-metapart="start"]'));
    await phone('Einkauf').screenshot({ path: test.info().outputPath('heute-handy-voll-390.png') });
    await phone('Steuer abgeben').screenshot({ path: test.info().outputPath('heute-handy-390.png') });
  });
});

test.describe('„heute“ und „morgen“ am iPad (820, Finger)', { tag: ['@ipad', '@board'] }, () => {
  test('Board mit zwei Spalten: dieselben Wörter, die volle Meta-Zeile ganz; lesbar', async ({ page }) => {
    await scene(page, MONDAY, fullScene(), '2026-W45', 'Steuer abgeben');
    await expect.poll(() => shownMeta(page.locator(card('m-heute')))).toBe('heute · 09:00–10:00');
    await expect(page.locator(card('m-morgen'))).toContainText('morgen');
    for (const id of ['m-heute', 'm-mi', 'u-heute', 'm-voll', 'm-voll-mi']) expectMetaOrder(await metaState(page.locator(card(id))), id);
    expect((await metaState(page.locator(card('m-heute')))).parts).toEqual({ day: 'ganz', weekday: 'weg', start: 'ganz', end: 'ganz' });
    test.info().annotations.push({ type: 'meta 820', description: JSON.stringify(await metaState(page.locator(card('m-voll')))) });
    await expectLesbar(page.locator(card('m-heute')).locator('[data-metapart="day"]'));
    await expectLesbar(page.locator(card('m-heute')).locator('[data-metapart="start"]'));
    await expectLesbar(page.locator(card('m-voll')).locator('[data-metapart="start"]'));
    await page.locator(card('m-voll')).screenshot({ path: test.info().outputPath('heute-ipad-voll-820.png') });
    await page.locator(card('m-heute')).screenshot({ path: test.info().outputPath('heute-ipad-820.png') });
  });

  // R14-GF9-B1 (Prüfung 1): from four columns on every column had its least width (card 162 px, line 76 px) – „heute · 09:00“
  // (85 px) did not fit; the card showed „09:00“ where the weekday before the word („Do 13:15…“) had stood. Then the weekday took
  // the word's place: „Mo 09:00“ (the order „heute · 09:00–10:00“ → „heute · 09:00“ → „Mo 09:00“ → „09:00“).
  // r14-ks (E21, L-78): the touch least width is 208 px – at 820 four columns show three whole ones of 241 px; the least width stands
  // at 940 (four columns of 208, measured: line 135 px without a category, 97 px with one). A card without a category keeps the word
  // and the whole time there; with category and note the word gives way to the weekday („Di 12:15“ for „morgen“, the next case)
  test('Board an der Mindestbreite (vier Spalten zu 208 px bei 940): ein Kasterl von heute ohne Kategorie behält Wort und ganze Uhrzeit; lesbar', async ({ page }) => {
    await page.setViewportSize({ width: 940, height: 1180 });
    await scene(page, MONDAY, fullScene(2), '2026-W45', 'Steuer abgeben');
    await expect.poll(() => shownMeta(page.locator(card('m-heute')))).toBe('heute · 09:00–10:00');
    const states: Record<string, MetaState> = {};
    for (const id of ['m-heute', 'm-mi', 'u-heute', 'm-voll', 'm-voll-mi']) {
      states[id] = await metaState(page.locator(card(id)));
      expectMetaOrder(states[id], id);
    }
    test.info().annotations.push({ type: 'meta 940 vier Spalten', description: JSON.stringify(states) });
    expect(states['m-heute'].parts).toEqual({ day: 'ganz', weekday: 'weg', start: 'ganz', end: 'ganz' });
    // today's appointment in the next column and a Wednesday: the whole line as well
    expect(states['u-heute'].shown).toBe('heute · 12:15–13:45');
    expect(states['m-mi'].shown).toBe('Mi 14:00–15:00');
    // the spoken name keeps the word and the whole time
    await expect(page.locator(card('m-heute'))).toHaveAttribute('aria-label', /^Steuer abgeben, heute · 09:00–10:00/);
    await expectLesbar(page.locator(card('m-heute')).locator('[data-metapart="day"]'));
    await expectLesbar(page.locator(card('m-heute')).locator('[data-metapart="start"]'));
    await page.locator(card('m-heute')).screenshot({ path: test.info().outputPath('heute-ipad-vier-940.png') });
  });

  // r14-ks (E21, L-78): six columns at 940 show four of 208 px (the touch least width; überholt: the narrower cards below 208 px)
  test('Board mit sechs Spalten (Mindestbreite 208): erst der Name, dann die Endzeit, dann der Tag – „morgen“ wird „Di“, die Uhrzeit nie angeschnitten', async ({ page }) => {
    await page.setViewportSize({ width: 940, height: 1180 });
    await scene(page, MONDAY, fullScene(4), '2026-W45', 'Steuer abgeben');
    await expect.poll(() => shownMeta(page.locator(card('m-voll')))).toBe('Di 12:15');
    const states: Record<string, MetaState> = {};
    for (const id of ['m-heute', 'm-mi', 'u-heute', 'm-voll', 'm-voll-mi']) {
      states[id] = await metaState(page.locator(card(id)));
      expectMetaOrder(states[id], id);
    }
    test.info().annotations.push({ type: 'meta 940 schmal', description: JSON.stringify(states) });
    // a card of today without a category keeps the whole line
    expect(states['m-heute'].shown).toBe('heute · 09:00–10:00');
    // the full cards are cramped here: the name is down to its symbol and the end has gone (requirement 5's order); before, the
    // line was cut mid-value („Fr 12:1…“). R14-GF9-B1: „morgen“ does not fit beside the time – its weekday takes its place
    for (const id of ['m-voll', 'm-voll-mi']) {
      expect(states[id].labelName, `${id}: the name gave way`).toBeLessThanOrEqual(1);
      expect(states[id].parts.end, `${id}: then the end`).toBe('weg');
    }
    expect(states['m-voll'].parts).toEqual({ day: 'weg', weekday: 'ganz', start: 'ganz', end: 'weg' });
    expect(states['m-voll-mi'].shown).toBe('Mi 19:30');
    // the spoken name keeps the whole line
    await expect(page.locator(card('m-voll'))).toHaveAttribute('aria-label', /, morgen · 12:15–13:00/);
    await expectLesbar(page.locator(card('m-voll')).locator('[data-metapart="weekday"]'));
    for (const id of ['m-heute', 'm-voll']) await expectLesbar(page.locator(card(id)).locator('[data-metapart="start"]'));
    await page.locator(card('m-voll')).screenshot({ path: test.info().outputPath('heute-ipad-schmal-voll-820.png') });
    await page.locator(card('m-voll-mi')).screenshot({ path: test.info().outputPath('heute-ipad-schmal-voll-mi-820.png') });
    await page.locator(card('m-heute')).screenshot({ path: test.info().outputPath('heute-ipad-schmal-820.png') });
  });
});
