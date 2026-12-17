// Bedienmuster je Ansicht (r12c/p15a Anf. 7, docs/wissen/bedienmuster.md; N037
//): one row per pattern and view – a difference between views is a finding. This package writes
// the rows for board and calendar (Esc sequence, Delete, creating, click/tap, the undo button and toast); 16a (Dateien), 16b, 17b
// (Pinnwand, at the end), 17c and 18 add theirs; r13-u1 the row „Klick in Lesekarte“ (U-E1) at the very end; r13-u4 the rows
// „Ziehen oder Text“ (BM-12, U-E8) and „Entf fragt“ (BM-13, U-E9) for board and calendar; r13-u3 (R13-U3-B7) BM-12 for the pinboard's item card.
// r13-w4 (BM-17) on the board. r13-w5: BM-14, BM-16 and BM-17 in the calendar (routine days).
// r13-u12: „Mehrfachauswahl“ (BM-18) on the board; the calendar keeps the single selection. r13-kd6a: „Tasten“ in the calendar
// (Space lifts a tray chip like a card).
// r13-g1: BM-12 for a note and a document written in their pinboard cards (the mouse pointer: text cursor over the field).
// r13-g11: BM-03 on the board with two kinds – „+ Aufgabe“, „+ Termin“, N and Umschalt+N; r13-kd4: the calendar the same (its head's
// „+ Aufgabe“ and „+ Termin“, Umschalt+N, the kind by place – a click into the grid an appointment).
// r13-g5: BM-06 – the board's element panel on the right (N083 V389, N095 V408; overturns of N037 for
// it), the library on the left; r13-g6: the calendar's on the right as well (its tray stays left); r13-g7: the pinboard's too.
// r13-kl1 (N125 V481): without a choice of the
// device the board's element panel stands on the left again (in flow and as an overlay); calendar and pinboard stay on the right.
// r13-g8: BM-04 – the details' bin in their head beside „Schließen“; BM-16 – the kind of a routine through the head's switch.
// r13-g9: BM-22 – the short note at rest as text, a click writes at the place (details and detail card, one building block).
// r13-g26: BM-21 – the date picker: its trigger opens a docked window, Esc closes it first (focus back), a click beside only it.
// r13-g27: BM-21 typing – a character on the trigger opens with it in the text field, Enter takes the preview.
// r13-g30: BM-21 „week or day“ – the details' week opens the picker docked at the stepper's middle; Esc and a click beside close only
// it, a week cell moves the item (weekday and clock time stay).
// r13-fk1: BM-02 and BM-07 in the window „Kategorien“ of the board's edit mode (its own window since FK1-E2) – Esc first reverts a
// name's draft (the window stays), then closes it (focus back on its half); the suggestion „Prioritäten“ is one undo entry.

import type { Locator, Page } from '@playwright/test';

import { ansicht, pinnwandWerkzeug, pinnwandWerkzeuge, spaltenBearbeitenUmschalten } from './ansicht';
import { boxOf, expect, expectAddress, gotoReady, holdUntilLifted, onScreen, openCanvasAt, type Point, scrimArmed, test, timedMouse } from './fixtures';
import { anlegenAmOrt } from './kalenderFlaeche';
import { boardPanelRight } from './leisteSeite';

const SCENE = '[data-tabscene="active"]';
const sideState = (page: Page) => page.locator(`${SCENE} [data-side="details"]`).getAttribute('data-sidestate');
const toast = (page: Page) => page.getByRole('alert');
const topbarUndo = (page: Page) => page.locator(SCENE).getByRole('toolbar', { name: 'Kopfzeile' }).getByRole('button', { name: /^Rückgängig/ });

// ── Board ──

/** A card fully in view, away from heads, toast and the auto-scroll edges, with a point on its free surface. */
async function boardCard(page: Page): Promise<{ id: string; at: Point; title: string }> {
  const card = await onScreen(page.locator(`${SCENE} [data-itemid][data-inline="1"]:not([aria-label*=", erledigt"])`), { inset: { top: 200, left: 430, bottom: 160, right: 20 } });
  const id = (await card.getAttribute('data-itemid'))!;
  const b = await boxOf(card);
  const title = (await card.locator('[data-cardtitle]').textContent()) ?? '';
  return { id, at: { x: b.x + 10, y: b.y + b.height - 4 }, title };
}
const card = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-itemid="${id}"]`);

test.describe('Bedienmuster Board, Maus 1440 (BM-01 bis BM-08)', { tag: ['@desktop', '@board', '@details'] }, () => {
  test.beforeEach(async ({ page }) => {
    await gotoReady(page, '/');
  });

  test('Auswahl: ein Klick wählt, öffnet die Details und setzt den Cursor in den Titel', async ({ page }) => {
    const c = await boardCard(page);
    await page.mouse.click(c.at.x, c.at.y);
    await expectAddress(page, `/?item=${c.id}`);
    await expect.poll(() => sideState(page)).toBe('open');
    await expect(card(page, c.id).locator('textarea')).toBeFocused();
  });

  // BM-06 (r13-kl1, N125 V481; r13-g5 had it on the right after N083 V389): die Element-Leiste im Board ohne eigene Wahl
  // links, nur offen oder zu, ein X; je Ansicht umstellbar (leiste-seite.spec.ts); die Bibliothek bleibt links (Fall
  // „Seitenleiste und Rückgängig“ unter Dateien)
  test('Seitenleiste (BM-06): die Element-Leiste steht links am Fensterrand, nur offen oder zu, ein X', async ({ page }) => {
    const c = await boardCard(page);
    await page.mouse.click(c.at.x, c.at.y);
    await expect.poll(() => sideState(page)).toBe('open');
    const hull = page.locator(`${SCENE} [data-side="details"]`);
    await expect(hull).toHaveAttribute('data-sideedge', 'left');
    await expect.poll(async () => Math.round((await boxOf(hull)).x)).toBe(0);
    await expect(page.getByRole('button', { name: 'Schließen', exact: true })).toHaveCount(1);
    await expect(page.getByRole('button', { name: /^(Zuklappen|Aufklappen)/ })).toHaveCount(0);
  });

  test('Esc: erst den Entwurf verwerfen (Auswahl bleibt), dann die Details schließen', async ({ page }) => {
    const c = await boardCard(page);
    await page.mouse.click(c.at.x, c.at.y);
    await expect(card(page, c.id).locator('textarea')).toBeFocused();
    await page.keyboard.type(' Entwurf');
    await page.keyboard.press('Escape');
    await expect(card(page, c.id).locator('textarea')).toHaveCount(0);
    await expect(card(page, c.id).locator('[data-cardtitle]')).toHaveText(c.title);
    await expect.poll(() => sideState(page)).toBe('open');
    await page.keyboard.press('Escape');
    await expect.poll(() => sideState(page)).toBe('closed');
    await expectAddress(page, '/');
  });

  test('Esc im Dokument (BM-02, 15b): speichert und beendet das Schreiben (Details bleiben), erst das nächste Esc schließt', async ({ page }) => {
    const c = await boardCard(page);
    await page.mouse.click(c.at.x, c.at.y);
    await page.keyboard.press('Escape'); // ends the title edit the click opened (B P10)
    const details = page.locator(`${SCENE} [data-panel="details"]`);
    const field = details.getByRole('textbox', { name: 'Dokument' });
    // r13-g10 (G10-E1, G10-E3): the details read at rest, without a switch – a click into the reading (the empty area or the
    // read text) writes, either way
    const reading = details.locator('[data-emptyread], [data-readcard="shown"]').first();
    await expect(reading).toBeVisible();
    await reading.click();
    await expect(field).toBeFocused();
    await page.keyboard.type(' Esc-Probe');
    await page.keyboard.press('Escape');
    await expect(details.locator('[data-docstate="read"]')).toHaveCount(1);
    // r12c/p16b1: the chip repeats a title taken from the first line – the text is looked for in the editor
    await expect(details.locator('[data-docstate]').getByText('Esc-Probe')).toBeVisible();
    await expect.poll(() => sideState(page)).toBe('open');
    await page.keyboard.press('Escape');
    await expect.poll(() => sideState(page)).toBe('closed');
  });

  test('Löschen: Entf fragt, ein zweites Entf löscht die Auswahl, der Toast nimmt es zurück', async ({ page }) => {
    const c = await boardCard(page);
    await page.mouse.click(c.at.x, c.at.y);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Delete');
    // r13-u4 (U-E9): Entf asks at the card or block, the second Entf confirms
    await expect(page.locator('[data-confirm="item"]')).toBeVisible();
    await page.keyboard.press('Delete');
    await expect(card(page, c.id)).toHaveCount(0);
    await expect(toast(page)).toContainText('Element gelöscht');
    await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
    await expect(card(page, c.id)).toHaveCount(1);
  });

  // r13-g8 (G8-E1, BM-04): the bin stands in the details' head beside „Schließen“ (before in the title row). r14-ru (E30;
  // N237, L-78): it deletes a single element without a question, as the menu and the drag do (überholt: fs8 „asks first“, V293)
  test('Löschen (r13-g8, r14-ru): der Mülleimer im Kopf der Details löscht ohne Frage, der Toast nimmt es zurück', async ({ page }) => {
    const c = await boardCard(page);
    await page.mouse.click(c.at.x, c.at.y);
    await page.keyboard.press('Escape');
    await expect(page.locator(`${SCENE} [data-panel="details"] [data-detailshead]`).getByRole('button', { name: 'Element löschen', exact: true })).toHaveCount(1);
    await page.locator(`${SCENE} [data-panel="details"]`).getByRole('button', { name: 'Element löschen', exact: true }).click();
    await expect(card(page, c.id)).toHaveCount(0);
    await expect(page.getByRole('alertdialog'), 'no question (E30)').toHaveCount(0);
    await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
    await expect(card(page, c.id)).toHaveCount(1);
  });

  // r13-g11 (V410, BM-03): the field holds „+ Aufgabe“ and „+ Termin“; a new task reads „Neue Aufgabe“ (before
  // „Neues Element“), a new appointment „Neuer Termin“ – the calendar the same since r13-kd4 (its rows below)
  test('Anlegen: „+ Aufgabe“ legt „Neue Aufgabe“ an, der Titel im Kasterl ganz markiert (die Details öffnen nicht von selbst)', async ({ page }) => {
    // by the kind's mark – r14-al1 (R14-AL1-B3, L-78 with N283): the names carry column and week („Aufgabe in Sport, KW 41 anlegen“)
    const add = await onScreen(page.locator(`${SCENE} [data-addkind="task"]`), { inset: { top: 160, bottom: 110 } });
    await add.click();
    const field = page.locator(`${SCENE} [data-itemid] textarea`);
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('Neue Aufgabe');
    expect(await field.evaluate((el) => [(el as HTMLTextAreaElement).selectionStart, (el as HTMLTextAreaElement).selectionEnd])).toEqual([0, 'Neue Aufgabe'.length]);
    await expect.poll(() => sideState(page)).not.toBe('open');
  });

  test('Anlegen: „+ Termin“ legt „Neuer Termin“ an – ein Termin mit dem Termin-Zeichen, der Titel im Kasterl ganz markiert', async ({ page }) => {
    const add = await onScreen(page.locator(`${SCENE} [data-addkind="event"]`), { inset: { top: 160, bottom: 110 } });
    await add.click();
    const field = page.locator(`${SCENE} [data-itemid] textarea`);
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('Neuer Termin');
    expect(await field.evaluate((el) => [(el as HTMLTextAreaElement).selectionStart, (el as HTMLTextAreaElement).selectionEnd])).toEqual([0, 'Neuer Termin'.length]);
    const id = await field.evaluate((el) => el.closest('[data-itemid]')?.getAttribute('data-itemid') ?? '');
    await page.keyboard.press('Escape');
    await expect(page.locator(`${SCENE} [data-eventmark="${id}"]`)).toHaveCount(1);
  });

  // r12c/p18 Anf. 3b: N creates in the board too – the same path as „+ Element“ (the cell of the chosen card, else the current week
  // × the first column), the title fully marked; r13-g11 (G11-E6): Umschalt+N the same way as an appointment
  test('Anlegen: N legt „Neue Aufgabe“ an wie „+ Aufgabe“, Umschalt+N „Neuer Termin“ wie „+ Termin“, der Titel im Kasterl ganz markiert', async ({ page }) => {
    await page.keyboard.press('n');
    const field = page.locator(`${SCENE} [data-itemid] textarea`);
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('Neue Aufgabe');
    expect(await field.evaluate((el) => [(el as HTMLTextAreaElement).selectionStart, (el as HTMLTextAreaElement).selectionEnd])).toEqual([0, 'Neue Aufgabe'.length]);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    await page.keyboard.press('Shift+N');
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('Neuer Termin');
    expect(await field.evaluate((el) => [(el as HTMLTextAreaElement).selectionStart, (el as HTMLTextAreaElement).selectionEnd])).toEqual([0, 'Neuer Termin'.length]);
  });

  // r12c/p18 Anf. 3: Strg+D = duplicate, the same key as in Dateien and on the pinboard
  test('Duplizieren: Strg+D legt direkt darunter eine Kopie an, ihr Titel ist markiert; der Toast nimmt sie zurück', async ({ page }) => {
    const c = await boardCard(page);
    await page.mouse.click(c.at.x, c.at.y);
    await page.keyboard.press('Escape');
    // by the card's name (it stays while a title is typed in the card, [data-cardtitle] does not)
    const sameTitle = page.locator(`${SCENE} [data-itemid][data-inline="1"][aria-label^="${c.title},"]`);
    const before = await sameTitle.count();
    await page.keyboard.press('Control+d');
    await expect(sameTitle).toHaveCount(before + 1);
    await expect(toast(page)).toContainText('Element dupliziert');
    const field = page.locator(`${SCENE} [data-itemid] textarea`);
    await expect(field).toBeFocused();
    expect(await field.evaluate((el) => [(el as HTMLTextAreaElement).selectionStart, (el as HTMLTextAreaElement).selectionEnd])).toEqual([0, c.title.length]);
    await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
    await expect(sameTitle).toHaveCount(before);
  });

  test('Rückgängig: der Knopf der Kopfzeile nennt Aktion und Ansicht und nimmt zurück; der Toast bestätigt', async ({ page }) => {
    const c = await boardCard(page);
    await page.mouse.click(c.at.x, c.at.y);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Delete');
    // r13-u4 (U-E9): Entf asks at the card or block, the second Entf confirms
    await expect(page.locator('[data-confirm="item"]')).toBeVisible();
    await page.keyboard.press('Delete');
    await expect(card(page, c.id)).toHaveCount(0);
    await expect(topbarUndo(page)).toHaveAccessibleName('Rückgängig: Element gelöscht (Wochenboard)');
    await topbarUndo(page).click();
    await expect(card(page, c.id)).toHaveCount(1);
    await expect(toast(page)).toContainText('Rückgängig: Element gelöscht');
    // r14-ko (BM-07, KE3): its one button is „Wiederholen“
    await expect(toast(page).getByRole('button')).toHaveText(['Wiederholen']);
  });

  // r13-u4 (U-E8, N069 Frage 2): pull = drag, until the title writes – then the text's on the text, the card's beside it
  test('Ziehen oder Text (BM-12): gewählt zieht ein Zug über den Titel das Kasterl; nach einem Klick in den Text markiert er Text', async ({ page }) => {
    const c = await boardCard(page);
    await page.mouse.click(c.at.x, c.at.y);
    const f = card(page, c.id).locator('textarea');
    await expect(f).toBeFocused();
    await page.waitForTimeout(450);
    const fb = await boxOf(f);
    const ghost = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-dragghost]')].some((g) => Number(getComputedStyle(g).opacity) > 0.05));
    // selected: a pull over the text lifts the card (Esc puts it back)
    await page.mouse.move(fb.x + 4, fb.y + 9);
    await page.mouse.down();
    await page.mouse.move(fb.x + 12, fb.y + 9);
    await expect.poll(ghost).toBe(true);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await page.waitForTimeout(700);
    // a click on the text, then a pull over it: text marked, no lift (the board glided beside the opened details: the card anew)
    const cb = await boxOf(card(page, c.id));
    await page.mouse.click(cb.x + 10, cb.y + cb.height - 3);
    await expect(f).toBeFocused();
    await page.waitForTimeout(300);
    const fb2 = await boxOf(f);
    await page.mouse.click(fb2.x + 4, fb2.y + 9);
    await page.mouse.move(fb2.x + 3, fb2.y + 9);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(fb2.x + 3 + i * 6, fb2.y + 9);
    await page.mouse.up();
    expect(await ghost()).toBe(false);
    expect(await f.evaluate((el) => (el as HTMLTextAreaElement).selectionEnd - (el as HTMLTextAreaElement).selectionStart)).toBeGreaterThan(3);
  });

  // r13-u4 (U-E9, N061 V331): Entf asks in the ready title; writing it deletes letters. N421 (Robin): the Rücktaste is the
  // text's in the open title – it deletes a letter, never asks
  test('Entf fragt (BM-13): im bereiten Titel fragt Entf, Esc lässt ihn bereit; die Rücktaste löscht einen Buchstaben (N421)', async ({ page }) => {
    const c = await boardCard(page);
    await page.mouse.click(c.at.x, c.at.y);
    const f = card(page, c.id).locator('textarea');
    await expect(f).toBeFocused();
    await page.keyboard.press('Delete');
    await expect(page.locator('[data-confirm="item"]')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-confirm="item"]')).toHaveCount(0);
    await expect(f).toBeFocused();
    expect(await f.inputValue()).toBe(c.title);
    await page.keyboard.press('Backspace');
    await expect(page.locator('[data-confirm="item"]')).toHaveCount(0);
    expect(await f.inputValue()).toBe(c.title.slice(0, -1));
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Backspace');
    await expect(page.locator('[data-confirm="item"]')).toHaveCount(0);
    expect(await f.inputValue()).toBe(c.title.slice(0, -3) + c.title.slice(-2, -1));
  });

  // r13-u12 (U-E14, N073 Frage 17): Strg-Klick chooses several, the details show one item only; Esc lets the choice go
  test('Mehrfachauswahl (BM-18): Strg-Klick wählt ein zweites Kasterl, die Details schließen, die Leiste zeigt „2 ausgewählt“; Esc hebt auf', async ({ page }) => {
    const c = await boardCard(page);
    await page.mouse.click(c.at.x, c.at.y);
    await expectAddress(page, `/?item=${c.id}`);
    await page.waitForTimeout(450);
    const other = await onScreen(page.locator(`${SCENE} [data-itemid][data-inline="1"]:not([data-itemid="${c.id}"]):not([aria-label*=", erledigt"])`), { inset: { top: 200, left: 20, bottom: 160, right: 20 } });
    const ob = await boxOf(other);
    await page.keyboard.down('Control');
    await page.mouse.click(ob.x + 10, ob.y + ob.height - 4);
    await page.keyboard.up('Control');
    await expectAddress(page, '/');
    await expect(page.locator(`${SCENE} [data-selectionbar]`)).toContainText('2 ausgewählt');
    await expect(card(page, c.id)).toHaveAttribute('aria-label', /, ausgewählt/);
    // r14-ma1 (E52, N283): chosen together with others – the strong left edge; alone only the ring
    await expect(page.locator(`${SCENE} [data-choiceedge]`)).toHaveCount(2);
    await page.keyboard.press('Escape');
    await expect(page.locator(`${SCENE} [data-selectionbar]`)).toHaveCount(0);
    await expect(page.locator(`${SCENE} [data-choiceedge]`)).toHaveCount(0);
    await expect(card(page, c.id)).not.toHaveAttribute('aria-label', /, ausgewählt/);
    // r14-ma1 (E53): „Auswählen“ in the element's menu chooses it as the Strg-click does
    await card(page, c.id).click({ button: 'right', position: { x: 10, y: 8 } });
    await page.getByRole('menu', { name: /^Element:/ }).getByRole('menuitem', { name: 'Auswählen', exact: true }).click();
    await expect(card(page, c.id)).toHaveAttribute('aria-label', /, ausgewählt/);
  });
});

// ── Kalender ──

const CUR = `${SCENE} [data-calpage="current"]`;
const block = (page: Page, id: string): Locator => page.locator(`${CUR} [data-itemid="${id}"]`).first();
const detailsTitle = (page: Page) => page.locator('[data-panel="details"] [aria-label^="Titel ändern"]');
const detailsTitleInput = (page: Page) => page.locator('[data-panel="details"] textarea[aria-label="Titel"]');

/** r13-u2 (U-E7): the calendar's detail card of `id`. */
const detailCard = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-detailcard="${id}"]`);

