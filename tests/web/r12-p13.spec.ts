// r12s/p13 (Robin N038 point 6: „in kategorie spalte anlegbar ordung: im extremfall will er seine 5 arbeitstage (mo, di,...)
// anlegen also dann je in einer woche 5 kästcehn … seitlich links dezente kleine beschriftungen an box. schieben natürlich als
// box behandeln und bearbeiten/erstellen lassen sich die wieder unter bearbeiten“; N042 „einfach so machen wie ich beschrieben
// habe“): compartments of a column in the real browser.
// - Mouse 1440: „Bearbeiten“ → a cell's „Fächer“ field → template Mo–Fr: every cell of the column shows five frames with their
//   names; a card dragged into „Di“ gets Tuesday of its week, stands in that frame and is on Tuesday in the calendar; removing
//   „Di“ (asked first: „1 Element bleibt in der Zelle“) leaves the card in the cell with its date; undo brings the compartment back.
// - Out of a compartment straight down into the room below the frames: „ohne Fach“ (P13-B1) – the date goes, the toast says so
//   („Aus Fach „Di“ genommen · Datum entfernt“, requirement 9a), undo gives it back.
// - Renaming a compartment that holds dated cards asks first (requirement 9b): „Fach vom Wochentag lösen“ keeps the date.
// - r12fs/fs2 (Robin N056 points 5 and 7): no „+“ in a frame any more – a double click on an empty one creates in „Allgemein“; the
//   keyboard drag goes through the compartments; frames are quiet hollows (fill, no visible edge); „Allgemein“ over the whole
//   width, no room at rest („+ Element“ 6 px under the last frame); the band „Allgemein“ only in the drag's target cell.
// - Phone 390, touch: compartments made in the column manager of the settings; a card held and dragged into „Di“ gets Tuesday
//   (r14-ks: by its body – the grip is gone);
//   the frames are hollows with no „+“ (r12fs/fs2).
// - Phone landing without a jump (P13-B6): an undated card into „Mi“ (it gains its date line) and back below the frames (it loses
//   it, 9a) – sampled right before each paint: the gap already had the landed height, nothing grows or moves after the commit.
// - Look: frames and names in Lite and Deep (@visual, new baselines – the compartments are new).
// - r12fs/fs4 (Robin N056 points 6–8; FS-E6, FS-E7): the compartments are edited from a row under the heads, only in the mode (no
//   cell says „Fächer“ any more, „+ Element“ in the mode ends only the mode); the window opens under its button at the top, the
//   same wherever the board stands; „Alle entfernen“ asks and puts every card in „Allgemein“ in its board order, undo restores
//   compartments and places exactly; the single and the template question say „kommen nach „Allgemein““. The openers of the
//   older cases use the button under the head now (their „Fächer“ field in the cell is gone); the case P13-B8 („the window does
//   not cover the field“) became „the window opens under the head's button“.

import type { CDPSession, Page } from '@playwright/test';

import { fertigKnopf, spaltenBearbeitenUmschalten } from './ansicht';
import { boxOf, centerOf, CLICK_HOLD_MS, expect, gotoReady, holdUntilLifted, mouseDrag, onScreen, SEED_COLUMNS, test, timedMouse, type Point, timingBound, TIMING_TWINS } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const W41 = '2026-W41'; // the suite's fixed week: Mo 5 … So 11 Oct 2026
const MONDAY = '2026-10-05';
const TUESDAY = '2026-10-06';
const WEDNESDAY = '2026-10-07';
const SATURDAY = '2026-10-10';
// r13-gk3 (SPEZ N187 §3.3): on through the menu „Ansicht“, off with „Fertig“ – `editButton` is „Fertig“ (only while the mode runs)
const editButton = (page: Page) => fertigKnopf(page);
const toast = (page: Page) => page.getByRole('alert');

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const center = (b: Box): Point => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

/** Id of the column with this name (its head carries it). */
async function columnId(page: Page, name: string): Promise<string> {
  const id = await page.locator(`${SCENE} [data-colhead]`).filter({ hasText: name }).first().getAttribute('data-colhead');
  expect(id, `column ${name}`).toBeTruthy();
  return id!;
}

/** One item as stored (IndexedDB `boardy`, store `items`). */
async function storedItem(page: Page, id: string): Promise<Record<string, unknown> | undefined> {
  return page.evaluate(
    (itemId) =>
      new Promise<Record<string, unknown> | undefined>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const get = db.transaction('items', 'readonly').objectStore('items').get(itemId);
          get.onsuccess = () => {
            db.close();
            resolve(get.result as Record<string, unknown> | undefined);
          };
          get.onerror = () => reject(get.error);
        };
      }),
    id,
  );
}

/** Every stored item (id, column, date, title). */
async function allItems(page: Page): Promise<{ id: string; columnId: string; date?: string; title: string }[]> {
  return page.evaluate(
    () =>
      new Promise<{ id: string; columnId: string; date?: string; title: string }[]>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const get = db.transaction('items', 'readonly').objectStore('items').getAll();
          get.onsuccess = () => {
            db.close();
            resolve(get.result as { id: string; columnId: string; date?: string; title: string }[]);
          };
          get.onerror = () => reject(get.error);
        };
      }),
  );
}

/** Frames of a cell: `data-slotframe="<week>/<column>/<compartment>"` with the compartment's name and rectangle. */
async function frames(page: Page, week: string, colId: string): Promise<{ id: string; label: string; box: Box }[]> {
  return page.evaluate(
    ({ scene, prefix }) =>
      [...document.querySelectorAll(`${scene} [data-slotframe^="${prefix}"]`)].map((el) => {
        const r = el.getBoundingClientRect();
        // r13-u7: a „Wochentage“ frame carries the row's date („Di 6.“) – these cases name the compartment by its day
        return { id: (el.getAttribute('data-slotframe') ?? '').split('/')[2], label: (el.textContent ?? '').trim().replace(/ \d+\.$/, ''), box: { x: r.left, y: r.top, w: r.width, h: r.height } };
      }),
    { scene: SCENE, prefix: `${week}/${colId}/` },
  );
}

async function frameBox(page: Page, week: string, colId: string, label: string): Promise<Box> {
  const f = (await frames(page, week, colId)).find((x) => x.label === label);
  expect(f, `frame ${label}`).toBeTruthy();
  return f!.box;
}

/**
 * The column's button in the compartments row under its head (r12fs/fs4; only in the edit mode). r13-fk1 (FK1-E1): the left half
 * „Fächer“ of the column's cell, the right half „Kategorien“ opens the categories (until r13-fk1 one button „Fächer und Kategorien“).
 */
const slotsButton = (page: Page, name: string) => page.locator(SCENE).getByRole('button', { name: `Fächer von „${name}“ bearbeiten`, exact: true });
/** The text of the half „Fächer“ of a column's cell (r13-fk1: the cell holds both halves). */
const slotsHalf = (page: Page, columnId: string) => page.locator(`${SCENE} [data-headslots="${columnId}"] [data-headpart="slots"]`);

/**
 * FS4-FAECHER-KOPF-B1: the button fills its cell – its box is the cell's, and a press on every pixel row of the cell (middle of
 * its width) lands on the button, its edges included. r13-fk1: the half „Fächer“ fills the cell's height, every pixel row in the
 * middle of the half presses it.
 */
async function expectButtonFillsCell(page: Page, name: string, columnId: string): Promise<void> {
  const cell = await boxOf(page.locator(`${SCENE} [data-headslots="${columnId}"]`));
  const button = slotsButton(page, name);
  const b = await boxOf(button);
  expect(Math.abs(b.y - cell.y) + Math.abs(b.height - cell.height), `${name}: the button is as high as its cell`).toBeLessThanOrEqual(0.5);
  const missed = await button.evaluate((el, c) => {
    const rows: number[] = [];
    for (let y = Math.ceil(c.y + 0.5); y <= c.y + c.height - 0.5; y++) {
      const at = document.elementFromPoint(c.x, y);
      if (!at || !el.contains(at)) rows.push(y);
    }
    return rows;
  }, { x: b.x + b.width / 2, y: cell.y, height: cell.height });
  expect(missed, `${name}: every pixel row of the cell presses the button`).toEqual([]);
}

/**
 * „Bearbeiten“ → the column's „Fächer“ button under its head → the kind „Wochentage“ → a template → „Fertig“ (dialog and mode).
 * r13-u7: the template is a quick choice of „Wochentage“ (U7 requirement 1, 2); `own` switches the kind to „Eigene“ after it
 * (the same names, bound to no day – the cases of the name fields). r13-g2 (G2-E1): choosing „Wochentage“ lays out Mo–Fr at once,
 * so only „Mo–So“ still needs its template.
 */
async function makeCompartments(page: Page, name: string, template: 'Mo–Fr' | 'Mo–So' = 'Mo–Fr', own = false): Promise<void> {
  await spaltenBearbeitenUmschalten(page);
  await page.waitForTimeout(300);
  await slotsButton(page, name).click();
  const dialog = page.getByRole('dialog', { name: /^Fächer · / });
  await expect(dialog).toHaveAccessibleName(`Fächer · ${name}`);
  await dialog.getByRole('radio', { name: 'Wochentage' }).click();
  await expect(toast(page)).toContainText('Fächer: Wochentage');
  if (template === 'Mo–So') {
    await dialog.getByRole('button', { name: 'Vorlage Mo–So' }).click();
    await expect(toast(page)).toContainText('Fächer Mo–So');
  }
  if (own) {
    await dialog.getByRole('radio', { name: 'Eigene' }).click();
    await dialog.getByRole('button', { name: 'Wechseln' }).click();
    await expect(toast(page)).toContainText('Fächer: Eigene');
  }
  await dialog.getByRole('button', { name: 'Fertig' }).click();
  await expect(dialog).toHaveCount(0);
  await spaltenBearbeitenUmschalten(page);
  await page.waitForTimeout(500);
}

