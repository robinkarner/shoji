// Fläche wählen im Kalender (r14-al2; Auftrag runde14-1.0.2-teil-d Paket AL2, Abnahme (c) und (e); E51 mit E40 (1) und (4), E48;
// N283
// N214, N214-16
// SA-K4, SA-K5):
// - desktop (Maus): der erste Klick auf freie Fläche legt nichts an, er setzt den Geist (Kante accent durchgezogen, accentSoft, Ort)
//   mit „Aufgabe“, „Termin“ („Aufgabe“ immer links, R14-AL2-L1, N313) und dem Spalten-Chip; der zweite Klick auf „Termin“ legt einen Termin in
//   der Spalte des Chips an; der Chip öffnet die Spalten als Menü, die Wahl gilt sofort und für das nächste Anlegen; der
//   Ablage-Filter auf eine andere Spalte ändert die Spalte nicht; Esc und ein Klick daneben verwerfen (0 Elemente); Aufziehen legt
//   wie heute sofort an, in der zuletzt sichtbar gewählten Spalte; Knöpfe und Chip bleiben im Tag.
// - ipad (820, Touch): Tipp wählt, Tipp auf „Termin“ legt an; Knöpfe und Chip ≥ 44 px und lesbar; ein Weg je Bedienung – kein
//   Anlege-Knopf im Kopf (auch quer, 1366), nur das eine „+“, sein Blatt „Neu“ legt in der gewählten Spalte am Tag an.
// - mobile (390, Touch): Tipp wählt, Tipp auf „Aufgabe“ öffnet die Details-Seite des Neuen mit markiertem Titel; lesbar, 44 px.
// Nachbesserung (R14-AL2-B2, -G4): der Spaltenwechsel über den Chip auch mit dem Finger (iPad, Handy); das Menü steht neben Ring und
// Leiste, nie auf dem Ring.
// r14-ak (Paket AK, E62, Abnahme (c); R14-AL2-B1, -G1, -B6, -B7, -B8; L-78 mit N283): eine Form überall – der Ring in seinem Tag
// füllt nur freie Stücke, an ihm hängt in jeder Breite dieselbe Leiste mit beiden Wörtern und dem ganzen Spaltennamen (59 bzw. 91 px
// hoch, 156 bis 240 breit), ganz im Raum, ab 768 und quer ohne ein Element des eigenen Tags zu berühren, am Handy keins halb; an
// sechs Stellen in acht Fenstergrößen. Ring und Leiste gehen bei Rad mit Bewegung, Fenstergröße und Woche mit Taste, sie bleiben
// beim Rad ohne Bewegung. Überholt durch E62, der Schatten am Ring.
// Nachbesserung r14-ak: in jedem Bild eines Blätterns oder Wischens stehen Ring und Leiste am Platz oder sind beide weg (R14-AK-B1);
// der Ring ist immer zu sehen (B2); kein Fokusrahmen um den Tag (B5, G6); die Kante ist nur über Freiem voll, die Uhrzeit steht auch
// im schmalen Streifen (G1, G3); die Auslastung des Tags tritt zurück (G5).
// Clock: Fri 9 Oct 2026 10:00 (KW 41, fixtures.ts).

import type { Locator, Page } from '@playwright/test';

import { kalenderModus } from './ansicht';
import { boxOf, expect, gotoReady, mouseDrag, type Point, test, touchDrag } from './fixtures';
import { expectZusammenWeg, geist, geistArt, geistArten, geistRing, geistSpalte, lageDerFlaeche, legeAn, ueberdeckt } from './kalenderFlaeche';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';
import { byShownText, shownTextPattern } from './trennText';

const SEED = '/calendar?seed=42&weeks=2&cols=4&perCell=3';
const SCENE = '[data-tabscene="active"]';
const CUR = `${SCENE} [data-calpage="current"]`;
const W41 = '2026-W41';
const T = new Date('2026-10-09T10:00:00+02:00').getTime();

let n = 0;
const item = (id: string, columnId: string, title: string, extra: object = {}) => ({ id, title, columnId, week: W41, sortKey: `a${(++n).toString(36).padStart(2, '0')}`, createdAt: T, updatedAt: T, ...extra });
/**
 * A few items that keep most of the week free: a block on Wednesday, one all-day on Thursday; on Saturday – the middle day of the
 * phone's three – both, and a neighbour's block on Sunday.
 */
const ITEMS = [
  item('kf-block', 'col-1', 'Datenanalyse mit Anna', { date: '2026-10-07', start: '10:30', end: '11:30' }),
  item('kf-tray', 'col-3', 'Steuer machen'),
  item('kf-ganz', 'col-2', 'Geburtstag Lea', { date: '2026-10-08' }),
  item('kf-block2', 'col-1', 'Wocheneinkauf', { date: '2026-10-10', start: '10:30', end: '11:30' }),
  item('kf-ganz2', 'col-2', 'Geburtstag Jan', { date: '2026-10-10' }),
  item('kf-block3', 'col-3', 'Brunch', { date: '2026-10-11', start: '10:00', end: '11:00' }),
  // an evening on Thursday (R14-AK-B2: the strip over it at the window's foot)
  item('kf-abend', 'col-2', 'Chorprobe', { date: '2026-10-08', start: '19:00', end: '20:00' }),
];

/** The scene: the seed's columns and ranges, these items only. */
async function scene(page: Page, width = 1440, height = 900): Promise<void> {
  await page.setViewportSize({ width, height });
  await gotoReady(page, SEED);
  await page.evaluate(
    (items) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['items', 'recurrences', 'recurrence_days'], 'readwrite');
          tx.objectStore('items').clear();
          tx.objectStore('recurrences').clear();
          tx.objectStore('recurrence_days').clear();
          for (const r of items) tx.objectStore('items').put(r);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    ITEMS,
  );
  await gotoReady(page, '/calendar');
  await expect(page.locator(CUR).first()).toBeVisible({ timeout: 60_000 });
  await expect(page.locator(`${SCENE} [data-itemid="kf-block"]`).first()).toBeAttached();
}

type Stored = Record<string, unknown> & { id: string };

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

async function created(page: Page, before: readonly Stored[]): Promise<Stored[]> {
  const known = new Set(before.map((i) => i.id));
  return (await storedItems(page)).filter((i) => !known.has(i.id));
}

async function expectCreated(page: Page, before: readonly Stored[], count: number, message: string): Promise<Stored[]> {
  await expect.poll(async () => (await created(page, before)).length, { message }).toBe(count);
  return created(page, before);
}

const card = (page: Page) => page.locator(`${SCENE} [data-detailcard]`);