async function calendarBlock(page: Page): Promise<{ id: string; label: string }> {
  const b = await onScreen(page.locator(`${CUR} [data-itemid][role="button"]`).filter({ visible: true }), { inset: { top: 200, left: 440, bottom: 100 } });
  return { id: (await b.getAttribute('data-itemid'))!, label: (await b.getAttribute('aria-label')) ?? '' };
}

test.describe('Bedienmuster Kalender, Maus 1440 (BM-01 bis BM-08)', { tag: ['@desktop', '@kalender', '@details'] }, () => {
  test.beforeEach(async ({ page }) => {
    await gotoReady(page, '/calendar');
  });

  // r13-u2 (U-E7, N069): in the calendar the click opens the block's detail card – the panel only on request (BM-01, BM-06);
  // r13-kd3 (V429, KD-E3 A): as on the board the click also opens the title in the block, the caret at its end
  test('Auswahl: ein Klick auf einen Block wählt, öffnet die Detailkarte und den Titel im Block (Cursor am Ende); die Leiste kommt mit „Details“ oder I', async ({ page }) => {
    const b = await calendarBlock(page);
    await block(page, b.id).click();
    await expect(detailCard(page, b.id)).toBeVisible();
    await expect(block(page, b.id)).toHaveAttribute('data-selected', 'true');
    const field = page.locator(`${CUR} [data-itemid="${b.id}"] textarea`);
    await expect(field).toBeFocused();
    expect(await field.evaluate((el) => { const t = el as HTMLTextAreaElement; return [t.selectionStart, t.selectionEnd, t.value.length]; }), 'der Cursor am Ende').toEqual(await field.evaluate((el) => { const n = (el as HTMLTextAreaElement).value.length; return [n, n, n]; }));
    await expect(detailCard(page, b.id).locator('textarea, input'), 'die Karte hat kein Titelfeld').toHaveCount(0);
    await expect.poll(() => sideState(page)).toBe('closed');
    await expectAddress(page, '/calendar');
    // r13-kd3 (V429): the click opened the title in the block, as on the board – Esc ends it, then the key acts on the item
    await page.keyboard.press('Escape');
    await page.keyboard.press('i');
    await expect.poll(() => sideState(page)).toBe('open');
    await expectAddress(page, `/calendar?item=${b.id}`);
    await expect(detailCard(page, b.id)).toHaveCount(0);
    // with the panel open a click follows in the panel, as on the board
    await page.keyboard.press('Escape');
    await expect.poll(() => sideState(page)).toBe('closed');
    await block(page, b.id).click();
    await detailCard(page, b.id).getByRole('button', { name: 'Details', exact: true }).click();
    await expect.poll(() => sideState(page)).toBe('open');
  });

  // BM-06 (r13-g6, N083 V389, N095 V408): die Element-Leiste rechts wie im Board, die
  // Ablage bleibt links; nur offen oder zu, ein X
  test('Seitenleiste (BM-06): die Element-Leiste steht rechts am Fensterrand, die Ablage links, nur offen oder zu, ein X', async ({ page }) => {
    const b = await calendarBlock(page);
    await block(page, b.id).click();
    await expect(detailCard(page, b.id)).toBeVisible();
    // r13-kd3 (V429): the click opened the title in the block, as on the board – Esc ends it, then the key acts on the item
    await page.keyboard.press('Escape');
    await page.keyboard.press('i');
    await expect.poll(() => sideState(page)).toBe('open');
    const hull = page.locator(`${SCENE} [data-side="details"]`);
    await expect(hull).toHaveAttribute('data-sideedge', 'right');
    await expect.poll(async () => { const h = await boxOf(hull); return Math.round(h.x + h.width); }).toBe(page.viewportSize()!.width);
    // the tray stays left: r14-ka2 (E15, L-78) beside the details at 1440 the bar keeps 115 px a day and stays open at the left
    // edge (überholt: „band axis, K06 … as the button at the front of the calendar's head“)
    const tray = await boxOf(page.locator(`${SCENE} [data-calside="open"]`));
    expect(tray.x).toBeLessThanOrEqual(1);
    await expect(page.getByRole('button', { name: 'Schließen', exact: true })).toHaveCount(1);
    await expect(page.getByRole('button', { name: /^(Zuklappen|Aufklappen)/ })).toHaveCount(0);
  });

  // r13-kd3 (V429, BM-01): the click opens the title in the block as on the board – the first Esc ends it (the card stays, the block
  // selected), the second closes the card (before: one Esc closed it)
  test('Esc: erst endet der Titel im Block (die Karte bleibt), dann schließt die Karte (Fokus zurück an den Block); bei offener Leiste erst den Entwurf verwerfen, dann die Details schließen', async ({ page }) => {
    const b = await calendarBlock(page);
    await block(page, b.id).click();
    await expect(detailCard(page, b.id)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator(`${CUR} [data-itemid="${b.id}"] textarea`)).toHaveCount(0);
    await expect(detailCard(page, b.id)).toBeVisible();
    await expect(block(page, b.id)).toHaveAttribute('data-selected', 'true');
    await page.keyboard.press('Escape');
    await expect(detailCard(page, b.id)).toHaveCount(0);
    await expect(block(page, b.id)).toBeFocused();
    await expect(block(page, b.id)).toHaveAttribute('data-selected', 'false');
    await block(page, b.id).click();
    // r13-kd3 (V429): the click opened the title in the block, as on the board – Esc ends it, then the key acts on the item
    await page.keyboard.press('Escape');
    await page.keyboard.press('i');
    await expect.poll(() => sideState(page)).toBe('open');
    await detailsTitle(page).click();
    await expect(detailsTitleInput(page)).toBeFocused();
    await page.keyboard.press('End');
    await page.keyboard.type(' Entwurf');
    await page.keyboard.press('Escape');
    await expect(detailsTitleInput(page)).toHaveCount(0);
    await expect(block(page, b.id)).toHaveAttribute('aria-label', b.label);
    await expect.poll(() => sideState(page)).toBe('open');
    await page.keyboard.press('Escape');
    await expect.poll(() => sideState(page)).toBe('closed');
    await expectAddress(page, '/calendar');
  });

  test('Löschen: Entf fragt, ein zweites Entf löscht den Block der Karte, der Toast nimmt es zurück', async ({ page }) => {
    const b = await calendarBlock(page);
    await block(page, b.id).click();
    await expect(detailCard(page, b.id)).toBeVisible();
    await page.keyboard.press('Delete');
    // r13-u4 (U-E9): Entf asks at the card or block, the second Entf confirms
    await expect(page.locator('[data-confirm="item"]')).toBeVisible();
    await page.keyboard.press('Delete');
    await expect(page.locator(`${CUR} [data-itemid="${b.id}"]`)).toHaveCount(0);
    await expect(toast(page)).toContainText('Element gelöscht');
    await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
    await expect(block(page, b.id)).toBeVisible();
  });

  // r14-ru (E30; N237, L-78): the card's bin as the board's – without a question, the toast takes it back (überholt: fs8,
  // r13-u2 „fragt erst“)
  test('Löschen (r13-u2, r14-ru): der Mülleimer in der Karte löscht ohne Frage wie im Board, der Toast nimmt es zurück', async ({ page }) => {
    const b = await calendarBlock(page);
    await block(page, b.id).click();
    await expect(detailCard(page, b.id)).toBeVisible();
    await detailCard(page, b.id).getByRole('button', { name: 'Element löschen', exact: true }).click();
    await expect(block(page, b.id)).toHaveCount(0);
    await expect(page.getByRole('alertdialog'), 'no question (E30)').toHaveCount(0);
    await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
    await expect(block(page, b.id)).toBeVisible();
  });

  // r14-kl (N224 question 7, E3; BM-04): as on the board and the phone – while a block is lifted „Löschen“ stands at the bottom,
  // the drop there deletes without a question, the toast takes it back (tests/web/kalender-loeschen.spec.ts in every format)
  test('Löschen (r14-kl): Ziehen auf „Löschen“ unten löscht ohne Frage, der Toast nimmt es zurück', async ({ page }) => {
    const b = await calendarBlock(page);
    const from = await boxOf(block(page, b.id));
    const start = { x: from.x + Math.min(20, from.width / 3), y: from.y + Math.min(10, from.height / 2) };
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    for (let i = 1; i <= 6; i++) await page.mouse.move(start.x, start.y + i * 5);
    const bar = page.locator(`${SCENE} [data-deletebar]`).first();
    await expect.poll(() => bar.evaluate((el) => Number(getComputedStyle(el).opacity))).toBeGreaterThan(0.95);
    const z = await boxOf(bar);
    for (let i = 1; i <= 16; i++) await page.mouse.move(start.x + ((z.x + z.width / 2 - start.x) * i) / 16, start.y + 30 + ((z.y + z.height / 2 - start.y - 30) * i) / 16);
    await page.mouse.up();
    await expect(page.locator(`${CUR} [data-itemid="${b.id}"]`)).toHaveCount(0);
    await expect(page.locator('[data-confirm]')).toHaveCount(0);
    await expect(toast(page)).toContainText('Element gelöscht');
    await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
    await expect(block(page, b.id)).toBeVisible();
  });

  // r13-kd4 (KD-E5 A, KD-E6 A): a clock time makes an appointment, „Neuer Termin“ (before „Neues Element“); it ends in the state
  // after a click – selected, the detail card open, the title marked in the block
  test('Anlegen: ein Klick ins leere Raster legt „Neuer Termin“ an, der Titel ganz markiert, die Karte offen', async ({ page }) => {
    await page.locator(SCENE).getByRole('button', { name: 'Stunden anzeigen' }).click();
    await expect(page.getByText('10:00', { exact: true }).first()).toBeVisible();
    const day = await boxOf(page.locator(CUR).locator('[aria-label="Do 8"]'));
    const x = day.x + day.width / 2;
    let spot: Point | undefined;
    for (const hour of ['10:00', '11:00', '14:00', '15:00', '16:00']) {
      const h = await boxOf(page.getByText(hour, { exact: true }).first());
      const y = h.y + h.height / 2 + 6;
      const free = await page.evaluate(({ px, py }) => {
        const el = document.elementFromPoint(px, py);
        return !!el && !el.closest('[data-itemid]');
      }, { px: x, py: y });
      if (free && y > 200 && y < page.viewportSize()!.height - 20) {
        spot = { x, y };
        break;
      }
    }
    expect(spot, 'a free spot on Thursday').toBeDefined();
    // r14-al2 (E51; L-78 with N283): the click chooses the place, „Termin“ creates
    await anlegenAmOrt(page, spot!);
    const field = page.getByRole('textbox', { name: 'Titel bearbeiten' });
    await expect(field).toBeFocused();
    expect(await field.evaluate((el) => [(el as HTMLInputElement).value, (el as HTMLInputElement).selectionStart, (el as HTMLInputElement).selectionEnd])).toEqual(['Neuer Termin', 0, 'Neuer Termin'.length]);
    await expect(page.locator(`${SCENE} [data-detailcard]`).locator('[data-kindswitch]').getByRole('button', { name: 'Termin', exact: true })).toHaveAttribute('aria-pressed', 'true');
  });

  // r12c/p18 Anf. 3b: N creates in the calendar on the chosen block's day, else today – the day only, no clock time; r13-kd4: a task,
  // „Neue Aufgabe“ as on the board (before „Neues Element“); Umschalt+N an appointment as on the board
  test('Anlegen: N legt „Neue Aufgabe“ am heutigen Tag an (nur der Tag), Umschalt+N „Neuer Termin“, der Titel ganz markiert', async ({ page }) => {
    const field = page.getByRole('textbox', { name: 'Titel bearbeiten' });
    for (const [key, title] of [['n', 'Neue Aufgabe'], ['Shift+N', 'Neuer Termin']] as const) {
      await page.keyboard.press(key);
      await expect(field).toBeFocused();
      expect(await field.evaluate((el) => [(el as HTMLInputElement).value, (el as HTMLInputElement).selectionStart, (el as HTMLInputElement).selectionEnd])).toEqual([title, 0, title.length]);
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
    }
  });

  // r13-kd4 (KV-02, V410): the calendar's head carries the board's two buttons – the same words and kinds
  test('Anlegen: „+ Aufgabe“ und „+ Termin“ im Kalenderkopf legen „Neue Aufgabe“ bzw. „Neuer Termin“ an, der Titel ganz markiert', async ({ page }) => {
    const field = page.getByRole('textbox', { name: 'Titel bearbeiten' });
    for (const [name, title] of [['Aufgabe anlegen', 'Neue Aufgabe'], ['Termin anlegen', 'Neuer Termin']] as const) {
      await page.locator(SCENE).getByRole('button', { name, exact: true }).first().click();
      await expect(field).toBeFocused();
      expect(await field.evaluate((el) => [(el as HTMLInputElement).value, (el as HTMLInputElement).selectionStart, (el as HTMLInputElement).selectionEnd])).toEqual([title, 0, title.length]);
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
    }
  });

  // r14-kr2 (E57; N211, N310): the tray's groups carry „+ Aufgabe“ without pointing at them – one press creates, as the other
  // ways – and beside it r14-kg2 (ME16, L-78 nach N319): „+ Kategorie“ with a field in place of the line (before: „Kategorien …“ with
  // the column's window)
  test('Anlegen: in der Ablage steht „+ Aufgabe“ bei jeder Spalte ohne Zeigen, ein Druck legt „Neue Aufgabe“ an; „+ Kategorie“ öffnet ein Feld, Esc schließt es', async ({ page }) => {
    const tray = page.locator(`${SCENE} [data-calside="open"]`);
    const groups = tray.locator('[data-traygroup]');
    expect(await groups.count()).toBe(4);
    await expect(tray.locator('[data-trayaction="task"]')).toHaveCount(4);
    await expect(tray.locator('[data-trayaction="label"]')).toHaveCount(4);
    const add = groups.first().getByRole('button', { name: /^Aufgabe in .+ anlegen$/ });
    expect(await add.evaluate((el) => Number(getComputedStyle(el.firstElementChild as Element).opacity)), 'ohne Zeigen sichtbar').toBe(1);
    const labels = groups.first().getByRole('button', { name: /^Kategorie in .+ anlegen$/ });
    await labels.click();
    const labelField = groups.first().locator('[data-traylabelfield]');
    await expect(labelField).toBeVisible();
    await expect(page.getByRole('dialog', { name: /^Kategorien · / }), 'kein Fenster').toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(labelField).toHaveCount(0);
    await expect(labels, 'der Fokus ist wieder am Knopf').toBeFocused();
    await add.click();
    const field = page.getByRole('textbox', { name: 'Titel bearbeiten' });
    await expect(field).toBeFocused();
    expect(await field.evaluate((el) => [(el as HTMLInputElement).value, (el as HTMLInputElement).selectionStart, (el as HTMLInputElement).selectionEnd])).toEqual(['Neue Aufgabe', 0, 'Neue Aufgabe'.length]);
  });

  test('Duplizieren: Strg+D legt eine Kopie des gewählten Blocks an; der Toast nimmt sie zurück', async ({ page }) => {
    const b = await calendarBlock(page);
    await block(page, b.id).click();
    await expect(detailCard(page, b.id)).toBeVisible();
    const blocks = page.locator(`${CUR} [data-itemid]`);
    const before = await blocks.count();
    // r13-kd3 (V429): the click opened the title in the block – Esc ends it, then the key acts on the block
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+d');
    await expect(toast(page)).toContainText('Element dupliziert');
    await expect(blocks).toHaveCount(before + 1);
    await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
    await expect(blocks).toHaveCount(before);
  });

  // r13-u4 (U-E9): with the detail card focused the Rücktaste asks as Entf does (BM-13)
  test('Entf fragt (BM-13): die Rücktaste fragt bei fokussierter Detailkarte, Esc behält den Block', async ({ page }) => {
    const b = await calendarBlock(page);
    await block(page, b.id).click();
    // r13-kd3 (V429): the click opened the title in the block (the Rücktaste deletes a character there) – Esc ends it, the
    // focused card then asks
    await page.keyboard.press('Escape');
    await detailCard(page, b.id).focus();
    await expect(detailCard(page, b.id)).toBeFocused();
    await page.keyboard.press('Backspace');
    await expect(page.locator('[data-confirm="item"]')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-confirm="item"]')).toHaveCount(0);
    await expect(block(page, b.id)).toHaveCount(1);
  });

  test('Rückgängig: der Knopf der Kopfzeile nennt Aktion und Ansicht und nimmt zurück; der Toast bestätigt', async ({ page }) => {
    const b = await calendarBlock(page);
    await block(page, b.id).click();
    await expect(detailCard(page, b.id)).toBeVisible();
    await page.keyboard.press('Delete');
    // r13-u4 (U-E9): Entf asks at the card or block, the second Entf confirms
    await expect(page.locator('[data-confirm="item"]')).toBeVisible();
    await page.keyboard.press('Delete');
    await expect(page.locator(`${CUR} [data-itemid="${b.id}"]`)).toHaveCount(0);
    await expect(topbarUndo(page)).toHaveAccessibleName('Rückgängig: Element gelöscht (Kalender)');
    await topbarUndo(page).click();
    await expect(block(page, b.id)).toBeVisible();
    await expect(toast(page)).toContainText('Rückgängig: Element gelöscht');
    // r14-ko (BM-07, KE3): its one button is „Wiederholen“
    await expect(toast(page).getByRole('button')).toHaveText(['Wiederholen']);
  });

  // r13-kd6a (row „Tasten“: „Leertaste hebt (C-E8)“ – the calendar „wie Board“): Space lifts a focused tray chip with the board's
  // hint, Esc puts it back – sorting itself: tests/web/r13-kd6a.spec.ts
  test('Tasten wie Board: die Leertaste hebt einen Ablage-Chip mit demselben Hinweis wie am Kasterl, Esc bricht ab', async ({ page }) => {
    const chip = page.locator(`${SCENE} [data-calside="open"] [data-traychip]`).first();
    await expect(chip).toBeVisible();
    await chip.focus();
    await page.keyboard.press('Space');
    await expect(chip).toHaveAttribute('data-traylifted', 'true');
    await expect(toast(page)).toContainText('Gehoben – Pfeile verschieben, Leertaste legt ab, Esc bricht ab');
    await page.keyboard.press('Escape');
    await expect(chip).not.toHaveAttribute('data-traylifted', 'true');
    await expect(chip).toBeFocused();
  });
});