/** A card of the current week in column `name` (fully in view, away from the edges), its id and rectangle. */
async function cardIn(page: Page, name: string, opts: { undated?: boolean } = {}): Promise<{ id: string; box: Box; title: string }> {
  const colX = await boxOf(page.locator(`${SCENE} [data-colhead]`).filter({ hasText: name }).first());
  const found = await page.evaluate(
    ({ scene, week, x0, x1, undated }) => {
      const row = document.querySelector(`${scene} [data-boardweek="${week}"]`);
      if (!row) return null;
      for (const el of row.querySelectorAll('[data-itemid][data-inline="1"]')) {
        const r = el.getBoundingClientRect();
        const cx = r.left + r.width / 2;
        if (cx < x0 || cx > x1 || r.top < 150 || r.bottom > innerHeight - 120) continue;
        const label = el.getAttribute('aria-label') ?? '';
        // a dated card names its day after the title (cardA11yLabel: „Titel, Di …“; r14-gf9, N220: today and tomorrow „heute“,
        // „morgen“)
        if (undated && /, (Mo|Di|Mi|Do|Fr|Sa|So|heute|morgen)\b/.test(label)) continue;
        return { id: el.getAttribute('data-itemid') ?? '', box: { x: r.left, y: r.top, w: r.width, h: r.height }, title: label.split(',')[0] };
      }
      return null;
    },
    { scene: SCENE, week: W41, x0: colX.x, x1: colX.x + colX.width, undated: !!opts.undated },
  );
  expect(found, `a card of ${name} in view`).not.toBeNull();
  return found!;
}

async function cardBox(page: Page, id: string): Promise<Box> {
  const b = await boxOf(page.locator(`${SCENE} [data-itemid="${id}"][data-inline="1"]`));
  return { x: b.x, y: b.y, w: b.width, h: b.height };
}

/** The board scrolled to its end: the weeks beyond the seed (up to 52 ahead), whose cells hold no card. */
async function toBoardEnd(page: Page): Promise<void> {
  await page.evaluate((scene) => {
    const el = [...document.querySelector(scene)!.querySelectorAll<HTMLElement>('div')].find((e) => /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 10 && !!e.querySelector('[data-boardweek]'))!;
    el.scrollTop = el.scrollHeight;
  }, SCENE);
  await page.mouse.move(5, 5);
  await page.waitForTimeout(700);
}

const inside = (a: Box, b: Box) => a.x >= b.x - 1 && a.y >= b.y - 1 && a.x + a.w <= b.x + b.w + 1 && a.y + a.h <= b.y + b.h + 1;

