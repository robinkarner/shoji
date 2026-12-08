// Design-Runde 10 (Eigentümer 2026-10-10): Auswählen und Schreiben im Wochenboard reaktiver, Details mit Erledigt/Löschen in der
// Titelzeile, Titel bearbeiten nur gezielt, ein Knopf im Kopf (seit r12s/p08 „Schließen“: nur offen oder zu), niedrigere Felder.

import type { Locator, Page } from '@playwright/test';

import { ansicht, fertigKnopf, spaltenBearbeitenUmschalten } from './ansicht';
import { boxOf, CLICK_HOLD_MS, detailsDoneBox, expect, gotoReady, mouseDrag, onScreen, test, timedMouse, timingBound,TIMING_TWINS } from './fixtures';
import { anlegenAmOrt, geist } from './kalenderFlaeche';

const toggle = (page: Page) => page.getByRole('button', { name: 'Schließen', exact: true });
const inlineInput = (page: Page) => page.getByRole('textbox', { name: 'Titel bearbeiten' });
const titleInput = (page: Page) => page.getByRole('textbox', { name: 'Titel', exact: true });
const titleZone = (page: Page, title: string) => page.getByRole('button', { name: `Titel ändern: ${title}` });

async function pickCard(page: Page): Promise<Locator> {
  return onScreen(page.locator('[data-itemid]'), { inset: { top: 230, bottom: 150 } });
}

/** Titel des Test-Elements (eindeutig im Seed; seit r12s/p10 bliebe auch ein unverändertes „Neues Element“ stehen). */
const TITLE = 'Neues Testelement';

/**
 * Legt in der obersten sichtbaren Zelle ein Element an und öffnet seine Details. Seit Runde 11 (D17) öffnet „+ Element“ den
 * Titel im Kasterl (markiert): benennen, Enter, dann das Kasterl anklicken.
 */
async function createElement(page: Page): Promise<void> {
  // r14-al1 (R14-AL1-B3, L-78 with N283): a cell's button is named with its column and week – „Aufgabe in Sport, KW 48 anlegen“
  const add = await onScreen(page.getByRole('button', { name: /^Aufgabe in .+, KW \d+ anlegen$/ }), { inset: { top: 200, bottom: 120 } });
  await add.click();
  await expect(inlineInput(page)).toBeFocused();
  await page.keyboard.type(TITLE);
  await page.keyboard.press('Enter');
  await page.locator(`[aria-label^="${TITLE},"]`).first().click();
  await expect(titleZone(page, TITLE)).toBeVisible();
}

test.describe('Auswählen und Titel im Kasterl: reaktiv', { tag: ['@desktop', '@board', '@details'] }, () => {
  // r12s/p08 (Robin N046 „soll sich anfühlen wie bei google kalender“): the panel opens WITH the click – before it waited the
  // double-tap window (380 ms) and the board stood still that long
  for (const twin of TIMING_TWINS) test(twin.title('a click selects at once (card highlighted) and the details open with it – no delay'), twin.details(), async ({ page }) => {
    await gotoReady(page, '/');
    const card = await pickCard(page);
    await card.click();
    // sofort: vorher wartete die Auswahl 250 ms auf einen möglichen zweiten Tipp
    await expect(card).toHaveAttribute('aria-label', /ausgewählt/, { timeout: timingBound(200, undefined) });
    await expect(page.locator('[data-tabscene="active"] [data-side="details"]')).toHaveAttribute('data-sidestate', 'open', { timeout: timingBound(200, undefined) });
    await expect(toggle(page)).toBeVisible();
  });

  // r12s/p08: the double tap edits the title in the card and KEEPS the selection – the details stay open (before, D12: the
  // selection was cleared so that the panel, which waited 380 ms, would not open after the writing; overtaken by Robin N046)
  test('a double click edits the title in the card; the details stay open and the selection stays', async ({ page }) => {
    await gotoReady(page, '/');
    const card = await pickCard(page);
    const id = await card.getAttribute('data-itemid');
    await card.dblclick();
    await expect(inlineInput(page)).toBeFocused();
    await page.waitForTimeout(600); // longer than the glide of the panel
    await expect(inlineInput(page)).toBeFocused();
    await expect(toggle(page)).toBeVisible();
    await expect.poll(() => new URL(page.url()).search, { message: 'die Auswahl bleibt' }).toBe(`?item=${id}`);
    await page.keyboard.press('Escape');
    await expect(inlineInput(page)).toHaveCount(0);
    await expect(toggle(page)).toBeVisible();
  });

  // r12s/p08: the board glides away under the pointer after the first click – the second click lands on the details panel or on
  // free space and still completes the double tap (tapSequence.takeSecondTap, shield on the panel)
  test('zwei Klicks im Abstand von gut 250 ms (langsamer Doppeltipp, vorher zu spät) bearbeiten ebenfalls', async ({ page }) => {
    await gotoReady(page, '/');
    const card = await pickCard(page);
    const box = await boxOf(card);
    const x = box.x + box.width * 0.4;
    const y = box.y + box.height * 0.5;
    // r12c/p15-test (L-42): the second click stamped 220 ms after the first one's release (fixtures timedMouse) – with
    // Playwright's own mouse it left only once the first click was handled, under load outside the 350-ms window
    const mouse = await timedMouse(page);
    await mouse.click(x, y, 0);
    await page.waitForTimeout(220);
    await mouse.click(x, y, CLICK_HOLD_MS + 220, 2);
    await mouse.detach();
    await expect(inlineInput(page)).toBeFocused();
  });
});