// ── Tipp am iPad hoch (820, Touch): dieselbe Auswahl, die Details als Overlay (rechts: Board seit r13-g5, Kalender seit r13-g6, Pinnwand seit r13-g7) ──

/** One finger held still at `at` until something lifts (at most `ms`), then let go (CDP touch, L-42). */
async function touchHold(page: Page, at: Point, ms: number): Promise<{ lifted: boolean }> {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y, id: 1 }] });
    const lifted = await holdUntilLifted(page, ms);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    return { lifted };
  } finally {
    await cdp.detach();
  }
}

test.describe('Bedienmuster Tipp, iPad hoch 820 (BM-01, BM-06)', { tag: ['@ipad', '@board', '@kalender', '@details'] }, () => {
  // r14-sl1 (E19, L-78): the board's details stand beside it from 768 px (überholt: the board's overlay at 820)
  test('Board: ein Tipp öffnet die Details neben dem Board; Kalender: ein Tipp öffnet die Detailkarte, „Details“ das Overlay (keine Route)', async ({ page }) => {
    await gotoReady(page, '/');
    const c = await onScreen(page.locator(`${SCENE} [data-itemid][data-inline="1"]`), { inset: { top: 200, bottom: 160 } });
    const id = (await c.getAttribute('data-itemid'))!;
    await c.tap();
    await expectAddress(page, `/?item=${id}`);
    await expect(page.locator(`${SCENE} [data-side="details"]`)).toHaveAttribute('data-sidestate', 'open');
    await expect(page.locator(`${SCENE} [data-overlay="details"]`), 'no overlay over the board').toHaveCount(0);
    // BM-06 (r13-kl1): die Leiste des Boards steht ohne eigene Wahl links (r13-g5 bis r13-kl1 rechts)
    await expect(page.locator(`${SCENE} [data-side="details"]`)).toHaveAttribute('data-sideedge', 'left');

    await ansicht(page, 'Kalender');
    await expectAddress(page, '/calendar');
    const b = await onScreen(page.locator(`${CUR} [data-itemid][role="button"]`).filter({ visible: true }), { inset: { top: 200, right: 340, bottom: 100 } });
    const bid = (await b.getAttribute('data-itemid'))!;
    await b.tap();
    // r13-u2 (U-E7): the tap opens the block's detail card, the address stays without the selection
    await expect(detailCard(page, bid)).toBeVisible();
    await expectAddress(page, '/calendar');
    await detailCard(page, bid).getByRole('button', { name: 'Details', exact: true }).tap();
    await expectAddress(page, `/calendar?item=${bid}`);
    // r12fs/fs5 (N056 point 2): the board's overlay stays open in its hidden scene – the calendar's own is the one shown
    await expect(page.locator(`${SCENE} [data-overlay="details"]`)).toHaveAttribute('data-overlaystate', 'open');
    // BM-06 (r13-g6, N083/V408): das Overlay des Kalenders steht rechts (bis G6 links; das des Boards seit r13-kl1 links)
    await expect(page.locator(`${SCENE} [data-overlay="details"]`)).toHaveAttribute('data-overlayedge', 'right');
  });

  // R13-U0-B3 (b): the board's row of BM-03 since r13-u0 – at the touch from 768 px the phone's „+“ stands at the bottom right;
  // since r13-g12 (V410, G12-E1/E2) beside it „Termin“, each opens the column choice for its kind
  // r14-al1 (E48, L-78 mit N214-12 und N283): one „+“ at the same place; it opens the sheet „Neu“ – the column and the kind together
  test('Anlegen (BM-03, r13-u0, r14-al1): unten rechts ein „+“ wie am Handy; es öffnet das Blatt „Neu“ mit Spalte, „Aufgabe“ und „Termin“', async ({ page }) => {
    await gotoReady(page, '/');
    const fab = page.locator(`${SCENE} [data-createfab="task"] [role="button"][aria-label="Neu anlegen"]`);
    await expect(fab).toHaveCount(1);
    await expect(page.locator(`${SCENE} [data-createfab="event"]`), 'no „Termin“ beside it').toHaveCount(0);
    const b = await boxOf(fab);
    const vp = page.viewportSize()!;
    expect(Math.min(b.width, b.height), 'a full touch target').toBeGreaterThanOrEqual(44);
    expect(b.x, 'right').toBeGreaterThan(vp.width / 2);
    expect(b.y, 'bottom').toBeGreaterThan(vp.height / 2);
    await fab.tap();
    // in the sheet – since R14-AL1-B3 the cells' buttons carry such names too (L-78 with N283)
    const sheet = page.getByRole('dialog', { name: 'Neu', exact: true });
    await expect(sheet.getByRole('button', { name: /^Aufgabe in .+ anlegen$/ }).first()).toBeVisible();
    await expect(sheet.getByRole('button', { name: /^Termin in .+ anlegen$/ }).first()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
  });

  // r14-tz (E56) kept a hold on the text of an open title at the touch; r14-gl2 (G-E2, N214-3
  //): only a title that writes keeps it – just opened, a hold on its text lifts the card
  test('Ziehen oder Text (BM-12, r14-gl2): gewählt hebt Halten auch im Text das Kasterl; schreibt der Titel, hebt Halten im Text nichts, daneben schon', async ({ page }) => {
    await gotoReady(page, '/');
    const c = await onScreen(page.locator(`${SCENE} [data-itemid][data-inline="1"]:not([aria-label*=", erledigt"])`), { inset: { top: 200, bottom: 260 } });
    const id = (await c.getAttribute('data-itemid'))!;
    // r14-et (N310, L-78): the first tap opens the title (a second one from r14-al1 until then, E40 (2))
    const open = async () => {
      await card(page, id).tap({ position: { x: 8, y: 8 } });
      const f = card(page, id).locator('textarea');
      await expect(f).toBeFocused();
      await page.waitForTimeout(500);
      return f;
    };
    const f = await open();
    const fb = await boxOf(f);
    expect((await touchHold(page, { x: fb.x + 8, y: fb.y + 9 }, 4000)).lifted, 'held on the text, only selected').toBe(true);
    await expect(card(page, id).locator('textarea'), 'the field went with the lift').toHaveCount(0);
    // released in place: the element's menu (E26)
    await page.keyboard.press('Escape');
    const g = await open();
    await g.press('End');
    await page.keyboard.type('!');
    const gb = await boxOf(g);
    const cb = await boxOf(card(page, id));
    expect((await touchHold(page, { x: gb.x + 8, y: gb.y + 9 }, 700)).lifted, 'held on the text while it writes').toBe(false);
    await expect(g).toBeFocused();
    // the padding under the text (or the meta line)
    expect((await touchHold(page, { x: gb.x + 20, y: cb.y + cb.height - 4 }, 4000)).lifted, 'held beside the text').toBe(true);
    await expect(card(page, id).locator('textarea'), 'the writing ended').toHaveCount(0);
  });

  // r13-u3 (U-E4): the tap chooses without the details; „⋯ › Details“ opens them as an overlay (no route, C-E3)
  test('Pinnwand: ein Tipp wählt ohne Leiste; „⋯ › Details“ öffnet die Details als Overlay (keine Route, C-E3)', { tag: ['@pinnwand'] }, async ({ page }) => {
    await page.goto('/pinnwand');
    await expect.poll(() => page.locator(`${SCENE} [data-canvascard]`).count(), { timeout: 60_000 }).toBeGreaterThanOrEqual(12);
    // r12fs/fs10 (Anf. 5): note 3 – whole in the start view (80 %); r13-g7: the overlay opens on the right (BM-06) and frees it
    // beside itself (it lay under the overlay's place)
    const id = 'canvas-allgemein~doc~note-03';
    const c = page.locator(`${SCENE} [data-canvascard="${id}"]`);
    await c.tap({ position: { x: 20, y: 14 } });
    await expect(c).toHaveAttribute('data-chosen', '1');
    await page.waitForTimeout(400);
    await expect(page.locator('[data-overlay="details"][data-overlaystate="open"]')).toHaveCount(0);
    await expectAddress(page, '/pinnwand');
    await page.locator(`${SCENE} [data-cardmenu="${id}"]`).getByRole('button', { name: 'Kartenmenü' }).tap();
    await page.getByRole('menuitem', { name: /^Details/ }).tap();
    await expectAddress(page, `/pinnwand?card=${id}`);
    await expect(page.locator('[data-overlay="details"]')).toHaveAttribute('data-overlaystate', 'open');
    // BM-06 (r13-g7, N083/V408): the pinboard's overlay stands on the right like the board's and the calendar's
    await expect(page.locator(`${SCENE} [data-overlay="details"]`)).toHaveAttribute('data-overlayedge', 'right');
  });
});

// ── Editor & Dateien (r12c/p16a; Spalte „Dateien“ in docs/wissen/bedienmuster.md) ──

const library = (page: Page): Locator => page.locator(`${SCENE} [data-library]`);
const docRow = (page: Page, id: string): Locator => library(page).locator(`[data-docrow="${id}"]`).getByRole('button', { name: /^(Dokument|Notiz): / });
const pane = (page: Page): Locator => page.locator(`${SCENE} [data-pane]`);
const docState = (page: Page) => pane(page).locator('[data-docstate]').getAttribute('data-docstate');

test.describe('Bedienmuster Dateien, Maus 1440 (BM-01 bis BM-08)', { tag: ['@desktop', '@dokument'] }, () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/dateien');
    await expect(library(page)).toBeVisible({ timeout: 60_000 });
  });

  test('Auswahl: ein Klick öffnet das Dokument im Lesen, ein Doppelklick im Schreiben', async ({ page }) => {
    await docRow(page, 'lib-1').click();
    await expectAddress(page, '/dateien?doc=lib-1');
    await expect.poll(() => docState(page)).toBe('read');
    await docRow(page, 'lib-4').scrollIntoViewIfNeeded();
    const b = await boxOf(docRow(page, 'lib-4'));
    const mouse = await timedMouse(page);
    await mouse.click(b.x + 40, b.y + b.height / 2, 0);
    await mouse.click(b.x + 40, b.y + b.height / 2, 150, 2);
    await mouse.detach();
    await expectAddress(page, '/dateien?doc=lib-4');
    await expect.poll(() => docState(page)).toBe('write');
    await expect(pane(page).getByRole('textbox', { name: 'Dokument' })).toBeFocused();
  });

  test('Esc: erst speichern und Schreiben beenden (Auswahl bleibt), dann die Auswahl aufheben', async ({ page }) => {
    await docRow(page, 'lib-1').click();
    await pane(page).getByRole('button', { name: 'Schreiben (Strg+E)' }).click();
    await page.keyboard.type(' Esc-Probe');
    await page.keyboard.press('Escape');
    await expect.poll(() => docState(page)).toBe('read');
    await expect(pane(page).getByText('Esc-Probe', { exact: false })).toBeVisible();
    await expectAddress(page, '/dateien?doc=lib-1');
    await page.keyboard.press('Escape');
    await expectAddress(page, '/dateien');
    await expect(page.locator(SCENE).getByText('Dokument wählen oder anlegen')).toBeVisible();
  });

  test('Anlegen: N legt ein Dokument an, wählt es und öffnet den Titel zum Schreiben', async ({ page }) => {
    await page.keyboard.press('n');
    await expectAddress(page, /^\/dateien\?doc=/);
    await expect(pane(page).getByRole('textbox', { name: 'Titel', exact: true })).toBeFocused();
    await expect(toast(page)).toContainText('Dokument angelegt');
  });

  test('Löschen: Entf löscht das gewählte Dokument, der Toast nimmt es zurück', async ({ page }) => {
    await docRow(page, 'lib-5').click();
    await page.keyboard.press('Delete');
    await expect(library(page).locator('[data-docrow="lib-5"]')).toHaveCount(0);
    await expect(toast(page)).toContainText('Dokument gelöscht');
    await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
    await expect(library(page).locator('[data-docrow="lib-5"]')).toHaveCount(1);
  });

  test('Duplizieren: Strg+D legt eine Kopie an und öffnet sie', async ({ page }) => {
    await docRow(page, 'lib-2').click();
    await page.keyboard.press('Control+d');
    await expect(toast(page)).toContainText('Dokument dupliziert');
    await expectAddress(page, /^\/dateien\?doc=(?!lib-2)/);
    await expect(pane(page).getByRole('button', { name: 'Titel ändern: Leseliste (Kopie)' })).toBeVisible();
  });

  test('Seitenleiste und Rückgängig: die Bibliothek links ohne X; der Knopf nennt Aktion und Ansicht', async ({ page }) => {
    await expect(page.locator(`${SCENE} [data-side="details"]`)).toHaveAttribute('data-sidestate', 'open');
    await expect(library(page).getByRole('button', { name: /Schließen/ })).toHaveCount(0);
    await docRow(page, 'lib-5').click();
    await page.keyboard.press('Delete');
    // r13-gk3: the view's name (N187); since r14-ze „Markdown“ (N315)
    await expect(topbarUndo(page)).toHaveAccessibleName('Rückgängig: Dokument gelöscht (Markdown)');
    await topbarUndo(page).click();
    await expect(library(page).locator('[data-docrow="lib-5"]')).toHaveCount(1);
    await expect(toast(page)).toContainText('Rückgängig: Dokument gelöscht');
  });
});

