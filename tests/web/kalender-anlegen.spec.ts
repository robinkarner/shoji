// Anlegen im Kalender (r13-kd4; Auftrag runde13-los-m, Paket KD4; KD-E5 A, KD-E6 A, KD-E7 A, KD4-E1 bis E4; N098
// N022,
// N111). Abnahme in Zahlen:
// - in 4 Handgriffen (Zug, tippen, Enter, Spalten-Chip);
// - the kind shows before the first character and is right in 6 places (grid, span, „+ Termin“ → appointment; section, all-day,
//   „+ Aufgabe“ → task), the title by its kind and marked, the card open (the state after a click, KD3);
// - the column right in 3 cases (visible filter; filter hidden → the column chosen last in a card; neither → the first visible);
// - 120 typed characters grow in grid, section, all-day and tray (the block keeps its duration's height, the grid 0 px);
// - Enter, Esc and a click away: exactly 1 item each (D6); Strg+Z takes the creation back in 1 step;
// - „+ Termin“ at 10:20 → 11:00–12:00, at 23:30 → 23:00–23:59; with ranges in the section of that hour; Umschalt+N → 1
//   appointment, N → 1 task all-day; „+ Aufgabe“ with the tray closed opens it on the tray toggle's way;
// - „+ Aufgabe“ of a tray group with its fixed column; a „Wochentage“ column: the compartment is the date's weekday;
// - touch (iPad 820, phone 390): the first tap shows the preview 44 px high, a tap on it → 1 item, a tap beside → 0 items;
//   the pair „+“ / „Termin“; the phone opens the details page with the title marked.
// r14-al2 (Auftrag runde14-1.0.2-teil-d Paket AL2, E51, E40 (4), E48; L-78 with N283
// and N214-16
//): a click or tap on the free area chooses the place (the ghost with „Aufgabe“, „Termin“ and the
// column's chip), the second press on a kind creates (kalenderFlaeche.ts anlegenAmOrt: the click and the kind that fits the place,
// as the one click created before); the tray's filter no longer chooses the column; at the touch one „+“ with the sheet „Neu“
// instead of the pair, no create button in the head. Überholt: „a click creates“, the preview's „+ Termin
// 15:00“ / „+ Aufgabe · Vormittag“ and the pair. The chosen place itself: kalender-flaeche.spec.ts.
// Clock: Fri 9 Oct 2026 10:00 (KW 41, fixtures.ts) unless a case sets its own.

import type { Page } from '@playwright/test';

import { kalenderModus } from './ansicht';
import { boxOf, expect, fixClock, gotoReady, mouseDrag, type Point, test } from './fixtures';
import { anlegenAmOrt, geist, geistArt, geistRing, legeAn } from './kalenderFlaeche';
import { shownTextPattern } from './trennText';

const SEED = '/calendar?seed=42&weeks=2&cols=4&perCell=3';
const SCENE = '[data-tabscene="active"]';
const CUR = `${SCENE} [data-calpage="current"]`;
const W41 = '2026-W41';
const T = new Date('2026-10-09T10:00:00+02:00').getTime();
const LONG = 'Anrufen bei der Hausverwaltung wegen der Heizung im Stiegenhaus. Danach gleich den Termin beim Zahnarzt auf Montag legen';

let n = 0;
const item = (id: string, columnId: string, title: string, extra: object = {}) => ({ id, title, columnId, week: W41, sortKey: `a${(++n).toString(36).padStart(2, '0')}`, createdAt: T, updatedAt: T, ...extra });
/** A few items that keep most of the week free (Mon, Tue and Fri stay empty in the grid). */
const ITEMS = [
  item('ka-block', 'col-1', 'Datenanalyse mit Anna', { date: '2026-10-07', start: '10:30', end: '11:30' }),
  item('ka-section', 'col-3', 'Paket abholen', { date: '2026-10-08', timeRangeId: 'tr-nachmittag' }),
  item('ka-tray', 'col-3', 'Steuer machen'),
];

/** One category in each column (the card shows a column's categories only where it has some, U11). */
const LABELS = ['col-1', 'col-2', 'col-3', 'col-4'].map((columnId, i) => ({ id: `ka-lab-${i}`, name: `Kat ${i + 1}`, icon: 'star', columnId, order: 0, createdAt: T, updatedAt: T }));

/** The scene: the seed's columns and ranges, these items only; `weekdays` makes Sport (col-3) a „Wochentage“ column Mo–Fr. */
async function scene(page: Page, opts: { width?: number; height?: number; weekdays?: boolean } = {}): Promise<void> {
  await page.setViewportSize({ width: opts.width ?? 1440, height: opts.height ?? 900 });
  await gotoReady(page, SEED);
  await page.evaluate(
    ({ items, labels, weekdays }) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['items', 'recurrences', 'recurrence_days', 'columns', 'labels'], 'readwrite');
          tx.objectStore('items').clear();
          tx.objectStore('recurrences').clear();
          tx.objectStore('recurrence_days').clear();
          for (const r of items) tx.objectStore('items').put(r);
          for (const l of labels) tx.objectStore('labels').put(l);
          if (weekdays) {
            const cols = tx.objectStore('columns');
            const g = cols.get('col-3');
            const days = ['Mo', 'Di', 'Mi', 'Do', 'Fr'].map((label, i) => ({ id: `ka-${label}`, label, weekday: i + 1 }));
            g.onsuccess = () => cols.put({ ...g.result, slots: days, slotMode: 'weekdays' });
          }
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    { items: ITEMS, labels: LABELS, weekdays: !!opts.weekdays },
  );
  await gotoReady(page, '/calendar');
  await expect(page.locator(CUR).first()).toBeVisible({ timeout: 60_000 });
  await expect(page.locator(`${SCENE} [data-itemid="ka-section"]`).first()).toBeAttached();
}