/** Esc until neither a title, a card nor a ghost is open. */
async function closeAll(page: Page): Promise<void> {
  for (let i = 0; i < 3 && ((await card(page).count()) > 0 || (await geist(page).count()) > 0); i++) await page.keyboard.press('Escape');
  await expect(card(page)).toHaveCount(0);
  await expect(geist(page)).toHaveCount(0);
  await page.waitForTimeout(450);
}

/** The x of a day's column (its header, „Di 6“). */
async function dayX(page: Page, label: string): Promise<number> {
  const b = await boxOf(page.locator(`${CUR} [aria-label^="${label}"]`).first());
  return b.x + b.width / 2;
}

/** A day's column box (its header's x and width). */
async function dayBox(page: Page, label: string): Promise<{ x: number; width: number }> {
  const b = await boxOf(page.locator(`${CUR} [aria-label^="${label}"]`).first());
  return { x: b.x, width: b.width };
}

/** A free point in a section of a day (Zeitbereiche): from the section's middle outwards. */
async function sectionPoint(page: Page, day: string, sectionName: string): Promise<Point> {
  const x = await dayX(page, day);
  const b = await boxOf(page.locator(`${CUR} [aria-label="${sectionName}"]`).first());
  const mid = b.y + b.height / 2;
  for (let d = 0; d < b.height / 2 - 8; d += 6) {
    for (const y of [mid + d, mid - d]) {
      if (await page.evaluate(({ px, py }) => !!document.elementFromPoint(px, py)?.closest('[data-calfree]'), { px: x, py: y })) return { x, y };
    }
  }
  throw new Error(`keine freie Stelle in ${sectionName} am ${day}`);
}

/** A free point in a day's all-day cell (the row's free strip, from its top). */
async function allDayPoint(page: Page, day: string): Promise<Point> {
  const x = await dayX(page, day);
  const row = await boxOf(page.locator(`${SCENE} [data-alldayrow]`).first());
  for (let y = row.y + 1; y < row.y + row.height - 1; y += 2) {
    if (await page.evaluate(({ px, py }) => !!document.elementFromPoint(px, py)?.closest('[data-calfree]'), { px: x, py: y })) return { x, y };
  }
  throw new Error(`keine freie Ganztägig-Zelle am ${day}`);
}

/** The y of the hour line `hh:mm` in the grid. */
async function hourY(page: Page, hhmm: string): Promise<number> {
  const [h, m] = hhmm.split(':').map(Number);
  const a = await boxOf(page.locator(SCENE).getByText(`${String(h).padStart(2, '0')}:00`, { exact: true }).first());
  const b = await boxOf(page.locator(SCENE).getByText(`${String(h + 1).padStart(2, '0')}:00`, { exact: true }).first());
  return a.y + a.height / 2 + ((b.y - a.y) * m) / 60;
}

/** The hour grid with 15:00 in the middle. */
async function hours(page: Page): Promise<void> {
  await kalenderModus(page, 'Stunden');
  const mid = page.locator(SCENE).getByText('15:00', { exact: true }).first();
  await expect(mid).toBeAttached();
  await page.waitForTimeout(300);
  await mid.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(300);
}

/** The tray shown as bar or open row. */
async function trayShown(page: Page): Promise<boolean> {
  return (await page.locator(`${SCENE} [data-calside="open"], ${SCENE} [data-caltray="open"]`).count()) > 0;
}

async function setTray(page: Page, open: boolean): Promise<void> {
  if ((await trayShown(page)) === open) return;
  await page.locator(SCENE).getByRole('button', { name: open ? 'Ablage ausklappen' : 'Ablage einklappen' }).first().click();
  await expect.poll(() => trayShown(page)).toBe(open);
  await page.waitForTimeout(350);
}

type Box = { x: number; y: number; width: number; height: number };
const apart = (a: Box, b: Box) => a.x + a.width <= b.x + 0.5 || b.x + b.width <= a.x + 0.5 || a.y + a.height <= b.y + 0.5 || b.y + b.height <= a.y + 0.5;

/** R14-AL2-G4: the column's menu stands beside ring and bar – the ring stays whole. */
async function expectApartFromGhost(page: Page, menu: Locator): Promise<void> {
  const m = await boxOf(menu);
  for (const part of [geistRing(page), geist(page)]) {
    const g = await boxOf(part);
    expect(apart(m, g), `das Menü (${Math.round(m.y)}) liegt nicht auf Ring und Leiste (${Math.round(g.y)}–${Math.round(g.y + g.height)})`).toBe(true);
  }
}

/** E62: the ring stands in its day, the bar in the room, its controls in the bar. */
async function expectInDay(page: Page, day: string): Promise<void> {
  const d = await dayBox(page, day);
  const r = await boxOf(geistRing(page));
  expect(r.x, 'der Ring beginnt im Tag').toBeGreaterThanOrEqual(d.x - 0.5);
  expect(r.x + r.width, 'der Ring endet im Tag').toBeLessThanOrEqual(d.x + d.width + 0.5);
  const { bar, room } = await lageDerFlaeche(page);
  expect(bar.left >= room.left - 0.5 && bar.right <= room.right + 0.5 && bar.top >= room.top - 0.5 && bar.bottom <= room.bottom + 0.5, 'die Leiste steht im Raum').toBe(true);
  for (const part of [geistArt(page, 'task'), geistArt(page, 'event'), geistSpalte(page)]) {
    const b = await boxOf(part);
    expect(b.x >= bar.left - 0.5 && b.x + b.width <= bar.right + 0.5 && b.y >= bar.top - 0.5 && b.y + b.height <= bar.bottom + 0.5, 'Knöpfe und Spalte stehen in der Leiste').toBe(true);
  }
}