// ── Dokument-Chip in den Details (r12c/p16b1; Zeile „Löschen“ und „Esc“ in docs/wissen/bedienmuster.md) ──

const chipDetails = (page: Page): Locator => page.locator(`${SCENE} [data-panel="details"]`);

/** An open task of the current week with a date and no document (its details are opened over the address). */
async function taskWithoutDocument(page: Page): Promise<string> {
  const id = await page.evaluate(
    () =>
      new Promise<string | undefined>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['items', 'item_documents'], 'readonly');
          const items = tx.objectStore('items').getAll();
          const links = tx.objectStore('item_documents').getAll();
          tx.oncomplete = () => {
            const linked = new Set((links.result as { itemId: string }[]).map((l) => l.itemId));
            const item = (items.result as { id: string; week: string; date?: string; doneAt?: number }[]).find((i) => i.week === '2026-W41' && !!i.date && !i.doneAt && !linked.has(i.id));
            db.close();
            resolve(item?.id);
          };
        };
      }),
  );
  expect(id, 'a task without a document in KW 41').toBeTruthy();
  return id!;
}

test.describe('Bedienmuster Dokument-Chip in den Details, Maus 1440 (BM-02, BM-04)', { tag: ['@desktop', '@details', '@dokument'] }, () => {
  test('Esc im Editor der Leiste speichert (nie verwerfen): neu laden – der Text steht im Chip und im Dokument', async ({ page }) => {
    await gotoReady(page, '/');
    const id = await taskWithoutDocument(page);
    await gotoReady(page, `/?item=${id}`);
    await chipDetails(page).getByRole('button', { name: 'Neues Dokument' }).click();
    await expect(chipDetails(page).getByRole('textbox', { name: 'Dokument' })).toBeFocused();
    await page.keyboard.type('Muster-Probe');
    await page.keyboard.press('Escape');
    await expect(chipDetails(page).locator('[data-docstate="read"]')).toHaveCount(1);
    await gotoReady(page, `/?item=${id}`);
    await expect(chipDetails(page).getByRole('tab', { name: 'Dokument: Muster-Probe' })).toBeVisible();
    await expect(chipDetails(page).getByText('Muster-Probe').last()).toBeVisible();
  });

  test('Löschen am Chip folgt der einen Löschregel: Rückfrage mit Zahl, Toast mit Rückgängig', async ({ page }) => {
    await gotoReady(page, '/');
    const id = await taskWithoutDocument(page);
    await gotoReady(page, `/?item=${id}`);
    await chipDetails(page).getByRole('button', { name: 'Neues Dokument' }).click();
    await expect(chipDetails(page).getByRole('textbox', { name: 'Dokument' })).toBeFocused();
    await page.keyboard.type('Löschprobe');
    await page.keyboard.press('Escape');
    await chipDetails(page).getByRole('button', { name: 'Menü: Löschprobe' }).click();
    await page.getByRole('menuitem', { name: 'Löschen' }).click();
    const ask = page.getByRole('alertdialog');
    await expect(ask).toContainText('„Löschprobe“ löschen?');
    await expect(ask).toContainText('Hängt an 1 Aufgabe – trotzdem löschen?');
    await ask.getByRole('button', { name: 'Löschen' }).click();
    await expect(toast(page)).toContainText('Dokument gelöscht');
    await expect(chipDetails(page).getByRole('tab')).toHaveCount(0);
    await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
    await expect(chipDetails(page).getByRole('tab', { name: 'Dokument: Löschprobe' })).toBeVisible();
  });
});

// ── Pinnwand (r12c/p17b; Spalte „Pinnwand (17b)“ in docs/wissen/bedienmuster.md) ──

