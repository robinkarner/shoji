// Lesbarkeit und Touch-Ziele im Kalender am Touch (Paket r13-t4; Auftrag runde13-harness2, Paket T4, Anf. 2; Analyse2 §3 Hebel 4,
// G2 Hebel 4). The measuring helper tests/web/lesbarkeit.ts at the four geometry findings of Los M, iPad upright 820 × 1180 and
// phone 390 × 844 (touch):
// - R13-KD3-B3: the sheet of a 30-min block with a 120-character title – the field wide enough (≥ 120 px), ≥ 8 characters a line,
//   no word cut in the middle, nothing cut (before the fix: 44 px, 23 lines of about six letters). Phone: the double tap writes
//   in the block, same rules. R14-GF6-G1/B1/G2: at the iPad (820 upright, 1180 across) the title is written in the card's head –
//   the same rules there.
// - R13-KD4-B2: the touch preview in a time range at the iPad upright names the range whole („+ Aufgabe · Nachmittagsschicht“;
//   before: „Nachmittag…“, line clamp 2).
// - R13-KD4-B1: the preview in „Ganztägig“ is a full touch target (≥ 44 px; before: 31 px in a 35-px cell).
// - R13-KD3-B6: the card's time menu names every range whole beside its short span (before: „Nachmittagssch…“ beside 13:00–17:00).
// All four were fixed when this spec was written (KD3-B3 and B6 in the Nachbesserung of r13-kd3, KD4-B1 and B2 in the collected
// round after r13-kd6b), so none of their cases carries test.fail; the error seeds that bring them back are in
// docs/nachweise/runde13/r13-t4/saat/. The helper found R13-T4-X1 (a word cut in the preview); r13-si1 fixed it (the range's name
// breaks at its syllables with soft hyphens, „Nachmittags-|schicht“): its case runs without test.fail, the KD4-B2 case checks the
// word split again (L-78). The preview's text holds soft hyphens: it is found with trennText (byShownText, shownTextPattern).
// Exceptions only per case with their reason (Anf. 1): a preview stands in its day column – at the iPad upright 99 px wide, so a
// wrapping preview text is narrower than 120 px by design (R13-KD4-B2: up to three lines).

import type { Page } from '@playwright/test';

import { kalenderModus } from './ansicht';
import { boxOf, expect, gotoReady, type Point, test } from './fixtures';
import { geistArt, geistRing } from './kalenderFlaeche';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';
import { byShownText, shownTextPattern } from './trennText';

const SEED = '/calendar?seed=42&weeks=2&cols=4&perCell=3';
const SCENE = '[data-tabscene="active"]';
const CUR = `${SCENE} [data-calpage="current"]`;
const W41 = '2026-W41';
const T = new Date('2026-10-09T10:00:00+02:00').getTime();
/** 120 characters (R13-KD3-B3, the same title as kalender-klick-karte). */
const LONG_TITLE = 'Anrufen bei der Hausverwaltung wegen der Heizung im Stiegenhaus. Danach gleich den Termin beim Zahnarzt auf Montag legen';

let n = 0;
const item = (id: string, columnId: string, title: string, extra: object = {}) => ({ id, title, columnId, week: W41, sortKey: `a${(++n).toString(36).padStart(2, '0')}`, createdAt: T, updatedAt: T, ...extra });
/** A 30-min block with the long title on Wednesday and on Friday (the phone's day), one item in a range; Tuesday stays free. */
/** R14-GF6-B1/G2: the Prüfer's title at the iPad across – „Hausverwaltung“ is wider than 94 px, the field broke it without a hyphen. */
const HOUSE_TITLE = 'Hausverwaltung anrufen wegen Heizung im Stiegenhaus';
const ITEMS = [
  item('lb-long', 'col-2', LONG_TITLE, { date: '2026-10-07', start: '09:00', end: '09:30' }),
  item('lb-phone', 'col-2', LONG_TITLE, { date: '2026-10-09', start: '09:00', end: '09:30' }),
  item('lb-section', 'col-3', 'Paket abholen', { date: '2026-10-08', timeRangeId: 'tr-nachmittag' }),
  item('lb-house', 'col-1', HOUSE_TITLE, { date: '2026-10-05', timeRangeId: 'tr-vormittag' }),
];

/** The scene: the seed's columns and ranges, these items only, at the given viewport (touch from the project). */
async function scene(page: Page, width: number, height: number): Promise<void> {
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
}

