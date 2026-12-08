// Menus, ways and words (r14-gf17, Auftrag runde14-1.0.1 Paket GF17; Systemanalyse N222: Überläufe 14 and Fund 6, Navigation N9,
// Gleichheit F-5 and F-9, Konsistenz K7, K13, K15, K16):
// - „Spalten verwalten“ (the column menu: right click at the board, a hold at the touch) opens the settings at „Spalten“ (N9) –
//   `/settings?abschnitt=spalten`, the section under the page's head; without the parameter the page starts at its top.
// - The settings' column manager colours a column with the board's palette (F-5; on the phone the only way): one tap opens it under
//   the colour square, one tap picks; Esc closes it, the focus back on the square; the pick is the store's setColumnColor (toast
//   „Spaltenfarbe geändert“ with „Rückgängig“). At the touch every swatch and the square are 44-px targets, the title reads whole.
// - The item menu: no row's name is cut (the value of „Kategorie“ gives way, Fund 6), „Kopie nächste Woche“ as in the details (K16).
// - The toast of a new item names its kind (K13): „Aufgabe angelegt“, „Termin angelegt“.
// - Sammelrunde Los 1.0.2-A (R14-SCHLUSS-N1): the submenu „Zeitbereich“ shows the bounds whole (`trail`) – a name too long for its
//   widest (440 px, never wider than the free side) gives way instead (before at 400 px: „07:00–11:…“).
// The full profile's menu guard (waechter-voll, „Detailkarte und ihr Menü“) checks the „K…“ case with long names in every format.
// r14-bg (Auftrag runde14-1.0.2-teil-c Paket BG, E31; Robin N224 on question 11, N237; R14-GF17-G6): one word per thing – the
// shortcuts dialog says „Element“ and „Detailkarte“ (no „Kasterl“, no „Block“), the menus' hints are keys (no „Klick“ at „Titel
// bearbeiten“, no „Doppelklick“ at „Umbenennen“), the calendar's card closes by „Detailkarte schließen“ (its tooltip stays
// „Schließen“), the settings and the measuring display say „Element“; at the touch the settings' words read whole (390 and 820).

import type { CDPSession, Locator, Page } from '@playwright/test';

import { boxOf, columnHeader, expect, gotoReady, onScreen, type Point, test } from './fixtures';
import { overflowFindings } from './gestaltung';
import { FULL, loadFullProfile } from './gestaltungZustaende';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const SECTION = '[data-settingssection="spalten"]';
/** The current week of the fixed clock (fixtures FIXED_NOW). */
const W41 = '2026-W41';

const toast = (page: Page) => page.getByRole('alert');
/** r14-bg: „Block“, „Blöcke“, „Blocks“ as a word of its own (as the word guard tests/unit/uiWords.test.ts). */
const BLOCK_WORD = /(?<![\p{L}\p{N}_])Bl(?:o|ö)ck(?:e|s)?(?![\p{L}\p{N}_])/u;
/** The calendar's elements of the shown page (the detail card opens on a click). */
const calendarItems = (page: Page) => page.locator('[data-tabscene="active"] [data-calpage="current"] [data-itemid]');
const square = (page: Page, column: string) => page.getByRole('button', { name: new RegExp(`^Farbe von „${column}“ ändern, jetzt `) });
const palette = (page: Page, column: string) => page.getByRole('radiogroup', { name: `Farbe von „${column}“` });

/** The colour a square names („…, jetzt Blau“). */
async function currentColour(page: Page, column: string): Promise<string> {
  const name = (await square(page, column).getAttribute('aria-label')) ?? '';
  return name.replace(/^.*, jetzt /, '');
}

/** Where the section „Spalten“ stands in the window, px from the top. */
async function sectionTop(page: Page): Promise<number> {
  return (await boxOf(page.locator(SECTION))).y;
}

/** A finger held `holdMs` at `at` (CDP), then lifted. */
async function hold(page: Page, at: Point, holdMs: number): Promise<void> {
  const cdp: CDPSession = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y, id: 1 }] });
    await page.waitForTimeout(holdMs);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach();
  }
}

/** The settings' scroll area: its offset and how far it can go. */
async function pageScroll(page: Page): Promise<{ top: number; max: number }> {
  return page.locator(SECTION).evaluate((el) => {
    const area = el.closest('[data-scrollarea]') as HTMLElement;
    return { top: area.scrollTop, max: area.scrollHeight - area.clientHeight };
  });
}

/**
 * The landing of „Spalten verwalten“: the address names the section, „Spalten“ stands under the page's head – or, where the page
 * ends before (a tall window: the sections below are shorter than the window), the page is scrolled to its end.
 */