const pinCard = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-canvascard="${id}"]`);
const pinNote = (n: number) => `canvas-allgemein~doc~note-0${n}`;
const pinCamera = (page: Page) => page.evaluate(() => (window as unknown as { __appCanvas: { camera(): { x: number; y: number; zoom: number } } }).__appCanvas.camera());
const pinUi = (page: Page) => page.evaluate(() => (window as unknown as { __appCanvas: { ui(): { selected: string[]; editing?: { id: string; kind: string } } } }).__appCanvas.ui());
const pinOverlay = (page: Page): Locator => page.locator('[data-overlay="details"][data-overlaystate="open"]');

/** A mouse pull of `dx` px to the right in 20 steps (the card's pan starts from 4 px). */
async function pinPull(page: Page, from: Point, dx: number): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= 20; i++) await page.mouse.move(from.x + (dx * i) / 20, from.y);
  await page.mouse.up();
}

async function openPinboard(page: Page): Promise<void> {
  await page.goto('/pinnwand');
  await expect.poll(() => page.locator(`${SCENE} [data-canvascard]`).count(), { timeout: 60_000 }).toBeGreaterThanOrEqual(12);
  await page.evaluate(() => document.fonts.ready);
}

test.describe('Bedienmuster Pinnwand, Maus 1440 (BM-01 bis BM-08)', { tag: ['@desktop', '@pinnwand', '@details'] }, () => {
  test.beforeEach(async ({ page }) => {
    await openPinboard(page);
  });

  // r13-u3 (U-E4, N061 V349): a click chooses WITHOUT the details – they come with I or „⋯ › Details“ (BM-01/BM-06 are
  // carried in docs/wissen/bedienmuster.md with the rest of U3)
  test('Auswahl: ein Klick auf eine Notiz wählt ohne Leiste; I öffnet die Details als Overlay im Lesen; die Kamera bleibt, die Fläche behält ihre Breite', async ({ page }) => {
    const c0 = await pinCamera(page);
    const surface = await boxOf(page.locator(`${SCENE} [data-canvas]`));
    await pinCard(page, pinNote(4)).click({ position: { x: 24, y: 20 } });
    await expect.poll(async () => (await pinUi(page)).selected).toEqual([pinNote(4)]);
    await page.waitForTimeout(400);
    await expect(pinOverlay(page)).toHaveCount(0);
    await page.keyboard.press('i');
    await expect(pinOverlay(page)).toBeVisible();
    await expect(pinOverlay(page).locator('[data-docstate]')).toHaveAttribute('data-docstate', 'read');
    expect(await pinCamera(page)).toEqual(c0);
    expect((await boxOf(page.locator(`${SCENE} [data-canvas]`))).width, 'BM-06: never in flow').toBe(surface.width);
    // BM-06 (r13-g7, N083/V408): on the right, flush with the window's edge, like the board's and the calendar's
    await expect(pinOverlay(page)).toHaveAttribute('data-overlayedge', 'right');
    await expect.poll(async () => Math.round((await boxOf(pinOverlay(page))).x + (await boxOf(pinOverlay(page))).width)).toBe(Math.round(surface.x + surface.width));
    // a double click writes (BM-01)
    const b = await boxOf(pinCard(page, pinNote(5)));
    const mouse = await timedMouse(page);
    await mouse.click(b.x + 30, b.y + 20, 0);
    await mouse.click(b.x + 30, b.y + 20, 120, 2);
    await mouse.detach();
    await expect.poll(async () => (await pinUi(page)).editing).toEqual({ id: pinNote(5), kind: 'note' });
  });

  // R13-U3-B7: BM-12 on the pinboard's item card as on the board (U-E8)
  test('Ziehen oder Text (BM-12): gewählt zieht ein Zug über den Titel die Elementkarte; nach einem getippten Zeichen markiert er Text', async ({ page }) => {
    const id = (await page.locator(`${SCENE} [data-canvascard][data-cardkind="item"]`).first().getAttribute('data-canvascard'))!;
    const card = pinCard(page, id);
    await card.click({ position: { x: 40, y: 10 } });
    const title = page.locator(`${SCENE} [data-cardtitlefield]`);
    await expect(title).toBeFocused();
    await page.waitForTimeout(400);
    let t = await boxOf(title);
    const x0 = (await boxOf(card)).x;
    await pinPull(page, { x: t.x + 4, y: t.y + t.height / 2 }, 60);
    await expect.poll(async () => (await boxOf(card)).x - x0, { message: 'gewählt: the card moves' }).toBeGreaterThan(40);
    // its landing has settled (a press during its own landing waits for the next one): resting with its title open it lies above
    // the others, WRITING_Z 4 (R13-K1-B2; lifted or landing 6)
    await expect.poll(() => card.evaluate((el) => (el as HTMLElement).style.zIndex), { message: 'the landing settled' }).toBe('4');
    await expect(title).toBeFocused();
    await page.keyboard.press('End');
    await page.keyboard.type('Q');
    t = await boxOf(title);
    const x1 = (await boxOf(card)).x;
    await pinPull(page, { x: t.x + 2, y: t.y + t.height / 2 }, 60);
    expect(await page.evaluate(() => window.getSelection()?.toString().length || (document.activeElement as HTMLTextAreaElement).selectionEnd - (document.activeElement as HTMLTextAreaElement).selectionStart), 'schreibt: the pull marked text').toBeGreaterThan(3);
    expect(Math.abs((await boxOf(card)).x - x1), 'the card stayed').toBeLessThan(1);
  });

  // r13-g1 (G1-E4, N098 V422): BM-12 for a note and a document
  // written in their cards – the mouse shows the text cursor over the field, the hand at the head band and the edge (a pull there
  // moves the card: r13-u3 requirement 5)
  test('Ziehen oder Text (BM-12): schreibt eine Notiz oder ein Dokument in der Karte, zeigt das Feld den Textcursor, Kopfband und Rand die Hand', async ({ page }) => {
    const cursorAt = (p: Point) => page.evaluate(({ x, y }) => getComputedStyle(document.elementFromPoint(x, y)!).cursor, p);
    for (const id of [pinNote(4), 'canvas-allgemein~doc~lib-3']) {
      const b = await boxOf(pinCard(page, id));
      const mouse = await timedMouse(page);
      await mouse.click(b.x + 30, b.y + 20, 0);
      await mouse.click(b.x + 30, b.y + 20, 120, 2);
      await mouse.detach();
      await expect.poll(async () => (await pinUi(page)).editing?.id).toBe(id);
      const line = await boxOf(page.locator(`${SCENE} [data-cardediting] .cm-line`).first());
      const c = await boxOf(pinCard(page, id));
      const seen = { text: await cursorAt({ x: line.x + 10, y: line.y + line.height / 2 }), edge: await cursorAt({ x: c.x + 4, y: c.y + c.height / 2 }), head: await cursorAt({ x: c.x + c.width / 2, y: c.y + 5 }) };
      expect(seen, `${id}: the text cursor over the field, the hand at the edge and the head band`).toEqual({ text: 'text', edge: 'grab', head: 'grab' });
      await page.keyboard.press('Escape');
      await expect.poll(async () => (await pinUi(page)).editing).toBeUndefined();
    }
  });

  test('Esc: erst speichern und Schreiben beenden (Auswahl bleibt), dann Auswahl auf und Overlay zu', async ({ page }) => {
    const b = await boxOf(pinCard(page, pinNote(4)));
    const mouse = await timedMouse(page);
    await mouse.click(b.x + 30, b.y + 20, 0);
    await mouse.click(b.x + 30, b.y + 20, 120, 2);
    await mouse.detach();
    await expect.poll(async () => (await pinUi(page)).editing?.kind).toBe('note');
    await expect(page.locator(`${SCENE} [data-cardediting]`).getByRole('textbox', { name: 'Dokument' })).toBeFocused();
    await page.keyboard.press('End');
    await page.keyboard.type(' – gemerkt');
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await pinUi(page)).editing).toBeUndefined();
    expect((await pinUi(page)).selected).toEqual([pinNote(4)]);
    await expect(pinCard(page, pinNote(4))).toContainText('gemerkt');
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await pinUi(page)).selected).toEqual([]);
    await expect(pinOverlay(page)).toHaveCount(0);
  });

  // r13-gk2 (N187, SPEZ §6.1): „+ Notiz“ is a tool of the pinboard's toolbar on the surface. Überholt durch N187: „in der Kopfzeile“
  test('Anlegen: N legt eine Notiz am Zeiger an, im Schreiben; „+ Notiz“ in den Werkzeugen der Pinnwand ebenso', async ({ page }) => {
    const surface = await boxOf(page.locator(`${SCENE} [data-canvas]`));
    await page.mouse.move(surface.x + 700, surface.y + 650);
    await page.keyboard.press('n');
    await expect.poll(async () => (await pinUi(page)).editing?.kind).toBe('note');
    await expect(page.locator(`${SCENE} [data-canvascard]`)).toHaveCount(13);
    // while a card is written the tools step back; Esc ends the writing and brings them again
    await expect(pinnwandWerkzeuge(page)).toBeHidden();
    await page.keyboard.press('Escape');
    await pinnwandWerkzeug(page, '+ Notiz').click();
    await expect(page.locator(`${SCENE} [data-canvascard]`)).toHaveCount(14);
  });

  test('Löschen: Entf nimmt die Karte von der Pinnwand, der Toast nennt den Verbleib und nimmt es zurück', async ({ page }) => {
    await pinCard(page, pinNote(4)).click({ position: { x: 24, y: 20 } });
    await page.keyboard.press('Delete');
    await expect(pinCard(page, pinNote(4))).toHaveCount(0);
    await expect(toast(page)).toContainText('Karte entfernt · Notiz bleibt unter „Markdown“');
    await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
    await expect(pinCard(page, pinNote(4))).toHaveCount(1);
  });

  test('Duplizieren: Strg+D legt eine Kopie an; der Rückgängig-Knopf nennt Aktion und Ansicht', async ({ page }) => {
    await pinCard(page, pinNote(4)).click({ position: { x: 24, y: 20 } });
    await page.keyboard.press('Control+d');
    await expect(page.locator(`${SCENE} [data-canvascard]`)).toHaveCount(13);
    await expect(topbarUndo(page)).toHaveAccessibleName(/^Rückgängig: .*\(Pinnwand\)$/);
    await topbarUndo(page).click();
    await expect(page.locator(`${SCENE} [data-canvascard]`)).toHaveCount(12);
    await expect(toast(page)).toContainText('Rückgängig');
  });

  // r13-gk2 (N187, SPEZ §6.1): what only the pinboard can do lives on its surface – its name top left, the tools at the bottom, the
  // zoom bottom right; the bar keeps „Ansicht ▾“ and „Liste“ (until GK3) and the history. Überholt durch N187: Pinnwände, Zoom,
  // „+ Notiz“ und „+ Dokument“ in der Kopfzeile
  // r13-gk3 (SPEZ §3.2): the bar keeps Rückgängig, Wiederholen and the menu „Ansicht“ (its rows: „Als Liste zeigen“ …); überholt
  // durch N187: „Liste“ als Knopf der Leiste
  test('Kopfzeile: Rückgängig · Wiederholen · Menü „Ansicht“ (mit „Als Liste zeigen“); Name, Werkzeuge und Zoom auf der Fläche', async ({ page }) => {
    const bar = page.locator(SCENE).getByRole('toolbar', { name: 'Kopfzeile' });
    for (const name of [/^Ansicht/, /^Rückgängig/, /^Wiederholen/]) await expect(bar.getByRole('button', { name }).first()).toBeVisible();
    await expect(bar.getByRole('button', { name: /^Liste/ })).toHaveCount(0);
    for (const name of [/^Pinnwände: /, /^Zoom /, '+ Notiz', '+ Dokument']) await expect(bar.getByRole('button', { name })).toHaveCount(0);
    for (const name of ['Pinnwände', 'Zoom', 'Verkleinern', 'Vergrößern', 'Auswählen', '+ Notiz', '+ Dokument', 'Bild einfügen'] as const) await expect(pinnwandWerkzeug(page, name), name).toBeVisible();
    await expect(pinnwandWerkzeug(page, 'Auswählen')).toHaveAttribute('aria-pressed', 'true');
    // the toolbar of the surface stands after the top bar in the page (the Esc chain's focusTopbar takes the scene's first toolbar)
    const first = await page.locator(`${SCENE} [role="toolbar"]`).first().getAttribute('aria-label');
    expect(first).toBe('Kopfzeile');
  });
});

// BM-08 (r12fs/fs6, N056 point 3, V129; FS-E11): in every view [conditional] [view settings] [create] [mode] · ONE divider
// right before Rückgängig · Rückgängig · Wiederholen – „Bearbeiten“ (only the board) the rightmost page action. Überholt:
// „Ansichtsaktionen · Trenner · Bearbeiten“ (P15A-B6).
// r13-u13 (U13 requirement 4, U-E15): board and calendar open with „Ansicht ▾“ – the same menu in both (done items, columns).
// r13-kz1 (KZ1-E1 variant C): the tab stands right beside the view track and starts on the same pixel in all four views.
// Überholt durch KZ1 (the tab's content and with it the divider
// follow the view).
// r13-gk3 (N187; SPEZ §2.1,
// §3, R5-E3) neu gefasst: BM-08 is now the bar's one order in every view – the views, then Rückgängig · Wiederholen · the menu
// „Ansicht“ · Hell/Dunkel · Konto, the menu's button on the same pixel in all five views; the page actions are rows of that menu.
// Überholt durch N187 (fs6, KZ1).
test.describe('Bedienmuster Kopfzeile, Maus 1440 (BM-08)', { tag: ['@desktop', '@kopfzeile'] }, () => {
  test('alle fünf Ansichten: Rückgängig · Wiederholen · Menü „Ansicht“ · Hell/Dunkel · Konto, kein Trenner, der Menüknopf am selben Pixel', async ({ page }) => {
    await gotoReady(page, '/');
    const lefts: string[] = [];
    for (const [view, path] of [
      ['Tagesplan', '/tagesplan'],
      ['Kalender', '/calendar'],
      ['Wochenboard', '/'],
      ['Pinnwand', '/pinnwand'],
      ['Markdown', '/dateien'],
    ] as const) {
      await ansicht(page, view);
      await expectAddress(page, path);
      // the buttons right of the views, in order (names without their changing tail); dividers (1–2 px wide children)
      const { names, dividers, menuLeft } = await page.locator(SCENE).getByRole('toolbar', { name: 'Kopfzeile' }).evaluate((bar) => {
        const track = bar.querySelector('[role="tablist"]')!.getBoundingClientRect();
        const buttons = [...bar.querySelectorAll<HTMLElement>('[role="button"]')].filter((b) => b.getBoundingClientRect().left >= track.right && b.getBoundingClientRect().width > 0);
        return {
          names: buttons.map((b) => (b.getAttribute('aria-label') ?? '').replace(/^(Rückgängig|Wiederholen|Ansicht|Konto und Einstellungen)\b.*$/, '$1')),
          dividers: [...bar.querySelectorAll<HTMLElement>('*')].filter((c) => {
            const r = c.getBoundingClientRect();
            return r.width > 0 && r.width <= 2 && r.height >= 16 && r.left >= track.right;
          }).length,
          menuLeft: Math.round(bar.querySelector('[data-viewmenu]')!.getBoundingClientRect().left),
        };
      });
      expect(names, `${view}: the tools`).toEqual(['Rückgängig', 'Wiederholen', 'Ansicht', 'Dunkle Darstellung', 'Konto und Einstellungen']);
      expect(dividers, `${view}: no divider`).toBe(0);
      lefts.push(String(menuLeft));
    }
    expect(new Set(lefts).size, `the menu's button on the same pixel: ${lefts.join(', ')}`).toBe(1);
  });

  test('„Ansicht“ (r13-u13, r13-g32): Board und Kalender zeigen dasselbe Menü, im Board dazu „Kurznotizen im Kasterl“ – Erledigte anzeigen, Spalten', async ({ page }) => {
    await gotoReady(page, '/');
    const rows: string[][] = [];
    for (const view of ['Wochenboard', 'Kalender'] as const) {
      await ansicht(page, view);
      await page.locator(SCENE).getByRole('toolbar', { name: 'Kopfzeile' }).locator('[data-viewmenu]').click();
      const menu = page.getByRole('menu', { name: 'Ansicht' });
      await expect(menu).toBeVisible();
      // r14-kr3 (E58): the calendar's head of the columns says that hiding one works in every view
      await expect(menu.getByText(view === 'Kalender' ? 'Spalten · alle Ansichten' : 'Spalten', { exact: true })).toBeVisible();
      rows.push(await menu.getByRole('menuitemcheckbox').evaluateAll((els) => els.map((e) => (e.getAttribute('aria-label') ?? '').replace(/, \d+ erledigte?s?$/, ''))));
      await page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
    }
    expect(rows[0][0]).toBe('Erledigte anzeigen');
    expect(rows[0].length).toBeGreaterThan(1);
    // r13-g32 (G32-E1, E2): the board alone has „Kurznotizen im Kasterl“ right after the done row – the calendar's blocks keep the
    // note's sign; every other row is the same in both
    // r14-bg (E31, N237; L-78: before „Kurznotizen im Kasterl“)
    expect(rows[0][1]).toBe('Kurznotizen im Element');
    expect(rows[1]).not.toContain('Kurznotizen im Element');
    expect(rows[1], 'the calendar`s menu is the board`s').toEqual(rows[0].filter((r) => r !== 'Kurznotizen im Element'));
  });
});