const item$ = (page: Page, id: string) => page.locator(`${SCENE} [data-itemid="${id}"]`).filter({ visible: true }).first();
const card = (page: Page) => page.locator(`${SCENE} [data-detailcard]`);
const preview = (page: Page) => page.locator(`${SCENE} [data-createspot]`);
const tap = (page: Page, p: Point) => page.touchscreen.tap(p.x, p.y);

/**
 * r14-ka1 (E14; L-78): the phone starts with three days – the phone's cases read the day view, as they were laid out (a tap: the
 * ghost-click shield).
 */
async function dayView(page: Page): Promise<void> {
  const day = page.locator(SCENE).getByRole('button', { name: 'Tag', exact: true });
  await day.tap();
  await expect(day).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(400);
}

/** The hour grid (a tap: a click within 700 ms of a tap elsewhere is swallowed as a ghost click). */
async function hours(page: Page, shown: string): Promise<void> {
  // r14-ka1 (requirement 5; L-78): in the head where it has room, on the phone in the menu „Ansicht“ (a tap at the touch)
  await kalenderModus(page, 'Stunden');
  await expect(item$(page, shown)).toBeVisible();
  await page.waitForTimeout(300);
}

/** A tap on an item a little below its top, on the title. */
async function tapItem(page: Page, id: string): Promise<Point> {
  const b = await boxOf(item$(page, id));
  const p = { x: b.x + Math.min(24, b.width / 3), y: b.y + Math.min(10, b.height / 2) };
  await tap(page, p);
  return p;
}

/** The x of a day's column (its header, „Di 6“). */
async function dayX(page: Page, label: string): Promise<number> {
  const b = await boxOf(page.locator(`${CUR} [aria-label^="${label}"]`).first());
  return b.x + b.width / 2;
}

/** A free point in a section of a day (Zeitbereiche): from the section's bottom upwards. */
async function sectionPoint(page: Page, day: string, sectionName: string): Promise<Point> {
  const x = await dayX(page, day);
  const b = await boxOf(page.locator(`${CUR} [aria-label="${sectionName}"]`).first());
  for (let y = b.y + b.height - 8; y > b.y + 8; y -= 6) {
    if (await page.evaluate(({ px, py }) => !!document.elementFromPoint(px, py)?.closest('[data-calfree]'), { px: x, py: y })) return { x, y };
  }
  throw new Error(`keine freie Stelle in ${sectionName} am ${day}`);
}

/** A free point in a day's all-day cell. */
async function allDayPoint(page: Page, day: string): Promise<Point> {
  const x = await dayX(page, day);
  const head = await boxOf(page.locator(`${CUR} [aria-label^="${day}"]`).first());
  for (let y = head.y + head.height + 4; y < head.y + head.height + 60; y += 4) {
    if (await page.evaluate(({ px, py }) => !!document.elementFromPoint(px, py)?.closest('[data-calfree]'), { px: x, py: y })) return { x, y };
  }
  throw new Error(`keine freie Ganztägig-Zelle am ${day}`);
}

/** The text in the ring (r14-ak, E62: the ring names the place, the bar holds the kinds; r13-si1: words with soft hyphens). */
const previewText = (page: Page, text: string) => byShownText(geistRing(page), text);
/**
 * r14-gl3 part A (G-E3; L-78 with N369, an exception of E31): the ring says „Neuer Eintrag“ – the place's name („Nachmittagsschicht“,
 * „Ganztägig“) stays in the bar's name „Neu: …“. The cases below read these words as they read the place's before.
 */
const RING_WORDS = 'Neuer Eintrag';
/** The preview shows `text` (soft hyphens allowed). */
const previewShows = (text: string) => shownTextPattern(text, false);

/** Why a wrapping preview may be narrower than 120 px: it stands in its day column (R13-KD4-B2: up to three lines there). */
const PREVIEW_IN_DAY = { pruefung: 'breite', grund: 'die Vorschau steht am Ort in ihrer Tagesspalte; schmale Tage brechen ihren Text in bis zu drei Zeilen (R13-KD4-B2)' } as const;