async function expectAtColumns(page: Page): Promise<void> {
  await expect(page).toHaveURL(/\/settings\?abschnitt=spalten$/);
  // the section's eyebrow (drawn in capitals)
  await expect(page.locator(SECTION).getByText('SPALTEN', { exact: true }).first()).toBeVisible();
  await expect
    .poll(
      async () => {
        const s = await pageScroll(page);
        const top = await sectionTop(page);
        return `${top < 140 || (s.top > 0 && s.top >= s.max - 1)} (section at ${Math.round(top)} px, scroll ${Math.round(s.top)} of ${Math.round(s.max)})`;
      },
      { message: 'the section „Spalten“ right under the head (or the page at its end)' },
    )
    .toMatch(/^true /);
  expect(await sectionTop(page), 'not hidden under the head').toBeGreaterThanOrEqual(40);
}

/** Opens the palette of `column` in the settings and picks a colour other than the current one; returns its name. */
async function pickOther(page: Page, column: string, press: (l: Locator) => Promise<void>): Promise<string> {
  const before = await currentColour(page, column);
  await press(square(page, column));
  const group = palette(page, column);
  await expect(group).toBeVisible();
  await expect(group.getByRole('radio')).toHaveCount(8);
  await expect(group.getByRole('radio', { name: before, exact: true })).toHaveAttribute('aria-checked', 'true');
  const other = before === 'Oliv' ? 'Rot' : 'Oliv';
  await press(group.getByRole('radio', { name: other, exact: true }));
  await expect(group).toHaveCount(0);
  await expect(toast(page)).toContainText('Spaltenfarbe geändert');
  await expect(square(page, column)).toHaveAccessibleName(`Farbe von „${column}“ ändern, jetzt ${other}`);
  return other;
}