// ── Verbinden (r12c/p17c): „Auf Pinnwand legen …“ in every menu of an element or a document ──

/** The menu row „Auf Pinnwand legen …“ › „Allgemein“; the toast, and the view stays. */
async function placeOnAllgemein(page: Page, path: string): Promise<void> {
  await page.getByRole('menuitem', { name: 'Auf Pinnwand legen …' }).click();
  await page.getByRole('menuitem', { name: /^(Auf „Allgemein“ legen|Allgemein – liegt schon dort)$/ }).click();
  await expect(toast(page)).toContainText(/Auf „Allgemein“ gelegt|Liegt schon auf „Allgemein“/);
  await expect(toast(page).getByRole('button', { name: 'Anzeigen' })).toBeVisible();
  expect(new URL(page.url()).pathname, 'the user stays in the view').toBe(path);
}

test.describe('Bedienmuster Verbinden, Maus 1440 (17c: „Auf Pinnwand legen …“)', { tag: ['@desktop', '@pinnwand', '@board', '@kalender', '@dokument'] }, () => {
  test('Board-Kasterl, Kalender-Block, Bibliothekszeile und Dokument-Chip: dieselbe Zeile, der Nutzer bleibt, Toast mit „Anzeigen“', async ({ page }) => {
    // board: right click on a Kasterl
    await gotoReady(page, '/');
    const c = await boardCard(page);
    await card(page, c.id).first().click({ button: 'right', position: { x: 12, y: 12 } });
    await placeOnAllgemein(page, '/');
    // calendar: right click on a block
    await ansicht(page, 'Kalender');
    await expect.poll(() => new URL(page.url()).pathname).toBe('/calendar');
    const b = await calendarBlock(page);
    await block(page, b.id).click({ button: 'right' });
    await placeOnAllgemein(page, '/calendar');
    // Dateien: right click on a row of the library
    await ansicht(page, 'Markdown');
    await expect(library(page)).toBeVisible();
    await docRow(page, 'lib-4').click({ button: 'right' });
    await placeOnAllgemein(page, '/dateien');
    // a document chip in the details of a task (board)
    await ansicht(page, 'Wochenboard');
    const links = await page.evaluate(
      () =>
        new Promise<{ itemId: string; documentId: string }[]>((resolve, reject) => {
          const req = indexedDB.open('boardy');
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            const db = req.result;
            const all = db.transaction('item_documents', 'readonly').objectStore('item_documents').getAll();
            all.onsuccess = () => {
              resolve(all.result as { itemId: string; documentId: string }[]);
              db.close();
            };
            all.onerror = () => reject(all.error);
          };
        }),
    );
    await gotoReady(page, `/?item=${links[0].itemId}`);
    await expect(chipDetails(page).locator('[data-docchips="ready"]')).toBeVisible();
    await chipDetails(page).locator(`[data-docchip="${links[0].documentId}"]`).first().click({ button: 'right' });
    await placeOnAllgemein(page, '/');
  });
});

// ── Klick in Lesekarte (r13-u1, U-E1; V330, V352): one pattern in the details, „Editor & Dateien“ and the pinboard ──

/** A point inside `word` (its character `offset`) of the rendered text in `root` – a click there writes right before it. */
async function pointInRead(root: Locator, word: string, offset: number): Promise<Point> {
  const p = await root.evaluate(
    (el, { w, o }) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const i = (n as Text).data.indexOf(w);
        if (i < 0) continue;
        const range = document.createRange();
        range.setStart(n, i + o);
        range.setEnd(n, i + o + 1);
        const r = range.getBoundingClientRect();
        return { x: r.left + 1, y: r.top + r.height / 2 };
      }
      return null;
    },
    { w: word, o: offset },
  );
  expect(p, `„${word}“ im gelesenen Text`).not.toBeNull();
  return p!;
}
/** The focused field's text right before and after its caret. */
const caretAround = (page: Page) =>
  page.evaluate(() => {
    const t = document.activeElement as HTMLTextAreaElement;
    return `${t.value.slice(t.selectionStart - 3, t.selectionStart)}|${t.value.slice(t.selectionStart, t.selectionStart + 3)}`;
  });

test.describe('Bedienmuster Klick in Lesekarte (U-E1), Maus 1440', { tag: ['@desktop', '@details', '@dokument', '@pinnwand'] }, () => {
  test('Board-Details: ein Klick in den gelesenen Text schreibt an der Stelle, Wegklicken liest', async ({ page }) => {
    await gotoReady(page, '/');
    const id = await taskWithoutDocument(page);
    await gotoReady(page, `/?item=${id}`);
    const d = chipDetails(page);
    // r13-g10 (G10-E1, G10-E3): no switch in the details; at rest the empty area reads, a click on it writes
    await expect(d.locator('[data-emptyread]')).toBeVisible();
    await expect(d.getByRole('button', { name: 'Lesen', exact: true })).toHaveCount(0);
    await expect(d.getByRole('textbox', { name: 'Dokument' })).toHaveCount(0);
    await d.locator('[data-emptyread]').click();
    await expect(d.getByRole('textbox', { name: 'Dokument' })).toBeFocused();
    await page.keyboard.insertText('Lesekarte mit Klickprobe');
    await page.keyboard.press('Escape');
    const read = d.locator('[data-readcard="shown"]');
    await expect(read).toContainText('Klickprobe');
    const at = await pointInRead(read, 'Klickprobe', 5);
    await page.mouse.click(at.x, at.y);
    await expect(d.getByRole('textbox', { name: 'Dokument' })).toBeFocused();
    expect(await caretAround(page)).toBe('ick|pro');
    // r13-g9: a click away on the heading „Woche“ (the heading „Kurznotiz“ is gone, the note itself now starts writing)
    await d.getByText('WOCHE', { exact: true }).click();
    await expect(d.locator('[data-docstate="read"]')).toHaveCount(1);
    // r13-g10: the toolbar belongs to the writing only
    await expect(d.getByRole('button', { name: 'Fett einfügen' })).toHaveCount(0);
  });

  test('Dateien: wie in den Details', async ({ page }) => {
    await page.goto('/dateien?doc=lib-1');
    const read = pane(page).locator('[data-readcard="shown"]');
    await expect(read).toContainText('Ein Ziel je Bereich', { timeout: 60_000 });
    const at = await pointInRead(read, 'Bereich', 3);
    await page.mouse.click(at.x, at.y);
    await expect(pane(page).getByRole('textbox', { name: 'Dokument' })).toBeFocused();
    expect(await caretAround(page)).toBe('Ber|eic');
    await pane(page).getByText(/geändert/).click();
    await expect.poll(() => docState(page)).toBe('read');
  });

  test('Pinnwand: in den Details der Notiz (Overlay) wie in Dateien – die Karte selbst schreibt per Doppelklick an der Stelle (r13-u1.spec)', async ({ page }) => {
    await openPinboard(page);
    // r13-u3 (U-E4): the click chooses without the details; I opens them
    await pinCard(page, pinNote(2)).click({ position: { x: 24, y: 20 } });
    await expect.poll(async () => (await pinUi(page)).selected).toEqual([pinNote(2)]);
    await page.keyboard.press('i');
    const read = pinOverlay(page).locator('[data-readcard="shown"]');
    await expect(read).toContainText('Wochenrückblick');
    // the overlay glides in: the point is taken once the card stands still
    let last = '';
    await expect
      .poll(
        async () => {
          const now = JSON.stringify(await boxOf(read));
          const still = now === last;
          last = now;
          return still;
        },
        { intervals: [100] },
      )
      .toBe(true);
    const at = await pointInRead(read, 'Wochenrückblick', 5);
    await page.mouse.click(at.x, at.y);
    await expect(pinOverlay(page).getByRole('textbox', { name: 'Dokument' })).toBeFocused();
    expect(await caretAround(page)).toBe('che|nrü');
  });
});

// ── Kurznotiz (r13-g9, BM-22; N084 V392, N098 V433/V434): at rest text, a click writes at the place it hit – the details
// and the calendar's detail card are one building block (NoteText); Esc discards in the details, saves in the card (U-E1) ──

/** Gives item `id` the short note `note` (read and written straight in the database; the app reads it on its next start). */
async function putNote(page: Page, id: string, note: string): Promise<void> {
  await page.evaluate(
    ({ id, note }) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('items', 'readwrite');
          const store = tx.objectStore('items');
          const get = store.get(id);
          get.onsuccess = () => store.put({ ...get.result, note });
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    { id, note },
  );
}
const noteOf = (page: Page, id: string) =>
  page.evaluate(
    (id) =>
      new Promise<string | undefined>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const get = db.transaction('items', 'readonly').objectStore('items').get(id);
          get.onsuccess = () => {
            resolve((get.result as { note?: string } | undefined)?.note);
            db.close();
          };
          get.onerror = () => reject(get.error);
        };
      }),
    id,
  );

test.describe('Bedienmuster Kurznotiz (BM-22, r13-g9), Maus 1440', { tag: ['@desktop', '@details', '@kalender'] }, () => {
  test('Leiste und Detailkarte: in Ruhe Text, ein Klick schreibt an der Stelle, Enter übernimmt, Wegklicken übernimmt; Esc verwirft in der Leiste und speichert in der Karte (U-E1)', async ({ page }) => {
    await gotoReady(page, '/');
    const id = await taskWithoutDocument(page);
    await putNote(page, id, 'Mit Anna ins Kino');
    // the details on the board: text at rest, no field
    await gotoReady(page, `/?item=${id}`);
    const d = chipDetails(page);
    const rest = d.locator('[data-notetext]');
    const field = d.getByRole('textbox', { name: 'Kurznotiz' });
    await expect(rest).toHaveText('Mit Anna ins Kino');
    await expect(field).toHaveCount(0);
    // a click writes at the place, Enter takes it over
    let at = await pointInRead(rest, 'Kino', 2);
    await page.mouse.click(at.x, at.y);
    await expect(field).toBeFocused();
    expect(await caretAround(page)).toBe(' Ki|no');
    await page.keyboard.type('X');
    await page.keyboard.press('Enter');
    await expect(field).toHaveCount(0);
    await expect.poll(() => noteOf(page, id)).toBe('Mit Anna ins KiXno');
    // Esc discards (the details stay)
    await rest.click();
    await page.keyboard.type('Y');
    await page.keyboard.press('Escape');
    await expect(field).toHaveCount(0);
    await expect(rest).toHaveText('Mit Anna ins KiXno');
    expect(await noteOf(page, id)).toBe('Mit Anna ins KiXno');
    // a click beside takes it over
    await rest.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type(' Z');
    await d.getByText('WOCHE', { exact: true }).click();
    await expect.poll(() => noteOf(page, id)).toBe('Mit Anna ins KiXno Z');
    await expect(rest).toHaveText('Mit Anna ins KiXno Z');

    // the calendar's detail card: the same text at rest, a click at the place; Esc saves there (U-E1)
    await gotoReady(page, '/calendar');
    await block(page, id).click();
    const c = detailCard(page, id);
    const cardRest = c.locator('[data-cardnote]');
    await expect(cardRest).toHaveText('Mit Anna ins KiXno Z');
    await expect(c.getByRole('textbox', { name: 'Kurznotiz' })).toHaveCount(0);
    at = await pointInRead(cardRest, 'Anna', 2);
    await page.mouse.click(at.x, at.y);
    await expect(c.getByRole('textbox', { name: 'Kurznotiz' })).toBeFocused();
    expect(await caretAround(page)).toBe(' An|na ');
    await page.keyboard.type('W');
    await page.keyboard.press('Escape');
    await expect(c.getByRole('textbox', { name: 'Kurznotiz' })).toHaveCount(0);
    await expect(c).toBeVisible();
    await expect.poll(() => noteOf(page, id)).toBe('Mit AnWna ins KiXno Z');
  });
});

// ── Routinen (r13-w2, W2 Anf. 10): BM-14 „Haken heute“ and BM-15 „Punkt nachtragen“ ──

const ROUTINES = '/?seed=42&weeks=6&cols=2&perCell=3&routines=3';
const routineCheck = (page: Page, sid: string) => page.locator(`${SCENE} [data-routinecheck="${sid}"]`);

test.describe('Bedienmuster Routine, Maus 1440 (BM-14, BM-15)', { tag: ['@desktop', '@board'] }, () => {
  test('Haken heute: der Kreis der Heute-Zeile hakt ab wie jeder Kreis (Toast mit Rückgängig, keine Auswahl); ein vergangener Punkt trägt nach', async ({ page }) => {
    await gotoReady(page, ROUTINES);
    const check = routineCheck(page, 'rt-1');
    await expect(check).toHaveCount(1);
    await check.click();
    await expect(check).toHaveAttribute('aria-checked', 'true');
    await expect(toast(page)).toContainText('Erledigt');
    await expect(toast(page).getByRole('button', { name: 'Rückgängig' })).toBeVisible();
    expect(new URL(page.url()).searchParams.get('item')).toBeNull();
    await topbarUndo(page).click();
    await expect(check).toHaveAttribute('aria-checked', 'false');
    // BM-15: with the mouse a past due point switches, the toast names the day
    const wed = page.locator(`${SCENE} [data-routinerows="rt-1|2026-W41"] [data-dot="2026-10-07"]`);
    await wed.click();
    await expect(toast(page)).toContainText(/(Nachgetragen|Wieder offen): Mi 7\. Okt/);
    await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
    expect(new URL(page.url()).searchParams.get('item')).toBeNull();
  });
});

test.describe('Bedienmuster Routine ändern, Maus 1440 (BM-16, r13-w3)', { tag: ['@desktop', '@board', '@details'] }, () => {
  test('eine Kleinigkeit am Kasterl fragt nicht (leiser Toast mit „Ab hier übernehmen“); eine Regeländerung fragt genau einmal, Esc bricht ab', async ({ page }) => {
    await gotoReady(page, ROUTINES);
    await expect(routineCheck(page, 'rt-1')).toHaveCount(1);
    const id = 'rt-1~2026-W41';
    const c = page.locator(`${SCENE} [data-itemid="${id}"]`);
    await c.locator('[data-cardtitle]').click();
    await page.keyboard.press('Escape');
    const details = page.locator('[data-panel="details"]');
    await expect(details).toHaveAttribute('data-detailsitem', id);
    const ask = page.locator('[data-recurrenceask]');
    await details.getByRole('button', { name: 'Medizin', exact: true }).click();
    await expect(toast(page)).toContainText('Nur diese Woche geändert');
    await expect(toast(page).getByRole('button', { name: 'Ab hier übernehmen' })).toBeVisible();
    await expect(toast(page).getByRole('button', { name: 'Rückgängig' })).toBeVisible();
    await expect(ask).toHaveCount(0);
    // the kind is the rule's: the switch in the head (r13-g8, G8-E3: one place, before in „Wiederholen“) asks „Nur … · Ab hier · Ganze
    // Routine“, „Ab hier“ chosen; Esc cancels
    await details.locator('[data-detailshead] [data-kindswitch]').getByRole('button', { name: 'Termin' }).click();
    await expect(ask).toHaveCount(1);
    await expect(ask.getByRole('radio')).toHaveCount(3);
    await expect(ask.locator('[data-choice="fromHere"]')).toHaveAttribute('aria-checked', 'true');
    // the keys: the arrows move the choice inside the radio group
    await ask.locator('[data-choice="fromHere"]').focus();
    await page.keyboard.press('ArrowDown');
    await expect(ask.locator('[data-choice="whole"]')).toHaveAttribute('aria-checked', 'true');
    await expect(ask.locator('[data-choice="whole"]')).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(ask.locator('[data-choice="fromHere"]')).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Escape');
    await expect(ask).toHaveCount(0);
    await expect(details.locator('[data-detailshead] [data-kindswitch]').getByRole('button', { name: 'Aufgabe' })).toHaveAttribute('aria-pressed', 'true');
  });
});

