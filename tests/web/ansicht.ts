// Helpers for the page tools that live on their page (Paket r13-gk2, Robin N187; docs/runde13/n187/SPEZ.md §4, §6.1, §7): the
// calendar's Zeitbereiche | Stunden in its head, the pinboard's islands and menus, the file list's „+ Neu ▾“. Specs take these
// controls through this one place – when a control moves again, only this file changes.
// r13-gk3 (SPEZ §2, §3): the views (six since r14-ph) as tabs of the bar (on the phone the switcher's menu) and the menu „Ansicht“ of every page.
//
//   await ansicht(page, 'Kalender');                      // the view's tab (phone: switcher, then its row); waits for the view
//   await ansichtMenue(page, 'Erledigte anzeigen');        // the bar's menu „Ansicht“, and with a row it presses that row
//   await kalenderModus(page, 'Stunden');                 // the calendar head's switch (on the phone the pair of symbols)
//   await pinnwandWerkzeug(page, '+ Notiz').click();      // a tool, the pinboards' button or the zoom on the surface
//   await pinnwandMenue(page, 'Ansicht', 'Alles zeigen'); // opens the menu that holds the row and presses it
//   await pfeilWerkzeug(page);                            // the tool „Pfeil“ on (false: off) – only then do cards show points
//   await dateiNeu(page, 'Dokument');                     // „+ Neu ▾“ in the head of the file list
//
// Not in tests/web/fixtures.ts on purpose: that file stands under „alle“ in tests/web/bereiche.json – a change there would pull
// the whole suite into every closing run (Auftrag runde13-release-1.0, Paket GK2, Anf. 8).

import type { Locator, Page } from '@playwright/test';

import { expect } from './fixtures';

/** The shown view's scene (the other views stay mounted behind it). */
const SCENE = '[data-tabscene="active"]';

/**
 * A press as the page's pointer does it: a tap where the context has a touch screen, else a click. A mouse click right after a
 * tap would be taken for the tap's ghost click (ghostClickShield, 700 ms) – the helpers below never mix the two.
 */
async function druecke(page: Page, target: Locator): Promise<void> {
  const touch = await page.evaluate(() => navigator.maxTouchPoints > 0);
  if (touch) await target.tap();
  else await target.click();
}

/** The views by their names in the bar (SPEZ §2.3; r14-ze, N315: „Markdown“ instead of „Markdown-Editor“; r14-ph: „Fotos“). */
export type AnsichtName = 'Tagesplan' | 'Kalender' | 'Wochenboard' | 'Pinnwand' | 'Markdown' | 'Fotos';

/** The scene's key per name (TabScene's `data-view`). */
const ANSICHT_KEY: Record<AnsichtName, string> = { Tagesplan: 'dayplan', Kalender: 'calendar', Wochenboard: 'board', Pinnwand: 'canvas', Markdown: 'library', Fotos: 'photos' };

/** The bar of the shown view (role toolbar „Kopfzeile“). */
export function kopfzeile(page: Page): Locator {
  return page.locator(`${SCENE} [role="toolbar"][aria-label="Kopfzeile"]`);
}

/** A view's tab in the bar from 768 px on (role tab, aria-selected). */
export function ansichtReiter(page: Page, name: AnsichtName): Locator {
  return kopfzeile(page).getByRole('tab', { name, exact: true });
}

/** The phone's view switcher (its name „Ansicht wechseln: <Ansicht>“). */
export function ansichtUmschalter(page: Page): Locator {
  return kopfzeile(page).getByRole('button', { name: /^Ansicht wechseln/ });
}

/**
 * Shows the view `name` as the user does: its tab (from 768 px), on the phone the switcher and then the row of its menu (two
 * taps, SPEZ §2.6). Waits until the view's scene is the shown one.
 */
export async function ansicht(page: Page, name: AnsichtName): Promise<void> {
  const tab = ansichtReiter(page, name);
  if ((await tab.count()) > 0) await druecke(page, tab);
  else {
    await druecke(page, ansichtUmschalter(page));
    const menu = page.getByRole('menu', { name: 'Ansichten', exact: true });
    await expect(menu).toBeVisible();
    // the rows are a choice of the group (menuitemradio, the shown view checked)
    await druecke(page, menu.getByRole('menuitemradio', { name, exact: true }));
  }
  await expect(page.locator(`[data-tabscene="active"][data-view="${ANSICHT_KEY[name]}"]`)).toHaveCount(1, { timeout: 15_000 });
}

/** The bar's button of the menu „Ansicht“ (`data-viewmenu`; its accessible name starts with „Ansicht“). */
export function ansichtMenueKnopf(page: Page): Locator {
  return kopfzeile(page).locator('[data-viewmenu]');
}

/**
 * Opens the page's menu „Ansicht“ (SPEZ §3) and returns it; with `zeile` it presses that row (a command closes the menu, a switch
 * and the side of the details leave it open).
 */