test.describe('menue-wege-texte · Maus (1440)', { tag: ['@desktop', '@spalten', '@einstellungen', '@navigation'] }, () => {
  test('„Spalten verwalten“ am Spaltenkopf öffnet die Einstellungen bei „Spalten“; ohne Abschnitt beginnt die Seite oben', async ({ page }) => {
    await gotoReady(page, '/');
    await columnHeader(page, 'Medizin').click({ button: 'right', position: { x: 60, y: 20 } });
    await page.getByRole('menuitem', { name: 'Spalten verwalten' }).click();
    await expectAtColumns(page);
    // counter-case: the settings from the account menu start at their top – „Spalten“ lies far below
    await gotoReady(page, '/settings');
    await expect(page.getByText('DARSTELLUNG', { exact: true }).first()).toBeVisible();
    expect(await sectionTop(page), 'without the parameter „Spalten“ lies below the window').toBeGreaterThan(600);
  });

  test('Spalten-Manager: das Farbfeld öffnet die Palette des Boards, ein Klick wählt; Esc schließt, der Fokus zurück aufs Feld; Rückgängig', async ({ page }) => {
    await gotoReady(page, '/settings?abschnitt=spalten');
    await expectAtColumns(page);
    const before = await currentColour(page, 'Medizin');
    // Esc closes only the palette – the settings stay, the focus is back on the square
    await square(page, 'Medizin').click();
    await expect(palette(page, 'Medizin')).toBeVisible();
    await expect(square(page, 'Medizin')).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(palette(page, 'Medizin')).toHaveCount(0);
    await expect(page).toHaveURL(/\/settings/);
    await expect(square(page, 'Medizin')).toBeFocused();
    const other = await pickOther(page, 'Medizin', (l) => l.click());
    expect(other).not.toBe(before);
    // one undo entry: „Rückgängig“ brings the colour back
    await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
    await expect(square(page, 'Medizin')).toHaveAccessibleName(`Farbe von „Medizin“ ändern, jetzt ${before}`);
  });

  // r14-bf (P33; L-78: before „⇧D“): one spelling of the shift key everywhere
  test('Element-Menü: kein Zeilenname gekürzt, „Kopie nächste Woche“ mit Umschalt+D wie in den Details', async ({ page }) => {
    await gotoReady(page, '/');
    const card = await onScreen(page.locator('[data-tabscene="active"] [data-itemid]'), { inset: { top: 230, bottom: 160 } });
    await card.click({ button: 'right', position: { x: 12, y: 12 } });
    const menu = page.getByRole('menu', { name: /^Element: / });
    await expect(menu).toBeVisible();
    const row = menu.getByRole('menuitem', { name: 'Kopie nächste Woche', exact: true });
    await expect(row).toContainText('Umschalt+D');
    await expectLesbar(row.getByText('Umschalt+D', { exact: true }), { name: 'Umschalt+D im Element-Menü' });
    await expect(menu.getByRole('menuitem', { name: 'In nächste Woche duplizieren' })).toHaveCount(0);
    await page.mouse.move(2, 450);
    expect((await overflowFindings(page)).filter((f) => f.check === 'gekuerzt').map((f) => f.text)).toEqual([]);
  });

  // r14-mw (E23, E25; L-78): the submenu „Zeitbereich“ is gone – „Verschieben nach …“ opens the sheet, whose range chips carry the
  // names whole (MW Abnahme (d)) and whose head names the chosen range's bounds whole (überholt: the bounds in every row, R14-SCHLUSS-N1)
  test('Blatt „Verschieben nach“, Zeit (Profil „voll“, lange Namen): die Namen der Zeitbereiche ganz, die Uhrzeit des gewählten ganz im Abschnittskopf', async ({ page }) => {
    await loadFullProfile(page);
    const card = page.locator(`[data-tabscene="active"] [data-itemid="${FULL.item}"]`).first();
    await card.scrollIntoViewIfNeeded();
    await card.click({ button: 'right', position: { x: 12, y: 12 } });
    const menu = page.getByRole('menu', { name: /^Element: / });
    await expect(menu).toBeVisible();
    await menu.getByRole('menuitem', { name: /^Verschieben nach/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Verschieben nach', exact: true });
    await expect(sheet).toBeVisible();
    const rangeSwitch = sheet.locator('[data-placepart="timemode"]').getByRole('button', { name: 'Zeitbereich' });
    if ((await rangeSwitch.getAttribute('aria-pressed')) !== 'true') await rangeSwitch.click();
    const chips = sheet.locator('[data-placepart="ranges"]').getByRole('button');
    await expect(chips.first()).toBeVisible();
    const count = await chips.count();
    expect(count, 'die Zeitbereiche des Profils').toBeGreaterThanOrEqual(5);
    for (let i = 0; i < count; i++) {
      const name = chips.nth(i).locator('div[dir="auto"], span').filter({ hasText: /\S/ }).first();
      await expectLesbar(name, { name: `Name des Bereichs ${i + 1}` });
    }
    await expectLesbar(sheet.getByText(/^\d\d:\d\d–\d\d:\d\d$/).first(), { name: 'Uhrzeit im Abschnittskopf' });
  });

  test('der Toast eines neuen Elements nennt die Art: „Aufgabe angelegt“, „Termin angelegt“', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const head = page.locator('[data-tabscene="active"] [data-calhead]').first();
    await head.getByRole('button', { name: 'Aufgabe anlegen', exact: true }).click();
    await expect(toast(page)).toContainText('Aufgabe angelegt');
    await expect(toast(page)).not.toContainText('Element angelegt');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await head.getByRole('button', { name: 'Termin anlegen', exact: true }).click();
    await expect(toast(page)).toContainText('Termin angelegt');
  });
});

test.describe('menue-wege-texte · Wörter (1440)', { tag: ['@desktop', '@navigation', '@kalender', '@einstellungen'] }, () => {
  test('Tastenkürzel: ein Wort je Sache – Element und Detailkarte, kein „Kasterl“, kein „Block“; die langen Zeilen ganz', async ({ page }) => {
    await gotoReady(page, '/');
    await page.getByRole('button', { name: /^Konto und Einstellungen/ }).click();
    await page.getByRole('menuitem', { name: 'Tastenkürzel', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Tastenkürzel' });
    await expect(dialog).toBeVisible();
    const rows = [
      'Neue Aufgabe: im Board in der Zelle des gewählten Elements, im Kalender ganztägig am gewählten Tag',
      'Neuer Termin: im Board in der Zelle des gewählten Elements, im Kalender am gewählten Tag zur nächsten vollen Stunde',
      'Detailkarte des Elements öffnen (ganzer Titel, Zeit, Notiz)',
      'Details des Elements in der Seitenleiste öffnen',
      'Ausgewähltes Element löschen (mit Rückfrage)',
      'Detailkarte schließen, Auswahl aufheben, Ziehen oder Anlegen abbrechen',
      'Element wählen, Details öffnen und den Titel im Element bearbeiten',
    ];
    for (const row of rows) {
      const text = dialog.getByText(row, { exact: true });
      await text.scrollIntoViewIfNeeded();
      await expectLesbar(text, { name: row });
    }
    // „Am Touch“: the details and the calendar's detail card carry the menu's ways (the key was „Karte“ until 1.0.2)
    const touchKey = dialog.getByText('Detailkarte', { exact: true });
    await touchKey.scrollIntoViewIfNeeded();
    await expectLesbar(touchKey, { name: 'Taste „Detailkarte“' });
    const all = (await dialog.textContent()) ?? '';
    // r14-bf (P10, P33): each row 8 px free over and under its text and beginning with a capital letter; one key per box, the shift key
    // written out; „Wiederholen“ once, with both its ways
    const rowsOfSheet = await dialog.evaluate((d) =>
      // a key's box → its way → the row's keys → the row
      [...new Set([...d.querySelectorAll<HTMLElement>('[data-shortcutkey]')].map((k) => k.parentElement!.parentElement!.parentElement as HTMLElement))].map((e) => {
        const text = e.firstElementChild as HTMLElement;
        const [r, t] = [e.getBoundingClientRect(), text.getBoundingClientRect()];
        return { text: text.textContent ?? '', over: t.top - r.top, under: r.bottom - t.bottom, keys: [...e.querySelectorAll('[data-shortcutkey]')].map((k) => k.textContent ?? ''), right: (e.lastElementChild as HTMLElement).textContent ?? '' };
      }),
    );
    expect(rowsOfSheet.length, 'the rows of the sheet').toBeGreaterThan(45);
    for (const r of rowsOfSheet) {
      expect(Math.min(r.over, r.under), `„${r.text}“: free over and under its text`).toBeGreaterThanOrEqual(8);
      expect(r.text.charAt(0), `„${r.text}“ begins with a capital letter`).toMatch(/[A-ZÄÖÜ0-9]/);
      for (const k of r.keys) {
        expect(k, `„${r.text}“: one key per box`).not.toMatch(/\s|.\+/);
        expect(k, `„${r.text}“: the shift key in words`).not.toContain('⇧');
      }
    }
    const redo = rowsOfSheet.filter((r) => r.text === 'Wiederholen');
    expect(redo.map((r) => r.keys), '„Wiederholen“ once, both ways').toEqual([['Strg', 'Y', 'Strg', 'Umschalt', 'Z']]);
    expect(redo[0].right).toContain('oder');
    expect(all, 'no „Kasterl“ in the dialog').not.toMatch(/Kasterl/i);
    expect(all.match(BLOCK_WORD), 'no „Block“ as a word in the dialog').toBeNull();
  });

  test('Menüs tragen nur Tasten: „Titel bearbeiten“ in Board und Kalender und „Umbenennen“ am Spaltenkopf ohne Gesten-Hinweis', async ({ page }) => {
    await gotoReady(page, '/');
    const card = await onScreen(page.locator('[data-tabscene="active"] [data-itemid]'), { inset: { top: 230, bottom: 160 } });
    await card.click({ button: 'right', position: { x: 12, y: 12 } });
    const menu = page.getByRole('menu', { name: /^Element: / });
    await expect(menu.getByRole('menuitem', { name: 'Titel bearbeiten', exact: true })).not.toContainText(/klick/i);
    // counter-case: the keys stay
    await expect(menu.getByRole('menuitem', { name: 'Öffnen', exact: true })).toContainText('Enter');
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await columnHeader(page, 'Medizin').click({ button: 'right', position: { x: 60, y: 20 } });
    const head = page.getByRole('menu', { name: 'Spalte: Medizin' });
    await expect(head.getByRole('menuitem', { name: 'Umbenennen', exact: true })).not.toContainText(/klick/i);
    await expect(head.getByRole('menuitem', { name: 'Spalte ausblenden', exact: true })).toContainText('H');
    await page.keyboard.press('Escape');
    // the calendar's item menu: the same row, the same words
    await gotoReady(page, '/calendar');
    const block = await onScreen(calendarItems(page), { inset: { top: 260, bottom: 60 } });
    await block.click({ button: 'right', position: { x: 8, y: 8 } });
    const calMenu = page.getByRole('menu', { name: /^Element: / });
    await expect(calMenu.getByRole('menuitem', { name: 'Titel bearbeiten', exact: true })).not.toContainText(/klick/i);
    await expect(calMenu.getByRole('menuitem', { name: 'Öffnen', exact: true })).toContainText('Enter');
  });

  test('Detailkarte im Kalender: ihr X heißt „Detailkarte schließen“, der Tooltip bleibt „Schließen“', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await (await onScreen(calendarItems(page), { inset: { top: 260, bottom: 60 } })).click();
    const close = page.locator('[data-tabscene="active"] [data-detailcard]').getByRole('button', { name: 'Detailkarte schließen', exact: true });
    await expect(close).toBeVisible();
    await expect(close).toHaveAttribute('title', 'Schließen');
    await close.click();
    await expect(page.locator('[data-tabscene="active"] [data-detailcard]')).toHaveCount(0);
  });

  test('Einstellungen und Messanzeige sagen „Element“', async ({ page }) => {
    await gotoReady(page, '/settings');
    for (const text of ['Elemente nebeneinander in breiten Spalten', 'Kurznotizen im Element']) {
      const t = page.getByText(text, { exact: true }).first();
      await t.scrollIntoViewIfNeeded();
      await expectLesbar(t, { name: text });
    }
    // the measuring display (src/dev/PerfHud.tsx): its hint before the first measurement (perf.spec.ts waits for it). The question
    // of test data from the address (StoreBoot) never shows in the test build (__DEV__ loads at once): Vitest seedSwitch.test.ts
    const chip = page.getByText('Perf-HUD', { exact: true });
    await chip.scrollIntoViewIfNeeded();
    await chip.click();
    await expect(page.getByText(/^HUD: Element ziehen, dann erscheinen Zahlen/)).toBeVisible();
  });
});

test.describe('menue-wege-texte · Wörter am Touch', { tag: ['@mobile', '@ipad', '@einstellungen'] }, () => {
  test('Einstellungen: „Elemente nebeneinander in breiten Spalten“ und „Kurznotizen im Element“ ganz lesbar', async ({ page }, info) => {
    await gotoReady(page, '/settings');
    if (info.project.name === 'mobile') {
      // the phone shows the wide windows' rows on request
      const open = page.getByLabel('Unterspalten, Standardbreite und Mausrad zeigen', { exact: true });
      await open.scrollIntoViewIfNeeded();
      await open.tap();
    }
    for (const text of ['Elemente nebeneinander in breiten Spalten', 'Kurznotizen im Element']) {
      const t = page.getByText(text, { exact: true }).first();
      await t.scrollIntoViewIfNeeded();
      await expectLesbar(t, { name: `${info.project.name} „${text}“` });
    }
  });
});

test.describe('menue-wege-texte · Touch', { tag: ['@mobile', '@ipad', '@spalten', '@einstellungen', '@navigation'] }, () => {
  test('Halten am Spaltenkopf → „Spalten verwalten“ öffnet die Einstellungen bei „Spalten“', async ({ page }, info) => {
    await gotoReady(page, '/');
    // the phone's board: the section's title; the iPad's board (from 768 px): the column head
    const head = info.project.name === 'mobile' ? await onScreen(page.locator(`[data-mpage="${W41}"] [role="button"][aria-label="Medizin, ausgeklappt"]`)) : columnHeader(page, 'Medizin');
    const b = await boxOf(head);
    await hold(page, { x: b.x + Math.min(60, b.width / 2), y: b.y + b.height / 2 }, 750);
    const menu = page.getByRole('menu', { name: 'Spalte: Medizin' });
    await expect(menu).toBeVisible();
    await page.waitForTimeout(400);
    await menu.getByRole('menuitem', { name: 'Spalten verwalten' }).tap();
    await expectAtColumns(page);
  });

  test('Spalten-Manager am Touch: die Palette des Boards, jedes Feld ein 44-px-Ziel, ein Tipp wählt', async ({ page }) => {
    await gotoReady(page, '/settings?abschnitt=spalten');
    await expectAtColumns(page);
    await expectTouchZiel(square(page, 'Medizin'), 44, { name: 'Farbfeld „Medizin“' });
    await square(page, 'Medizin').tap();
    const group = palette(page, 'Medizin');
    await expect(group).toBeVisible();
    for (const radio of await group.getByRole('radio').all()) await expectTouchZiel(radio, 44, { name: `Farbe ${await radio.getAttribute('aria-label')}` });
    // R14-GF17-B2/G4: the title is „Farbe“ alone (a long column name cut it to „Farbe von „Gesundh…“); the name stays in the label
    await expectLesbar(group.getByText('Farbe', { exact: true }), { name: 'Titel der Palette' });
    // the palette stands inside the window
    const g = await boxOf(group);
    const { width: vw, height: vh } = page.viewportSize()!;
    expect(g.x, 'left edge').toBeGreaterThanOrEqual(0);
    expect(g.x + g.width, 'right edge').toBeLessThanOrEqual(vw);
    // a tap beside closes it (after the scrim's arm time); then one tap picks
    await page.waitForTimeout(400);
    await page.touchscreen.tap(vw - 12, vh - 12);
    await expect(group).toHaveCount(0);
    await pickOther(page, 'Medizin', (l) => l.tap());
  });
});