test.describe('Details: Titelzeile mit Erledigt und Löschen', { tag: ['@desktop', '@details'] }, () => {
  // r13-g8 (G8-E1, G8-E2; Robin N095 V409 „In die Kopfzeile“): Löschen moved from the title row into the head beside Schließen;
  // the title row is Titel · Erledigt
  test('Kopf trägt Löschen und Schließen; Erledigt steht rechts in der Titelzeile, nicht mehr darunter', async ({ page }) => {
    await gotoReady(page, '/');
    await createElement(page);
    await expect(toggle(page)).toBeVisible();
    await expect(toggle(page)).toHaveCount(1);
    // r12s/p08: no collapse button, no strip
    await expect(page.getByRole('button', { name: 'Zuklappen', exact: true })).toHaveCount(0);
    const zone = await boxOf(titleZone(page, TITLE));
    const done = await boxOf(detailsDoneBox(page));
    const del = await boxOf(page.getByRole('button', { name: 'Element löschen' }));
    const close = await boxOf(toggle(page));
    expect(done.x, 'Erledigt rechts vom Titel').toBeGreaterThan(zone.x + zone.width);
    expect(del.y + del.height, 'Löschen im Kopf über der Titelzeile').toBeLessThanOrEqual(zone.y + 0.5);
    expect(Math.abs(del.y + del.height / 2 - (close.y + close.height / 2)), 'Löschen neben Schließen').toBeLessThanOrEqual(1);
    expect(Math.abs(done.y + done.height / 2 - (zone.y + zone.height / 2)), 'auf einer Zeile').toBeLessThan(14);
    // keine zweite Erledigt-Zeile mit Beschriftung mehr unter dem Titel
    await expect(page.getByText('Erledigt', { exact: true })).toHaveCount(0);
  });

  test('Erledigt streicht den Titel dezent durch und lässt ihn bearbeitbar', async ({ page }) => {
    await gotoReady(page, '/');
    await createElement(page);
    const done = detailsDoneBox(page);
    await done.click();
    await expect(done).toHaveAttribute('aria-checked', 'true');
    const text = titleZone(page, TITLE).getByText(TITLE);
    const style = await text.evaluate((el) => {
      const s = getComputedStyle(el);
      return { line: s.textDecorationLine, color: s.textDecorationColor, ink: s.color };
    });
    expect(style.line).toContain('line-through');
    expect(style.color, 'die Linie ist leiser als der Text').not.toBe(style.ink);
    await titleZone(page, TITLE).click();
    await expect(titleInput(page)).toBeFocused();
    await done.click();
    await expect(done).toHaveAttribute('aria-checked', 'false');
  });

  // r14-ru (E30; Robin N237 to VARIANTEN-2 question 3, L-78): the bin removes a single element at once with the undo toast
  // (überholt: fs8, V293 „the bin asks first“)
  test('Löschen im Kopf entfernt das Element ohne Rückfrage mit Undo-Toast', async ({ page }) => {
    await gotoReady(page, '/');
    await createElement(page);
    const before = await page.locator('[data-itemid]').count();
    await page.getByRole('button', { name: 'Element löschen' }).click();
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect(titleZone(page, TITLE)).toHaveCount(0);
    await expect(page.getByRole('alert')).toBeVisible();
    await expect.poll(() => page.locator('[data-itemid]').count()).toBeLessThan(before);
  });

  // r12s/p08 (Robin N038 Punkt 8): only open or closed – „Schließen“ clears the selection (before: collapsed to a strip with
  // „Aufklappen“, the selection stayed)
  test('Schließen (X) hebt die Auswahl auf und schließt die Leiste; die nächste Auswahl öffnet sie wieder', async ({ page }) => {
    await gotoReady(page, '/');
    await createElement(page);
    const card = page.locator(`[aria-label^="${TITLE},"]`).first();
    await expect(card).toHaveAttribute('aria-label', /ausgewählt/);
    await toggle(page).click();
    await expect(page.getByRole('button', { name: 'Aufklappen', exact: true })).toHaveCount(0);
    await expect(toggle(page)).toHaveCount(0);
    await expect(card).not.toHaveAttribute('aria-label', /ausgewählt/);
    await expect.poll(() => new URL(page.url()).search).toBe('');
    await expect(titleZone(page, TITLE)).toHaveCount(0);
    await card.click();
    await expect(titleZone(page, TITLE)).toBeVisible();
  });

  test('Felder niedriger: Kategorie-Chips höchstens 34 px hoch', async ({ page }) => {
    await gotoReady(page, '/');
    await createElement(page);
    const chip = page.getByRole('button', { name: 'Medizin', exact: true });
    await expect(chip).toBeVisible();
    expect((await boxOf(chip)).height).toBeLessThanOrEqual(34);
  });
});