test.describe('r12s/p13 · Fächer je Spalte, Maus 1440', { tag: ['@desktop', '@faecher', '@spalten'] }, () => {
  test('Mo–Fr im Bearbeiten-Modus; Kasterl in „Di“ → Dienstag, im Kalender am Dienstag; Fach entfernen → Element bleibt; Rückgängig', async ({ page }) => {
    await gotoReady(page, '/');
    const sport = await columnId(page, 'Sport');
    await makeCompartments(page, 'Sport');
    // every cell of the column shows the five frames, in order, the names on their side
    const f = await frames(page, W41, sport);
    expect(f.map((x) => x.label)).toEqual(['Mo', 'Di', 'Mi', 'Do', 'Fr']);
    for (let i = 1; i < f.length; i++) expect(f[i].box.y, 'in order, one below the other').toBeGreaterThan(f[i - 1].box.y + f[i - 1].box.h - 1);
    const other = await page.locator(`${SCENE} [data-slotframe]`).evaluateAll((els) => new Set(els.map((e) => (e.getAttribute('data-slotframe') ?? '').split('/')[0])).size);
    expect(other, 'in every week shown').toBeGreaterThan(1);
    // a card of another column into „Di“ (mouse, in steps like a hand)
    const card = await cardIn(page, 'Interessen/Projekte', { undated: true });
    const di = await frameBox(page, W41, sport, 'Di');
    await mouseDrag(page, center(card.box), center(di), { steps: 30 });
    await page.waitForTimeout(700);
    await expect.poll(async () => (await storedItem(page, card.id))?.date).toBe(TUESDAY);
    expect((await storedItem(page, card.id))?.columnId).toBe(sport);
    expect(inside(await cardBox(page, card.id), await frameBox(page, W41, sport, 'Di')), 'the card stands in the frame „Di“').toBe(true);
    // in the calendar on Tuesday
    await gotoReady(page, '/calendar');
    const tue = await boxOf(page.locator(`${SCENE} [data-calpage="current"] [aria-label="Di 6"]`));
    const block = await centerOf(page.locator(`${SCENE} [data-calpage="current"] [data-itemid="${card.id}"]`).first());
    expect(block.x).toBeGreaterThanOrEqual(tue.x);
    expect(block.x).toBeLessThanOrEqual(tue.x + tue.width);
    // remove „Di“: asked first, the card stays in the cell with its date – in „Allgemein“ (r12fs/fs4: the question says so)
    await gotoReady(page, '/');
    await spaltenBearbeitenUmschalten(page);
    await page.waitForTimeout(300);
    await slotsButton(page, 'Sport').click();
    const dialog = page.getByRole('dialog', { name: /^Fächer · / });
    // r13-u7: in „Wochentage“ the day's switch removes it (U7 requirement 3 „Tag abwählen … Rückfrage wie heute“)
    await dialog.getByRole('button', { name: 'Dienstag', exact: true }).click();
    await expect(dialog.getByText(/^Fach „Di“ entfernen\? \d+ Elemente? (kommt|kommen) nach „Allgemein“\.$/)).toBeVisible();
    await dialog.getByRole('button', { name: 'Entfernen', exact: true }).click();
    await expect(toast(page)).toContainText('Fach „Di“ entfernt');
    await dialog.getByRole('button', { name: 'Fertig' }).click();
    await spaltenBearbeitenUmschalten(page);
    await page.waitForTimeout(500);
    expect((await frames(page, W41, sport)).map((x) => x.label)).toEqual(['Mo', 'Mi', 'Do', 'Fr']);
    expect(await storedItem(page, card.id)).toMatchObject({ columnId: sport, date: TUESDAY });
    await expect(page.locator(`${SCENE} [data-itemid="${card.id}"][data-inline="1"]`)).toHaveCount(1);
    // undo: the compartment is back, the card in it again
    await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
    await page.waitForTimeout(600);
    expect((await frames(page, W41, sport)).map((x) => x.label)).toEqual(['Mo', 'Di', 'Mi', 'Do', 'Fr']);
    expect(inside(await cardBox(page, card.id), await frameBox(page, W41, sport, 'Di'))).toBe(true);
  });

  test('aus einem Fach gerade nach unten unter die Fächer: „ohne Fach“, das Datum geht mit Toast (9a), Rückgängig gibt es zurück (P13-B1)', async ({ page }) => {
    await gotoReady(page, '/');
    const sport = await columnId(page, 'Sport');
    await makeCompartments(page, 'Sport');
    const card = await cardIn(page, 'Interessen/Projekte', { undated: true });
    await mouseDrag(page, center(card.box), center(await frameBox(page, W41, sport, 'Di')), { steps: 30 });
    await page.waitForTimeout(700);
    await expect.poll(async () => (await storedItem(page, card.id))?.date).toBe(TUESDAY);
    // from „Di“ straight down: past the last frame into the room below the compartments, released there. r13-u9: the lift opens
    // the source cell's empty compartments below „Di“ (narrow rows at rest) – the hand aims where „Fr“ stands once lifted
    const from = await cardBox(page, card.id);
    const grip = center(from);
    await page.mouse.move(grip.x, grip.y);
    await page.mouse.down();
    for (let i = 1; i <= 4; i++) {
      await page.mouse.move(grip.x, grip.y + i);
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(400);
    const fr = await frameBox(page, W41, sport, 'Fr');
    const to = { x: from.x + from.w / 2, y: fr.y + fr.h + 6 + 14 };
    for (let i = 1; i <= 40; i++) {
      await page.mouse.move(grip.x + ((to.x - grip.x) * i) / 40, grip.y + 4 + ((to.y - grip.y - 4) * i) / 40);
      await page.waitForTimeout(16);
    }
    await page.mouse.up();
    await page.waitForTimeout(700);
    await expect(toast(page)).toContainText('Aus Fach „Di“ genommen · Datum entfernt');
    const after = await storedItem(page, card.id);
    expect(after?.columnId).toBe(sport);
    expect(after?.date).toBeUndefined();
    const below = await cardBox(page, card.id);
    const frNow = await frameBox(page, W41, sport, 'Fr');
    expect(below.y, 'below the frames').toBeGreaterThan(frNow.y + frNow.h - 1);
    // r12fs/fs2 (Robin N056 point 5, Anf. 3): „Allgemein“ over the whole width of the cell, as in a column without compartments –
    // x = the cell's padding, width = the cell less its padding (one sub-column at 1440); r13-u9 (VORGABE r13-u9a §1): the hollow is
    // that card column widened by 4 px on each side
    expect(Math.abs(below.x - (frNow.x + 4)), `x ${below.x}: 4 px inside the frames ${frNow.x}`).toBeLessThanOrEqual(1);
    expect(Math.abs(below.w - (frNow.w - 8)), `width ${below.w}: the frames ${frNow.w} less 2 × 4`).toBeLessThanOrEqual(1);
    await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
    await expect.poll(async () => (await storedItem(page, card.id))?.date).toBe(TUESDAY);
  });

  // r13-u7 (U7 requirement 4, FT §2.1 „Ein Name wie „Mo“ bindet keinen Tag mehr“): until then a rename to another weekday asked
  // (9b, „Mitverschieben“ / „Fach vom Wochentag lösen“); in „Eigene“ a name binds no day now, so a rename never moves a date and
  // never asks – the card stays in its compartment with its date. Days are the kind „Wochentage“.
  test('Umbenennen in „Eigene“ bindet keinen Tag (U7 Anf. 4): „Sa“ fragt nicht, das Kasterl bleibt im Fach, das Datum bleibt', async ({ page }) => {
    await gotoReady(page, '/');
    const sport = await columnId(page, 'Sport');
    await makeCompartments(page, 'Sport');
    const card = await cardIn(page, 'Interessen/Projekte', { undated: true });
    await mouseDrag(page, center(card.box), center(await frameBox(page, W41, sport, 'Mo')), { steps: 30 });
    await expect.poll(async () => (await storedItem(page, card.id))?.date).toBe(MONDAY);
    await spaltenBearbeitenUmschalten(page);
    await page.waitForTimeout(300);
    await slotsButton(page, 'Sport').click();
    const dialog = page.getByRole('dialog', { name: /^Fächer · / });
    await dialog.getByRole('radio', { name: 'Eigene' }).click();
    await dialog.getByRole('button', { name: 'Wechseln' }).click();
    await expect(toast(page)).toContainText('Fächer: Eigene');
    const name = dialog.getByRole('textbox', { name: 'Name des Fachs „Mo“' });
    await name.fill('Sa');
    await name.press('Enter');
    await expect(toast(page)).toContainText('Fach umbenannt: Sa');
    await expect(dialog.getByText(/verschieben\?$/)).toHaveCount(0);
    expect(await storedItem(page, card.id)).toMatchObject({ date: MONDAY });
    await dialog.getByRole('button', { name: 'Fertig' }).click();
    await spaltenBearbeitenUmschalten(page);
    await page.waitForTimeout(600);
    expect(inside(await cardBox(page, card.id), await frameBox(page, W41, sport, 'Sa')), 'the card stays in its compartment, now „Sa“').toBe(true);
    expect(SATURDAY).not.toBe((await storedItem(page, card.id))?.date);
  });

  // r12fs/fs2 (Robin N056 point 7: „+ in jedem fach auch nicht. bleib bei + element standard mäßig in keinem fach“; FS-E5, Anf. 8):
  // until then „+“ in an empty frame created a card in it (with the day) – now there is no such button; a double click on a frame
  // reaches the cell below and creates in „Allgemein“, like „+ Element“. The keyboard drag through the compartments stays.
  test('kein „+“ im Fach: kein Knopf „Element in …“; ein Doppelklick auf ein leeres Fach wählt es und legt nichts an, „Aufgabe“ der Zelle legt in „Allgemein“ an (ohne Tag); der Tastatur-Drag wandert durch die Fächer', async ({ page }) => {
    await gotoReady(page, '/');
    const sport = await columnId(page, 'Sport');
    await makeCompartments(page, 'Sport');
    await expect(page.locator(SCENE).getByRole('button', { name: /^Element in „.*“ anlegen$/ })).toHaveCount(0);
    const count = await page.locator(`${SCENE} [data-itemid][data-inline="1"]`).count();
    // a double click in the middle of the empty frame „Mi“ (each click stamped with its moment, L-42)
    const mi = await frameBox(page, W41, sport, 'Mi');
    const at = { x: mi.x + mi.w / 2, y: mi.y + mi.h / 2 };
    const mouse = await timedMouse(page);
    await mouse.click(at.x, at.y, 0);
    await mouse.click(at.x, at.y, CLICK_HOLD_MS + 120, 2);
    await mouse.detach();
    // r14-al1 (E40 (4), E47; L-78 with N283 „ein weiterer Klick macht dann das, was es ist“): the double click creates nothing any
    // more – it chooses the compartment „Mi“ (its ring); until then it created in „Allgemein“. Esc lets it go; the cell's „Aufgabe“,
    // pointed at with the mouse, creates in „Allgemein“
    await page.waitForTimeout(400);
    await expect(page.locator(`${SCENE} [data-itemid][data-inline="1"]`)).toHaveCount(count);
    await expect
      .poll(() => page.locator(`${SCENE} [data-arearing^="${W41}/${sport}/"]`).evaluateAll((els) => els.filter((e) => Number(getComputedStyle(e).opacity) > 0.5).length))
      .toBe(1);
    await page.keyboard.press('Escape');
    const field = page.locator(`${SCENE} [data-addcell="${W41}/${sport}"]:not([data-boardcell])`);
    await field.hover();
    await field.locator('[data-addkind="task"]').click();
    // the new card's title opens marked: typing replaces it (an unchanged fresh card would be discarded again, D6)
    await page.waitForTimeout(400);
    await page.keyboard.type('Training');
    await page.keyboard.press('Enter');
    await expect.poll(() => page.locator(`${SCENE} [data-itemid][data-inline="1"]`).count()).toBe(count + 1);
    const created = (await allItems(page)).find((i) => i.title === 'Training');
    expect(created, 'the new card').toBeTruthy();
    expect(created!.columnId).toBe(sport);
    expect(created!.date, 'no day: „Allgemein“').toBeUndefined();
    expect((await storedItem(page, created!.id))?.slotId, 'no compartment').toBeUndefined();
    const fr = await frameBox(page, W41, sport, 'Fr');
    expect((await cardBox(page, created!.id)).y, 'below the frames').toBeGreaterThan(fr.y + fr.h - 1);
    // into „Mi“ with the mouse (Wednesday), then the keyboard: lift, ↑ goes into „Di“ (empty, above „Mi“), Space drops – Tuesday
    await mouseDrag(page, center(await cardBox(page, created!.id)), center(await frameBox(page, W41, sport, 'Mi')), { steps: 30 });
    await expect.poll(async () => (await storedItem(page, created!.id))?.date).toBe(WEDNESDAY);
    await page.waitForTimeout(500);
    await page.locator(`${SCENE} [data-itemid="${created!.id}"][data-inline="1"]`).focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Space');
    await expect.poll(async () => (await storedItem(page, created!.id))?.date).toBe(TUESDAY);
  });

  // r12fs/fs2 (Robin N056 point 7: „strichlierter rahmen wie bei + element eher unpassend … dürfen sich fächer jetzt nicht massiv
  // hervorheben“; V289a, Anf. 7) and point 5 („abstand zu + element nicht so groß“, Anf. 4): a frame is a quiet hollow – a fill, no
  // visible edge, the cards' corners – and an empty „Allgemein“ takes no room: where a cell with compartments is the tallest of its
  // row, „+ Element“ stands 6 px below its last frame, as below the last card of a plain cell.
  test('Fächer als Mulden (Fläche, kein sichtbarer Rand, keine Strichelung, Ecken 12, die schmale Zeile eines leeren Fachs 6); in Ruhe steht „+ Element“ 6 px unter dem letzten Fach', async ({ page }) => {
    await gotoReady(page, '/');
    const sport = await columnId(page, 'Sport');
    await makeCompartments(page, 'Sport');
    const looks = await page.locator(`${SCENE} [data-slotframe]`).evaluateAll((els) =>
      els.map((e) => {
        const c = getComputedStyle(e);
        return { bg: c.backgroundColor, edge: c.borderTopColor, style: c.borderTopStyle, width: c.borderTopWidth, radius: c.borderTopLeftRadius, h: e.getBoundingClientRect().height };
      }),
    );
    expect(looks.length).toBeGreaterThan(5);
    const transparent = (v: string) => v === 'transparent' || /rgba\(\s*\d+,\s*\d+,\s*\d+,\s*0\s*\)/.test(v);
    for (const l of looks) {
      expect(transparent(l.bg), `a fill (${l.bg})`).toBe(false);
      expect(transparent(l.edge), `no visible edge at rest (${l.edge})`).toBe(true);
      expect(l.style, 'not dashed').toBe('solid');
      expect(l.width, 'the edge keeps its place (1 px) for the target').toBe('1px');
      // r13-u9 (VORGABE r13-u9a §1): an empty compartment's narrow row takes a small corner (6), a hollow with cards the card's
      // corner plus its inset (RADIUS.slot 12). r14-fm2 (L-78 with N309): the place of an element keeps its corner – the narrow row
      // is RADIUS.block (6) since r14-fm1, no longer the old `chip` of the buttons (gone in r14-fm2)
      expect(l.radius, l.h <= 20.5 ? 'a narrow row: RADIUS.block' : 'around its cards: RADIUS.slot').toBe(l.h <= 20.5 ? '6px' : '12px');
    }
    // at the end of the board (weeks beyond the seed, no cards): every Sport cell is the tallest of its row and its „Allgemein“
    // is empty – its field 6 px below the last frame
    await toBoardEnd(page);
    const rows = await page.evaluate(
      ({ scene, col }) => {
        const out: { week: string; gap: number }[] = [];
        for (const row of document.querySelectorAll(`${scene} [data-boardweek]`)) {
          const week = row.getAttribute('data-boardweek') ?? '';
          const frames = [...row.querySelectorAll(`[data-slotframe^="${week}/${col}/"]`)].map((f) => f.getBoundingClientRect());
          const field = row.querySelector(`[data-deletezone="${week}/${col}"]`)?.getBoundingClientRect();
          if (!frames.length || !field) continue;
          const last = frames[frames.length - 1];
          const cards = [...row.querySelectorAll('[data-itemid][data-inline="1"]')].map((c) => c.getBoundingClientRect());
          if (cards.some((c) => c.top >= last.bottom - 1 && c.left >= last.left - 1 && c.right <= last.right + 1)) continue;
          // the tallest cell: nothing in the row reaches lower than this cell's last frame
          if (cards.some((c) => c.bottom > last.bottom + 0.5)) continue;
          out.push({ week, gap: Math.round((field.top - last.bottom) * 10) / 10 });
        }
        return out;
      },
      { scene: SCENE, col: sport },
    );
    expect(rows.length, 'a row whose tallest cell is a Sport cell with an empty „Allgemein“').toBeGreaterThan(0);
    for (const r of rows) expect(r.gap, `${r.week}: „+ Element“ right under the last frame`).toBeLessThanOrEqual(6.5);
  });

  // r12fs/fs2 (Robin N056 point 5, FS-E4, Anf. 5): while a card is dragged, only the target cell – a cell with compartments and an
  // empty „Allgemein“ – opens the band „Allgemein“ below its frames, with its quiet name; never a second one.
  test('Band „Allgemein“ nur beim Ziehen und nur in der Zielzelle: über einem Fach zeigt genau diese Zelle das Band, es wandert mit', async ({ page }) => {
    await gotoReady(page, '/');
    const sport = await columnId(page, 'Sport');
    await makeCompartments(page, 'Sport');
    /** Weeks whose „Allgemein“ name shows (opacity > 0.5), and the Sport cells in view with an empty „Allgemein“. */
    const bands = () =>
      page.evaluate((scene) => [...document.querySelectorAll(`${scene} [data-boardweek] div`)].filter((d) => d.childElementCount === 1 && (d.textContent ?? '').trim() === 'Allgemein' && Number(getComputedStyle(d).opacity) > 0.5).map((d) => d.closest('[data-boardweek]')?.getAttribute('data-boardweek') ?? ''), SCENE);
    const emptyCells = () =>
      page.evaluate(
        ({ scene, col }) =>
          [...document.querySelectorAll(`${scene} [data-boardweek]`)]
            .map((row) => {
              const week = row.getAttribute('data-boardweek') ?? '';
              const frames = [...row.querySelectorAll(`[data-slotframe^="${week}/${col}/"]`)].map((f) => f.getBoundingClientRect());
              if (!frames.length) return null;
              const last = frames[frames.length - 1];
              const cards = [...row.querySelectorAll('[data-itemid][data-inline="1"]')].map((c) => c.getBoundingClientRect());
              const free = cards.some((c) => c.top >= last.bottom - 1 && c.left >= last.left - 1 && c.right <= last.right + 1);
              const mid = frames[Math.floor(frames.length / 2)];
              return free || mid.top < 140 || mid.bottom > innerHeight - 100 ? null : { week, x: mid.left + mid.width / 2, y: mid.top + mid.height / 2 };
            })
            .filter((c): c is { week: string; x: number; y: number } => c !== null),
        { scene: SCENE, col: sport },
      );
    // at the end of the board (weeks beyond the seed): every Sport cell has an empty „Allgemein“; a card made there with „+ Element“
    // in a column without compartments is the one to drag
    await toBoardEnd(page);
    expect(await bands(), 'at rest: none').toEqual([]);
    const add = await page.evaluate(
      ({ scene, col }) => {
        const frame = document.querySelector(`${scene} [data-slotframe*="/${col}/"]`)!.getBoundingClientRect();
        for (const z of document.querySelectorAll(`${scene} [data-deletezone]`)) {
          const r = z.getBoundingClientRect();
          const cx = r.left + r.width / 2;
          if ((cx >= frame.left - 12 && cx <= frame.right + 12) || r.top < 160 || r.bottom > innerHeight - 140 || r.left < 0 || r.right > innerWidth) continue;
          return { x: cx, y: r.top + r.height / 2 };
        }
        return null;
      },
      { scene: SCENE, col: sport },
    );
    expect(add, 'a „+ Element“ of a plain column in view').not.toBeNull();
    await page.mouse.click(add!.x, add!.y);
    await page.waitForTimeout(400);
    await page.keyboard.type('Quelle');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    // the new card at 40 % of the scroll area (away from the heads and the auto-scroll bands)
    await page.locator(`${SCENE} [data-itemid][data-inline="1"][aria-label^="Quelle"]`).evaluate((card) => {
      let n = card.parentElement;
      while (n && !/(auto|scroll)/.test(getComputedStyle(n).overflowY)) n = n.parentElement;
      const r = n!.getBoundingClientRect();
      n!.scrollTop += card.getBoundingClientRect().top - (r.top + r.height * 0.4);
    });
    await page.waitForTimeout(600);
    const source = await boxOf(page.locator(`${SCENE} [data-itemid][data-inline="1"][aria-label^="Quelle"]`));
    const targets = await emptyCells();
    expect(targets.length, 'a Sport cell in view with an empty „Allgemein“').toBeGreaterThan(0);
    const from = { x: source.x + 20, y: source.y + source.height / 2 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    let at = from;
    const glide = async (to: Point) => {
      for (let i = 1; i <= 24; i++) {
        await page.mouse.move(at.x + ((to.x - at.x) * i) / 24, at.y + ((to.y - at.y) * i) / 24);
        await page.waitForTimeout(16);
      }
      at = to;
      await page.waitForTimeout(350);
    };
    await glide({ x: from.x + 6, y: from.y + 6 });
    expect(await bands(), 'lifted from a plain cell: none').toEqual([]);
    // over a compartment of a Sport cell: that cell's band, only there
    await glide({ x: targets[0].x, y: targets[0].y });
    await expect.poll(bands, 'the target cell’s band').toEqual([targets[0].week]);
    // on into another such cell (measured again: the band may have moved the rows below)
    const next = (await emptyCells()).find((c) => c.week !== targets[0].week);
    if (next) {
      await glide({ x: next.x, y: next.y });
      await expect.poll(bands, 'the band moved with the target').toEqual([next.week]);
    }
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect.poll(bands, 'after the cancel: none').toEqual([]);
  });
});

test.describe('r12s/p13 · Fächer-Fenster: Esc und Lage (Sammel-Nachbesserung Los B)', { tag: ['@desktop', '@faecher', '@spalten'] }, () => {
  test('Esc in a compartment’s name: the first discards the draft, the window stays and the field keeps the focus; the second closes it, the focus is back on „Fächer“ (P13-B7)', { tag: '@smoke' }, async ({ page }) => {
    await gotoReady(page, '/');
    // r13-u7: names are fields in „Eigene“ only („Wochentage“ names its compartments itself)
    await makeCompartments(page, 'Sport', 'Mo–Fr', true);
    await spaltenBearbeitenUmschalten(page);
    await page.waitForTimeout(300);
    // r12fs/fs4: the opener is the button under the head
    const field = slotsButton(page, 'Sport');
    await field.click();
    const dialog = page.getByRole('dialog', { name: /^Fächer · / });
    await expect(dialog).toBeVisible();
    const di = dialog.getByRole('textbox', { name: 'Name des Fachs „Di“' });
    await di.click();
    await page.keyboard.press('End');
    await page.keyboard.type('xyz');
    await expect(di).toHaveValue('Dixyz');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    await expect(dialog, 'the window stays').toBeVisible();
    await expect(di).toHaveValue('Di');
    await expect(di, 'the field keeps the focus').toBeFocused();
    await expect(editButton(page)).toHaveAccessibleName('Fertig');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(field, 'the focus is back on the field that opened it').toBeFocused();
    await expect(editButton(page), 'the mode stays').toHaveAccessibleName('Fertig');
    // nothing was renamed
    const names = await page.evaluate(() =>
      new Promise<string[]>((resolve) => {
        const req = indexedDB.open('boardy');
        req.onsuccess = () => {
          const all = req.result.transaction('columns', 'readonly').objectStore('columns').getAll();
          all.onsuccess = () => resolve(((all.result as { name: string; slots?: { label: string }[] }[]).find((c) => c.name === 'Sport')?.slots ?? []).map((s) => s.label));
        };
      }),
    );
    expect(names).toEqual(['Mo', 'Di', 'Mi', 'Do', 'Fr']);
  });
});

// --- r12fs/fs4: the compartments in the head (Robin N056 points 6–8; FS-E6, FS-E7) ------------------------------------------------

/** The board's scroll area: its vertical offset. */
async function scrollTop(page: Page): Promise<number> {
  return page.evaluate((scene) => {
    let n = document.querySelector<HTMLElement>(`${scene} [data-boardlane]`)!.parentElement;
    while (n && !/(auto|scroll)/.test(getComputedStyle(n).overflowY)) n = n.parentElement;
    return n!.scrollTop;
  }, SCENE);
}

/** The cards of one cell in their board order (top to bottom, then left to right) with their boxes. */
async function cellCards(page: Page, week: string, colId: string): Promise<{ id: string; box: Box }[]> {
  const head = await boxOf(page.locator(`${SCENE} [data-colhead="${colId}"]`));
  return page.evaluate(
    ({ scene, wk, x0, x1 }) =>
      [...document.querySelectorAll(`${scene} [data-boardweek="${wk}"] [data-itemid][data-inline="1"]`)]
        .map((el) => {
          const r = el.getBoundingClientRect();
          return { id: el.getAttribute('data-itemid') ?? '', box: { x: r.left, y: r.top, w: r.width, h: r.height } };
        })
        .filter((c) => c.box.x + c.box.w / 2 >= x0 && c.box.x + c.box.w / 2 <= x1)
        .sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x),
    { scene: SCENE, wk: week, x0: head.x, x1: head.x + head.width },
  );
}

/** Boxes of the cards in view (id → box): nothing may move when the row comes or goes. */
async function cardsInView(page: Page): Promise<Record<string, Box>> {
  return page.evaluate((scene) => {
    const out: Record<string, { x: number; y: number; w: number; h: number }> = {};
    for (const el of document.querySelectorAll(`${scene} [data-itemid][data-inline="1"]`)) {
      const r = el.getBoundingClientRect();
      if (r.bottom > 0 && r.top < innerHeight && r.width > 0) out[el.getAttribute('data-itemid') ?? ''] = { x: r.left, y: r.top, w: r.width, h: r.height };
    }
    return out;
  }, SCENE);
}

function expectSameCards(a: Record<string, Box>, b: Record<string, Box>, label: string): void {
  const ids = Object.keys(a);
  expect(ids.length, `${label}: cards in view`).toBeGreaterThan(4);
  for (const id of ids) {
    expect(b[id], `${label}: ${id}`).toBeTruthy();
    expect(Math.abs(b[id].x - a[id].x) + Math.abs(b[id].y - a[id].y), `${label}: ${id} moved`).toBeLessThanOrEqual(1);
  }
}

/** Opacity of the row's band (Reanimated writes it inline). */
const bandOpacity = (page: Page) => page.locator(`${SCENE} [data-slotsrow]`).evaluate((el) => Number(getComputedStyle(el).opacity));

const overlap = (a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }) =>
  !(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y);