test.describe('Lesbarkeit iPad hoch (Touch 820): Blatt, Vorschau, Zeit-Menü', { tag: ['@ipad', '@kalender'] }, () => {
  // R14-GF6-G1 (N214-5 „im Vortag“): the 99-px day cannot give a readable field – the title is written in the card's head (before:
  // a sheet over the neighbouring days, R13-KD3-B3); the same rules there
  test('R13-KD3-B3: the title of a 30-min block with 120 characters is readable – field ≥ 120 px, ≥ 8 characters a line, no word cut, nothing cut', async ({ page }) => {
    await scene(page, 820, 1180);
    await hours(page, 'lb-long');
    await tapItem(page, 'lb-long');
    const field = card(page).locator('[data-cardtitle="field"] textarea');
    await expect(field).toBeFocused();
    await expect(field).toHaveValue(LONG_TITLE);
    const m = await expectLesbar(field, { name: 'Titel des 30-min-Blocks im Kopf der Karte' });
    expect(m.lines, 'zwei Sätze in wenigen Zeilen').toBeLessThanOrEqual(8);
    await expectTouchZiel(page.locator(`${CUR} [aria-label="Ende ändern"][data-calhandle="shown"]`), 44, { name: 'Griff „Ende ändern“' });
  });

  // r14-al2 (E51; L-78 with N283): the preview „+ Aufgabe · Nachmittagsschicht“ became the ghost – the place in words, „Aufgabe“ and
  // „Termin“ as its touch targets (before: the preview itself, a tap on it created)
  test('R13-KD4-B2: the ghost in a time range names the range whole at the iPad upright; its kinds are touch targets', async ({ page }) => {
    await scene(page, 820, 1180);
    await tap(page, await sectionPoint(page, 'Mi 7', 'Nachmittagsschicht'));
    await expect(geistRing(page)).toContainText(previewShows(RING_WORDS));
    await expect(preview(page)).toHaveAttribute('aria-label', 'Neu: Nachmittagsschicht');
    await expectLesbar(previewText(page, RING_WORDS), { name: 'Ort im Zeitbereich', ausnahme: PREVIEW_IN_DAY });
    await expectTouchZiel(geistArt(page, 'task'), 44, { name: '„Aufgabe“ im Zeitbereich' });
    await expectTouchZiel(geistArt(page, 'event'), 44, { name: '„Termin“ im Zeitbereich' });
  });

  // R13-T4-X1 (found by this helper; fixed by r13-si1): in the 85-px preview the range's name broke inside the word without a
  // hyphen („Nachmittags|schicht“, hyphens manual) – now it breaks at a soft hyphen (Anf. 3: „kein Wort mitten getrennt“)
  test('R13-T4-X1: the range name in the preview at the iPad upright is not cut inside a word', async ({ page }) => {
    await scene(page, 820, 1180);
    await tap(page, await sectionPoint(page, 'Mi 7', 'Nachmittagsschicht'));
    await expect(geistRing(page)).toContainText(previewShows(RING_WORDS));
    await expectLesbar(previewText(page, RING_WORDS), { name: 'Ort im Zeitbereich', ausnahme: PREVIEW_IN_DAY, timeout: 1000 });
  });

  // r14-ak (E62, L-78 with N283; before: the compact form with the symbols alone): the ring in the row names the place, the bar at it
  // holds both words
  test('R13-KD4-B1: the place in „Ganztägig“: its kinds are full touch targets (≥ 44 px) with their words, the place named', async ({ page }) => {
    await scene(page, 820, 1180);
    await tap(page, await allDayPoint(page, 'Di 6'));
    await expect(preview(page)).toHaveAttribute('aria-label', 'Neu: Ganztägig');
    await expectLesbar(previewText(page, RING_WORDS), { name: 'Ort in „Ganztägig“' });
    await expectLesbar(geistArt(page, 'task').getByText('Aufgabe'), { name: '„Aufgabe“ in „Ganztägig“' });
    await expectTouchZiel(geistArt(page, 'task'), 44, { name: '„Aufgabe“ in „Ganztägig“' });
    await expectTouchZiel(geistArt(page, 'event'), 44, { name: '„Termin“ in „Ganztägig“' });
  });

  test('R13-KD3-B6: the card’s time menu names every range whole beside its span; its entries are touch targets', async ({ page }) => {
    await scene(page, 820, 1180);
    await tapItem(page, 'lb-section');
    await expect(card(page)).toHaveAttribute('data-detailcard', 'lb-section');
    const chip = card(page).getByRole('button', { name: /^Zeit: Nachmittagsschicht/ });
    await chip.tap();
    const menu = page.getByRole('menu', { name: 'Zeit' });
    await expect(menu).toBeVisible();
    for (const name of ['Vormittag', 'Nachmittagsschicht', 'Abendaktivität']) {
      await expectLesbar(menu.getByText(name, { exact: true }), { name: `Zeit-Menü „${name}“` });
      await expectTouchZiel(page.getByRole('menuitemradio', { name: new RegExp(`^${name}`) }), 44, { name: `Zeit-Menü „${name}“` });
    }
  });
});