test.describe('Bedienmuster Datumsauswahl, Maus 1440 (BM-21, r13-g26)', { tag: ['@desktop', '@board', '@details'] }, () => {
  test('der Auslöser „Beginn“ öffnet das Fenster angedockt; Esc schließt erst das Fenster (Fokus am Auslöser, Editor offen), ein Klick daneben nur das Fenster', async ({ page }) => {
    await gotoReady(page, ROUTINES);
    await expect(routineCheck(page, 'rt-1')).toHaveCount(1);
    const id = 'rt-1~2026-W41';
    await page.locator(`${SCENE} [data-itemid="${id}"]`).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Wiederholung bearbeiten …' }).click();
    const details = page.locator('[data-panel="details"]');
    const editor = details.locator('[data-repeateditor]');
    await expect(editor).toBeVisible();
    const trigger = editor.locator('[data-datebutton="Beginn"]');
    await trigger.scrollIntoViewIfNeeded();
    const label = await trigger.textContent();
    await expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
    const picker = page.locator('[data-datepicker]');
    await trigger.click();
    await expect(picker).toHaveAttribute('data-datepicker', 'docked');
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    // Esc: the topmost layer first – only the window
    await page.keyboard.press('Escape');
    await expect(picker).toHaveCount(0);
    await expect(editor).toBeVisible();
    await expect(details).toHaveAttribute('data-detailsitem', id);
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveText(label!);
    // a click beside – on another card, which it would choose without the window – closes only the window. r14-sl1 (E17, L-78): the
    // card is chosen once the window stands, wholly right of the details and of the window (before: a fixed inset of 720 px at the
    // right, which held beside the 346-px details; beside 384 px the board's first column ends past it)
    await trigger.click();
    await expect(picker).toBeVisible();
    await scrimArmed(page); // R13-G30-B3: the scrim's arming window (no fixed wait)
    const beside = Math.max(...(await Promise.all([boxOf(details.filter({ visible: true }).first()), boxOf(picker)])).map((b) => b.x + b.width));
    const other = await boxOf(await onScreen(page.locator(`${SCENE} [data-itemid]:not([data-itemid="${id}"])`), { inset: { top: 60, left: beside }, hitTest: false }));
    await page.mouse.click(other.x + other.width / 2, other.y + other.height / 2);
    await expect(picker).toHaveCount(0);
    await expect(editor).toBeVisible();
    await expect(details).toHaveAttribute('data-detailsitem', id);
    await expect(trigger).toHaveText(label!);
  });

  // r13-g27 (G27-E1, G27-E4): typing – a character on the focused trigger opens the window with it in the text field; a click
  // opens with the field focused and its content marked; Enter takes the preview
  test('Tippen (BM-21, r13-g27): ein Zeichen auf dem Auslöser öffnet mit dem Zeichen im Textfeld, Enter übernimmt; mit der Maus steht der Fokus im Feld, Inhalt markiert', async ({ page }) => {
    await gotoReady(page, ROUTINES);
    await expect(routineCheck(page, 'rt-1')).toHaveCount(1);
    const id = 'rt-1~2026-W41';
    await page.locator(`${SCENE} [data-itemid="${id}"]`).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Wiederholung bearbeiten …' }).click();
    const editor = page.locator('[data-panel="details"] [data-repeateditor]');
    const trigger = editor.locator('[data-datebutton="Beginn"]');
    await trigger.scrollIntoViewIfNeeded();
    const picker = page.locator('[data-datepicker]');
    const input = picker.locator('[data-dpinput]');
    await trigger.click();
    await expect(input).toBeFocused();
    const text = await input.inputValue();
    expect(await input.evaluate((el) => [(el as HTMLInputElement).selectionStart, (el as HTMLInputElement).selectionEnd]), 'the content marked').toEqual([0, text.length]);
    await page.keyboard.press('Escape');
    await expect(picker).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await page.keyboard.press('2');
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('2');
    await page.keyboard.type('6.10.2026');
    await expect(picker.locator('[data-dppreview]')).toHaveText('Montag, 26. Oktober 2026 · KW 44');
    await page.keyboard.press('Enter');
    await expect(picker).toHaveCount(0);
    await expect(trigger).toHaveText(/Mo, 26\.10\.2026/);
    await expect(trigger).toBeFocused();
  });

  // r13-g28 (G28-E1, G28-E2): the week mode without a trigger – „Andere …“ of the item menu opens it centred as a dialog; Esc
  // closes only it (the focus back on the card), a click beside only it (nothing below is chosen), a press on a row moves
  test('Wochen-Modus (BM-21, r13-g28): „Andere …“ öffnet mittig ohne Auslöser; Esc schließt nur den Dialog (Fokus am Kasterl), ein Klick daneben nur ihn; ein Klick auf eine Zeile verschiebt', async ({ page }) => {
    await gotoReady(page, '/');
    const c = await onScreen(page.locator(`${SCENE} [data-itemid][data-inline="1"]`), { inset: { top: 200, bottom: 160, right: 400 } });
    const id = (await c.getAttribute('data-itemid'))!;
    const weekOf = () =>
      page.evaluate(
        (itemId) =>
          new Promise<string | undefined>((resolve) => {
            const req = indexedDB.open('boardy');
            req.onsuccess = () => {
              const get = req.result.transaction('items', 'readonly').objectStore('items').get(itemId);
              get.onsuccess = () => {
                req.result.close();
                resolve((get.result as { week?: string } | undefined)?.week);
              };
            };
          }),
        id,
      );
    const week = await weekOf();
    const dialog = page.getByRole('dialog', { name: 'Verschieben nach Woche' });
    // r14-mw (E25; L-78): „Andere …“ stands in the head of the sheet „Verschieben nach“ (before: the submenu „Woche“); the sheet stays
    // open under the dialog – Esc closes the dialog (the focus back on „Andere …“), a second Esc the sheet (the focus on the card)
    const sheet = page.getByRole('dialog', { name: 'Verschieben nach', exact: true });
    const open = async () => {
      if ((await sheet.count()) > 0) {
        await page.keyboard.press('Escape');
        await expect(sheet).toHaveCount(0);
      }
      await c.click({ button: 'right', position: { x: 12, y: 8 } });
      await page.getByRole('menuitem', { name: 'Verschieben nach …' }).click();
      await sheet.getByRole('button', { name: 'Andere Woche eingeben' }).click();
      await expect(dialog).toBeVisible();
      await expect(page.locator('[data-datepicker]')).toHaveAttribute('data-datepicker', 'centred');
    };
    await open();
    const address = new URL(page.url()).search;
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(sheet.getByRole('button', { name: 'Andere Woche eingeben' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset?.itemid ?? null)).toBe(id);
    // a click beside – on the board left of the dialog – closes only the dialog, nothing is chosen
    await open();
    await scrimArmed(page); // R13-G30-B3: the scrim's arming window (no fixed wait)
    await page.mouse.click(200, 450);
    await expect(dialog).toHaveCount(0);
    expect(new URL(page.url()).search).toBe(address);
    expect(await weekOf()).toBe(week);
    // a press on a row moves to its week
    await open();
    await page.locator('[data-datepicker] [data-dpweek="2026-W44"]').click();
    await expect(dialog).toHaveCount(0);
    await expect.poll(weekOf).toBe('2026-W44');
  });

  // r13-g30 (G30-E1, G30-E2): „week or day“ at the details' week – docked under the stepper's middle like every trigger; Esc closes
  // only the window (the focus back on the middle, the details open), a click beside only the window (nothing below is chosen); a
  // week cell moves the item to its week, the weekday stays, the band of the item's week and its day's face as in BM-21
  test('Woche oder Tag (BM-21, r13-g30): die Mitte von „Woche“ öffnet angedockt; Esc schließt nur das Fenster (Fokus an der Mitte), ein Klick daneben nur es; eine KW-Zelle verschiebt, der Wochentag bleibt', async ({ page }) => {
    // r13-kl1 (KL1-E6): the click beside the docked window lands on the board left of it – the board's details on the right as
    // the setting (on the left, the default, the window docks there and the point lies in it)
    await boardPanelRight(page);
    await gotoReady(page, '/');
    const c = await onScreen(page.locator(`${SCENE} [data-itemid][data-inline="1"]`), { inset: { top: 200, bottom: 160, right: 420 } });
    const id = (await c.getAttribute('data-itemid'))!;
    const rowOf = () =>
      page.evaluate(
        (itemId) =>
          new Promise<{ week?: string; date?: string } | undefined>((resolve) => {
            const req = indexedDB.open('boardy');
            req.onsuccess = () => {
              const get = req.result.transaction('items', 'readonly').objectStore('items').get(itemId);
              get.onsuccess = () => {
                req.result.close();
                resolve(get.result as { week?: string; date?: string } | undefined);
              };
            };
          }),
        id,
      );
    const before = (await rowOf())!;
    await gotoReady(page, `/?item=${id}`);
    const details = page.locator(`${SCENE} [data-panel="details"]`);
    const middle = details.getByRole('button', { name: /^Woche wählen: / });
    await expect(middle).toHaveAttribute('aria-haspopup', 'dialog');
    const dialog = page.getByRole('dialog', { name: 'Woche wählen' });
    const picker = page.locator('[data-datepicker]');
    await middle.click();
    await expect(picker).toHaveAttribute('data-datepicker', 'docked');
    await expect(middle).toHaveAttribute('aria-expanded', 'true');
    await expect(picker.locator(`[data-dprow="${before.week}"]`)).toHaveAttribute('data-dpstate', /\bselected\b/);
    if (before.date) await expect(picker.locator(`[data-dpcell="${before.date}"]`)).toHaveAttribute('data-dpstate', /\bselected\b/);
    // Esc: only the window
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(middle).toBeFocused();
    await expect(details).toHaveAttribute('data-detailsitem', id);
    // a click beside – on the board left of the window – closes only the window, nothing is chosen
    await middle.click();
    await expect(dialog).toBeVisible();
    await scrimArmed(page); // R13-G30-B3: the scrim's arming window (no fixed wait)
    await page.mouse.click(200, 450);
    await expect(dialog).toHaveCount(0);
    await expect(details).toHaveAttribute('data-detailsitem', id);
    expect((await rowOf())?.week).toBe(before.week);
    // a week cell: the row after the item's week
    await middle.click();
    const rows = await picker.locator('[data-dprow]').evaluateAll((els) => els.map((e) => e.getAttribute('data-dprow')!));
    const next = rows[rows.indexOf(before.week!) + 1];
    await picker.locator(`[data-dpkw="${next}"]`).click();
    await expect(dialog).toHaveCount(0);
    await expect.poll(async () => (await rowOf())?.week).toBe(next);
    if (before.date) expect(new Date(`${(await rowOf())!.date}T12:00:00Z`).getUTCDay(), 'the weekday stays').toBe(new Date(`${before.date}T12:00:00Z`).getUTCDay());
  });
});

test.describe('Bedienmuster Datumsauswahl im Kalenderkopf, Maus 1440 (BM-21, r13-kk1)', { tag: ['@desktop', '@kalender'] }, () => {
  test('der Titel öffnet das Fenster angedockt; Esc schließt erst das Fenster (Fokus am Titel), ein Klick daneben nur das Fenster; ein Zeichen öffnet mit ihm im Feld', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const trigger = page.locator(SCENE).getByRole('button', { name: /^Woche oder Tag wählen: / });
    const label = await trigger.getAttribute('aria-label');
    const picker = page.locator('[data-datepicker]');
    await trigger.click();
    await expect(picker).toHaveAttribute('data-datepicker', 'docked');
    await page.keyboard.press('Escape');
    await expect(picker).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveAttribute('aria-label', label!);
    // a click beside – on a day's header, which would do nothing else – closes only the window, nothing jumps (r13-gk2: the title
    // stands after both switches now and its window hangs over Wednesday – the last day's header is beside it)
    const head = await boxOf(page.locator(`${SCENE} [data-calpage="current"] [aria-label^="So 11"]`).first());
    await trigger.click();
    await expect(picker).toBeVisible();
    await scrimArmed(page);
    await page.mouse.click(head.x + head.width / 2, head.y + head.height / 2);
    await expect(picker).toHaveCount(0);
    await expect(trigger).toHaveAttribute('aria-label', label!);
    // a character on the focused title opens the window with it in the field
    await trigger.focus();
    await page.keyboard.press('5');
    await expect(picker.locator('[data-dpinput]')).toBeFocused();
    await expect(picker.locator('[data-dpinput]')).toHaveValue('5');
    await page.keyboard.press('Escape');
    await expect(picker).toHaveCount(0);
    await expect(trigger).toHaveAttribute('aria-label', label!);
  });
});