test.describe('r12fs/fs4 · Fächer im Spaltenkopf, Maus 1440', { tag: ['@desktop', '@faecher', '@spalten'] }, () => {
  // R13-FK1-B8 (L-78): vorher „je Spalte ein Knopf auf Lane, „Keine Fächer · Anlegen“, nach der Vorlage die Namen“ – seit r13-fk1
  // (FK1-E1, Nachbesserung B3/B6) je Spalte zwei Hälften, „+ Fächer“, nach der Vorlage „Fächer · 5“
  test('Anf. 1, 3: im Modus eine Fächer-Zeile unter den Köpfen (je Spalte zwei Hälften, „+ Fächer“, nach der Vorlage „Fächer · 5“); keine Zelle sagt „Fächer“, „+ Element“ bleibt; nichts verschiebt sich; die Zeile bleibt beim Scrollen oben', async ({ page }) => {
    await gotoReady(page, '/');
    await expect(page.locator(`${SCENE} [data-headslots]`), 'outside the mode: no row').toHaveCount(0);
    const before = await cardsInView(page);
    // the ids before the mode: in the mode the names stand in fields (no text to filter by)
    const ids = new Map<string, string>();
    for (const name of SEED_COLUMNS) ids.set(name, await columnId(page, name));
    await spaltenBearbeitenUmschalten(page);
    await page.waitForTimeout(400);
    // one button per column right under its head, as wide as the head, 32 px with the mouse, on the head's lane paper
    for (const name of SEED_COLUMNS) {
      const id = ids.get(name)!;
      const head = page.locator(`${SCENE} [data-colhead="${id}"]`);
      const h = await boxOf(head);
      const cell = page.locator(`${SCENE} [data-headslots="${id}"]`);
      const c = await boxOf(cell);
      expect(Math.abs(c.x - h.x) + Math.abs(c.width - h.width), `${name}: as wide as the head`).toBeLessThanOrEqual(1);
      expect(Math.abs(c.y - (h.y + h.height)), `${name}: right under the head`).toBeLessThanOrEqual(1);
      expect(c.height).toBe(32);
      await expectButtonFillsCell(page, name, id);
      expect(await cell.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(await head.evaluate((el) => getComputedStyle(el).backgroundColor));
      await expect(slotsButton(page, name)).toHaveAttribute('aria-haspopup', 'dialog');
      // r13-fk1 (FK1-E1): the half „Fächer“ – 160 px wide at 1440, „Keine Fächer“ beside „Anlegen“ would not fit whole there;
      // R13-FK1-B3: it names its part („Anlegen“ until the Nachbesserung, the same word in both halves)
      // r14-kg2 (ME17, L-78 nach N319): „+ Fächer“ with the plus as the app's sign – the text is the word
      expect(await slotsHalf(page, id).evaluate((el) => el.textContent)).toBe('Fächer');
    }
    // the row's name in the KW column, left of the first head, on the row's line
    const label = page.locator(`${SCENE} [data-slotsrowlabel]`);
    // r13-fk1 (FK1-E1): the row names both parts
    await expect(label).toHaveText('FÄCHER · KATEGORIEN');
    const l = await boxOf(label);
    const firstHead = await boxOf(page.locator(`${SCENE} [data-colhead]`).first());
    expect(l.x + l.width).toBeLessThanOrEqual(firstHead.x);
    expect(Math.abs(l.y - (firstHead.y + firstHead.height))).toBeLessThanOrEqual(1);
    // no cell says „Fächer“ (Robin N056 point 6 „nicht in jeder woche“); each cell keeps its „+ Element“
    await expect(page.locator(`${SCENE} [data-boardweek]`).getByRole('button', { name: /^(Fächer|Kategorien) von/ })).toHaveCount(0);
    // r14-al1 (R14-AL1-B3, L-78 with N283): a cell's button is named with its column and week – „Aufgabe in Sport, KW 41 anlegen“
    await expect(page.locator(`${SCENE} [data-boardweek="${W41}"]`).getByRole('button', { name: /^Aufgabe in .+, KW \d+ anlegen$/ })).toHaveCount(SEED_COLUMNS.length);
    // nothing moved: the row lies over the board's top (W24)
    expectSameCards(before, await cardsInView(page), 'in the mode');
    // fixed at the top while the board scrolls
    const sportId = ids.get('Sport')!;
    const atRest = await boxOf(page.locator(`${SCENE} [data-headslots="${sportId}"]`));
    await page.mouse.move(720, 600);
    await page.mouse.wheel(0, 900);
    await page.waitForTimeout(500);
    expect(await scrollTop(page)).toBeGreaterThan(400);
    expect(Math.abs((await boxOf(page.locator(`${SCENE} [data-headslots="${sportId}"]`))).y - atRest.y), 'the row stays at the top').toBeLessThanOrEqual(1);
    await page.mouse.wheel(0, -900);
    await page.waitForTimeout(500);
    // after a template the button names the compartments
    await slotsButton(page, 'Sport').click();
    const dialog = page.getByRole('dialog', { name: /^Fächer · / });
    // r13-g2 (G2-E1): „Wochentage“ lays out Mo–Fr at once (before: the template „Mo–Fr“)
    await dialog.getByRole('radio', { name: 'Wochentage' }).click();
    await expect(toast(page)).toContainText('Fächer: Wochentage');
    await dialog.getByRole('button', { name: 'Fertig' }).click();
    // r13-fk1 (FK1-E1): in the half (160 px) the five names would not fit whole – their number
    expect(await slotsHalf(page, sportId).evaluate((el) => el.textContent)).toBe('Fächer · 5');
    // leaving the mode: the row fades out (opacity only) and goes
    await spaltenBearbeitenUmschalten(page);
    await expect(page.locator(`${SCENE} [data-headslots]`)).toHaveCount(0);
    await expect(page.locator(`${SCENE} [data-slotsrow]`)).toHaveCount(0);
  });

  test('Anf. 2: das Fenster öffnet unter dem Kopf-Knopf, verdeckt ihn nicht und steht an derselben Stelle, wie weit das Board auch gescrollt ist; Esc schließt, der Fokus ist zurück; Tab erreicht den Knopf nach dem X', async ({ page }) => {
    await gotoReady(page, '/');
    await spaltenBearbeitenUmschalten(page);
    await page.waitForTimeout(300);
    const button = slotsButton(page, 'Medizin');
    const dialog = page.getByRole('dialog', { name: /^Fächer · / });
    const spots: { button: Box; dialog: Box }[] = [];
    for (const dy of [0, 1200]) {
      if (dy) {
        await page.mouse.move(720, 600);
        await page.mouse.wheel(0, dy);
        await page.waitForTimeout(500);
      }
      const top = await scrollTop(page);
      const b = await boxOf(button);
      await button.click();
      await expect(dialog).toHaveAccessibleName('Fächer · Medizin');
      await page.waitForTimeout(150);
      const d = await boxOf(dialog);
      expect(d.y, 'below the button').toBeGreaterThanOrEqual(b.y + b.height);
      expect(overlap(d, b), 'the window leaves its button free').toBe(false);
      expect(await scrollTop(page), 'opening scrolls nothing').toBe(top);
      spots.push({ button: { x: b.x, y: b.y, w: b.width, h: b.height }, dialog: { x: d.x, y: d.y, w: d.width, h: d.height } });
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(button, 'the focus is back on the button').toBeFocused();
    }
    expect(Math.abs(spots[1].button.y - spots[0].button.y), 'the button stays at the top').toBeLessThanOrEqual(1);
    expect(Math.abs(spots[1].dialog.y - spots[0].dialog.y), 'the window opens at the same place').toBeLessThanOrEqual(1);
    // keyboard: name → X → Fächer; Enter opens, Esc closes and gives the focus back
    await page.getByRole('textbox', { name: 'Spaltenname Medizin' }).click();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Spalte „Medizin“ entfernen' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(button).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(button).toBeFocused();
    await expect(editButton(page), 'the mode stays').toHaveAccessibleName('Fertig');
  });

  test('Anf. 3: ein Klick auf „+ Element“ im Modus beendet nur den Modus – kein neues Element; der nächste Klick legt an', async ({ page }) => {
    await gotoReady(page, '/');
    const count = (await allItems(page)).length;
    await spaltenBearbeitenUmschalten(page);
    await page.waitForTimeout(300);
    const add = await onScreen(page.locator(`${SCENE} [data-boardweek]`).getByRole('button', { name: /^Aufgabe in .+, KW \d+ anlegen$/ }), { inset: { top: 160, bottom: 40 } });
    await add.click();
    await expect(editButton(page)).toHaveCount(0);
    await page.waitForTimeout(500);
    expect((await allItems(page)).length, 'nothing created').toBe(count);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator(`${SCENE} [data-headslots]`)).toHaveCount(0);
    await add.click();
    await expect.poll(async () => (await allItems(page)).length, 'outside the mode it creates').toBe(count + 1);
  });

  test('Anf. 5, 6: „Alle entfernen“ fragt (Abbrechen links mit dem Fokus, Esc bricht ab); danach steht alles in „Allgemein“ in der alten Reihenfolge, das Datum bleibt; Rückgängig stellt Fächer und Lagen exakt her', async ({ page }) => {
    await gotoReady(page, '/');
    const sport = await columnId(page, 'Sport');
    await makeCompartments(page, 'Sport');
    // a card without a date into „Di“ – compartments and „Allgemein“ both hold cards
    const card = await cardIn(page, 'Interessen/Projekte', { undated: true });
    await mouseDrag(page, center(card.box), center(await frameBox(page, W41, sport, 'Di')), { steps: 30 });
    await expect.poll(async () => (await storedItem(page, card.id))?.date).toBe(TUESDAY);
    await page.waitForTimeout(600);
    const before = await cellCards(page, W41, sport);
    // pictures for the evidence only (APP_SHOTS): the compartments in both themes (FS2-BOARD-ZIEHEN-B4)
    if (process.env.APP_SHOTS) {
      const fs5 = await frames(page, W41, sport);
      const top = Math.min(...fs5.map((f) => f.box.y)) - 12;
      const bottom = Math.max(...fs5.map((f) => f.box.y + f.box.h)) + 60;
      const left = fs5[0].box.x - 24;
      for (const scheme of ['dark', 'light'] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        await page.waitForTimeout(400);
        await page.screenshot({ path: `${process.env.APP_SHOTS}/mulden-${scheme}.png`, clip: { x: left, y: top, width: fs5[0].box.w + 48, height: bottom - top } });
      }
    }
    expect(before.length, 'cards in the cell').toBeGreaterThan(2);
    const place = (i: Record<string, unknown> | undefined) => i && { date: i.date, slotId: i.slotId, sortKey: i.sortKey, week: i.week, columnId: i.columnId };
    const stored = new Map<string, unknown>();
    for (const c of before) stored.set(c.id, place(await storedItem(page, c.id)));

    await spaltenBearbeitenUmschalten(page);
    await page.waitForTimeout(300);
    await slotsButton(page, 'Sport').click();
    const dialog = page.getByRole('dialog', { name: /^Fächer · / });
    const all = dialog.getByRole('button', { name: 'Alle Fächer entfernen' });
    // FS4-FAECHER-KOPF-B2: „Alle entfernen“ at the footer's left, „Fertig“ at its right, in one row and well apart
    const allBox = await boxOf(all);
    const doneBox = await boxOf(dialog.getByRole('button', { name: 'Fertig' }));
    expect(Math.abs(allBox.y + allBox.height / 2 - (doneBox.y + doneBox.height / 2)), '„Alle entfernen“ and „Fertig“ in the footer row').toBeLessThanOrEqual(1);
    expect(allBox.x + allBox.width + 40, 'the dangerous chip left, apart from „Fertig“ on the right').toBeLessThan(doneBox.x);
    if (process.env.APP_SHOTS) await dialog.screenshot({ path: `${process.env.APP_SHOTS}/faecher-fenster.png` });
    await all.click();
    const question = dialog.getByRole('alert');
    await expect(all, 'while the question is open its verb is the only red „Alle entfernen“ (FS4-FAECHER-KOPF-B2)').toHaveCount(0);
    if (process.env.APP_SHOTS) await dialog.screenshot({ path: `${process.env.APP_SHOTS}/faecher-frage.png` });
    await expect(question).toContainText(/^Alle 5 Fächer entfernen\? \d+ Elemente? (kommt|kommen) nach „Allgemein“, Datum und Zeit bleiben\./);
    const cancel = question.getByRole('button', { name: 'Abbrechen' });
    const confirm = question.getByRole('button', { name: 'Alle entfernen' });
    await expect(cancel, '„Abbrechen“ has the first focus').toBeFocused();
    expect((await boxOf(cancel)).x, '„Abbrechen“ left, the verb right (G7)').toBeLessThan((await boxOf(confirm)).x);
    await page.keyboard.press('Escape');
    await expect(question).toHaveCount(0);
    await expect(dialog, 'Esc closes the question, not the window').toBeVisible();
    await expect(all, 'the focus is back on „Alle entfernen“').toBeFocused();
    expect((await frames(page, W41, sport)).length).toBe(5);
    await all.click();
    await confirm.click();
    await expect(toast(page)).toContainText(/^Alle Fächer entfernt · \d+ Elemente? in „Allgemein“/);
    await expect(all, 'no compartments, no „Alle entfernen“').toHaveCount(0);
    await dialog.getByRole('button', { name: 'Fertig' }).click();
    await spaltenBearbeitenUmschalten(page);
    await page.waitForTimeout(700);
    expect(await frames(page, W41, sport)).toEqual([]);
    const after = await cellCards(page, W41, sport);
    expect(after.map((c) => c.id), 'every card in „Allgemein“, in the order it had on the board').toEqual(before.map((c) => c.id));
    for (const c of before) expect((await storedItem(page, c.id))?.date, `${c.id}: the date stays`).toBe((stored.get(c.id) as { date?: string }).date);
    // undo (one entry): the compartments and every card's place – key, compartment, date – exactly as before
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await frames(page, W41, sport)).map((f) => f.label)).toEqual(['Mo', 'Di', 'Mi', 'Do', 'Fr']);
    for (const c of before) await expect.poll(async () => place(await storedItem(page, c.id)), c.id).toEqual(stored.get(c.id));
    await page.waitForTimeout(600);
    expect((await cellCards(page, W41, sport)).map((c) => c.id)).toEqual(before.map((c) => c.id));
    expect(inside(await cardBox(page, card.id), await frameBox(page, W41, sport, 'Di')), 'the card is back in „Di“').toBe(true);
  });
});