export async function ansichtMenue(page: Page, zeile?: string | RegExp): Promise<Locator> {
  await druecke(page, ansichtMenueKnopf(page));
  const menu = page.getByRole('menu', { name: 'Ansicht', exact: true });
  await expect(menu).toBeVisible();
  if (zeile !== undefined) await druecke(page, menu.locator('[role^="menuitem"]').filter({ hasText: zeile }).first());
  return menu;
}

/** „Fertig“ of the columns edit mode in the bar – there only while the mode runs (SPEZ §2.2, §3.3). */
export function fertigKnopf(page: Page): Locator {
  return kopfzeile(page).getByRole('button', { name: 'Fertig', exact: true });
}

/**
 * Switches the board's columns edit mode as the user does (SPEZ §3.3, R5-E3): on through the menu „Ansicht“ › „Spalten bearbeiten
 * …“, off with „Fertig“ in the bar. Before r13-gk3 one button „Bearbeiten“ ↔ „Fertig“ did both (specs: `editButton(page).click()`).
 */
export async function spaltenBearbeitenUmschalten(page: Page): Promise<void> {
  const fertig = fertigKnopf(page);
  if ((await fertig.count()) > 0 && (await fertig.isVisible())) await druecke(page, fertig);
  else await ansichtMenue(page, 'Spalten bearbeiten');
}

export type KalenderModus = 'Zeitbereiche' | 'Stunden';

/** The segment of the calendar head's mode switch (its name is „Zeitbereiche anzeigen“ / „Stunden anzeigen“, aria-pressed). */
export function kalenderModusKnopf(page: Page, modus: KalenderModus): Locator {
  return page.locator(`${SCENE} [data-calhead]`).getByRole('button', { name: `${modus} anzeigen`, exact: true });
}

/**
 * r14-ka1 (requirement 5, E14): the same switch as the first row „Raster“ of the menu „Ansicht“ – in the phone's operation always
 * (its segments are radio items with the head's names, aria-checked); the phone's head shows the pair only where it fits beside
 * Tag | 3 Tage | Woche (590 yes, 390 and 360 no), across lower than 500 px never.
 */
export function kalenderModusZeile(menu: Locator, modus: KalenderModus): Locator {
  return menu.getByRole('menuitemradio', { name: `${modus} anzeigen`, exact: true });
}

/** Does the calendar's head show the mode switch now (else it stands only in the menu „Ansicht“)? */
async function modusImKopf(page: Page): Promise<boolean> {
  return (await kalenderModusKnopf(page, 'Stunden').count()) > 0;
}

/** Which mode the calendar shows now (from the head's switch, else from the menu's row – the menu closes again). */
export async function kalenderModusJetzt(page: Page): Promise<KalenderModus> {
  if (await modusImKopf(page)) return (await kalenderModusKnopf(page, 'Stunden').getAttribute('aria-pressed')) === 'true' ? 'Stunden' : 'Zeitbereiche';
  const menu = await ansichtMenue(page);
  const hours = (await kalenderModusZeile(menu, 'Stunden').getAttribute('aria-checked')) === 'true';
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  return hours ? 'Stunden' : 'Zeitbereiche';
}

/**
 * Switches the calendar to `modus` (a press only when it shows the other one) and waits until the switch shows it – in the head,
 * or where the head has no room for it in the menu „Ansicht“ (r14-ka1), which then closes again.
 */
export async function kalenderModus(page: Page, modus: KalenderModus, opts: { timeout?: number } = {}): Promise<void> {
  // the head stands once the calendar does: the title's button, then the switch is there or not
  await expect(page.locator(SCENE).getByRole('button', { name: /^Woche oder Tag wählen: / }).first()).toBeVisible({ timeout: opts.timeout ?? 15_000 });
  if (!(await modusImKopf(page))) {
    const menu = await ansichtMenue(page);
    const row = kalenderModusZeile(menu, modus);
    if ((await row.getAttribute('aria-checked')) !== 'true') await druecke(page, row);
    await expect(row).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    return;
  }
  const button = kalenderModusKnopf(page, modus);
  await expect(button).toBeVisible({ timeout: opts.timeout ?? 15_000 });
  if ((await button.getAttribute('aria-pressed')) !== 'true') await druecke(page, button);
  await expect(button).toHaveAttribute('aria-pressed', 'true');
}

/**
 * Pages the calendar by its step (week, 3 days, day): the arrow of ‹ Aktuelle KW › where the calendar shows it (from 768 px, with
 * the tray or in the head); on the phone the head has no arrows (R5-E6) – there the keys ← and → page, the same command as the
 * arrows and the swipe (calendarCommands.ts).
 */