test.describe('Details: Titel bearbeiten nur gezielt', { tag: ['@desktop', '@details'] }, () => {
  test('ein Klick auf den Text oder knapp dahinter bearbeitet; freie Fläche erst per Doppelklick; Esc verwirft, Enter speichert', async ({ page }) => {
    await gotoReady(page, '/');
    await createElement(page);
    const zone = titleZone(page, TITLE);
    const z = await boxOf(zone);
    const done = await boxOf(detailsDoneBox(page));
    const y = z.y + z.height / 2;

    // 1. knapp hinter dem letzten Zeichen (Toleranzzone): ein Klick bearbeitet
    await page.mouse.click(z.x + z.width - 6, y);
    await expect(titleInput(page)).toBeFocused();
    await page.keyboard.type(' verworfen');
    await page.keyboard.press('Escape');
    await expect(titleInput(page)).toHaveCount(0);
    await expect(titleZone(page, TITLE)).toBeVisible(); // Esc verwirft

    // 2. freie Fläche rechts davon (außerhalb der Toleranz): ein Klick tut nichts
    const blankX = z.x + z.width + 14;
    expect(blankX, 'es gibt freie Fläche zwischen Text und Knöpfen').toBeLessThan(done.x - 6);
    await page.waitForTimeout(500);
    await page.mouse.click(blankX, y);
    await page.waitForTimeout(150);
    await expect(titleInput(page)).toHaveCount(0);

    // 3. derselbe Ort per Doppelklick: bearbeitet
    await page.waitForTimeout(500);
    await page.mouse.dblclick(blankX, y);
    await expect(titleInput(page)).toBeFocused();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('Neu benannt');
    await page.keyboard.press('Enter');
    await expect(titleInput(page)).toHaveCount(0);
    await expect(titleZone(page, 'Neu benannt')).toBeVisible();
  });
});

// --- Spalten bearbeiten (Block B) ---------------------------------------------------------------------------------------