// r13-fk1, R13-FK1-B6: what the half „Fächer“ says, named per size (not derived from the core it checks): without compartments and
// with the five of „Wochentage“ – the 215-px heads at 1024 „+ Fächer“ and the number; r14-ks (E21, L-78): the iPad upright has heads
// of 242 px now (columns from 208 px at the touch, three whole ones) – „+ Fächer“ and „Fächer · 5“ (before 176 px: the plus and the
// number; R13-FK1-B3: before that, only the symbol there)
for (const size of [
  // r14-kg2 (ME17): „+ Fächer“ with the plus as a sign – the text is the word
  { tag: '@tablet', name: 'touch 1024', viewport: { width: 1024, height: 768 }, head: 215, empty: 'Fächer', five: '5' },
  { tag: '@ipad', name: 'iPad portrait 820', viewport: { width: 820, height: 1180 }, head: 242, empty: 'Fächer', five: 'Fächer · 5' },
] as const) {
  test.describe(`r12fs/fs4 · Fächer im Spaltenkopf, ${size.name}`, { tag: [size.tag, '@faecher', '@spalten'] }, () => {
    test.use({ viewport: size.viewport, hasTouch: true });
    // P13-B8 („the window does not cover the field that opened it“) became: the window opens under the head's button – at the top
    // in every scroll position, never over the button
    // r13-fk1 (FK1-E1): the half „Fächer“ of the cell – „+ Fächer“ or „+“, then the number (R13-FK1-B3, B6)
    test('the row under the heads: 44-px buttons, the half „Fächer“ with „+ Fächer“ or „+“ and then the number; the window opens under its button at the same place wherever the board stands; a lifted card hides the row', async ({ page }) => {
      await gotoReady(page, '/');
      // the id before the mode (in the mode the name stands in a field)
      const sport = await columnId(page, 'Sport');
      await spaltenBearbeitenUmschalten(page);
      await page.waitForTimeout(400);
      const head = await boxOf(page.locator(`${SCENE} [data-colhead="${sport}"]`));
      const cell = page.locator(`${SCENE} [data-headslots="${sport}"]`);
      const c = await boxOf(cell);
      expect(c.height, 'a 44-px target').toBe(44);
      await expectButtonFillsCell(page, 'Sport', sport);
      expect((await boxOf(slotsButton(page, 'Sport'))).height, 'the button itself is the 44-px target').toBeGreaterThanOrEqual(44);
      expect(Math.abs(c.y - (head.y + head.height))).toBeLessThanOrEqual(1);
      // r13-fk1 (FK1-E1): the half „Fächer“ without compartments; the heads as measured for the words named above
      expect(Math.abs(head.width - size.head), `the head (${head.width} px) the words are named for`).toBeLessThanOrEqual(2);
      expect(await slotsHalf(page, sport).evaluate((el) => el.textContent)).toBe(size.empty);
      const label = await boxOf(page.locator(`${SCENE} [data-slotsrowlabel]`));
      expect(label.x + label.width, 'the row’s name stays in the KW column').toBeLessThanOrEqual((await boxOf(page.locator(`${SCENE} [data-colhead]`).first())).x);
      // a template through the button
      const button = slotsButton(page, 'Sport');
      const dialog = page.getByRole('dialog', { name: /^Fächer · / });
      await button.tap();
      // r13-g2 (G2-E1): „Wochentage“ lays out Mo–Fr at once
      await dialog.getByRole('radio', { name: 'Wochentage' }).tap();
      await expect(toast(page)).toContainText('Fächer: Wochentage');
      await dialog.getByRole('button', { name: 'Fertig' }).tap();
      await expect(dialog).toHaveCount(0);
      expect(await slotsHalf(page, sport).evaluate((el) => el.textContent)).toBe(size.five);
      // the window at the top under its button, the same wherever the board stands (the measured height, P13-B8)
      const spots: number[] = [];
      for (const dy of [0, 900]) {
        if (dy) {
          await page.evaluate(({ scene, d }) => {
            let n = document.querySelector<HTMLElement>(`${scene} [data-boardlane]`)!.parentElement;
            while (n && !/(auto|scroll)/.test(getComputedStyle(n).overflowY)) n = n.parentElement;
            n!.scrollTop += d;
          }, { scene: SCENE, d: dy });
          await page.waitForTimeout(500);
        }
        const b = await boxOf(button);
        await button.tap();
        await expect(dialog).toBeVisible();
        await page.waitForTimeout(200);
        const d = await boxOf(dialog);
        expect(overlap(d, b), `scrolled ${dy}: the window (${Math.round(d.y)}–${Math.round(d.y + d.height)}) leaves the button (${Math.round(b.y)}–${Math.round(b.y + b.height)}) free`).toBe(false);
        expect(d.y).toBeGreaterThanOrEqual(b.y + b.height);
        expect(d.y + d.height, 'inside the window').toBeLessThanOrEqual(size.viewport.height);
        spots.push(d.y);
        await dialog.getByRole('button', { name: 'Fertig' }).tap();
        await expect(dialog).toHaveCount(0);
        await page.waitForTimeout(300);
      }
      expect(Math.abs(spots[1] - spots[0])).toBeLessThanOrEqual(1);
      // a card held until it lifts: the row fades out (the drop targets at the top stay in view), after the drop it is back
      await expect.poll(() => bandOpacity(page)).toBe(1);
      const target = await onScreen(page.locator(`${SCENE} [data-itemid][data-inline="1"]`), { inset: { top: 260, bottom: 120 } });
      const t = await boxOf(target);
      const from = { x: t.x + t.width * 0.25, y: t.y + t.height / 2 };
      const cdp = await page.context().newCDPSession(page);
      try {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y, id: 1 }] });
        await page.waitForTimeout(450);
        for (let i = 1; i <= 10; i++) {
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x, y: from.y + i * 3, id: 1 }] });
          await page.waitForTimeout(16);
        }
        await expect.poll(() => bandOpacity(page), 'lifted: the row is hidden').toBe(0);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } finally {
        await cdp.detach();
      }
      await expect(editButton(page), 'the drag keeps the mode').toHaveAccessibleName('Fertig');
      await expect.poll(() => bandOpacity(page), 'after the drop the row is back').toBe(1);
    });
  });
}