/** What E62 asks of the ring and the bar at one place (`must`: 'untouched' – no element of its day touched; 'uncut' – none half). */
async function expectForm(page: Page, what: string, o: { touch: boolean; must: 'untouched' | 'uncut'; area?: Box }): Promise<void> {
  await expect(geist(page), `${what}: die Leiste steht`).toHaveCount(1);
  await expect(geistRing(page), `${what}: der Ring steht`).toHaveCount(1);
  // both words and the column's whole name, always
  await expect(geistArt(page, 'task'), what).toHaveText('Aufgabe');
  await expect(geistArt(page, 'event'), what).toHaveText('Termin');
  await expect(geistSpalte(page), what).toHaveText(shownTextPattern('Medizin'));
  expect(await geistSpalte(page).evaluate((el) => [...el.querySelectorAll('*')].every((e) => e.scrollWidth <= e.clientWidth + 1 || e.clientWidth === 0)), `${what}: der Name ganz`).toBe(true);
  const { bar, ring, ringSichtbar, room, items, fills } = await lageDerFlaeche(page);
  expect(ringSichtbar, `${what}: der Ring ist zu sehen`).toBeGreaterThanOrEqual(4);
  const at =`${what}: Ring ${JSON.stringify(ring)}, Leiste ${JSON.stringify(bar)}`;
  expect(Math.abs(bar.bottom - bar.top - (o.touch ? 91 : 59)), `${at}: Höhe`).toBeLessThanOrEqual(0.5);
  expect(Math.abs(bar.right - bar.left - Math.max(156, Math.min(240, ring.right - ring.left))), `${at}: Breite`).toBeLessThanOrEqual(1);
  expect(bar.left >= room.left - 0.5 && bar.right <= room.right + 0.5 && bar.top >= room.top - 0.5 && bar.bottom <= room.bottom + 0.5, `${at}: im Raum ${JSON.stringify(room)}`).toBe(true);
  expect(ueberdeckt(bar, ring), `${at}: neben dem Ring`).toBe(false);
  const apartY = Math.max(bar.top - ring.bottom, ring.top - bar.bottom);
  const apartX = Math.max(bar.left - ring.right, ring.left - bar.right);
  expect(Math.max(apartX, apartY), `${at}: 4 px am Ring`).toBeLessThanOrEqual(4.6);
  for (const i of items) {
    for (const f of fills) expect(ueberdeckt(f, i.box), `${at}: keine Fläche über „${i.id}“`).toBe(false);
    if (!i.own || !ueberdeckt(bar, i.box)) continue;
    expect(o.must, `${at}: berührt „${i.id}“ ${JSON.stringify(i.box)}`).toBe('uncut');
    const whole = i.box.left >= bar.left - 1 && i.box.right <= bar.right + 1 && i.box.top >= bar.top - 1 && i.box.bottom <= bar.bottom + 1;
    expect(whole, `${at}: deckt „${i.id}“ halb ${JSON.stringify(i.box)}`).toBe(true);
  }
  if (o.area) expect(ring.top >= o.area.y - 0.5 && ring.bottom <= o.area.y + o.area.height + 0.5, `${at}: der Ring in seinem Bereich`).toBe(true);
  if (o.touch) for (const part of [geistArt(page, 'task'), geistArt(page, 'event'), geistSpalte(page)]) await expectTouchZiel(part, 44, { name: what });
}

/** A free point of an area of a day, from its foot up. */
async function footPoint(page: Page, day: string, area: Box): Promise<Point> {
  const x = await dayX(page, day);
  for (let y = area.y + area.height - 1; y > area.y; y -= 1) {
    if (await page.evaluate(({ px, py }) => !!document.elementFromPoint(px, py)?.closest('[data-calfree]'), { px: x, py: y })) return { x, y };
  }
  throw new Error(`keine freie Stelle am ${day}`);
}

/**
 * E62: the one form at the six places in this window – a free range, a range with a block, „Ganztägig“ empty and full, „Stunden“ free
 * and 15 min before a block. `days`: the day with free room, the one with a block, the one with an all-day item.
 */
async function sechsStellen(page: Page, o: { touch: boolean; must: 'untouched' | 'uncut'; days: { free: string; block: string; full: string } }): Promise<void> {
  const size = page.viewportSize()!;
  const press = async (p: Point, what: string, area?: Box) => {
    if (o.touch) await page.touchscreen.tap(p.x, p.y);
    else await page.mouse.click(p.x, p.y);
    await expectForm(page, `${size.width} × ${size.height}, ${what}`, { ...o, area });
    await page.keyboard.press('Escape');
    await expect(geist(page)).toHaveCount(0);
    await expect(geistRing(page)).toHaveCount(0);
    if (o.touch) await page.waitForTimeout(400);
  };
  // the tray shut: at a smaller window it would lie over the first days as a drawer
  const shut = page.locator(SCENE).getByRole('button', { name: 'Ablage einklappen' }).first();
  if (await trayShown(page)) {
    if (o.touch) await shut.tap();
    else await shut.click();
    await expect.poll(() => trayShown(page)).toBe(false);
    await page.waitForTimeout(700);
  }
  await kalenderModus(page, 'Zeitbereiche');
  await page.waitForTimeout(600);
  // the body at its top (the hours before may have left it scrolled)
  await page.locator(`${CUR} [aria-label="Vormittag"]`).first().evaluate((el) => {
    for (let e: Element | null = el; e; e = e.parentElement) if (/(auto|scroll)/.test(getComputedStyle(e).overflowY)) e.scrollTop = 0;
  });
  await page.waitForTimeout(200);
  const morning = await boxOf(page.locator(`${CUR} [aria-label="Vormittag"]`).first());
  const noon = await boxOf(page.locator(`${CUR} [aria-label="Nachmittagsschicht"]`).first());
  await press(await footPoint(page, o.days.free, { ...noon, height: noon.height / 2 }), 'Bereich frei', noon);
  await press(await footPoint(page, o.days.block, morning), 'Bereich mit Block', morning);
  const row = await boxOf(page.locator(`${SCENE} [data-alldayrow]`).first());
  await press(await footPoint(page, o.days.free, row), 'Ganztägig leer', row);
  await press(await footPoint(page, o.days.full, row), 'Ganztägig belegt', row);
  await kalenderModus(page, 'Stunden');
  await page.waitForTimeout(400);
  const label = page.locator(SCENE).getByText('11:00', { exact: true }).first();
  await label.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(400);
  await press({ x: await dayX(page, o.days.free), y: (await hourY(page, '11:00')) + 4 }, 'Stunden frei');
  await press({ x: await dayX(page, o.days.block), y: (await hourY(page, '10:15')) + 3 }, 'Stunden 15 min vor einem Block');
}