type Stored = Record<string, unknown> & { id: string };

/** Every stored item (the database after the store's write). */
async function storedItems(page: Page): Promise<Stored[]> {
  return page.evaluate(
    () =>
      new Promise<Stored[]>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const g = db.transaction('items').objectStore('items').getAll();
          g.onsuccess = () => {
            db.close();
            resolve(g.result as Stored[]);
          };
        };
      }),
  );
}

/** The items created since `before` (ids). */
async function created(page: Page, before: readonly Stored[]): Promise<Stored[]> {
  const known = new Set(before.map((i) => i.id));
  return (await storedItems(page)).filter((i) => !known.has(i.id));
}

/** Waits for exactly `count` new items and returns them. */
async function expectCreated(page: Page, before: readonly Stored[], count: number, message: string): Promise<Stored[]> {
  await expect.poll(async () => (await created(page, before)).length, { message }).toBe(count);
  return created(page, before);
}

const card = (page: Page) => page.locator(`${SCENE} [data-detailcard]`);
const item$ = (page: Page, id: string) => page.locator(`${SCENE} [data-itemid="${id}"]`).filter({ visible: true }).first();
const preview = (page: Page) => page.locator(`${SCENE} [data-createspot]`);

/** Where the focus is: inside which item, its selection and text. */
async function focus(page: Page): Promise<{ in: string | null; start: number; end: number; value: string }> {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLTextAreaElement | null;
    // R14-GF6-G1: where the day is too narrow (the iPad upright) the title is written in the card's head – its item is the card's
    const at = el?.closest('[data-itemid]')?.getAttribute('data-itemid') ?? el?.closest('[data-cardtitle="field"]')?.closest('[data-detailcard]')?.getAttribute('data-detailcard') ?? null;
    return { in: at, start: el?.selectionStart ?? -1, end: el?.selectionEnd ?? -1, value: el?.value ?? '' };
  });
}

/**
 * The state after creating (KD-E6 A): the new item selected with the card open, its title focused in the item and fully marked,
 * the card's kind switch on `kind` – all before the first character. Returns the new item's id.
 */
async function expectFresh(page: Page, kind: 'Aufgabe' | 'Termin'): Promise<string> {
  const title = kind === 'Termin' ? 'Neuer Termin' : 'Neue Aufgabe';
  await expect.poll(async () => (await focus(page)).value, { message: 'der Titel des Neuen hat den Fokus' }).toBe(title);
  const f = await focus(page);
  expect(f.in, 'das Feld liegt im neuen Kasterl (am schmalen Tag im Kopf seiner Karte, R14-GF6-G1)').not.toBeNull();
  expect([f.start, f.end], 'der Titel ganz markiert').toEqual([0, title.length]);
  await expect(card(page)).toHaveAttribute('data-detailcard', f.in!);
  const sw = card(page).locator('[data-kindswitch]');
  await expect(sw.getByRole('button', { name: kind, exact: true }), `die Karte zeigt „${kind}“`).toHaveAttribute('aria-pressed', 'true');
  // Nacharbeit Los 1.1-M (L-78 with r14-kg2): the column chip is named „Spalte: <Name>“ since the card's form (before „Spalte und Fach: …“)
  await expect(card(page).getByRole('button', { name: /^Spalte: / }), 'die Spalte steht sichtbar da').toBeVisible();
  await expect(card(page).getByRole('button', { name: 'Kategorie: ohne' }), 'die Kategorie steht sichtbar da: leer').toHaveAttribute('aria-pressed', 'true');
  return f.in!;
}

/** Esc until neither a title nor a card is open; beyond the double-tap window afterwards. */
async function closeAll(page: Page): Promise<void> {
  for (let i = 0; i < 3 && (await card(page).count()) > 0; i++) await page.keyboard.press('Escape');
  await expect(card(page)).toHaveCount(0);
  await page.waitForTimeout(450);
}

/**
 * The hour grid, scrolled so that 15:00 stands in the middle (13:00 to 20:00 in view at 900 px); at the touch by a tap (a mouse
 * click within 700 ms of a tap elsewhere is swallowed as a ghost click, ghostClickShield).
 */
async function hours(page: Page, _touch = false): Promise<void> {
  // r14-ka1 (requirement 5; L-78): in the head where it has room, on the phone in the menu „Ansicht“ (a tap at the touch)
  await kalenderModus(page, 'Stunden');
  const mid = page.locator(SCENE).getByText('15:00', { exact: true }).first();
  await expect(mid).toBeAttached();
  await page.waitForTimeout(300);
  await mid.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(300);
}