// r12s/p06: der Stift heißt „Bearbeiten“ (aktiv „Fertig“); „+ Spalte“ gibt es nicht mehr. r13-gk3 (SPEZ N187 §3.3, R5-E3): der
// Modus beginnt im Menü „Ansicht“ › „Spalten bearbeiten …“, „Fertig“ steht dann 12 px vor Rückgängig – `editButton` ist „Fertig“
const editButton = (page: Page) => fertigKnopf(page);
const nameField = (page: Page, name: string) => page.getByRole('textbox', { name: `Spaltenname ${name}` });

test.describe('Spalten bearbeiten', { tag: ['@desktop', '@spalten'] }, () => {
  test('Doppelklick mit echter Pause (250 ms) benennt den Kopf um', async ({ page }) => {
    await gotoReady(page, '/');
    const head = page.locator('[aria-label^="Spalte Medizin,"]');
    const b = await boxOf(head);
    const x = b.x + 60;
    const y = b.y + b.height / 2;
    await page.mouse.click(x, y);
    await page.waitForTimeout(250);
    await page.mouse.click(x, y);
    await expect(page.getByRole('textbox', { name: 'Spalte Medizin umbenennen' })).toBeFocused();
    await page.keyboard.press('Escape');
  });

  // r12s/p12 (Robin N025 „das einbleden augesybol zu einem x entfernen“): the mode has no eye any more – an X removes (with a
  // confirmation, r12-p12.spec.ts); hiding stays in the column menu, the top bar's menu „Ansicht ▾“ (r13-u13) and the key H
  test('Ausblenden: kein Auge in den Köpfen, weder im Alltag noch im Bearbeitungsmodus (dort X); das Spalten-Menü blendet aus', async ({ page }) => {
    await gotoReady(page, '/');
    await expect(page.getByRole('button', { name: /^Spalte .+ ausblenden$/ })).toHaveCount(0);
    await spaltenBearbeitenUmschalten(page);
    await expect(page.getByRole('button', { name: /^Spalte .+ ausblenden$/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Spalte „.+“ entfernen$/ })).toHaveCount(SEED_COLS.length);
    await spaltenBearbeitenUmschalten(page);
    await page.locator('[aria-label^="Spalte Sport,"]').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Spalte ausblenden' }).click();
    await expect(page.locator('[aria-label^="Spalte Sport,"]')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Ansicht – 1 Spalte ausgeblendet' })).toBeVisible();
  });

  // r13-gk3 neu gefasst (L-78): der Modus beginnt im Menü „Ansicht“, „Fertig“ erscheint 12 px vor Rückgängig. Überholt durch N187:
  // „„Bearbeiten“ direkt links von Rückgängig“ (V129, R5-E3)
  test('„Spalten bearbeiten …“ im Menü „Ansicht“ schaltet den Modus: Köpfe werden Felder, „+“-Felder erscheinen, „Fertig“ 12 px vor Rückgängig beendet', async ({ page }) => {
    await gotoReady(page, '/');
    const undo = page.getByRole('button', { name: 'Rückgängig' });
    const pen = editButton(page);
    await expect(pen, 'außerhalb des Modus kein „Fertig“').toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Spalte anlegen' }), 'kein „+ Spalte“ mehr in der Kopfzeile').toHaveCount(0);
    await spaltenBearbeitenUmschalten(page);
    await expect(pen).toHaveAccessibleName('Fertig');
    const [p, u] = [await boxOf(pen), await boxOf(undo)];
    expect(Math.abs(u.x - (p.x + p.width) - 12), '„Fertig“ steht 12 px links von Rückgängig').toBeLessThanOrEqual(0.5);
    for (const name of SEED_COLS) await expect(nameField(page, name)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Spalte am Ende einfügen' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Spalte einfügen vor / })).toHaveCount(SEED_COLS.length);
    // schmal und hoch: höher als breit
    const slot = await boxOf(page.getByRole('button', { name: 'Spalte am Ende einfügen' }));
    expect(slot.height).toBeGreaterThan(slot.width * 1.8);
    // r14-bf (P09): the last „+“ stands whole – before the scroll bar's lane, not half under it
    const end = page.getByRole('button', { name: 'Spalte am Ende einfügen' });
    const seen = await end.evaluate((el) => {
      let n = el.parentElement as HTMLElement | null;
      while (n && !/(auto|scroll)/.test(getComputedStyle(n).overflowY)) n = n.parentElement;
      const plus = el.querySelector('svg')!.getBoundingClientRect();
      const box = n!.getBoundingClientRect();
      return { right: box.left + n!.clientWidth, plusLeft: plus.left, plusRight: plus.right };
    });
    expect(slot.x + slot.width, 'the field ends where the content does').toBeLessThanOrEqual(seen.right + 0.5);
    expect(seen.plusRight, 'its „+“ whole').toBeLessThanOrEqual(slot.x + slot.width + 0.5);
    expect(seen.plusLeft, 'its „+“ whole').toBeGreaterThanOrEqual(slot.x - 0.5);
    await pen.click();
    await expect(page.getByRole('button', { name: 'Spalte am Ende einfügen' })).toHaveCount(0);
    await expect(nameField(page, SEED_COLS[0])).toHaveCount(0);
  });

  test('ein Klick ins Feld genügt: tippen, Enter speichert; Esc setzt nur das Feld zurück und lässt den Modus stehen', async ({ page }) => {
    await gotoReady(page, '/');
    await spaltenBearbeitenUmschalten(page);
    await nameField(page, 'Sport').click();
    await expect(nameField(page, 'Sport')).toBeFocused();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('Bewegung');
    await page.keyboard.press('Enter');
    await expect(nameField(page, 'Bewegung')).toBeVisible();
    await expect(page.getByRole('alert')).toContainText('Spalte umbenannt: Bewegung');
    // Esc im Feld: verwirft die Eingabe, der Modus bleibt
    await nameField(page, 'Bewegung').click();
    await page.keyboard.type(' verworfen');
    await page.keyboard.press('Escape');
    await expect(nameField(page, 'Bewegung')).toBeVisible();
    await expect(editButton(page)).toHaveAccessibleName('Fertig');
    // zweites Esc (außerhalb eines Feldes) beendet den Modus
    await page.keyboard.press('Escape');
    await expect(editButton(page)).toHaveCount(0);
    await expect(nameField(page, 'Bewegung')).toHaveCount(0);
  });

  test('Wegklicken auf das Board beendet den Modus und speichert den Namen', async ({ page }) => {
    await gotoReady(page, '/');
    await spaltenBearbeitenUmschalten(page);
    await nameField(page, 'Medizin').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('Gesundheit');
    const card = await pickCard(page);
    await card.click();
    await expect(editButton(page)).toHaveCount(0);
    await expect(page.locator('[aria-label^="Spalte Gesundheit,"]')).toBeVisible();
  });

  test('„+“ am Ende und zwischen den Spalten legt dort eine Spalte an, der Name ist sofort im Feld', async ({ page }) => {
    await gotoReady(page, '/');
    await spaltenBearbeitenUmschalten(page);
    await page.getByRole('button', { name: 'Spalte am Ende einfügen' }).click();
    await expect(nameField(page, 'Neue Spalte')).toBeFocused();
    await page.keyboard.type('Haushalt');
    await page.keyboard.press('Enter');
    await expect(nameField(page, 'Haushalt')).toBeVisible();
    let order = await page.evaluate(() => [...document.querySelectorAll('[data-colinput]')].map((e) => (e as HTMLInputElement).value));
    expect(order.at(-1)).toBe('Haushalt');
    // dazwischen: vor Medizin
    await page.getByRole('button', { name: 'Spalte einfügen vor Medizin' }).click();
    await expect(nameField(page, 'Neue Spalte')).toBeFocused();
    order = await page.evaluate(() => [...document.querySelectorAll('[data-colinput]')].map((e) => (e as HTMLInputElement).value));
    expect(order.slice(0, 3)).toEqual([SEED_COLS[0], 'Neue Spalte', 'Medizin']);
  });
});

const SEED_COLS = ['Interessen/Projekte', 'Medizin', 'Sport', 'Freunde und Unternehmungen'];

// --- Kalender: ein Klick legt an (Block C) ----------------------------------------------------------------------------------
// r14-al2 (Auftrag runde14-1.0.2-teil-d Paket AL2, E51, E40 (4); L-78 with Robin N283 „Immer wenn ich es ausgewählt habe, habe ich
// eben Aufgaben und Termin angezeigt. Und ein weiterer Klick macht dann das, was es ist“): the click chooses the place, the second
// click on the kind that fits it creates (anlegenAmOrt) – überholt: „ein Klick legt an“.

/** Mitte der Tagesspalte unter dem Kopf mit diesem Namen („Mi 7“). */
async function dayCenterX(page: Page, label: string): Promise<number> {
  const b = await boxOf(page.locator(`[aria-label="${label}"]`).first());
  return b.x + b.width / 2;
}

test.describe('Kalender: ein Klick legt an', { tag: ['@desktop', '@kalender'] }, () => {
  test('Stunden: Klick auf freie Stelle legt ein Element zur Rasterzeit an, der Titel ist sofort bearbeitbar', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await page.getByRole('button', { name: 'Stunden anzeigen' }).click();
    await page.waitForTimeout(700); // das Raster scrollt nach dem Umschalten auf den Tagesbeginn
    await expect(page.getByText('10:00', { exact: true }).first()).toBeVisible();
    const axis = await boxOf(page.getByText('10:00', { exact: true }).first());
    const x = await dayCenterX(page, 'Mi 7');
    await anlegenAmOrt(page, { x, y: axis.y + axis.height / 2 + 6 });
    await expect(inlineInput(page)).toBeFocused();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('Zahnarzt Termin');
    await page.keyboard.press('Enter');
    await expect(page.locator('[aria-label^="Zahnarzt Termin, Termin, 10:00–11:00"]')).toBeVisible();
  });

  test('Esc nach dem Anlegen beendet nur die Bearbeitung – das neue Element bleibt (r12s/p10, Robin N044; vorher nahm Esc es zurück)', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await page.getByRole('button', { name: 'Stunden anzeigen' }).click();
    await page.waitForTimeout(700); // das Raster scrollt nach dem Umschalten auf den Tagesbeginn
    const axis = await boxOf(page.getByText('14:00', { exact: true }).first());
    const x = await dayCenterX(page, 'Di 6');
    // r13-kd4 (KD4-E1, KD-E5 A): a click into the grid creates an appointment, „Neuer Termin“ (before „Neues Element“)
    const before = await page.locator('[aria-label^="Neuer Termin, Termin, 14:00"]').count();
    await anlegenAmOrt(page, { x, y: axis.y + axis.height / 2 + 6 });
    await expect(inlineInput(page)).toBeFocused();
    await expect(page.locator('[aria-label^="Neuer Termin"]')).toHaveCount(before + 0, { timeout: 100 }).catch(() => undefined);
    await page.keyboard.press('Escape');
    await expect(inlineInput(page)).toHaveCount(0);
    await expect(page.locator('[aria-label^="Neuer Termin, Termin, 14:00"]')).toHaveCount(before + 1);
    await expect(page.getByRole('alert')).not.toContainText('verworfen');
  });

  test('Zeitbereiche: Klick auf freie Fläche eines Bereichs legt dort ein Element an', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const section = page.locator('[data-calpage="current"]').locator('[aria-label="Nachmittagsschicht"]').nth(2); // Mittwoch
    const b = await boxOf(section);
    await anlegenAmOrt(page, { x: b.x + b.width / 2, y: b.y + b.height - 14 });
    await expect(inlineInput(page)).toBeFocused();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('Schicht-Notiz');
    await page.keyboard.press('Enter');
    await expect(section.getByText('Schicht-Notiz')).toBeVisible();
  });

  test('Ganztägig: Klick auf freie Zelle legt ein ganztägiges Element an', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const head = await boxOf(page.locator('[aria-label="Mi 7"]').first());
    // r14-ka1 (E12; L-78): the all-day row's eyebrow says „TAG“ beside the narrow strip (before „GANZTÄGIG“ in the wide axis)
    const label = page.getByText('TAG', { exact: true });
    const row = await boxOf(label);
    await anlegenAmOrt(page, { x: head.x + head.width / 2, y: row.y + row.height / 2 });
    await expect(inlineInput(page)).toBeFocused();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('Feiertag');
    await page.keyboard.press('Enter');
    await expect(page.locator('[aria-label^="Feiertag"]')).toBeVisible();
  });

  test('bei offener Auswahl hebt der erste Klick auf freie Fläche nur die Auswahl auf', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await page.getByRole('button', { name: 'Stunden anzeigen' }).click();
    await page.waitForTimeout(700); // das Raster scrollt nach dem Umschalten auf den Tagesbeginn
    // Auswahl über den Store-Weg: ein Klick auf ein vorhandenes Element
    const block = await onScreen(page.locator('[aria-label*=", Interessen"], [aria-label*=", Medizin"], [aria-label*=", Sport"], [aria-label*=", Freunde"]'), { inset: { top: 200, bottom: 100 } });
    await block.click();
    // r13-u2 (U-E7): the click opens the detail card (its own case in r13-u2.spec.ts); the panel opens with the key I
    await expect(page.locator('[data-tabscene="active"] [data-detailcard]')).toHaveCount(1);
    // r13-kd3 (V429): the click opened the title in the block, as on the board – Esc ends it, then the key acts on the item
    await page.keyboard.press('Escape');
    await page.keyboard.press('i');
    await expect(toggle(page)).toBeVisible();
    // the hull glides open and the day columns narrow under it: measure once it stands
    await expect.poll(() => page.locator('[data-tabscene="active"] [data-side="details"]').evaluate((el) => el.getAnimations().length)).toBe(0);
    await page.waitForTimeout(100);
    const axis = await boxOf(page.getByText('16:00', { exact: true }).first());
    const x = await dayCenterX(page, 'Mi 7');
    const y = axis.y + axis.height / 2 + 6;
    await page.mouse.click(x, y);
    await page.waitForTimeout(400);
    await expect(inlineInput(page)).toHaveCount(0);
    await expect(toggle(page)).toHaveCount(0);
    await expect(geist(page), 'der erste Klick wählt auch keine Fläche').toHaveCount(0);
    await anlegenAmOrt(page, { x, y }); // zweiter Klick wählt die Fläche, „Termin“ legt an (r14-al2)
    await expect(inlineInput(page)).toBeFocused();
  });
});