// --- phone 390, touch ----------------------------------------------------------------------------------------------------------

/**
 * Where a finger holds a phone card: its title (r14-ks, E22, L-78: no grip any more – before the 44-px grip „Griff zum
 * Verschieben“). The title lies in the card's body, left of the checkbox; the hold there lifts the card.
 */
const GRIP = '[role="button"] [data-cardtitle]';

/** The active page's scroll area: scroll so that `selector`'s first match stands at `top` px from the top of the window. */
async function scrollPhoneTo(page: Page, selector: string, top: number): Promise<void> {
  await page.evaluate(
    ({ sel, y }) => {
      const el = document.querySelector(sel);
      if (!el) throw new Error(sel);
      let n = el.parentElement;
      while (n && !(n.scrollHeight > n.clientHeight + 10 && /(auto|scroll)/.test(getComputedStyle(n).overflowY))) n = n.parentElement;
      if (!n) throw new Error('no scroll area');
      n.scrollTop += el.getBoundingClientRect().top - y;
    },
    { sel: selector, y: top },
  );
  await page.waitForTimeout(400);
}

/**
 * Hold the card until it lifts (r14-ks: at its body, the hold lifts as natively), move towards the target, then – like a hand
 * following what it sees (the source closes on the way, the sections below move up) – on to the target as it stands now (`target()`
 * measured again), hold, release. One look, as a hand does it (R13-U9-B3: no further grabs until the target is hit – that would soften
 * a case; since r13-k2 (K-E2) the phone case „in „Di““ lands with it).
 */