/** The x of a day's column (its header, „Di 6“). */
async function dayX(page: Page, label: string): Promise<number> {
  const b = await boxOf(page.locator(`${CUR} [aria-label^="${label}"]`).first());
  return b.x + b.width / 2;
}

/** The y of the hour line `hh:mm` in the grid (the axis label sits centred on its line); never scrolls (centerHour does). */
async function hourY(page: Page, hhmm: string): Promise<number> {
  const [h, m] = hhmm.split(':').map(Number);
  const label = page.locator(SCENE).getByText(`${String(h).padStart(2, '0')}:00`, { exact: true }).first();
  const next = page.locator(SCENE).getByText(`${String(h + 1).padStart(2, '0')}:00`, { exact: true }).first();
  const a = await boxOf(label);
  const b = await boxOf(next);
  return a.y + a.height / 2 + ((b.y - a.y) * m) / 60;
}

/** A point in a section of the day body (Zeitbereiche) clear of items: the section's middle, on the free area. */
async function sectionPoint(page: Page, day: string, sectionName: string): Promise<Point> {
  const x = await dayX(page, day);
  const sec = page.locator(`${CUR} [aria-label="${sectionName}"]`).first();
  const b = await boxOf(sec);
  for (let y = b.y + b.height - 8; y > b.y + 8; y -= 6) {
    const free = await page.evaluate(({ px, py }) => !!document.elementFromPoint(px, py)?.closest('[data-calfree]'), { px: x, py: y });
    if (free) return { x, y };
  }
  throw new Error(`keine freie Stelle in ${sectionName} am ${day}`);
}

/** The all-day cell of a day, a point on its free area. */
async function allDayPoint(page: Page, day: string): Promise<Point> {
  const x = await dayX(page, day);
  const head = await boxOf(page.locator(`${CUR} [aria-label^="${day}"]`).first());
  for (let y = head.y + head.height + 4; y < head.y + head.height + 60; y += 4) {
    const free = await page.evaluate(({ px, py }) => !!document.elementFromPoint(px, py)?.closest('[data-calfree]'), { px: x, py: y });
    if (free) return { x, y };
  }
  throw new Error(`keine freie Ganztägig-Zelle am ${day}`);
}

const headButton = (page: Page, name: 'Aufgabe anlegen' | 'Termin anlegen') => page.locator(SCENE).getByRole('button', { name, exact: true }).first();

/** The tray shown as bar or open row (its filter visible). */
async function trayShown(page: Page): Promise<boolean> {
  return (await page.locator(`${SCENE} [data-calside="open"], ${SCENE} [data-caltray="open"]`).count()) > 0;
}

async function setTray(page: Page, open: boolean): Promise<void> {
  if ((await trayShown(page)) === open) return;
  await page.locator(SCENE).getByRole('button', { name: open ? 'Ablage ausklappen' : 'Ablage einklappen' }).first().click();
  await expect.poll(() => trayShown(page)).toBe(open);
  await page.waitForTimeout(350);
}