// R14-GF6-B1, G2 (Prüfung 1 and the design review of r14-gf6; Los rule 4: the iPad across 1180 × 820 is a format of the Los): the
// day there gave the sheet 94 px and broke „Hausverwaltun|g“ and „Steuererklärun|g“ without a hyphen. A field narrower than the
// readability rule (120 px) or than the title's widest word is never opened in the day: the title is written in the card's head.
test.describe('Lesbarkeit iPad quer (Touch 1180): der Titel nie schmaler als 120 px, kein Wort mitten getrennt', { tag: ['@ipad', '@kalender'] }, () => {
  test('R14-GF6-B1/G2: a range item and the 30-min block with long titles – readable in the card’s head, the item in its day', async ({ page }) => {
    await scene(page, 1180, 820);
    // Zeitbereiche, Monday: the title of the Prüfer's probe
    await tapItem(page, 'lb-house');
    const field = card(page).locator('[data-cardtitle="field"] textarea');
    await expect(field).toBeFocused();
    await expect(field).toHaveValue(HOUSE_TITLE);
    await expectLesbar(field, { name: 'langer Titel im Zeitbereich (1180 quer)' });
    await expect(page.locator(`${CUR} [data-blockedit]`), 'kein Blatt im Tag oder darüber hinaus').toHaveCount(0);
    const mon = await boxOf(page.locator(`${CUR} [aria-label^="Mo 5"]`).first());
    const house = await boxOf(item$(page, 'lb-house'));
    expect(house.x + house.width, 'das Kasterl bleibt im Montag').toBeLessThanOrEqual(mon.x + mon.width + 0.5);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(card(page)).toHaveCount(0);
    await page.waitForTimeout(450);
    // the hour grid: the 120 characters of the 30-min block
    await hours(page, 'lb-long');
    await tapItem(page, 'lb-long');
    const long = card(page).locator('[data-cardtitle="field"] textarea');
    await expect(long).toBeFocused();
    await expect(long).toHaveValue(LONG_TITLE);
    const m = await expectLesbar(long, { name: '30-min-Block (1180 quer)' });
    expect(m.lines, 'zwei Sätze in wenigen Zeilen').toBeLessThanOrEqual(8);
    await expectTouchZiel(page.locator(`${CUR} [aria-label="Ende ändern"][data-calhandle="shown"]`), 44, { name: 'Griff „Ende ändern“ (1180 quer)' });
  });
});

test.describe('Lesbarkeit Handy (Touch 390): Blatt und Vorschau', { tag: ['@mobile', '@kalender'] }, () => {
  test('R13-KD3-B3 at the phone: the double tap writes the 120 characters readable in the 30-min block', async ({ page }) => {
    await scene(page, 390, 844);
    await dayView(page);
    await hours(page, 'lb-phone');
    const at = await tapItem(page, 'lb-phone');
    await page.waitForTimeout(80);
    await tap(page, at);
    const field = page.locator(`${SCENE} [data-itemid="lb-phone"] textarea`);
    await expect(field).toBeFocused();
    await expect(field).toHaveValue(LONG_TITLE);
    await expectLesbar(field, { name: 'Blatt des 30-min-Blocks (Handy)' });
  });

  test('R13-KD4-B1/B2 at the phone: the previews in a time range and in „Ganztägig“ are readable touch targets', async ({ page }) => {
    await scene(page, 390, 844);
    await dayView(page);
    // r14-al2 (E51; L-78 with N283): the ghost – the place in words, its kinds the touch targets
    await tap(page, await sectionPoint(page, 'Fr 9', 'Nachmittagsschicht'));
    await expect(geistRing(page)).toContainText(previewShows(RING_WORDS));
    await expectLesbar(previewText(page, RING_WORDS), { name: 'Ort im Zeitbereich (Handy)' });
    await expectTouchZiel(geistArt(page, 'task'), 44, { name: '„Aufgabe“ im Zeitbereich (Handy)' });
    await page.keyboard.press('Escape');
    await expect(preview(page)).toHaveCount(0);
    await page.waitForTimeout(400);
    await tap(page, await allDayPoint(page, 'Fr 9'));
    // r14-ak (E62): the ring in the all-day row names the place, the bar at it holds both words and the column
    await expect(preview(page)).toHaveAttribute('aria-label', 'Neu: Ganztägig');
    await expectLesbar(previewText(page, RING_WORDS), { name: 'Ort in „Ganztägig“ (Handy)' });
    await expectTouchZiel(geistArt(page, 'event'), 44, { name: '„Termin“ in „Ganztägig“ (Handy)' });
    await expectLesbar(geistArt(page, 'event').getByText('Termin'), { name: '„Termin“ in „Ganztägig“ (Handy)' });
  });
});