test.describe('Kalender Maus: der erste Klick wählt die Fläche, der zweite legt an (E51, E40 (4))', { tag: ['@desktop', '@kalender'] }, () => {
  test('erster Klick legt nichts an: Geist mit Ort, „Aufgabe“, „Termin“ und Spalten-Chip, Kante accent durchgezogen; zweiter Klick auf „Termin“ legt einen Termin in der Spalte des Chips an', async ({ page }) => {
    await scene(page);
    const before = await storedItems(page);
    await clickAt(page, await sectionPoint(page, 'Di 6', 'Vormittag'));
    await expect(geist(page)).toHaveCount(1);
    await page.waitForTimeout(300);
    expect(await created(page, before), 'der erste Klick legt nichts an').toHaveLength(0);
    // r14-gl3 part A (G-E3, L-78 with N369, an exception of E31): the ring says „Neuer Eintrag“ – regular, no drawn cursor –,
    // the assistive name with the place and the day; the place stays in the bar's name
    await expect(geistRing(page)).toContainText('Neuer Eintrag');
    await expect(geistRing(page)).not.toContainText('Vormittag');
    const words = geistRing(page).getByText('Neuer Eintrag', { exact: true });
    await expect(words).toHaveAttribute('aria-label', 'Neuer Eintrag, Vormittag, Dienstag');
    expect(await words.evaluate((el) => getComputedStyle(el).fontWeight), 'normales Gewicht').toBe('400');
    await expect(geist(page), 'die Leiste ist die Gruppe mit dem Ort im Namen').toHaveAttribute('aria-label', 'Neu: Vormittag');
    // the ring: a solid 2-px edge (accent) on accentWash (r14-fa, ME3), without a shadow; the bar lifted as a menu (E62)
    const edge = await geistRing(page).evaluate((el) => {
      const s = getComputedStyle(el);
      return { style: s.borderTopStyle, width: s.borderTopWidth, shadow: s.boxShadow !== 'none' };
    });
    expect(edge).toEqual({ style: 'solid', width: '2px', shadow: false });
    expect(await geist(page).evaluate((el) => getComputedStyle(el).boxShadow !== 'none')).toBe(true);
    // E62 „Grenze zum Pop-up“: no focus of its own
    expect(await geist(page).evaluate((el) => el.contains(document.activeElement))).toBe(false);
    // in a range the task fits, both kinds there („Aufgabe“ left), the chip with the first visible column
    await expect(geistArt(page)).toHaveAttribute('data-createkind', 'task');
    expect(await geistArten(page)).toEqual(['task', 'event']);
    await expect(geistArt(page, 'event')).toBeVisible();
    await expect(geistSpalte(page)).toHaveAccessibleName('Spalte: Interessen/Projekte');
    await expectInDay(page, 'Di 6');
    await legeAn(page, { kind: 'event' });
    const [made] = await expectCreated(page, before, 1, 'der zweite Klick legt genau ein Element an');
    expect(made).toMatchObject({ kind: 'event', title: 'Neuer Termin', date: '2026-10-06', timeRangeId: 'tr-vormittag', columnId: 'col-1' });
    await expect(geist(page), 'nach dem Anlegen ist die Wahl weg').toHaveCount(0);
    await expect(card(page)).toHaveAttribute('data-detailcard', made.id);
  });

  test('Spaltenwechsel über den Chip: Menü mit einer Ebene, die Wahl gilt sofort und bleibt für das nächste Anlegen', async ({ page }) => {
    await scene(page);
    const before = await storedItems(page);
    const p = await sectionPoint(page, 'Mo 5', 'Vormittag');
    await page.mouse.click(p.x, p.y);
    await geistSpalte(page).click();
    const menu = page.getByRole('menu', { name: 'Spalte' });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('menuitemradio')).toHaveCount(4);
    // R14-AL2-G4: the menu stands beside the whole ghost (4 px), never on its ring
    await expectApartFromGhost(page, menu);
    await menu.getByRole('menuitemradio', { name: /^Sport/ }).click();
    await expect(menu).toHaveCount(0);
    await expect(geist(page), 'die Wahl im Menü verwirft den Geist nicht').toHaveCount(1);
    await expect(geistSpalte(page)).toHaveAccessibleName('Spalte: Sport');
    await legeAn(page);
    const [first] = await expectCreated(page, before, 1, 'ein Element');
    expect(first).toMatchObject({ columnId: 'col-3', timeRangeId: 'tr-vormittag', date: '2026-10-05' });
    expect(first.kind, 'im Bereich „Aufgabe“').toBeUndefined();
    await closeAll(page);
    // the next place offers the column chosen last
    await clickAt(page, await sectionPoint(page, 'Di 6', 'Vormittag'));
    await expect(geistSpalte(page)).toHaveAccessibleName('Spalte: Sport');
  });

  test('der Ablage-Filter auf eine andere Spalte ändert die Spalte nicht (N214-16); „+ Aufgabe“ zeigt dann alle Spalten der Ablage', async ({ page }) => {
    await scene(page);
    await setTray(page, true);
    await page.locator(SCENE).locator('[data-calside="open"] [data-trayfilter]').first().click();
    await page.getByRole('menu', { name: 'Ablage filtern' }).getByRole('menuitemradio', { name: 'Nur Medizin', exact: true }).click();
    const before = await storedItems(page);
    const p = await sectionPoint(page, 'Mo 5', 'Vormittag');
    await page.mouse.click(p.x, p.y);
    await expect(geistSpalte(page), 'die Spalte kommt nicht aus dem Filter').toHaveAccessibleName('Spalte: Interessen/Projekte');
    await legeAn(page);
    expect((await expectCreated(page, before, 1, 'ein Element'))[0].columnId).toBe('col-1');
    await closeAll(page);
    // „+ Aufgabe“ in the head (mouse): in the tray, the column not the filter's – the filter shows all, the new item is in sight
    await page.locator(SCENE).getByRole('button', { name: 'Aufgabe anlegen', exact: true }).first().click();
    const made = await expectCreated(page, before, 2, 'zwei Elemente');
    const tray = made.find((i) => !i.date);
    expect(tray?.columnId).toBe('col-1');
    await expect(page.locator(`${SCENE} [data-calside="open"] [data-itemid="${tray?.id}"]`).first()).toBeVisible();
  });

  test('Esc und ein Klick daneben verwerfen die Wahl – 0 Elemente (E40 (1), D6)', async ({ page }) => {
    await scene(page);
    const before = await storedItems(page);
    const p = await sectionPoint(page, 'Mo 5', 'Vormittag');
    await page.mouse.click(p.x, p.y);
    await expect(geist(page)).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(geist(page)).toHaveCount(0);
    await page.mouse.click(p.x, p.y);
    await expect(geist(page)).toHaveCount(1);
    const other = await sectionPoint(page, 'Fr 9', 'Abendaktivität');
    await page.mouse.click(other.x, other.y);
    await expect(geist(page), 'ein Klick daneben verwirft nur').toHaveCount(0);
    await page.waitForTimeout(400);
    expect(await created(page, before)).toHaveLength(0);
  });

  // R14-AL2-L1 (N313, L-78): before, „Termin“ stood left in „Stunden“
  test('Stunden: der Geist nennt die Uhrzeit, „Aufgabe“ links, „Termin“ passt; Aufziehen legt wie heute sofort einen Termin in der zuletzt gewählten Spalte an', async ({ page }) => {
    await scene(page);
    await hours(page);
    const before = await storedItems(page);
    const x = await dayX(page, 'Mo 5');
    await page.mouse.click(x, (await hourY(page, '15:00')) + 6);
    await expect(geistRing(page)).toContainText(/Neuer Eintrag\s*·\s*15:00/);
    await expect(geistArt(page), 'an einer Uhrzeit passt der Termin').toHaveAttribute('data-createkind', 'event');
    expect(await geistArten(page), '„Aufgabe“ links, auch in „Stunden“').toEqual(['task', 'event']);
    await expectInDay(page, 'Mo 5');
    // the chip's choice is remembered …
    await geistSpalte(page).click();
    await page.getByRole('menu', { name: 'Spalte' }).getByRole('menuitemradio', { name: /^Medizin/ }).click();
    await page.keyboard.press('Escape');
    await expect(geist(page)).toHaveCount(0);
    // … and the pull creates at once (no ghost) in that column over the drawn time
    await mouseDrag(page, { x, y: (await hourY(page, '17:00')) + 2 }, { x, y: (await hourY(page, '18:30')) + 2 });
    const [made] = await expectCreated(page, before, 1, 'der Zug legt sofort an');
    expect(made).toMatchObject({ kind: 'event', date: '2026-10-05', start: '17:00', end: '18:30', columnId: 'col-2' });
    await expect(geist(page)).toHaveCount(0);
  });

  // E62 (R14-AL2-B1, -G1, -B6, -B7; before: the ghost inside its range and row, with parts left out where they were low)
  test('eine Form an sechs Stellen (1440, 1024): beide Wörter und die Spalte, der Ring füllt nur Freies, die Leiste berührt kein Element des Tags', async ({ page }) => {
    await scene(page);
    await waehleMedizin(page);
    for (const [w, h] of [
      [1440, 900],
      [1024, 768],
    ]) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(700);
      await sechsStellen(page, { touch: false, must: 'untouched', days: { free: 'Di 6', block: 'Mi 7', full: 'Do 8' } });
    }
  });

  test('Verwerfen (E62): Ring und Leiste gehen zusammen bei Rad mit Bewegung, Fenstergröße und Woche mit Taste; sie bleiben beim Rad ohne Bewegung', async ({ page }) => {
    await scene(page);
    const gone = async (why: string) => {
      await expect(geist(page), why).toHaveCount(0);
      await expect(geistRing(page), why).toHaveCount(0);
    };
    const stands = async (why: string) => {
      await expect(geist(page), why).toHaveCount(1);
      await expect(geistRing(page), why).toHaveCount(1);
    };
    // the ranges fill the window: the wheel turns, nothing scrolls – the place stays
    const p = await sectionPoint(page, 'Mo 5', 'Nachmittagsschicht');
    await clickAt(page, p);
    await stands('gewählt');
    await page.mouse.wheel(0, 240);
    await page.waitForTimeout(400);
    await stands('das Rad allein, wenn nichts scrollt, verwirft nicht');
    // another window size
    await page.setViewportSize({ width: 1400, height: 900 });
    await gone('Fenstergröße');
    // another week by the key
    await clickAt(page, await sectionPoint(page, 'Mo 5', 'Nachmittagsschicht'));
    await stands('gewählt');
    await page.keyboard.press('ArrowRight');
    await gone('Woche mit Taste');
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(700);
    // „Stunden“ scrolls: the wheel over the grid
    await hours(page);
    const at = { x: await dayX(page, 'Mo 5'), y: (await hourY(page, '15:00')) + 6 };
    await clickAt(page, at);
    await stands('gewählt');
    await page.mouse.move(at.x + 400, at.y);
    await page.mouse.wheel(0, 120);
    await gone('Rad mit Bewegung');
    // the place in „Ganztägig“ goes with it too (the grid moved under its bar)
    await clickAt(page, await allDayPoint(page, 'Di 6'));
    await stands('gewählt');
    await page.mouse.move(at.x + 400, at.y);
    await page.mouse.wheel(0, 120);
    await gone('Rad mit Bewegung („Ganztägig“)');
  });

  // r14-gl9 (GL9 Anf. 1, GPV2): „T“ am Ring beginnt den Titel eines Eintrags dort (anlegen-tippen.spec.ts) und blättert nicht mehr –
  // geblättert wird über dem Ring nur noch mit den Pfeilen (vorher hier auch mit „t“)
  test('Blättern (R14-AK-B1): in jedem Bild bei → und ← stehen Ring und Leiste am Platz oder sind beide weg', async ({ page }) => {
    await scene(page);
    for (const key of ['ArrowRight', 'ArrowLeft', 'ArrowRight']) {
      // the shown week's Tuesday and its „Vormittag“ (KW 41 or 42)
      const day = (await page.locator(`${CUR} [aria-label^="Di 6"]`).count()) > 0 ? 'Di 6' : 'Di 13';
      await clickAt(page, await sectionPoint(page, day, 'Vormittag'));
      await expect(geist(page)).toHaveCount(1);
      await page.waitForTimeout(200);
      await expectZusammenWeg(page, key, () => page.keyboard.press(key));
      await expect(page.locator(`${CUR} [aria-label^="${day}"]`), `${key}: die Woche wechselt`).toHaveCount(0);
      await page.waitForTimeout(500);
    }
  });

  test('gewählt: kein Fokusrahmen um den Tag nach Esc (R14-AK-B5, G6); die Auslastung des Tags tritt zurück und kommt wieder (G5)', async ({ page }) => {
    await scene(page);
    const loads = (day: string) =>
      page.evaluate(
        ({ cur, label }) => {
          const x = document.querySelector(`${cur} [aria-label^="${label}"]`)!.getBoundingClientRect();
          return [...document.querySelectorAll(`${cur} [data-sectionload], ${cur} [data-loadtext]`)]
            .filter((e) => {
              const r = e.getBoundingClientRect();
              return r.left >= x.left - 1 && r.right <= x.right + 1;
            })
            .map((e) => getComputedStyle(e).opacity);
        },
        { cur: CUR, label: day },
      );
    expect((await loads('Mi 7')).length, 'am Mittwoch ist etwas geplant').toBeGreaterThan(0);
    const p = await sectionPoint(page, 'Mi 7', 'Nachmittagsschicht');
    await clickAt(page, p);
    await expect(geist(page)).toHaveCount(1);
    expect(new Set(await loads('Mi 7')), 'die Auslastung dieses Tags').toEqual(new Set(['0']));
    expect(new Set(await loads('Do 8')), 'die des Nachbartags bleibt').toEqual(new Set(['1']));
    await page.keyboard.press('Escape');
    await expect(geist(page)).toHaveCount(0);
    expect(new Set(await loads('Mi 7')), 'nach Esc wieder da').toEqual(new Set(['1']));
    // the day's press surface keeps the focus, the browser would frame it after the key
    for (const again of [false, true]) {
      if (again) await clickAt(page, p);
      const frame = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        return { free: el?.dataset.calfree !== undefined, outline: el ? getComputedStyle(el).outlineStyle : 'none' };
      });
      expect(frame, again ? 'mit der nächsten Wahl' : 'nach Esc').toEqual({ free: true, outline: 'none' });
    }
  });

  test('zwei schnelle Drücke auf „Aufgabe“ legen genau ein Element an; ein Druck auf das Element unter dem Ring geht an das Element', async ({ page }) => {
    await scene(page);
    const before = await storedItems(page);
    await clickAt(page, await sectionPoint(page, 'Mo 5', 'Vormittag'));
    const b = await boxOf(geistArt(page, 'task'));
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    await page.waitForTimeout(600);
    expect(await created(page, before), 'genau ein Element').toHaveLength(1);
    await closeAll(page);
    // „Stunden“, 15 min before the block: the ring's edge lies over it, the press takes the block; a press on the free head keeps the ring
    await hours(page);
    await page.locator(SCENE).getByText('11:00', { exact: true }).first().evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(300);
    const at = { x: await dayX(page, 'Mi 7'), y: (await hourY(page, '10:15')) + 3 };
    await clickAt(page, at);
    await expect(geistRing(page)).toHaveCount(1);
    await clickAt(page, at);
    await expect(geistRing(page), 'ein Druck auf die freie Fläche im Ring hält die Wahl').toHaveCount(1);
    const block = await boxOf(page.locator(`${CUR} [data-itemid="kf-block"]`).first());
    const ring = await boxOf(geistRing(page));
    expect(ring.y + ring.height, 'der Ring reicht über den Block').toBeGreaterThan(block.y + 8);
    // R14-AK-G1, G3 (N224): the time stands in the free strip above the block, whole; the edge is
    // full in the accent only there, over the block quiet
    // r14-gl3 (G-E3, L-78 with N369): „Neuer Eintrag · 10:15“ – the words with the time small behind them, whole
    await expect(geistRing(page)).toContainText(/Neuer Eintrag\s*·\s*10:15/);
    const time = await geistRing(page)
      .getByText(/Neuer Eintrag\s*·\s*10:15/)
      .evaluate((el) => ({ cut: el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight + 1, bottom: el.getBoundingClientRect().bottom }));
    expect(time.cut, 'Worte und Uhrzeit ganz').toBe(false);
    expect(time.bottom, 'über dem Block').toBeLessThanOrEqual(block.y + 1);
    const edge = await geistRing(page).evaluate((el) => {
      const full = el.nextElementSibling as HTMLElement;
      const r = full.getBoundingClientRect();
      return { quiet: getComputedStyle(el).borderTopColor, full: getComputedStyle(full.firstElementChild!).borderTopColor, top: r.top, bottom: r.bottom };
    });
    expect(edge.quiet, 'über dem Block leiser').not.toBe(edge.full);
    expect(Math.abs(edge.top - ring.y), 'volle Kante ab dem Kopf des Rings').toBeLessThanOrEqual(0.5);
    expect(Math.abs(edge.bottom - block.y), 'bis zum Block').toBeLessThanOrEqual(1);
    await clickAt(page, { x: block.x + 30, y: block.y + 8 });
    await expect(geist(page), 'der Druck daneben verwirft die Wahl').toHaveCount(0);
    await expect(card(page), 'und wählt das Element').toHaveAttribute('data-detailcard', 'kf-block');
  });
});