test.describe('Bedienmuster Routine löschen und auslassen, Maus 1440 (BM-17, r13-w4)', { tag: ['@desktop', '@board', '@details'] }, () => {
  test('Entf und Menü fragen an einer Wiederholung genau einmal mit drei Wegen („Ab hier beenden“ vorgewählt), Esc bricht ab; „Diesen Tag auslassen“ im Menü', async ({ page }) => {
    await gotoReady(page, ROUTINES);
    await expect(routineCheck(page, 'rt-1')).toHaveCount(1);
    const id = 'rt-1~2026-W42';
    const c = page.locator(`${SCENE} [data-itemid="${id}"]`);
    await c.scrollIntoViewIfNeeded();
    const question = page.locator('[data-confirm="item"]');
    // the menu (right click on the title): „Löschen …“ asks once
    await c.locator('[data-cardtitle]').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Löschen …' }).click();
    await expect(question).toHaveCount(1);
    await expect(question.getByRole('radio')).toHaveCount(3);
    await question.getByRole('button', { name: 'Abbrechen' }).click();
    await expect(c).toHaveCount(1);
    // Entf on the selected card asks the same, „Ab hier beenden“ chosen; Esc cancels
    const b = await boxOf(c);
    await page.mouse.click(b.x + 6, b.y + b.height / 2);
    await page.waitForTimeout(450); // the board glides beside the opening panel
    await page.keyboard.press('Delete');
    await expect(question).toHaveCount(1);
    await expect(question.getByRole('radio')).toHaveCount(3);
    await expect(question.locator('[data-choice="endFrom"]')).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Escape');
    await expect(question).toHaveCount(0);
    await expect(c).toHaveCount(1);
    await page.keyboard.press('Escape');
    // the current week's card: „Diesen Tag auslassen“ is today; Rückgängig takes it back
    await page.locator(`${SCENE} [data-itemid="rt-1~2026-W41"] [data-cardtitle]`).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Diesen Tag auslassen' }).click();
    await expect(toast(page)).toContainText('Ausgelassen: Fr 9.10.');
    await expect(page.locator(`${SCENE} [data-routinerows="rt-1|2026-W41"] [data-dot="2026-10-09"]`)).toHaveAttribute('data-dotstate', 'skipped');
    await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
    await expect(page.locator(`${SCENE} [data-routinerows="rt-1|2026-W41"] [data-dot="2026-10-09"]`)).toHaveAttribute('data-dotstate', 'open');
  });
});

// ── r13-w5: the routine's patterns in the calendar (BM-14, BM-16, BM-17 „Kalender mit W5“) ──

test.describe('Bedienmuster Routine im Kalender, Maus 1440 (BM-14, BM-16, BM-17; r13-w5)', { tag: ['@desktop', '@kalender'] }, () => {
  test('der Kreis eines Routine-Tags hakt ab wie jeder Kreis; Entf fragt genau einmal mit den Wegen („Ab hier beenden“ vorgewählt); „Als Termin“ fragt „Ab hier · Ganze Routine“, Esc bricht ab', async ({ page }) => {
    await gotoReady(page, '/calendar?seed=42&weeks=6&cols=2&perCell=3&routines=3');
    const cur = `${SCENE} [data-calpage="current"]`;
    await expect(page.locator(`${cur} [data-routineday]`).first()).toBeVisible({ timeout: 60_000 });
    const more = page.locator(`${cur} [role="button"][aria-label$="weitere ganztägig zeigen"]`).first();
    if ((await more.count()) > 0) {
      await more.click();
      await page.waitForTimeout(300);
    }
    // BM-14: the circle checks (toast with Rückgängig), nothing is selected
    const sat = page.locator(`${cur} [data-routineday="rt-1|2026-10-09"]`);
    await page.locator(`${cur} [data-checkfor="rt-1~2026-10-09"]`).click();
    await expect(sat).toHaveAttribute('data-daystate', 'done');
    await expect(toast(page)).toContainText('Erledigt');
    await expect(toast(page).getByRole('button', { name: 'Rückgängig' })).toBeVisible();
    expect(new URL(page.url()).searchParams.get('item')).toBeNull();
    await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
    await expect(sat).toHaveAttribute('data-daystate', 'open');
    // BM-17: Entf on the focused routine day asks once; a second question never opens; Esc cancels
    const question = page.locator('[data-confirm="routineday"]');
    await sat.focus();
    await page.keyboard.press('Delete');
    await expect(question).toHaveCount(1);
    await expect(question.getByRole('radio')).toHaveCount(3);
    await expect(question.getByRole('radio', { name: /Ab hier beenden/ })).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Escape');
    await expect(question).toHaveCount(0);
    await expect(sat).toHaveCount(1);
    // BM-16: „Als Termin“ in the card asks once, „Ab hier“ chosen; Esc cancels and nothing changed
    const b = await boxOf(sat);
    await page.mouse.click(b.x + Math.min(24, b.width / 4), b.y + Math.min(10, b.height / 2));
    const routineCard = page.locator(`${SCENE} [data-routinecard="rt-1~2026-10-09"]`);
    await expect(routineCard).toBeVisible();
    await routineCard.getByRole('button', { name: 'Als Termin' }).click();
    const ask = page.locator('[data-recurrenceask]');
    await expect(ask).toHaveCount(1);
    await expect(ask.getByRole('radio')).toHaveCount(2);
    await expect(ask.locator('[data-choice="fromHere"]')).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Escape');
    await expect(ask).toHaveCount(0);
    await expect(routineCard.getByRole('button', { name: 'Als Termin' })).toBeVisible();
    // BM-17 (R13-W5-B6): a right click on the routine day opens its day's menu like a point on the board – „Diesen Tag
    // auslassen“, the card's „Als Termin …“ and „Löschen …“ (which asks the same three ways)
    await page.keyboard.press('Escape');
    await expect(routineCard).toHaveCount(0);
    await sat.click({ button: 'right', position: { x: 12, y: 8 } });
    const menu = page.getByRole('menu');
    await expect(menu.getByRole('menuitem', { name: /Diesen Tag auslassen/ })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: /Als Termin …/ })).toBeVisible();
    await menu.getByRole('menuitem', { name: /Löschen …/ }).click();
    await expect(question).toHaveCount(1);
    await expect(question.getByRole('radio')).toHaveCount(3);
    await page.keyboard.press('Escape');
    await expect(question).toHaveCount(0);
  });
});

test.describe('Bedienmuster Routine, Handy 390 (BM-14, BM-15)', { tag: ['@mobile', '@handy'] }, () => {
  test('Haken heute: der große Kreis hakt ab wie am Board; die Punkte sind Anzeige (am Touch kein Nachtragen dort)', async ({ page }) => {
    await gotoReady(page, ROUTINES);
    const check = routineCheck(page, 'rt-1');
    await check.scrollIntoViewIfNeeded();
    await check.tap();
    await expect(check).toHaveAttribute('aria-checked', 'true');
    await expect(toast(page)).toContainText('Erledigt');
    await expect(page.locator(`${SCENE} [data-routinerows="rt-1|2026-W41"] [data-dot][role="checkbox"]`)).toHaveCount(0);
  });
});

// ── r13-z0 (Z-E3, Z-E4): BM-19 „Verbinden“ – only the pinboard has it ──

/** The connections of the shown pinboard (test hook of the surface). */
const pinboardEdges = (page: Page) => page.evaluate(() => (window as unknown as { __appCanvas: { edges(): { id: string; from: string; to: string }[] } }).__appCanvas.edges());

/** The note cards of the default pinboard, in reading order. */
async function noteCards(page: Page): Promise<string[]> {
  return page.evaluate((scene) => {
    const els = [...document.querySelectorAll<HTMLElement>(`${scene} [data-canvascard][data-cardkind="note"]`)];
    return els
      .map((el) => ({ id: el.dataset.canvascard!, r: el.getBoundingClientRect() }))
      .sort((a, b) => a.r.top - b.r.top || a.r.left - b.r.left)
      .map((x) => x.id);
  }, SCENE);
}

test.describe('Bedienmuster Verbinden, Maus 1440 (BM-19, r13-z0)', { tag: ['@desktop', '@pinnwand'] }, () => {
  test('Punkt ziehen verbindet; die Linie wählt ein Klick, Entf löscht ohne Frage mit Toast, Strg+Z bringt sie; „Verbinden mit …“ endet mit Esc', async ({ page }) => {
    await page.goto('/pinnwand');
    await expect.poll(() => page.locator(`${SCENE} [data-canvascard]`).count(), { timeout: 60_000 }).toBeGreaterThanOrEqual(12);
    const [a, b] = await noteCards(page);
    const ca = await boxOf(page.locator(`${SCENE} [data-canvascard="${a}"]`));
    // r13-gk4 (N187, SPEZ §6.4): the points show only in the tool „Pfeil“ (P), at the card under the pointer (überholt: PW1-E1, the
    // one chosen card under the pointer; before that: hovered)
    await page.mouse.move(ca.x + ca.width / 2, ca.y + ca.height / 2);
    await page.keyboard.press('p');
    await expect(page.locator(`${SCENE} [data-canvasisland="tools"]`).getByRole('button', { name: 'Pfeil', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.mouse.move(ca.x + ca.width / 2 + 4, ca.y + ca.height / 2);
    const point = page.locator(`${SCENE} [data-cardcontrols="${a}"] [data-edgepoint="1"]`);
    await expect(point).toBeVisible();
    const p = await boxOf(point);
    const cb = await boxOf(page.locator(`${SCENE} [data-canvascard="${b}"]`));
    await page.mouse.move(p.x + p.width / 2, p.y + p.height / 2);
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) await page.mouse.move(p.x + ((cb.x + cb.width / 2 - p.x) * i) / 12, p.y + ((cb.y + 14 - p.y) * i) / 12);
    await page.mouse.up();
    await expect.poll(async () => (await pinboardEdges(page)).map((e) => [e.from, e.to])).toEqual([[a, b]]);
    // chosen after drawing; Entf deletes it at once, the toast offers undo
    await expect(page.locator(`${SCENE} [data-canvasedges] g[data-edgechosen="1"]`)).toHaveCount(1);
    await page.keyboard.press('Delete');
    await expect(toast(page)).toContainText('Verbindung gelöscht');
    expect(await pinboardEdges(page)).toEqual([]);
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await pinboardEdges(page)).length).toBe(1);
    // „⋯ › Verbinden mit …“ and Esc (r13-gk4: the first Esc ends the tool, the second lets go of the connection)
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    // r13-gk2: this click lies on the point of the test's first click – on a fast machine everything since then took less than the
    // double-click window (350 ms), the click then was the second half of a double click and wrote in the note (3 of 10 runs red,
    // measured with a probe: the card not chosen before the press, the note's field focused after it). A single click is meant
    await page.waitForTimeout(400);
    await page.mouse.click(ca.x + ca.width / 2, ca.y + 12);
    await page.waitForTimeout(400);
    await page.locator(`${SCENE} [data-cardmenu="${a}"]`).getByRole('button').click();
    await page.getByRole('menuitem', { name: 'Verbinden mit …' }).click();
    await expect(page.locator('[data-connecthint]')).toContainText('Karte wählen, die verbunden wird');
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-connecthint]')).toHaveCount(0);
    expect((await pinboardEdges(page)).length).toBe(1);
  });
});

// ── r13-pw1 (PW1-E2): BM-03 „Anlegen“ – on the pinboard an empty marquee becomes a note of its size ──

test.describe('Bedienmuster Anlegen auf der Pinnwand, Maus 1440 (BM-03, r13-pw1)', { tag: ['@desktop', '@pinnwand'] }, () => {
  test('ein leerer Rahmen legt eine Notiz in seiner Größe an, gewählt und schreibend; über einer Karte wählt er', async ({ page }) => {
    // 100 %, the documents at the top, free space below them (the default pinboard's cards end above y 680)
    await openCanvasAt(page, { x: 0, y: 180, zoom: 1 });
    const rects = () => page.evaluate(() => (window as unknown as { __appCanvas: { rects(): { id: string; width: number; height: number }[] } }).__appCanvas.rects());
    const before = (await rects()).map((r) => r.id);
    const s = await boxOf(page.locator(`${SCENE} [data-canvas]`));
    const from = { x: s.x + 200, y: s.y + 540 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) await page.mouse.move(from.x + (300 * i) / 12, from.y + (200 * i) / 12);
    await page.mouse.up();
    await expect.poll(async () => (await rects()).length).toBe(before.length + 1);
    const made = (await rects()).find((r) => !before.includes(r.id))!;
    expect(Math.abs(made.width - 300) + Math.abs(made.height - 200)).toBeLessThanOrEqual(2);
    await expect(page.locator(`${SCENE} [data-canvascard="${made.id}"]`)).toHaveAttribute('data-chosen', '1');
    await expect(page.locator(`${SCENE} [data-canvascard="${made.id}"]`).locator('[contenteditable="true"], textarea').first()).toBeFocused();
    await page.keyboard.press('Escape');
    // over a card the marquee chooses, as before: from free space between the documents into the first one
    const doc = page.locator(`${SCENE} [data-canvascard="canvas-allgemein~doc~lib-1"]`);
    const d = await boxOf(doc);
    await page.mouse.move(d.x + d.width + 12, d.y + d.height + 12);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(d.x + d.width + 12 - (60 * i) / 8, d.y + d.height + 12 - (60 * i) / 8);
    await page.mouse.up();
    await expect(doc).toHaveAttribute('data-chosen', '1');
    expect((await rects()).length).toBe(before.length + 1);
  });
});

test.describe('Bedienmuster Fenster „Kategorien“ im Spalten-Modus, Maus 1440 (BM-02, BM-07)', { tag: ['@desktop', '@faecher', '@spalten'] }, () => {
  test('Esc: erst den Entwurf des Namens verwerfen (das Fenster bleibt), dann das Fenster schließen, der Fokus zurück an „Kategorien“; „Übernehmen“ nimmt ein Rückgängig zurück', async ({ page }) => {
    await gotoReady(page, '/');
    await spaltenBearbeitenUmschalten(page);
    await page.waitForTimeout(400);
    const half = page.locator(SCENE).getByRole('button', { name: 'Kategorien von „Sport“ bearbeiten', exact: true });
    await half.click();
    const dialog = page.getByRole('dialog', { name: /^Kategorien · / });
    // BM-07: the suggestion makes three categories in one undo entry – the topbar's undo takes all three
    await dialog.getByRole('button', { name: 'Prioritäten übernehmen', exact: true }).click();
    await expect(toast(page).first()).toContainText('3 Kategorien angelegt');
    const field = dialog.getByRole('textbox', { name: 'Name der Kategorie „Hoch“' });
    await field.click();
    await page.keyboard.type(' neu');
    await expect(field).toHaveValue('Hoch neu');
    await page.keyboard.press('Escape');
    await expect(field, 'the draft goes, the field keeps the focus').toHaveValue('Hoch');
    await expect(dialog, 'the window stays').toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(half, 'the focus back on its half').toBeFocused();
    await page.getByRole('toolbar', { name: 'Kopfzeile' }).getByRole('button', { name: 'Fertig' }).click();
    await expect(topbarUndo(page)).toHaveAccessibleName('Rückgängig: 3 Kategorien angelegt (Wochenboard)');
    await topbarUndo(page).click();
    await expect(toast(page).first()).toContainText('Rückgängig: 3 Kategorien angelegt');
    await spaltenBearbeitenUmschalten(page);
    await page.waitForTimeout(400);
    await half.click();
    await expect(dialog.getByRole('textbox', { name: /^Name der Kategorie/ }), 'one undo: none of the three').toHaveCount(0);
  });
});