async function gripDrag(page: Page, cdp: CDPSession, grip: Box, target: () => Promise<Point>, beforeRelease?: () => Promise<void>): Promise<void> {
  const from = { x: grip.x + 10, y: grip.y + grip.h / 2 };
  const move = async (a: Point, b: Point, steps: number) => {
    for (let i = 1; i <= steps; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: a.x + ((b.x - a.x) * i) / steps, y: a.y + ((b.y - a.y) * i) / steps, id: 1 }] });
      await page.waitForTimeout(16);
    }
  };
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y, id: 1 }] });
  expect(await holdUntilLifted(page), 'the hold lifts the card').toBe(true);
  const first = await target();
  await move(from, first, 30);
  await page.waitForTimeout(400);
  // the source has closed meanwhile: the target is drawn higher now – on to where it stands
  await move(first, await target(), 10);
  await page.waitForTimeout(400);
  if (beforeRelease) await beforeRelease();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

/** What the paint sampler follows: the first element matching `selector` whose trimmed text is `text` (any text without it). */
interface PaintProbe {
  name: string;
  selector: string;
  text?: string;
}

type PaintSample = Record<string, { y: number; h: number } | null>;

/**
 * Samples rectangles right before each paint (P13-B6): in a ResizeObserver callback – it runs after every animation-frame
 * callback and the frame's style and layout, before the paint (HTML „update the rendering“). A read at the START of a rAF
 * callback can come before Reanimated's own rAF mapper run of that frame (a mapper run asked for during a mapper run waits for
 * the next frame's rAF) and then sees a DOM whose transforms are not set yet – a state that is never painted.
 */