/** A tap through the touchscreen at a point. */
const tap = (page: Page, p: Point) => page.touchscreen.tap(p.x, p.y);
/** A mouse click at a point. */
function clickAt(page: Page, p: Point): Promise<void> {
  return page.mouse.click(p.x, p.y);
}
/** Why a wrapping place may be narrower than 120 px: the ring stands in its day column (at the iPad upright about 108 px). */
const IN_DAY = { pruefung: 'breite' as const, grund: 'der Ring steht in seiner Tagesspalte (iPad hoch etwa 108 px, R13-KD4-B2)' };
/** Why a wrapping column name may be narrower than 120 px: the bar is 156 px wide, 108 of them the name's (E62). */
const IN_BAR = { pruefung: 'breite' as const, grund: 'die Leiste ist 156 px breit, davon 108 für den Namen (E62)' };

/** The column „Medizin“ chosen last (a one-line name: the bar's plain height). */
async function waehleMedizin(page: Page): Promise<void> {
  const p = await sectionPoint(page, (await page.locator(`${CUR} [aria-label^="Di 6"]`).count()) > 0 ? 'Di 6' : 'Fr 9', 'Nachmittagsschicht');
  const touch = await page.evaluate(() => navigator.maxTouchPoints > 0);
  if (touch) await tap(page, p);
  else await clickAt(page, p);
  if (touch) {
    await page.waitForTimeout(400);
    await geistSpalte(page).tap();
    await page.getByRole('menu', { name: 'Spalte' }).getByRole('menuitemradio', { name: /^Medizin/ }).tap();
    await page.waitForTimeout(400);
  } else {
    await geistSpalte(page).click();
    await page.getByRole('menu', { name: 'Spalte' }).getByRole('menuitemradio', { name: /^Medizin/ }).click();
  }
  await expect(geistSpalte(page)).toHaveAccessibleName('Spalte: Medizin');
  await page.keyboard.press('Escape');
  await expect(geist(page)).toHaveCount(0);
  await page.waitForTimeout(400);
}