// --- Kalender am Handy: Wischen blättert ohne Neuaufbau ------------------------------------------------------------------

test.describe('Kalender am Handy: Wischen', { tag: ['@mobile', '@kalender', '@handy'] }, () => {
  test('beim Ziehen kommt der nächste Tag schon herein; Loslassen landet auf ihm, ohne dass die Spalten neu aufgebaut werden', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const cur = page.locator('[data-calpage="current"]');
    await expect(cur.locator('[aria-label="Fr 9, heute"]')).toBeVisible();
    // Marker am sichtbaren Tageskopf: überlebt das Blättern nur, wenn der Knoten nicht neu aufgebaut wurde
    await page.locator('[aria-label="Sa 10"]').first().evaluate((el) => el.setAttribute('data-probe', 'stay'));
    const head = await boxOf(cur.locator('[aria-label="Fr 9, heute"]'));
    const y = head.y + head.height / 2;
    const cdp = await page.context().newCDPSession(page);
    try {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 320, y, id: 1 }] });
      for (let i = 1; i <= 10; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 320 - i * 20, y, id: 1 }] });
        await page.waitForTimeout(16);
      }
      // nach 200 px Ziehen steht der nächste Tag im Bild (Spurbreite 390 − Zeitachse)
      const next = await boxOf(page.locator('[aria-label="Sa 10"]').first());
      expect(next.x, 'der Nachbartag kommt von rechts herein').toBeLessThan(390);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally {
      await cdp.detach();
    }
    await expect(cur.locator('[aria-label="Sa 10"]')).toBeVisible();
    await expect(page.locator('[aria-label="Sa 10"]').first()).toHaveAttribute('data-probe', 'stay');
    await expect(cur.locator('[aria-label="Fr 9, heute"]')).toHaveCount(0);
  });
});