export async function kalenderBlaettern(page: Page, richtung: 'vor' | 'zurück'): Promise<void> {
  const arrow = page.locator(SCENE).getByRole('toolbar', { name: 'Navigation' }).getByRole('button', { name: new RegExp(` ${richtung}$`) }).filter({ visible: true });
  if ((await arrow.count()) > 0) await druecke(page, arrow.first());
  else await page.keyboard.press(richtung === 'vor' ? 'ArrowRight' : 'ArrowLeft');
}

/**
 * A control of the pinboard on its surface: a tool of the toolbar „Werkzeuge der Pinnwand“ (by its accessible name), the
 * pinboards' button (the island at the top left from 768 px; r13-gk3: on the phone none – pinnwandMenue opens „Ansicht“ there) or
 * the zoom's value and steps.
 */
export type PinnwandWerkzeug = 'Auswählen' | '+ Notiz' | '+ Dokument' | 'Bild einfügen' | 'Pfeil' | 'Pinnwände' | 'Zoom' | 'Verkleinern' | 'Vergrößern';

export function pinnwandWerkzeug(page: Page, name: PinnwandWerkzeug): Locator {
  if (name === 'Pinnwände') return page.locator(`${SCENE} [data-canvaschip]`);
  if (name === 'Zoom') return page.locator(`${SCENE} [data-canvaszoom]`);
  const island = name === 'Verkleinern' || name === 'Vergrößern' ? 'zoom' : 'tools';
  return page.locator(`${SCENE} [data-canvasisland="${island}"]`).getByRole('button', { name, exact: true });
}

/**
 * r13-gk4 (Robin N187, SPEZ §6.4): switches the pinboard's tool „Pfeil“ on or off with its button and waits for its state – only
 * in the tool do cards show their four points (the card under the mouse, at the touch the card tapped last).
 */
export async function pfeilWerkzeug(page: Page, an = true): Promise<void> {
  const knopf = pinnwandWerkzeug(page, 'Pfeil');
  if ((await knopf.getAttribute('aria-pressed')) !== String(an)) await druecke(page, knopf);
  await expect(knopf).toHaveAttribute('aria-pressed', String(an));
  // the hint stands (or is gone) and two frames passed: the cards took the tool's gestures
  await expect(page.locator(`${SCENE} [data-canvasisland="arrowhint"]`)).toHaveCount(an ? 1 : 0);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

/** The pinboard's toolbar on its surface (role toolbar „Werkzeuge der Pinnwand“). */
export function pinnwandWerkzeuge(page: Page): Locator {
  return page.locator(SCENE).getByRole('toolbar', { name: 'Werkzeuge der Pinnwand' });
}

/**
 * The pinboard's menus: the pinboards (island; r13-gk3: on the phone the first row of „Ansicht“, a submenu „Pinnwand · <Name>“),
 * the zoom (island) and „Ansicht“ (the bar's menu button in every width).
 */
export type PinnwandMenue = 'Pinnwände' | 'Zoom' | 'Ansicht';

/**
 * Opens a menu of the pinboard and returns it; with `zeile` it presses that row (a row that keeps the menu open – the side of the
 * details – leaves it open).
 */
export async function pinnwandMenue(page: Page, menue: PinnwandMenue, zeile?: string | RegExp): Promise<Locator> {
  if (menue === 'Pinnwände' && (await pinnwandWerkzeug(page, 'Pinnwände').count()) === 0) {
    // the phone (SPEZ §3.2): „Ansicht“ › „Pinnwand · <Name> ›“ – the submenu stands in the menu's place
    const view = await ansichtMenue(page);
    await druecke(page, view.getByRole('menuitem', { name: /^Pinnwand · / }));
    const sub = page.getByRole('menu', { name: /^Pinnwand · / });
    await expect(sub).toBeVisible();
    if (zeile !== undefined) await druecke(page, sub.locator('[role^="menuitem"]').filter({ hasText: zeile }).first());
    return sub;
  }
  const opener = menue === 'Ansicht' ? ansichtMenueKnopf(page) : pinnwandWerkzeug(page, menue);
  await druecke(page, opener);
  const menu = page.getByRole('menu', { name: menue, exact: true });
  await expect(menu).toBeVisible();
  // a row is a menuitem, a chosen one of a group a menuitemradio, a switch a menuitemcheckbox
  if (zeile !== undefined) await druecke(page, menu.locator('[role^="menuitem"]').filter({ hasText: zeile }).first());
  return menu;
}

/** „+ Neu ▾“ in the head of the file list. */
export function dateiNeuKnopf(page: Page): Locator {
  return page.locator(`${SCENE} [data-librarynew]`);
}

/** A new document or note through „+ Neu ▾“ (the title then takes the typing, as before from the top bar). */
export async function dateiNeu(page: Page, art: 'Dokument' | 'Notiz'): Promise<void> {
  await druecke(page, dateiNeuKnopf(page));
  await druecke(page, page.getByRole('menuitem', { name: art === 'Dokument' ? 'Neues Dokument' : 'Neue Notiz' }));
}