/** R14-AK-B1 at the touch: a long swipe begun on the ring pages and lets go of the place, a short one springs back and does too. */
async function wischen(page: Page, day: string, range: string): Promise<void> {
  const head = page.locator(`${CUR} [aria-label^="${day}"]`);
  for (const px of [40, 300]) {
    await tap(page, await sectionPoint(page, day, range));
    await expect(geist(page)).toHaveCount(1);
    await page.waitForTimeout(500);
    const r = await boxOf(geistRing(page));
    const from = { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    // the short one lets the finger rest at its end (no fling)
    await expectZusammenWeg(page, `${px} px`, () => touchDrag(page, from, { x: from.x - Math.min(px, from.x - 10), y: from.y }, { steps: 12, during: () => page.waitForTimeout(px < 100 ? 250 : 0) }), 900);
    await expect(head, px < 100 ? 'das kurze Wischen springt zurück' : 'das lange blättert').toHaveCount(px < 100 ? 1 : 0);
    expect(await created(page, await storedItems(page))).toHaveLength(0);
  }
}

test.describe('Kalender iPad hoch (Touch): Tipp wählt, Tipp legt an; ein Weg je Bedienung (E51, SA-K4)', { tag: ['@ipad', '@kalender'] }, () => {
  test('Tipp wählt die Fläche, der Chip wechselt die Spalte mit dem Finger, Tipp auf „Termin“ legt dort an; Knöpfe und Chip ≥ 44 px, im Tag, lesbar', async ({ page }) => {
    await scene(page, 820, 1180);
    const before = await storedItems(page);
    await tap(page, await sectionPoint(page, 'Di 6', 'Nachmittagsschicht'));
    await expect(geist(page)).toHaveCount(1);
    await page.waitForTimeout(300);
    expect(await created(page, before), 'der erste Tipp legt nichts an').toHaveLength(0);
    await expectInDay(page, 'Di 6');
    await expectTouchZiel(geistArt(page, 'task'), 44, { name: '„Aufgabe“ am Geist' });
    await expectTouchZiel(geistArt(page, 'event'), 44, { name: '„Termin“ am Geist' });
    await expectTouchZiel(geistSpalte(page), 44, { name: 'Spalten-Chip am Geist' });
    // r14-gl3 (G-E3, L-78 with N369): the ring says „Neuer Eintrag“ (before: the long range name), the place stays in the bar's
    // name; a word too long for the day breaks at its syllables (soft hyphens, r13-si1) – found by its shown text
    await expect(geistRing(page)).toContainText(shownTextPattern('Neuer Eintrag', false));
    await expect(geist(page)).toHaveAttribute('aria-label', 'Neu: Nachmittagsschicht');
    await expectLesbar(byShownText(geistRing(page), 'Neuer Eintrag'), { name: 'Worte im Ring', ausnahme: IN_DAY });
    await expectLesbar(geistArt(page, 'task').getByText('Aufgabe'), { name: '„Aufgabe“' });
    await expectLesbar(geistArt(page, 'event').getByText('Termin'), { name: '„Termin“' });
    // R14-AL2-B8: the column's name whole, broken after „/“ („Interessen/“, „Projekte“) – never inside a word; its name for
    // assistive technology stays the plain one
    const spalte = await expectLesbar(byShownText(geistSpalte(page), 'Interessen/Projekte'), { name: 'Spalte in der Leiste', ausnahme: IN_BAR });
    expect(spalte.lines, '„Interessen/“ | „Projekte“').toBe(2);
    // a long name presses neither the swatch nor ˅ together
    expect((await boxOf(geistSpalte(page).locator('svg').first())).width, '˅ steht ganz').toBeCloseTo(12, 0);
    await expect(geistSpalte(page)).toHaveAccessibleName('Spalte: Interessen/Projekte');
    // R14-AL2-B2: the chip with the finger – its menu (rows 44 px), a row, the choice at once
    await page.waitForTimeout(400);
    await geistSpalte(page).tap();
    const menu = page.getByRole('menu', { name: 'Spalte' });
    await expect(menu).toBeVisible();
    await expectApartFromGhost(page, menu);
    const sport = menu.getByRole('menuitemradio', { name: /^Sport/ });
    await expectTouchZiel(sport, 44, { name: 'Zeile „Sport“ im Spalten-Menü' });
    await sport.tap();
    await expect(menu).toHaveCount(0);
    await expect(geistSpalte(page)).toHaveAccessibleName('Spalte: Sport');
    await legeAn(page, { kind: 'event', touch: true });
    const [made] = await expectCreated(page, before, 1, 'der zweite Tipp legt genau ein Element an');
    expect(made).toMatchObject({ kind: 'event', date: '2026-10-06', timeRangeId: 'tr-nachmittag', columnId: 'col-3' });
  });

  // R14-GL3-B1, G1 (Sammelrunde „schluss“ of Los 1.1-GL): in „Stunden“ a narrow day broke „Neuer Eintrag · 15:00“ after the dot – it
  // hung at a line's end or start. One rule now: all in one line, else „Neuer Eintrag“ over „15:00“ without the dot
  // (core spotRingWordings); the desktop keeps one line (the case „Stunden“ above)
  test('Stunden, schmaler Tag (820 und 1180 × 820): „Neuer Eintrag · 15:00“ nur in einer Zeile, sonst „Neuer Eintrag“ über „15:00“ ohne Punkt', async ({ page }) => {
    for (const [w, h] of [
      [820, 1180],
      [1180, 820],
    ] as const) {
      await scene(page, w, h);
      await hours(page);
      await tap(page, { x: await dayX(page, 'Mo 5'), y: (await hourY(page, '15:00')) + 6 });
      await expect(geist(page)).toHaveCount(1);
      const shown = await geistRing(page)
        .getByText(/Eintrag/)
        .first()
        .evaluate((el) => {
          const lh = parseFloat(getComputedStyle(el).lineHeight);
          return { text: (el as HTMLElement).innerText.replace(/­/g, ''), lines: Math.round(el.getBoundingClientRect().height / lh) };
        });
      if (shown.text.includes('·')) expect(shown.lines, `${w}: alles in einer Zeile`).toBe(1);
      else expect(shown.text, `${w}: „Neuer Eintrag“ über „15:00“ (oder eine der kürzeren Fassungen)`).toMatch(/^(Neuer Eintrag(\n15:00)?|15:00)$/);      expect(shown.text, `${w}: nie ein Punkt am Zeilenrand`).not.toMatch(/·\n|\n·/);    }
  });

  test('eine Form an sechs Stellen (820, 1180 × 820, 780 × 820): beide Wörter und die Spalte, 91 px hoch, kein Element des Tags berührt (E62)', async ({ page }) => {
    test.setTimeout(180_000);
    await scene(page, 820, 1180);
    await waehleMedizin(page);
    for (const [w, h] of [
      [820, 1180],
      [1180, 820],
      [780, 820],
    ]) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(700);
      await sechsStellen(page, { touch: true, must: 'untouched', days: { free: 'Di 6', block: 'Mi 7', full: 'Do 8' } });
    }
  });

  test('Wischen ab dem Ring (R14-AK-B1): in jedem Bild am Platz oder beide weg, die Woche blättert; ein kurzes Wischen, das zurückspringt, verwirft auch', async ({ page }) => {
    await scene(page, 820, 1180);
    await wischen(page, 'Mi 7', 'Nachmittagsschicht');
  });

  test('kein Anlege-Knopf im Kopf, nur das eine „+“; „Neu“ legt in der gewählten Spalte am Tag an (Abnahme e)', async ({ page }) => {
    await scene(page, 820, 1180);
    const sc = page.locator(SCENE);
    await expect(sc.getByRole('button', { name: 'Aufgabe anlegen', exact: true })).toHaveCount(0);
    await expect(sc.getByRole('button', { name: 'Termin anlegen', exact: true })).toHaveCount(0);
    await expect(page.locator(`${SCENE} [data-createfab="event"]`), 'kein Paar mehr').toHaveCount(0);
    const plus = sc.getByRole('button', { name: 'Neu anlegen', exact: true });
    await expect(plus).toHaveCount(1);
    const before = await storedItems(page);
    await plus.tap();
    const sheet = page.getByRole('dialog', { name: 'Neu' });
    await expect(sheet).toBeVisible();
    await sheet.getByRole('button', { name: 'Sport', exact: true }).tap();
    await sheet.locator('[data-newkind="event"]').tap();
    const [made] = await expectCreated(page, before, 1, 'ein Termin');
    expect(made).toMatchObject({ kind: 'event', columnId: 'col-3', date: '2026-10-09', start: '11:00', end: '12:00' });
    // across (1366 × 1024, the widest head): still no create button in the head
    await page.setViewportSize({ width: 1366, height: 1024 });
    await page.waitForTimeout(500);
    await expect(sc.getByRole('button', { name: 'Termin anlegen', exact: true })).toHaveCount(0);
    await expect(sc.getByRole('button', { name: 'Neu anlegen', exact: true })).toHaveCount(1);
  });
});