test.describe('Kalender Maus: Anlegen endet im Zustand nach dem Klick', { tag: ['@desktop', '@kalender'] }, () => {
  test('Art vor dem ersten Zeichen in 6 Fällen: Abschnitt, Ganztägig, „+ Aufgabe“ → Aufgabe; Raster, Zug, „+ Termin“ → Termin; Titel markiert, Karte offen', async ({ page }) => {
    await scene(page);
    const before = await storedItems(page);
    // section (Zeitbereiche): a task in the range (r14-al2: the click chooses, „Aufgabe“ creates – anlegenAmOrt)
    const sp = await sectionPoint(page, 'Di 6', 'Vormittag');
    await anlegenAmOrt(page, sp);
    await expectFresh(page, 'Aufgabe');
    await closeAll(page);
    // all-day: a task on the day
    const ap = await allDayPoint(page, 'Mo 5');
    await anlegenAmOrt(page, ap);
    await expectFresh(page, 'Aufgabe');
    await closeAll(page);
    // „+ Aufgabe“ in the head: a task in the tray of the shown week
    await headButton(page, 'Aufgabe anlegen').click();
    await expectFresh(page, 'Aufgabe');
    await closeAll(page);
    await hours(page);
    // a click into the grid and „Termin“: an appointment at the snapped time with the default duration
    const x = await dayX(page, 'Mo 5');
    await anlegenAmOrt(page, { x, y: (await hourY(page, '15:00')) + 6 });
    await expectFresh(page, 'Termin');
    await closeAll(page);
    // a drawn span: an appointment over the span
    const y0 = (await hourY(page, '17:00')) + 2;
    await mouseDrag(page, { x, y: y0 }, { x, y: (await hourY(page, '18:30')) + 2 });
    await expectFresh(page, 'Termin');
    await closeAll(page);
    // „+ Termin“: today 11:00–12:00 (10:00 now)
    await headButton(page, 'Termin anlegen').click();
    await expectFresh(page, 'Termin');
    await closeAll(page);

    const made = await expectCreated(page, before, 6, 'sechs neue Elemente, je eines');
    const by = (pred: (i: Stored) => boolean) => made.filter(pred);
    const all = JSON.stringify(made.map((i) => [i.title, i.kind, i.date, i.start, i.end, i.timeRangeId]));
    expect(by((i) => i.timeRangeId === 'tr-vormittag' && i.date === '2026-10-06' && !i.kind && i.title === 'Neue Aufgabe'), `Abschnitt: ${all}`).toHaveLength(1);
    expect(by((i) => i.date === '2026-10-05' && !i.start && !i.timeRangeId && !i.kind), `Ganztägig: ${all}`).toHaveLength(1);
    expect(by((i) => !i.date && i.week === W41 && !i.kind), `„+ Aufgabe“ in der Ablage der Woche: ${all}`).toHaveLength(1);
    expect(by((i) => i.kind === 'event' && i.date === '2026-10-05' && i.start === '15:00' && i.end === '16:00' && i.title === 'Neuer Termin'), `Raster: ${all}`).toHaveLength(1);
    expect(by((i) => i.kind === 'event' && i.date === '2026-10-05' && i.start === '17:00' && i.end === '18:30'), `Zug: ${all}`).toHaveLength(1);
    expect(by((i) => i.kind === 'event' && i.date === '2026-10-09' && i.start === '11:00' && i.end === '12:00'), `„+ Termin“: ${all}`).toHaveLength(1);
    expect(made.every((i) => i.labelId === undefined), 'Kategorie leer').toBe(true);
  });

  // R13-KD4-B3: the switch „Aufgabe · Termin“ of a new item renames its untouched title with the kind (one undo entry, kindPatch)
  // and gives the focus back to the title, fully marked – typing replaces it as right after creating; a typed title stays
  test('R13-KD4-B3: der Art-Schalter eines neuen Elements benennt den unberührten Titel mit um, der Titel wieder ganz markiert; ein getippter bleibt', async ({ page }) => {
    await scene(page);
    const before = await storedItems(page);
    const sp = await sectionPoint(page, 'Di 6', 'Vormittag');
    await anlegenAmOrt(page, sp);
    const id = await expectFresh(page, 'Aufgabe');
    await card(page).locator('[data-kindswitch]').getByRole('button', { name: 'Termin', exact: true }).click();
    await expect.poll(async () => (await storedItems(page)).find((i) => i.id === id)?.title).toBe('Neuer Termin');
    expect((await storedItems(page)).find((i) => i.id === id)?.kind).toBe('event');
    await expect.poll(async () => (await focus(page)).value, { message: 'der Titel hat wieder den Fokus' }).toBe('Neuer Termin');
    const f = await focus(page);
    expect(f.in, 'im Kasterl').toBe(id);
    expect([f.start, f.end], 'ganz markiert').toEqual([0, 'Neuer Termin'.length]);
    // typing replaces it
    await page.keyboard.type('Zahnarzt');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await storedItems(page)).find((i) => i.id === id)?.title).toBe('Zahnarzt');
    // a typed title stays when the kind changes
    await closeAll(page);
    await item$(page, id).click();
    await expect(card(page)).toHaveAttribute('data-detailcard', id);
    await page.keyboard.press('Escape');
    await card(page).locator('[data-kindswitch]').getByRole('button', { name: 'Aufgabe', exact: true }).click();
    await expect.poll(async () => (await storedItems(page)).find((i) => i.id === id)?.kind).toBeUndefined();
    expect((await storedItems(page)).find((i) => i.id === id)?.title).toBe('Zahnarzt');
    expect(await created(page, before)).toHaveLength(1);
  });

  test('„Zahnarzt Di 14:30–15:15, Spalte Medizin“ in 4 Handgriffen: Zug, tippen, Enter, Spalten-Chip', async ({ page }) => {
    await scene(page);
    await hours(page);
    const before = await storedItems(page);
    const x = await dayX(page, 'Di 6');
    // 1. the pull from 14:30 to 15:15
    await mouseDrag(page, { x, y: (await hourY(page, '14:30')) + 2 }, { x, y: (await hourY(page, '15:15')) + 2 });
    const id = await expectFresh(page, 'Termin');
    // 2. typing replaces the marked title; 3. Enter
    await page.keyboard.type('Zahnarzt');
    await page.keyboard.press('Enter');
    // 4. the column chip (its menu row)
    await card(page).getByRole('button', { name: /^Spalte: / }).click();
    await page.getByRole('menuitemradio', { name: /^Medizin/ }).click();
    const [made] = await expectCreated(page, before, 1, 'genau ein Element');
    expect(made.id).toBe(id);
    await expect.poll(async () => (await created(page, before))[0]).toMatchObject({ title: 'Zahnarzt', date: '2026-10-06', start: '14:30', end: '15:15', columnId: 'col-2', kind: 'event' });
  });

  // r14-al2 (E51; L-78 with N214-16): until then
  // (col-2) – the filter no longer chooses the column, the first visible one stands in the chip
  test('Spalte in 3 Fällen: sichtbarer Filter zählt nicht (N214-16); Ablage zu und keine Wahl → erste sichtbare; danach die zuletzt in einer Karte gewählte', async ({ page }) => {
    await scene(page);
    await hours(page);
    await setTray(page, true);
    const before = await storedItems(page);
    const x = await dayX(page, 'Mo 5');
    // 1. the visible filter „Medizin“ – r14-ka2 (requirement 5, L-78): chosen in the tray's selector „Alle Spalten ▾“ (überholt: the chip)
    await page.locator(SCENE).locator('[data-calside="open"] [data-trayfilter]').first().click();
    await page.getByRole('menu', { name: 'Ablage filtern' }).getByRole('menuitemradio', { name: 'Nur Medizin', exact: true }).click();
    await anlegenAmOrt(page, { x, y: (await hourY(page, '13:00')) + 6 });
    await expectFresh(page, 'Termin');
    await closeAll(page);
    expect((await expectCreated(page, before, 1, 'ein Element'))[0].columnId, 'der Filter zählt nicht: die erste sichtbare Spalte').toBe('col-1');
    // 2. the tray closed: the first visible column (CAL-20)
    await setTray(page, false);
    await anlegenAmOrt(page, { x, y: (await hourY(page, '15:00')) + 6 });
    await expectFresh(page, 'Termin');
    await closeAll(page);
    const second = (await expectCreated(page, before, 2, 'zwei Elemente')).find((i) => i.start === '15:00');
    expect(second?.columnId, 'verdeckter Filter zählt nicht: die erste sichtbare Spalte').toBe('col-1');
    // 3. a column chosen in a card (Sport) – the next new item goes there
    await item$(page, 'ka-block').click();
    await card(page).getByRole('button', { name: /^Spalte: / }).click();
    await page.getByRole('menuitemradio', { name: /^Sport/ }).click();
    await closeAll(page);
    await anlegenAmOrt(page, { x, y: (await hourY(page, '17:00')) + 6 });
    await expectFresh(page, 'Termin');
    await closeAll(page);
    const third = (await expectCreated(page, before, 3, 'drei Elemente')).find((i) => i.start === '17:00');
    expect(third?.columnId, 'die zuletzt gewählte Spalte').toBe('col-3');
  });

  test('120 getippte Zeichen wachsen in Raster, Abschnitt, Ganztägig und Ablage; der Block bleibt so hoch wie seine Dauer, das Raster steht (0 px)', async ({ page }) => {
    await scene(page);
    const gridTop = async () => boxOf(page.locator(`${CUR} [data-itemid="ka-section"]`).first());
    const typeLong = async (where: string) => {
      const id = await expectFresh(page, where === 'Raster' ? 'Termin' : 'Aufgabe');
      const field = page.locator(`${SCENE} [data-itemid="${id}"] textarea`).first();
      const h0 = (await boxOf(field)).height;
      const ref0 = await gridTop();
      await page.keyboard.type(LONG);
      await expect(field).toHaveValue(LONG);
      const h1 = (await boxOf(field)).height;
      expect(h1, `${where}: das Blatt wächst mit dem Titel`).toBeGreaterThan(h0 * 2);
      expect(await field.evaluate((el) => el.scrollHeight <= el.clientHeight + 1), `${where}: der ganze Titel lesbar`).toBe(true);
      const ref1 = await gridTop();
      expect(Math.abs(ref1.y - ref0.y) + Math.abs(ref1.x - ref0.x), `${where}: das Raster bewegt sich nicht`).toBeLessThanOrEqual(0.5);
      return id;
    };
    await anlegenAmOrt(page, await sectionPoint(page, 'Di 6', 'Vormittag'));
    await typeLong('Abschnitt');
    await closeAll(page);
    await anlegenAmOrt(page, await allDayPoint(page, 'Mo 5'));
    await typeLong('Ganztägig');
    await closeAll(page);
    await headButton(page, 'Aufgabe anlegen').click();
    await typeLong('Ablage');
    await closeAll(page);
    await hours(page);
    const x = await dayX(page, 'Mo 5');
    await anlegenAmOrt(page, { x, y: (await hourY(page, '14:00')) + 6 });
    const id = await typeLong('Raster');
    // the block keeps its duration's height (1 h) while the sheet grows over it
    const hourH = (await hourY(page, '15:00')) - (await hourY(page, '14:00'));
    const block = await boxOf(page.locator(`${CUR} [data-itemid="${id}"]`).first());
    expect(Math.abs(block.height - hourH), 'Blockhöhe = Dauer').toBeLessThanOrEqual(3);
  });

  test('Enter, Esc und Wegklicken: je genau 1 Element (D6); Strg+Z nimmt das Anlegen in 1 Schritt zurück', async ({ page }) => {
    await scene(page);
    await hours(page);
    const x = await dayX(page, 'Mo 5');
    for (const [i, end] of (['Enter', 'Escape', 'away'] as const).entries()) {
      const before = await storedItems(page);
      await anlegenAmOrt(page, { x, y: (await hourY(page, `${13 + i * 2}:00`)) + 6 });
      await expectFresh(page, 'Termin');
      if (end === 'away') {
        // the click away ends title and card – and creates nothing (D6)
        await page.mouse.click(x, (await hourY(page, '20:00')) + 6);
        await expect(card(page)).toHaveCount(0);
      } else await page.keyboard.press(end);
      await page.waitForTimeout(400);
      const made = await expectCreated(page, before, 1, `${end}: genau ein Element`);
      expect(made[0].title, `${end}: das unbenannte Element bleibt (V244)`).toBe('Neuer Termin');
      await closeAll(page);
      // Strg+Z: the creation goes in one step
      await page.keyboard.press('Control+z');
      await expectCreated(page, before, 0, `${end}: Strg+Z nimmt das Anlegen zurück`);
    }
  });

  test('„+ Termin“: um 10:00 11:00–12:00 im Abschnitt Vormittag; Umschalt+N 1 Termin, N 1 Aufgabe ganztägig; „+ Aufgabe“ öffnet die geschlossene Ablage über den Ablage-Schalter', async ({ page }) => {
    await scene(page);
    let before = await storedItems(page);
    // Zeitbereiche: the appointment keeps its clock time and stands in the section of that hour
    await headButton(page, 'Termin anlegen').click();
    const id = await expectFresh(page, 'Termin');
    const [ev] = await expectCreated(page, before, 1, 'ein Termin');
    expect(ev).toMatchObject({ date: '2026-10-09', start: '11:00', end: '12:00', kind: 'event' });
    expect(ev.timeRangeId, 'die Uhrzeit bleibt, kein Bereich').toBeUndefined();
    const sec = await boxOf(page.locator(`${CUR} [aria-label="Vormittag"]`).nth(4));
    const blk = await boxOf(item$(page, id));
    expect(blk.y >= sec.y - 1 && blk.y + blk.height <= sec.y + sec.height + 1, 'im Abschnitt Vormittag').toBe(true);
    await closeAll(page);
    // Umschalt+N: one appointment; N: one task all-day
    before = await storedItems(page);
    await page.keyboard.press('Shift+N');
    await expectFresh(page, 'Termin');
    await closeAll(page);
    await page.keyboard.press('n');
    await expectFresh(page, 'Aufgabe');
    await closeAll(page);
    const keys = await expectCreated(page, before, 2, 'je Taste ein Element');
    expect(keys.filter((i) => i.kind === 'event' && i.start === '11:00' && i.end === '12:00')).toHaveLength(1);
    expect(keys.filter((i) => !i.kind && i.date === '2026-10-09' && !i.start && !i.timeRangeId)).toHaveLength(1);
    // „+ Aufgabe“ with the tray closed: it opens on the toggle's way (the stored choice flips as the toggle's click does)
    await setTray(page, false);
    before = await storedItems(page);
    await headButton(page, 'Aufgabe anlegen').click();
    const tid = await expectFresh(page, 'Aufgabe');
    expect(await trayShown(page), 'die Ablage ist offen').toBe(true);
    await expect(page.locator(SCENE).getByRole('button', { name: 'Ablage einklappen' }).first()).toBeVisible();
    await expect(page.locator(`${SCENE} [data-calside="open"] [data-itemid="${tid}"], ${SCENE} [data-caltray="open"] [data-itemid="${tid}"]`).first()).toBeVisible();
    expect((await expectCreated(page, before, 1, 'eine Aufgabe in der Ablage'))[0]).toMatchObject({ week: W41, title: 'Neue Aufgabe' });
    await closeAll(page);
    // with a chosen item „+ Termin“ goes to its day (Wed 7) – the press keeps its card, then the card shows the new appointment
    before = await storedItems(page);
    await item$(page, 'ka-block').click();
    await expect(card(page)).toHaveAttribute('data-detailcard', 'ka-block');
    await headButton(page, 'Termin anlegen').click();
    const onDay = await expectFresh(page, 'Termin');
    expect((await expectCreated(page, before, 1, 'ein Termin am Tag des gewählten Kasterls'))[0]).toMatchObject({ id: onDay, date: '2026-10-07', start: '11:00', end: '12:00' });
    await closeAll(page);
  });

  test('„+ Termin“ um 10:20 → 11:00–12:00 und um 23:30 → 23:00–23:59 (die Dauer gekürzt, nie über Mitternacht)', async ({ page }) => {
    for (const [now, start, end] of [
      ['2026-10-09T10:20:00+02:00', '11:00', '12:00'],
      ['2026-10-09T23:30:00+02:00', '23:00', '23:59'],
    ] as const) {
      await fixClock(page, new Date(now).getTime());
      await scene(page);
      const before = await storedItems(page);
      await headButton(page, 'Termin anlegen').click();
      await expectFresh(page, 'Termin');
      const [ev] = await expectCreated(page, before, 1, `${now}: ein Termin`);
      expect(ev, now).toMatchObject({ date: '2026-10-09', start, end, kind: 'event' });
    }
  });

  // r14-kr2 (E57, L-78 with N310): the button stands there without pointing (before: invisible at rest, it came with hovering)
  test('„+ Aufgabe“ je Spaltengruppe der Ablage: ohne Zeigen sichtbar, mit fester Spalte; „Wochentage“: das Fach ist der Wochentag des Datums', async ({ page }) => {
    await scene(page, { weekdays: true });
    await hours(page);
    await setTray(page, true);
    const side = page.locator(`${SCENE} [data-calside="open"]`);
    test.skip((await side.count()) === 0, 'die Ablage steht hier nicht als Leiste');
    const add = side.getByRole('button', { name: 'Aufgabe in Sport anlegen' });
    const faceOpacity = () => add.evaluate((el) => Number(getComputedStyle(el.firstElementChild as Element).opacity));
    await page.mouse.move(900, 500);
    await expect(add).toBeVisible();
    expect(await faceOpacity(), 'in Ruhe sichtbar').toBe(1);
    const before = await storedItems(page);
    await add.click();
    await expectFresh(page, 'Aufgabe');
    await closeAll(page);
    expect((await expectCreated(page, before, 1, 'eine Aufgabe'))[0]).toMatchObject({ columnId: 'col-3', week: W41 });
    // a „Wochentage“ column (Sport, Mo–Fr): created on Tuesday the card says „Sport · Di“ – the date gives the compartment
    await item$(page, 'ka-block').click();
    await card(page).getByRole('button', { name: /^Spalte: / }).click();
    await page.getByRole('menuitemradio', { name: /^Sport/ }).click();
    await closeAll(page);
    await anlegenAmOrt(page, { x: await dayX(page, 'Di 6'), y: (await hourY(page, '13:00')) + 6 });
    await expectFresh(page, 'Termin');
    await expect(card(page).getByRole('button', { name: /^Spalte: Sport · Di/ })).toBeVisible();
  });
});