test.describe('Kalender: Verschieben und Dauer ändern', { tag: ['@desktop', '@kalender'] }, () => {
  async function createAt(page: Page, dayLabel: string, hour: string, title: string): Promise<Locator> {
    await page.getByRole('button', { name: 'Stunden anzeigen' }).click();
    await page.waitForTimeout(700);
    const axis = await boxOf(page.getByText(hour, { exact: true }).first());
    // r14-al2 (E51; L-78 with N283): the click chooses the place, „Termin“ creates
    await anlegenAmOrt(page, { x: await dayCenterX(page, dayLabel), y: axis.y + axis.height / 2 + 6 });
    await expect(inlineInput(page)).toBeFocused();
    await page.keyboard.press('Control+a');
    await page.keyboard.type(title);
    await page.keyboard.press('Enter');
    const block = page.locator('[data-calpage="current"]').locator(`[aria-label^="${title}, Termin, ${hour}–"]`);
    await expect(block).toBeVisible();
    return block;
  }

  test('ein per Klick angelegtes Element lässt sich auf einen anderen Tag und eine andere Uhrzeit ziehen', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const block = await createAt(page, 'Mi 7', '10:00', 'Verschiebetest');
    const b = await boxOf(block);
    const axis15 = await boxOf(page.getByText('15:00', { exact: true }).first());
    const grabY = b.height / 2;
    await mouseDrag(page, { x: b.x + b.width / 2, y: b.y + grabY }, { x: await dayCenterX(page, 'Do 8'), y: axis15.y + axis15.height / 2 + grabY });
    await expect(page.locator('[data-calpage="current"]').locator('[aria-label^="Verschiebetest, Termin, 15:00–16:00"]')).toBeVisible();
    await expect(page.locator('[data-calpage="current"]').locator('[aria-label^="Verschiebetest, Termin, 10:00"]')).toHaveCount(0);
    await page.keyboard.press('Control+z');
    await expect(page.locator('[data-calpage="current"]').locator('[aria-label^="Verschiebetest, Termin, 10:00–11:00"]')).toBeVisible();
  });

  test('die untere Kante zieht die Dauer auf; Strg+Z nimmt es zurück', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const block = await createAt(page, 'Di 6', '14:00', 'Dauertest');
    const b = await boxOf(block);
    const x = b.x + b.width / 2;
    const bottom = b.y + b.height - 4;
    await mouseDrag(page, { x, y: bottom }, { x, y: bottom + b.height }, { steps: 10 });
    // eine Stunde Zug: 16:00, oder 15:45, wenn die ersten Pixel bis zur Aktivierung der Geste abgehen (Raster 15 min)
    await expect(page.locator('[data-calpage="current"]').locator('[aria-label^="Dauertest, Termin, 14:00–"]:not([aria-label^="Dauertest, Termin, 14:00–15:00"])')).toBeVisible();
    await page.keyboard.press('Control+z');
    await expect(page.locator('[data-calpage="current"]').locator('[aria-label^="Dauertest, Termin, 14:00–15:00"]')).toBeVisible();
  });
});

test.describe('Kalender merkt sich Woche und Ansicht', { tag: ['@desktop', '@kalender', '@navigation'] }, () => {
  test('Woche und Stunden-Ansicht bleiben beim Wechsel Kalender → Board → Kalender', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const cur = page.locator('[data-calpage="current"]');
    await page.getByRole('button', { name: 'Woche vor', exact: true }).click();
    await expect(cur.locator('[aria-label="Mo 12"]')).toBeVisible();
    await page.getByRole('button', { name: 'Tag', exact: true }).click();
    await expect(cur.locator('[aria-label="Fr 16"]')).toBeVisible(); // der Anker (Fr 9 + 7 Tage) bleibt
    await ansicht(page, 'Wochenboard');
    await expect(page.getByText('KW 41', { exact: true }).first()).toBeAttached();
    await ansicht(page, 'Kalender');
    await expect(cur.locator('[aria-label="Fr 16"]')).toBeVisible();
    await expect(cur.locator('[aria-label="Mo 12"]')).toHaveCount(0); // die Tag-Ansicht blieb
  });
});