async function startPaintSampler(page: Page, probes: PaintProbe[]): Promise<void> {
  await page.evaluate((list) => {
    const w = window as unknown as { __paint: PaintSample[]; __paintStop?: () => void };
    w.__paint = [];
    const read = () => {
      const s: PaintSample = {};
      for (const p of list) {
        // r13-u7: a „Wochentage“ frame carries the page's date („Mi 7.“) – the probe names it by its day
        const el = [...document.querySelectorAll(p.selector)].find((e) => p.text === undefined || (e.textContent ?? '').trim().replace(/ \d+\.$/, '') === p.text);
        const r = el?.getBoundingClientRect();
        s[p.name] = r ? { y: Math.round(r.top * 10) / 10, h: Math.round(r.height * 10) / 10 } : null;
      }
      w.__paint.push(s);
    };
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;pointer-events:none';
    document.body.appendChild(probe);
    const ro = new ResizeObserver(read);
    ro.observe(probe);
    let on = true;
    let flip = false;
    const tick = () => {
      if (!on) return;
      flip = !flip;
      probe.style.width = flip ? '2px' : '1px';
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    w.__paintStop = () => {
      on = false;
      ro.disconnect();
      probe.remove();
    };
  }, probes);
}

async function stopPaintSampler(page: Page): Promise<PaintSample[]> {
  return page.evaluate(() => {
    const w = window as unknown as { __paint: PaintSample[]; __paintStop?: () => void };
    w.__paintStop?.();
    return w.__paint;
  });
}

/**
 * No jump between two painted frames (the measure of Nacharbeit Paket 7, requirement 7): every step of `name`'s `key` at most
 * 20 % of its whole way (at least 1 px for rounding), and no frame off the way (an in-between frame shifted by the source's gap).
 */
function expectNoJump(samples: PaintSample[], name: string, key: 'y' | 'h'): { from: number; to: number } {
  const v = samples.map((s) => s[name]?.[key]).filter((x): x is number => x !== undefined);
  expect(v.length, `${name}: painted frames`).toBeGreaterThan(timingBound(30, 2));
  const from = v[0];
  const to = v[v.length - 1];
  const limit = Math.max(1, 0.2 * Math.abs(to - from));
  for (let i = 1; i < v.length; i++) expect(Math.abs(v[i] - v[i - 1]), `${name}.${key}: frame ${i} (${v[i - 1]} → ${v[i]})`).toBeLessThanOrEqual(limit);
  for (const x of v) expect(x >= Math.min(from, to) - 1 && x <= Math.max(from, to) + 1, `${name}.${key}: ${x} off the way ${from} → ${to}`).toBe(true);
  return { from, to };
}

test.describe('r12s/p13 · Fächer am Handy, Touch 390', { tag: ['@mobile', '@faecher', '@spalten', '@handy'] }, () => {
  test('Fächer im Spalten-Manager der Einstellungen; am Handy-Board ein Kasterl gehalten in „Di“ → Dienstag', async ({ page }) => {
    await gotoReady(page, '/settings');
    await page.getByRole('button', { name: 'Fächer von „Sport“ bearbeiten', exact: true }).tap();
    // r13-g2 (G2-E1): „Wochentage“ lays out Mo–Fr at once (before: the template „Mo–Fr“)
    await page.getByRole('radio', { name: 'Wochentage' }).tap();
    await expect(toast(page)).toContainText('Fächer: Wochentage');
    // r13-u7: „Wochentage“ has day switches instead of name fields
    await expect(page.getByRole('button', { name: 'Freitag', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await gotoReady(page, '/');
    const frameSel = `${SCENE} [data-mpage="${W41}"] [data-mslotframe^="${W41}/"]`;
    await scrollPhoneTo(page, frameSel, 470);
    const labels = await page.locator(frameSel).evaluateAll((els) => els.map((e) => (e.textContent ?? '').trim()));
    // r13-u7: the page's date at each day (U7 requirement 2)
    expect(labels).toEqual(['Mo 5.', 'Di 6.', 'Mi 7.', 'Do 8.', 'Fr 9.']);
    // r12fs/fs2 (Robin N056 point 7, Anf. 7 and 8): hollows with the board's tokens – a fill, no visible edge, not dashed – and no
    // „+“ in a frame
    const looks = await page.locator(frameSel).evaluateAll((els) => els.map((e) => { const c = getComputedStyle(e); return { bg: c.backgroundColor, edge: c.borderTopColor, style: c.borderTopStyle, radius: c.borderTopLeftRadius, h: e.getBoundingClientRect().height }; }));
    for (const l of looks) {
      expect(/rgba\(\s*\d+,\s*\d+,\s*\d+,\s*0\s*\)|transparent/.test(l.bg), `a fill (${l.bg})`).toBe(false);
      expect(/rgba\(\s*\d+,\s*\d+,\s*\d+,\s*0\s*\)|transparent/.test(l.edge), `no visible edge (${l.edge})`).toBe(true);
      // r13-u9 (VORGABE r13-u9a §2): an empty compartment is a narrow row (RADIUS.block, 6; r14-fm2: no longer the old `chip`), one
      // with cards RADIUS.slot
      expect([l.style, l.radius]).toEqual(['solid', l.h <= 20.5 ? '6px' : '12px']);
    }
    await expect(page.locator(`${SCENE} [data-mpage="${W41}"]`).getByRole('button', { name: /^Element in „.*“ anlegen$/ })).toHaveCount(0);
    // R13-U9-B3 (AS-32 (b) Robin N094, r13-k2 K-E2): coming from a filled compartment right above, the empty „Di“ (a narrow row since
    // r13-u9) no longer passes under the finger when the gap leaves the section above – the hand with one look lands in it.
    const sport = ((await page.locator(frameSel).first().getAttribute('data-mslotframe')) ?? '').split('/')[1];
    const diBox = await boxOf(page.locator(frameSel).filter({ hasText: 'Di' }));
    // a card above the frames (the previous section) – its grip; at the touch a card carries no id: the database tells which one moved
    const pick = await page.evaluate(
      ({ scene, week, grip, maxY }) => {
        for (const g of document.querySelectorAll(`${scene} [data-mpage="${week}"] ${grip}`)) {
          const r = g.getBoundingClientRect();
          if (!(r.width > 0 && r.left >= 0 && r.right <= innerWidth && r.top > 120 && r.bottom < maxY)) continue;
          const card = g.parentElement?.closest('[role="button"]');
          if (!card) continue;
          return { label: card.getAttribute('aria-label') ?? '', grip: { x: r.left, y: r.top, w: r.width, h: r.height } };
        }
        return null;
      },
      { scene: SCENE, week: W41, grip: GRIP, maxY: diBox.y - 20 },
    );
    expect(pick, 'a card with its grip above the frames').not.toBeNull();
    const before = new Map((await allItems(page)).map((i) => [i.id, i.columnId]));
    const cdp = await page.context().newCDPSession(page);
    try {
      await gripDrag(page, cdp, pick!.grip, () => centerOf(page.locator(frameSel).filter({ hasText: 'Di' })));
    } finally {
      await cdp.detach();
    }
    await expect.poll(async () => (await allItems(page)).filter((i) => i.columnId === sport && before.get(i.id) !== sport).length).toBe(1);
    const moved = (await allItems(page)).find((i) => i.columnId === sport && before.get(i.id) !== sport)!;
    expect(moved.date).toBe(TUESDAY);
    expect(pick!.label.startsWith(moved.title)).toBe(true);
    // it stands in the frame „Di“ now
    const di2 = await boxOf(page.locator(frameSel).filter({ hasText: 'Di' }));
    const inFrame = await page.locator(`${SCENE} [data-mpage="${W41}"] [role="button"][aria-label^="${moved.title}, Di"]`).evaluateAll(
      (els, f) =>
        els.some((e) => {
          const r = e.getBoundingClientRect();
          return r.top >= f.y - 1 && r.bottom <= f.y + f.height + 1 && r.left >= f.x && r.right <= f.x + f.width + 1;
        }),
      di2,
    );
    expect(inFrame, 'the card stands in the frame „Di“').toBe(true);
  });

  test('r12fs/fs4 Anf. 5: „Alle entfernen“ im Spalten-Manager der Einstellungen fragt (44-px-Tasten), danach keine Fächer; Rückgängig holt sie zurück', async ({ page }) => {
    await gotoReady(page, '/settings');
    await page.getByRole('button', { name: 'Fächer von „Sport“ bearbeiten', exact: true }).tap();
    const all = page.getByRole('button', { name: 'Alle Fächer entfernen' });
    await expect(all, 'no compartments, no „Alle entfernen“').toHaveCount(0);
    // r13-g2 (G2-E1): „Wochentage“ lays out Mo–Fr at once (before: the template „Mo–Fr“)
    await page.getByRole('radio', { name: 'Wochentage' }).tap();
    await expect(toast(page)).toContainText('Fächer: Wochentage');
    await all.tap();
    const question = page.getByRole('alert').filter({ hasText: 'Fächer entfernen?' });
    await expect(question).toContainText(/^Alle 5 Fächer entfernen\? /);
    await expect(all, 'while the question is open its verb is the only red „Alle entfernen“ (FS4-FAECHER-KOPF-B2)').toHaveCount(0);
    for (const name of ['Abbrechen', 'Alle entfernen']) {
      const b = await boxOf(question.getByRole('button', { name, exact: true }));
      expect(Math.min(b.width, b.height), `${name}: a 44-px target`).toBeGreaterThanOrEqual(44);
    }
    await question.getByRole('button', { name: 'Alle entfernen', exact: true }).tap();
    await expect(toast(page)).toContainText('Alle Fächer entfernt');
    await expect(page.getByText(/^Noch keine Fächer\./)).toBeVisible();
    await toast(page).getByRole('button', { name: 'Rückgängig' }).tap();
    await expect(page.getByRole('button', { name: 'Freitag', exact: true })).toHaveAttribute('aria-pressed', 'true');
  });

  for (const twin of TIMING_TWINS) test(twin.title('Landung ohne Sprung (P13-B6): ohne Datum in „Mi“ (die Datumszeile kommt dazu), dann unter die Fächer (sie geht, 9a)'), twin.details(), async ({ page }) => {
    await gotoReady(page, '/settings');
    await page.getByRole('button', { name: 'Fächer von „Sport“ bearbeiten', exact: true }).tap();
    // r13-g2 (G2-E1): „Wochentage“ lays out Mo–Fr at once (before: the template „Mo–Fr“)
    await page.getByRole('radio', { name: 'Wochentage' }).tap();
    await expect(toast(page)).toContainText('Fächer: Wochentage');
    await gotoReady(page, '/');
    const frameSel = `${SCENE} [data-mpage="${W41}"] [data-mslotframe^="${W41}/"]`;
    await scrollPhoneTo(page, frameSel, 470);
    const sport = ((await page.locator(frameSel).first().getAttribute('data-mslotframe')) ?? '').split('/')[1];
    const miBox = await boxOf(page.locator(frameSel).filter({ hasText: 'Mi' }));
    // an undated card above the frames, and the head of the panel below „Sport“ (moves with everything below the drop)
    const pick = await page.evaluate(
      ({ scene, week, grip, maxY, frames }) => {
        const fr = [...document.querySelectorAll(frames)].find((f) => (f.textContent ?? '').trim().replace(/ \d+\.$/, '') === 'Fr')!.getBoundingClientRect();
        const next = [...document.querySelectorAll(`${scene} [data-mpage="${week}"] [role="button"][aria-label$=", ausgeklappt"]`)].find((h) => h.getBoundingClientRect().top > fr.bottom);
        for (const g of document.querySelectorAll(`${scene} [data-mpage="${week}"] ${grip}`)) {
          const r = g.getBoundingClientRect();
          if (!(r.width > 0 && r.left >= 0 && r.right <= innerWidth && r.top > 120 && r.bottom < maxY)) continue;
          const card = g.parentElement?.closest('[role="button"]');
          const label = card?.getAttribute('aria-label') ?? '';
          if (!card || /, (Mo|Di|Mi|Do|Fr|Sa|So)\b/.test(label)) continue;
          return { label, grip: { x: r.left, y: r.top, w: r.width, h: r.height }, next: next?.getAttribute('aria-label') ?? '' };
        }
        return null;
      },
      { scene: SCENE, week: W41, grip: GRIP, maxY: miBox.y - 20, frames: frameSel },
    );
    expect(pick, 'an undated card with its grip above the frames').not.toBeNull();
    expect(pick!.next, 'a panel below „Sport“').not.toBe('');
    const nextSel = `${SCENE} [data-mpage="${W41}"] [role="button"][aria-label="${pick!.next}"]`;
    const probes: PaintProbe[] = [
      { name: 'mo', selector: frameSel, text: 'Mo' },
      { name: 'di', selector: frameSel, text: 'Di' },
      { name: 'mi', selector: frameSel, text: 'Mi' },
      { name: 'do', selector: frameSel, text: 'Do' },
      { name: 'next', selector: nextSel },
    ];
    const before = new Map((await allItems(page)).map((i) => [i.id, i.columnId]));
    const cdp = await page.context().newCDPSession(page);
    let samples: PaintSample[] = [];
    try {
      await gripDrag(
        page,
        cdp,
        pick!.grip,
        () => centerOf(page.locator(frameSel).filter({ hasText: 'Mi' })),
        async () => {
          await startPaintSampler(page, probes);
          await page.waitForTimeout(100);
        },
      );
      await page.waitForTimeout(900);
      samples = await stopPaintSampler(page);
    } finally {
      await cdp.detach();
    }
    await expect.poll(async () => (await allItems(page)).filter((i) => i.columnId === sport && before.get(i.id) !== sport).length).toBe(1);
    const moved = (await allItems(page)).find((i) => i.columnId === sport && before.get(i.id) !== sport)!;
    expect(moved.date).toBe(WEDNESDAY);
    // the gap while held already had the height the card lands with (its date line): the frame keeps its height
    const miH = expectNoJump(samples, 'mi', 'h');
    expect(Math.abs(miH.to - miH.from), `„Mi“ ${miH.from} → ${miH.to}`).toBeLessThanOrEqual(1);
    // r13-k2 (K-E2): a compartment above „Mi“ may hold room while the finger is below it (the gap that left it was taller than the
    // one „Mi“ took); the drop lets that room go – „Mi“ and everything below it rise together by exactly what the compartments above
    // it give back (R13-K2-B3: bounded by the held room), never more than a narrow row (20 px), nothing moves down, no jump
    const miY = expectNoJump(samples, 'mi', 'y');
    expect(miY.to - miY.from, `„Mi“ ${miY.from} → ${miY.to}: never down`).toBeLessThanOrEqual(1);
    const moH = expectNoJump(samples, 'mo', 'h');
    const diH = expectNoJump(samples, 'di', 'h');
    const givenBack = moH.from - moH.to + (diH.from - diH.to);
    expect(givenBack, `held room above „Mi“ (Mo ${moH.from} → ${moH.to}, Di ${diH.from} → ${diH.to})`).toBeLessThanOrEqual(20 + 1);
    expect(Math.abs(miY.from - miY.to - givenBack), `„Mi“ rises by the held room ${givenBack}`).toBeLessThanOrEqual(1);
    const doY = expectNoJump(samples, 'do', 'y');
    expect(Math.abs(doY.to - doY.from - (miY.to - miY.from)), `„Do“ ${doY.from} → ${doY.to} with „Mi“`).toBeLessThanOrEqual(1);
    const nextY = expectNoJump(samples, 'next', 'y');
    expect(Math.abs(nextY.to - nextY.from - (miY.to - miY.from)), `head below ${nextY.from} → ${nextY.to} with „Mi“`).toBeLessThanOrEqual(1);

    // and back out below the compartments: it loses its date (9a, toast) and so its date line – the gap there is the card without it
    await scrollPhoneTo(page, frameSel, 250);
    const card = page.locator(`${SCENE} [data-mpage="${W41}"] [role="button"][aria-label^="${moved.title}, Mi"]`);
    await expect(card).toHaveCount(1);
    const grip2 = await boxOf(card.locator('[data-cardtitle]'));
    const cdp2 = await page.context().newCDPSession(page);
    try {
      await gripDrag(
        page,
        cdp2,
        { x: grip2.x, y: grip2.y, w: grip2.width, h: grip2.height },
        async () => {
          const fr = await boxOf(page.locator(frameSel).filter({ hasText: 'Fr' }));
          return { x: fr.x + fr.width / 2, y: fr.y + fr.height + 30 };
        },
        async () => {
          await startPaintSampler(page, probes);
          await page.waitForTimeout(100);
        },
      );
      await page.waitForTimeout(900);
      samples = await stopPaintSampler(page);
    } finally {
      await cdp2.detach();
    }
    await expect(toast(page)).toContainText('Aus Fach „Mi“ genommen · Datum entfernt');
    expect((await storedItem(page, moved.id))?.date).toBeUndefined();
    const nextY2 = expectNoJump(samples, 'next', 'y');
    expect(Math.abs(nextY2.to - nextY2.from), `head below ${nextY2.from} → ${nextY2.to}`).toBeLessThanOrEqual(1);
    expectNoJump(samples, 'mi', 'h');
    expectNoJump(samples, 'do', 'y');
  });
});

// --- look (new baselines: the compartments are new) -------------------------------------------------------------------------------

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`r12s/p13 visual ${scheme}`, { tag: ['@desktop', '@faecher', '@spalten'] }, () => {
    test.use({ colorScheme: scheme });
    test(`compartments ${scheme} @visual`, async ({ page }) => {
      await gotoReady(page, '/');
      await makeCompartments(page, 'Sport');
      await page.mouse.move(30, 880);
      await page.waitForTimeout(600);
      const head = await boxOf(page.locator(`${SCENE} [data-colhead]`).filter({ hasText: 'Sport' }).first());
      await expect(page).toHaveScreenshot(`compartments-${scheme}.png`, { maxDiffPixelRatio: 0.01, animations: 'disabled', clip: { x: head.x - 20, y: 0, width: head.width + 40, height: 520 } });
    });
  });
}