/** A tap through the touchscreen at a point. */
const tap = (page: Page, p: Point) => page.touchscreen.tap(p.x, p.y);

// r14-al2 (E51, E48; L-78 with N283 and N214-12): the preview „+ Aufgabe · Vormittag“ that a tap on it created became the ghost with
// the place, „Aufgabe“, „Termin“ and the column's chip – the second tap on a kind creates; the pair became the one „+“ with „Neu“
test.describe('Kalender iPad hoch (Touch): Fläche wählen, dann anlegen; das eine „+“', { tag: ['@ipad', '@kalender'] }, () => {
  test('erster Tipp ins Leere: der Geist am Ort; Tipp daneben → 0 Elemente; Tipp auf „Termin“ → 1 Element im Zustand nach dem Klick', async ({ page }) => {
    await scene(page, { width: 820, height: 1180 });
    const before = await storedItems(page);
    // Zeitbereiche: the place „Vormittag“, „Aufgabe“ fits
    const sp = await sectionPoint(page, 'Di 6', 'Vormittag');
    await tap(page, sp);
    await expect(preview(page)).toHaveCount(1);
    // r14-gl3 (G-E3, L-78 with N369): the ring says „Neuer Eintrag“, the place stays in the bar's name
    await expect(geistRing(page)).toContainText('Neuer Eintrag');
    await expect(preview(page)).toHaveAttribute('aria-label', 'Neu: Vormittag');
    await expect(geistArt(page)).toHaveAttribute('data-createkind', 'task');
    expect((await boxOf(geistArt(page))).height, 'die Knöpfe sind Touch-Ziele').toBeGreaterThanOrEqual(44);
    // a tap beside discards it – nothing is created
    const other = await sectionPoint(page, 'Mo 5', 'Abendaktivität');
    await tap(page, other);
    await expect(preview(page)).toHaveCount(0);
    await page.waitForTimeout(400);
    expect(await created(page, before), 'Tipp daneben: 0 Elemente').toHaveLength(0);
    // the hour grid: the place „15:00“, „Termin“ fits (R14-AL2-L1: it stands right); a tap on it creates
    await hours(page, true);
    const x = await dayX(page, 'Mo 5');
    await tap(page, { x, y: (await hourY(page, '15:00')) + 6 });
    // R14-GL3-G1 (Sammelrunde „schluss“): the iPad's day (107 px) holds „Neuer Eintrag · 15:00“ not in one line – the words over the
    // time, without the dot
    await expect(geistRing(page)).toContainText(/Neuer Eintrag\s+15:00/);
    await expect(geistArt(page)).toHaveAttribute('data-createkind', 'event');
    await legeAn(page, { touch: true });
    await expectFresh(page, 'Termin');
    const made = await expectCreated(page, before, 1, 'Tipp auf „Termin“: 1 Element');
    expect(made[0]).toMatchObject({ date: '2026-10-05', start: '15:00', end: '16:00', kind: 'event' });
  });

  // R13-KD4-B2: a long range name stands whole in a narrow day (up to three lines, before: „Nachmittag…“). r14-ak (E62, L-78 with N283;
  // before: R13-KD4-B1, R14-AL2-G1 – the ghost itself reached out below the all-day row): the ring stays in the row (36 px) with its
  // place, the bar hangs at it in its own layer over the grid; the row keeps its height
  test('R13-KD4-B1/B2: „Ganztägig“: der Ring in der Zeile, die Leiste daran über dem Raster, ein Tipp auf „Aufgabe“ legt an, das Raster steht; der lange Bereichsname ganz', async ({ page }) => {
    await scene(page, { width: 820, height: 1180 });
    const before = await storedItems(page);
    const sp = await sectionPoint(page, 'Mi 7', 'Nachmittagsschicht');
    await tap(page, sp);
    // r14-gl3 (G-E3, L-78 with N369): the ring says „Neuer Eintrag“ whole (before: the range's long name), the place stays in the
    // bar's name
    await expect(geistRing(page)).toContainText(shownTextPattern('Neuer Eintrag', false));
    await expect(preview(page)).toHaveAttribute('aria-label', 'Neu: Nachmittagsschicht');
    const text = geistRing(page).getByText(shownTextPattern('Neuer Eintrag', false));
    expect(await text.evaluate((el) => el.scrollHeight <= el.clientHeight + 1), 'die ganzen Worte, nicht gekürzt').toBe(true);
    await page.keyboard.press('Escape');
    await expect(preview(page)).toHaveCount(0);
    const grid = await boxOf(page.locator(CUR).last());
    const ap = await allDayPoint(page, 'Di 6');
    await tap(page, ap);
    await expect(preview(page)).toHaveAttribute('aria-label', 'Neu: Ganztägig');
    expect(Math.abs((await boxOf(page.locator(CUR).last())).y - grid.y), 'die Zeile behält ihre Höhe (das Raster steht)').toBeLessThanOrEqual(0.5);
    const row = await boxOf(page.locator(`${SCENE} [data-alldayrow]`).first());
    const ring = await boxOf(geistRing(page));
    expect(ring.y >= row.y - 0.5 && ring.y + ring.height <= row.y + row.height + 0.5, 'der Ring steht in der Zeile').toBe(true);
    await expect(geistRing(page)).toContainText('Neuer Eintrag');
    // „Aufgabe“ lies in the bar over the grid and takes the tap
    const task = await boxOf(geistArt(page, 'task'));
    const low = { x: task.x + task.width / 2, y: task.y + task.height / 2 };
    expect(await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('[data-createkind="task"]'), low), '„Aufgabe“ liegt oben').toBe(true);
    await page.waitForTimeout(400);
    await tap(page, low);
    await expectFresh(page, 'Aufgabe');
    const made = await expectCreated(page, before, 1, 'Tipp auf „Aufgabe“: 1 Element');
    expect(made[0]).toMatchObject({ date: '2026-10-06' });
    expect(made[0].timeRangeId, 'ganztägig').toBeUndefined();
  });

  test('das eine „+“: „Neu“ mit Spalte und Art – „Aufgabe“ ganztägig am Tag, „Termin“ zur nächsten vollen Stunde; kein Anlege-Knopf im Kopf', async ({ page }) => {
    await scene(page, { width: 820, height: 1180 });
    await expect(headButton(page, 'Termin anlegen')).toHaveCount(0);
    await expect(page.locator(`${SCENE} [data-createfab="pair"] [data-createfab="event"]`)).toHaveCount(0);
    const plus = page.locator(SCENE).getByRole('button', { name: 'Neu anlegen', exact: true });
    const before = await storedItems(page);
    for (const kind of ['task', 'event'] as const) {
      await plus.tap();
      const sheet = page.getByRole('dialog', { name: 'Neu' });
      await expect(sheet).toBeVisible();
      await sheet.locator(`[data-newkind="${kind}"]`).tap();
      await expectFresh(page, kind === 'task' ? 'Aufgabe' : 'Termin');
      await closeAll(page);
    }
    const made = await expectCreated(page, before, 2, 'je Knopf ein Element');
    expect(made.filter((i) => i.date === '2026-10-09' && !i.start && !i.timeRangeId && !i.kind), 'Aufgabe ganztägig heute').toHaveLength(1);
    expect(made.filter((i) => i.kind === 'event' && i.start === '11:00' && i.end === '12:00')).toHaveLength(1);
  });
});