test.describe('Kalender Handy (Touch): Tipp wählt, Tipp auf „Aufgabe“ öffnet die Details-Seite (E51)', { tag: ['@mobile', '@kalender'] }, () => {
  test('eine Form an sechs Stellen (390, 360, quer 844 × 390): beide Wörter und die Spalte, 91 px hoch, kein Element halb gedeckt (E62)', async ({ page }) => {
    test.setTimeout(180_000);
    await scene(page, 390, 844);
    await waehleMedizin(page);
    for (const [w, h] of [
      [390, 844],
      [360, 800],
    ]) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(700);
      // the middle day of three has the block and the all-day item: no room beside it
      await sechsStellen(page, { touch: true, must: 'uncut', days: { free: 'Fr 9', block: 'Sa 10', full: 'Sa 10' } });
    }
    // across: the week; no element of its own day touched
    await page.setViewportSize({ width: 844, height: 390 });
    await page.waitForTimeout(700);
    await sechsStellen(page, { touch: true, must: 'untouched', days: { free: 'Di 6', block: 'Mi 7', full: 'Do 8' } });
  });

  test('Wischen ab dem Ring (R14-AK-B1, 390): in jedem Bild am Platz oder beide weg; kurz springt zurück und verwirft auch', async ({ page }) => {
    await scene(page, 390, 844);
    await wischen(page, 'Sa 10', 'Nachmittagsschicht');
  });

  test('quer (844 × 390, R14-AK-B2): der Streifen über einem Block am Fensterrand – der Ring bleibt zu sehen, mit seiner Leiste', async ({ page }) => {
    await scene(page, 390, 844);
    await page.setViewportSize({ width: 844, height: 390 });
    await page.waitForTimeout(700);
    const block = page.locator(`${CUR} [data-itemid="kf-abend"]`).first();
    // the block's top 8 px above the window's foot: only the strip over it is in sight, its range's free room lies under the window
    const at = async () => (await boxOf(block)).y;
    const scrollBy = (dy: number) =>
      block.evaluate((el, d) => {
        for (let e: Element | null = el; e; e = e.parentElement) if (/(auto|scroll)/.test(getComputedStyle(e).overflowY)) return void (e.scrollTop += d);
      }, dy);
    const gap = async () => page.viewportSize()!.height - (await at());
    for (let i = 0; i < 4 && Math.abs((await gap()) - 8) > 1; i++) {
      await scrollBy(8 - (await gap()));
      await page.waitForTimeout(300);
      // nothing left to scroll: the window ends there instead (the ranges follow its height, so once more)
      if (Math.abs((await gap()) - 8) > 1) await page.setViewportSize({ width: 844, height: Math.round((await at()) + 8) });
      await page.waitForTimeout(500);
    }
    const foot = page.viewportSize()!.height;
    const y = (await at()) - 3;
    expect(y, 'der Streifen liegt am Fensterrand').toBeGreaterThan(foot - 14);
    await tap(page, { x: await dayX(page, 'Do 8'), y });
    await expect(geist(page)).toHaveCount(1);
    const { ring, ringSichtbar, bar } = await lageDerFlaeche(page);
    expect(ringSichtbar, `der Ring ${JSON.stringify(ring)} ist zu sehen`).toBeGreaterThanOrEqual(4);
    expect(Math.max(ring.top - bar.bottom, bar.left - ring.right, ring.left - bar.right), 'die Leiste hängt am Ring').toBeLessThanOrEqual(8.6);
  });

  test('Tipp wählt die Fläche; Knöpfe und Chip lesbar und ≥ 44 px; der Chip wechselt die Spalte; „Aufgabe“ öffnet die Details-Seite des Neuen mit markiertem Titel', async ({ page }) => {
    await scene(page, 390, 844);
    const before = await storedItems(page);
    const head = await boxOf(page.locator(`${CUR} [aria-label^="Fr 9"]`).first());
    const sec = await boxOf(page.locator(`${CUR} [aria-label="Vormittag"]`).first());
    await tap(page, { x: head.x + head.width / 2, y: sec.y + 30 });
    await expect(geist(page)).toHaveCount(1);
    await expect(geistRing(page)).toContainText('Neuer Eintrag');
    await expect(geist(page)).toHaveAttribute('aria-label', 'Neu: Vormittag');
    await expectTouchZiel(geistArt(page, 'task'), 44, { name: '„Aufgabe“ am Geist (Handy)' });
    await expectTouchZiel(geistSpalte(page), 44, { name: 'Spalten-Chip am Geist (Handy)' });
    // E62 (R14-AL2-B7): both words on the phone too, the column's name whole
    await expect(geistArt(page, 'event')).toHaveAccessibleName('Termin in Interessen/Projekte anlegen');
    await expectLesbar(geistArt(page, 'task').getByText('Aufgabe'), { name: '„Aufgabe“ (Handy)' });
    await expectLesbar(geistArt(page, 'event').getByText('Termin'), { name: '„Termin“ (Handy)' });
    await expectLesbar(byShownText(geistSpalte(page), 'Interessen/Projekte'), { name: 'Spalte in der Leiste (Handy)', ausnahme: IN_BAR });
    // R14-AL2-B2: the chip with the finger on the phone – its menu beside the ghost, a row, the choice at once
    await page.waitForTimeout(400);
    await geistSpalte(page).tap();
    const menu = page.getByRole('menu', { name: 'Spalte' });
    await expect(menu).toBeVisible();
    const medizin = menu.getByRole('menuitemradio', { name: /^Medizin/ });
    await expectTouchZiel(medizin, 44, { name: 'Zeile „Medizin“ im Spalten-Menü (Handy)' });
    await medizin.tap();
    await expect(menu).toHaveCount(0);
    await expect(geistSpalte(page)).toHaveAccessibleName('Spalte: Medizin');
    await legeAn(page, { kind: 'task', touch: true });
    const [made] = await expectCreated(page, before, 1, 'ein Element');
    expect(made.columnId, 'in der Spalte des Chips').toBe('col-2');
    await expect(page).toHaveURL(new RegExp(`/item/${made.id}`));
    const title = page.getByRole('textbox', { name: /Titel/ }).first();
    await expect(title).toBeFocused();
    await expect(title).toHaveValue('Neue Aufgabe');
  });
});