test.describe('Kalender Handy (Touch): Fläche wählen, dann die Details-Seite mit markiertem Titel', { tag: ['@mobile', '@kalender'] }, () => {
  test('Tipp ins Leere zeigt den Geist, ein Tipp auf „Aufgabe“ öffnet die Details-Seite des Neuen mit markiertem Titel; das „+“ steht, die Kopf-Knöpfe nicht', async ({ page }) => {
    await scene(page, { width: 390, height: 844 });
    await expect(page.locator(SCENE).getByRole('button', { name: 'Neu anlegen', exact: true })).toHaveCount(1);
    await expect(page.locator(SCENE).getByRole('button', { name: 'Termin anlegen', exact: true }), 'kein Anlege-Knopf im Kopf').toHaveCount(0);
    const before = await storedItems(page);
    const head = await boxOf(page.locator(`${CUR} [aria-label^="Fr 9"]`).first());
    const sec = await boxOf(page.locator(`${CUR} [aria-label="Abendaktivität"]`).first());
    await tap(page, { x: head.x + head.width / 2, y: sec.y + sec.height - 12 });
    await expect(geistRing(page)).toContainText('Neuer Eintrag');
    await expect(preview(page)).toHaveAttribute('aria-label', 'Neu: Abendaktivität');
    await expect(geist(page)).toHaveCount(1);
    await legeAn(page, { kind: 'task', touch: true });
    const [made] = await expectCreated(page, before, 1, 'ein Element');
    await expect(page).toHaveURL(new RegExp(`/item/${made.id}`));
    const title = page.getByRole('textbox', { name: /Titel/ }).first();
    await expect(title).toBeFocused();
    await expect(title).toHaveValue('Neue Aufgabe');
    expect(await title.evaluate((el) => [(el as HTMLTextAreaElement).selectionStart, (el as HTMLTextAreaElement).selectionEnd])).toEqual([0, 'Neue Aufgabe'.length]);
  });
});

