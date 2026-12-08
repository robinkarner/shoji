// Kalender-Tastatur (KAL-07, Plan §3.1 Tastatur-Zeile, §6.4): ← / → blättern um die Schrittweite der Ansicht, T springt zu
// heute, 1 / 3 / 7 wählen Tag / 3 Tage / Woche (am Handy nur Tag und 3 Tage), Enter öffnet die Details des ausgewählten Blocks,
// Entf löscht ihn mit Rückgängig-Toast, Strg+Z/Y unverändert, Esc hebt die Auswahl auf bzw. bricht das Anlegen ab. Nie in
// Textfeldern, nie in Dialogen, nie auf einem per Tastatur fokussierten Steuerelement; ein nur angeklickter Knopf sperrt nicht.
// Die Reiter bleiben montiert: im Board (Kalender verborgen) lösen die Kalender-Tasten nichts aus und blättern ihn nicht.
// Nachbesserung: per Esc geschlossene Maus-Menüs sperren die Pfeile nicht, D/H/Verschieben nur auf sichtbare Blöcke,
// gehaltenes Entf/Enter wirkt einmal, gehaltene Pfeile blättern im Takt ohne verlorene Schritte.
// Belegung: src/ui/calendar/calendarCommands.ts (Vitest: tests/unit/calendarCommands.test.ts), Hörer: useKeyboardShortcuts.web.ts.

import type { Locator, Page } from '@playwright/test';

import { acceptStepKey } from '../../src/ui/calendar/calendarCommands';
import { ansicht, kalenderModus } from './ansicht';
import { boxOf, centerOf, expect, gotoReady, onScreen, type Point, test } from './fixtures';
import { anlegenAmOrt } from './kalenderFlaeche';

const SCENE = '[data-tabscene="active"]';
const CUR = `${SCENE} [data-calpage="current"]`;
const WEEK_41 = ['Mo 5', 'Di 6', 'Mi 7', 'Do 8', 'Fr 9, heute', 'Sa 10', 'So 11'];

/** Tage der sichtbaren Seite in Reihenfolge (Köpfe der Datumsleiste: „Mo 5“, „Fr 9, heute“). */
async function shownDays(page: Page): Promise<string[]> {
  return page
    .locator(CUR)
    .locator('[aria-label]')
    .evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? '').filter((l) => /^(Mo|Di|Mi|Do|Fr|Sa|So) \d+(, heute)?$/.test(l)));
}

/** KW-Titel im Kalenderkopf (der Ablage-Kopf trägt dieselbe KW – die erste genügt). */
const kw = (page: Page, n: number) => page.locator(SCENE).getByText(`KW ${n}`, { exact: true }).first();

const viewButton = (page: Page, name: 'Tag' | '3 Tage' | 'Woche') => page.locator(SCENE).getByRole('button', { name, exact: true });

/** Knopf der Leiste ‹ Aktuelle KW › (r13-kk1, vorher ‹ Heute ›; die Details tragen eigene „Woche zurück/vor“-Knöpfe, die das Element verschieben). */
const navButton = (page: Page, name: string) => page.locator(SCENE).getByRole('toolbar', { name: 'Navigation' }).getByRole('button', { name, exact: true });

/** Rückgängig in der Kopfzeile: bleibt gesperrt, solange keine Aktion geschrieben wurde. */
const undoButton = (page: Page) => page.getByRole('toolbar', { name: 'Kopfzeile' }).getByRole('button', { name: 'Rückgängig', exact: true });

/** Ein Block der sichtbaren Seite, ganz im Bild und nicht verdeckt (unterhalb von Kopfzeile, Kalenderkopf und Ablage). */
async function someBlock(page: Page): Promise<{ block: Locator; id: string }> {
  const block = await onScreen(page.locator(CUR).locator('[data-itemid]'), { inset: { top: 200, bottom: 20, right: 380 } });
  const id = (await block.getAttribute('data-itemid'))!;
  return { block: page.locator(CUR).locator(`[data-itemid="${id}"]`), id };
}

/** Wie oft das Element in der sichtbaren Ansicht montiert ist (Seite, Nachbarseiten, Ablage). */
const mounted = (page: Page, id: string) => page.locator(`${SCENE} [data-itemid="${id}"]`);

/** Touch-Druck per CDP: drücken, kurz halten, loslassen (ohne Bewegung). */
async function touchPress(page: Page, at: Point, holdMs = 60): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y, id: 1 }] });
    await page.waitForTimeout(holdMs);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach();
  }
}

// ---------------------------------------------------------------------------------------------------------------------------
// Desktop (1440 × 900, Maus, Details in-flow)
// ---------------------------------------------------------------------------------------------------------------------------

test.describe('Kalender-Tastatur: blättern, heute, Ansicht (KAL-07)', { tag: ['@desktop', '@kalender'] }, () => {
  test('→ blättert eine Woche vor, ← zurück, T springt zu heute', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await expect.poll(() => shownDays(page)).toEqual(WEEK_41);
    await page.keyboard.press('ArrowRight');
    await expect(kw(page, 42)).toBeVisible();
    await expect(page.locator(CUR).locator('[aria-label="Mo 12"]')).toBeVisible();
    await page.keyboard.press('ArrowLeft');
    await expect(kw(page, 41)).toBeVisible();
    await expect.poll(() => shownDays(page)).toEqual(WEEK_41);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(kw(page, 43)).toBeVisible();
    await expect(page.locator(CUR).locator('[aria-label="Mo 19"]')).toBeVisible();
    await page.keyboard.press('t');
    await expect(kw(page, 41)).toBeVisible();
    await expect.poll(() => shownDays(page)).toEqual(WEEK_41);
  });

  test('‹ Aktuelle KW › nennt seine Tasten; nach einem Mausklick darauf blättern die Pfeile weiter, mit Fokusring nicht', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const prev = navButton(page, 'Woche zurück');
    const today = navButton(page, 'Zur aktuellen KW');
    const next = navButton(page, 'Woche vor');
    await expect(prev).toHaveAttribute('aria-keyshortcuts', 'ArrowLeft');
    await expect(today).toHaveAttribute('aria-keyshortcuts', 'T');
    await expect(next).toHaveAttribute('aria-keyshortcuts', 'ArrowRight');
    await expect(next).toHaveAttribute('title', 'Woche vor (→)');
    // der Klick lässt den Fokus (ohne Ring) auf dem Knopf: die Pfeile gelten trotzdem
    await next.click();
    await expect(next).toBeFocused();
    await expect(kw(page, 42)).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await expect(kw(page, 43)).toBeVisible();
    await page.keyboard.press('ArrowLeft');
    await expect(kw(page, 42)).toBeVisible();
    // per Tastatur (Tab) auf „Zur aktuellen KW“: Pfeile und Ziffern gehören dem Steuerelement, nicht dem Kalender
    await page.keyboard.press('Shift+Tab');
    await expect(today).toBeFocused();
    expect(await today.evaluate((el) => el.matches(':focus-visible'))).toBe(true);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('1');
    await page.waitForTimeout(400);
    await expect(kw(page, 42)).toBeVisible();
    await expect(viewButton(page, 'Woche')).toHaveAttribute('aria-pressed', 'true');
    // Enter löst den fokussierten Knopf selbst aus
    await page.keyboard.press('Enter');
    await expect(kw(page, 41)).toBeVisible();
  });

  test('1 / 3 / 7 wechseln Tag, 3 Tage und Woche; → blättert um die Schrittweite der Ansicht', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await page.keyboard.press('1');
    await expect(viewButton(page, 'Tag')).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => shownDays(page)).toEqual(['Fr 9, heute']);
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => shownDays(page)).toEqual(['Sa 10']);
    await page.keyboard.press('3');
    await expect(viewButton(page, '3 Tage')).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => (await shownDays(page)).length).toBe(3);
    expect(await shownDays(page)).toContain('Sa 10');
    await page.keyboard.press('7');
    await expect(viewButton(page, 'Woche')).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => shownDays(page)).toEqual(WEEK_41);
  });

  test('offener Dialog: Pfeile und T wirken nicht; die Tastenkürzel nennen die Kalender-Gruppe', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await page.getByRole('button', { name: /^Konto und Einstellungen/ }).click();
    await page.getByRole('menuitem', { name: 'Tastenkürzel' }).click();
    const dialog = page.getByRole('dialog', { name: 'Tastenkürzel' });
    await expect(dialog).toBeVisible();
    // Gruppentitel als Eyebrow (versal gesetzt)
    await expect(dialog.getByText(/^Kalender$/i)).toBeVisible();
    await expect(dialog.getByText('Tag, 3 Tage oder Woche', { exact: true })).toBeVisible();
    // r14-bg (E31, N237; L-78: before „Karte des Blocks“, „Details des Blocks“)
    await expect(dialog.getByText('Detailkarte des Elements öffnen (ganzer Titel, Zeit, Notiz)', { exact: true })).toBeVisible();
    await expect(dialog.getByText('Details des Elements in der Seitenleiste öffnen', { exact: true })).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('7');
    await page.keyboard.press('1');
    await page.waitForTimeout(400);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(kw(page, 41)).toBeVisible();
    await expect(viewButton(page, 'Woche')).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => shownDays(page)).toEqual(WEEK_41);
    // per Maus geöffnet, per Esc geschlossen: die Pfeile blättern wieder – ob der Fokus danach am Avatar („angeklickt“) oder auf
    // body liegt (das Modal hält ihn während der Ausblende fest), Esc zählt nicht als Tastatur-Fokus
    await page.waitForTimeout(400);
    await page.keyboard.press('ArrowRight');
    await expect(kw(page, 42)).toBeVisible();
  });

  test('Konto-Menü per Maus geöffnet und per Esc geschlossen: → blättert; per Tastatur geöffnet gehören die Pfeile dem Avatar', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const avatar = page.getByRole('button', { name: /^Konto und Einstellungen/ });
    const entry = page.getByRole('menuitem', { name: 'Tastenkürzel' });
    await avatar.click();
    await expect(entry).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(entry).toHaveCount(0);
    await expect(avatar).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(kw(page, 42)).toBeVisible();
    // Enter auf dem Avatar öffnet das Menü per Tastatur; nach Esc ist der Avatar per Tastatur fokussiert
    await page.keyboard.press('Enter');
    await expect(entry).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(entry).toHaveCount(0);
    await expect(avatar).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(400);
    await expect(kw(page, 42)).toBeVisible();
  });

  test('gehaltener Pfeil blättert im Takt (acceptStepKey) und verliert keinen Schritt', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await expect(kw(page, 41)).toBeVisible();
    // jede ArrowRight-Taste mit Zeitstempel, vor dem Kalender-Hörer (window, Capture)
    await page.evaluate(() => {
      const w = window as unknown as { __arrowKeys: { t: number; repeat: boolean }[] };
      w.__arrowKeys = [];
      window.addEventListener('keydown', (e) => e.key === 'ArrowRight' && w.__arrowKeys.push({ t: e.timeStamp, repeat: e.repeat }), true);
    });
    // gehalten wie am System: erster Druck, 500 ms Pause, dann Wiederholungen alle 33 ms (keyboard.down auf gedrückter Taste)
    // 10 Wiederholungen: auch wenn unter Last jede durchkommt, bleibt es mit höchstens 11 Schritten im Jahr (KW 52)
    await page.keyboard.down('ArrowRight');
    await page.waitForTimeout(500);
    for (let i = 0; i < 10; i++) {
      await page.keyboard.down('ArrowRight');
      await page.waitForTimeout(33);
    }
    await page.keyboard.up('ArrowRight');
    const keys = await page.evaluate(() => (window as unknown as { __arrowKeys: { t: number; repeat: boolean }[] }).__arrowKeys);
    let last: number | undefined;
    let steps = 0;
    for (const k of keys) {
      if (!acceptStepKey(k.repeat, last, k.t)) continue;
      steps += 1;
      last = k.t;
    }
    expect(keys.filter((k) => k.repeat).length).toBe(10);
    // wie viele Wiederholungen der Takt durchlässt, hängt an der Last des Rechners (unbelastet 3 von 10, Vitest prüft die Regel)
    expect(steps).toBeGreaterThanOrEqual(3);
    console.log(JSON.stringify({ keys: keys.length, steps, gaps: keys.slice(1).map((k, i) => Math.round(k.t - keys[i].t)) }));
    // jeder gezählte Schritt kommt an: die Seite steht danach genau so viele Wochen weiter
    await expect(kw(page, 41 + steps)).toBeVisible();
    await page.waitForTimeout(500);
    await expect(kw(page, 41 + steps)).toBeVisible();
  });

  test('im Textfeld tippt „t“ Text statt zu springen; Pfeile und Ziffern bleiben im Feld', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const { block } = await someBlock(page);
    const label = (await block.getAttribute('aria-label'))!;
    await block.click();
    // r13-kd3 (V429, KD3-E3): the click opens the title in the block, as on the board (before r13-kd3 a double click wrote it in
    // the card, before r13-u2 in the block)
    const card = page.locator('[data-tabscene="active"] [data-detailcard]');
    const input = page.locator(CUR).locator('[data-itemid] textarea');
    await expect(input).toBeFocused();
    await page.keyboard.press('End');
    await page.keyboard.type('t1');
    await expect(input).toHaveValue(/t1$/);
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('T');
    await expect(input).toHaveValue(/t1T$/);
    await page.waitForTimeout(300);
    await expect(kw(page, 41)).toBeVisible();
    await expect(viewButton(page, 'Woche')).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => shownDays(page)).toEqual(WEEK_41);
    // r13-kd3: Enter saves (Esc in the block's title discards, as on the board), the card stays; Strg+Z takes the title back
    await page.keyboard.press('Enter');
    await expect(input).toHaveCount(0);
    await expect(card.locator('[data-cardtitle]')).toHaveText(/t1T$/);
    await page.keyboard.press('Control+z');
    await expect(page.locator(CUR).locator(`[aria-label="${label}"]`)).toHaveCount(1);
  });

  test('Zeitbereich-Fenster offen: Pfeile und Ziffern blättern nicht; Esc schließt nur das Fenster', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await page.locator(`${SCENE} [aria-label^="Vormittag, "][aria-label$=" – bearbeiten"]`).click();
    const dialog = page.getByRole('dialog', { name: /Zeitbereich Vormittag/ });
    await expect(dialog).toBeVisible();
    for (const k of ['ArrowRight', '1', 't', 'ArrowLeft']) await page.keyboard.press(k);
    await page.waitForTimeout(400);
    await expect(dialog).toBeVisible();
    await expect(kw(page, 41)).toBeVisible();
    await expect(viewButton(page, 'Woche')).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => shownDays(page)).toEqual(WEEK_41);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(kw(page, 41)).toBeVisible();
  });

  test('im Board lösen ← / → / T / 1 / 3 / 7 nichts aus, und der verborgene Kalender blättert nicht mit', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await expect.poll(() => shownDays(page)).toEqual(WEEK_41);
    await ansicht(page, 'Wochenboard');
    await expect.poll(() => new URL(page.url()).pathname).toBe('/');
    // ein ausgewähltes, fokussiertes Kasterl: die Tasten dürfen es weder verschieben noch sonst etwas schreiben
    const card = await onScreen(page.locator(`${SCENE} [data-itemid]`), { inset: { top: 230, bottom: 160 } });
    await card.click();
    await expect(page.getByRole('button', { name: 'Schließen', exact: true })).toBeVisible();
    // r12s/p10 (Robin N024): the click opened the title in the card – Esc ends that edit and gives the focus to the card
    await page.keyboard.press('Escape');
    await expect(card).toBeFocused();
    const url = page.url();
    // verschluckte der Kalender-Hörer (document, Capture) eine Taste, käme sie nie bis zum window (Bubble)
    await page.evaluate(() => {
      const w = window as unknown as { __keysSeen: string[] };
      w.__keysSeen = [];
      window.addEventListener('keydown', (e) => w.__keysSeen.push(`${e.key}${e.defaultPrevented ? ' (verhindert)' : ''}`));
    });
    const keys = ['ArrowRight', 'ArrowLeft', 't', 'T', '1', '3', '7', 'ArrowRight'];
    for (const k of keys) await page.keyboard.press(k);
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => (window as unknown as { __keysSeen: string[] }).__keysSeen)).toEqual(keys);
    await expect(undoButton(page)).toBeDisabled();
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect(page.url()).toBe(url);
    // zurück im Kalender: dieselbe Woche in derselben Ansicht
    await ansicht(page, 'Kalender');
    await expect.poll(() => new URL(page.url()).pathname).toBe('/calendar');
    await expect(kw(page, 41)).toBeVisible();
    await expect(viewButton(page, 'Woche')).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => shownDays(page)).toEqual(WEEK_41);
  });
});

test.describe('Kalender-Tastatur: Enter, Entf, Esc, Rückgängig (KAL-07)', { tag: ['@desktop', '@kalender'] }, () => {
  // r12s/p08 (Robin N038 Punkt 8): no collapsed strip any more – „Schließen“ (X) clears the selection; Enter on the focused
  // block opens the details again (before: X collapsed the details to a strip and Enter expanded them)
  // r13-u2 (U-E7): the click and Enter open the block's detail card; its X („Karte schließen“) clears the selection
  test('Schließen (X) hebt die Auswahl auf; Enter auf dem fokussierten Block öffnet die Details wieder', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const { block } = await someBlock(page);
    await block.click();
    await expect(block).toHaveAttribute('data-selected', 'true');
    // r14-bg (E31, N237; L-78: the X's name before „Karte schließen“)
    const close = page.getByRole('button', { name: 'Detailkarte schließen', exact: true });
    await expect(close).toBeVisible();
    await expect(page.getByRole('button', { name: 'Aufklappen', exact: true })).toHaveCount(0);
    await close.click();
    await expect(close).toHaveCount(0);
    await expect(block).toHaveAttribute('data-selected', 'false');
    await block.focus();
    await page.keyboard.press('Enter');
    await expect(close).toBeVisible();
    await expect(block).toHaveAttribute('data-selected', 'true');
  });

  test('Tab-Fokus auf einen Block, Enter: ausgewählt, Details offen; Esc hebt die Auswahl auf', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const { block } = await someBlock(page);
    await block.focus();
    await expect(block).toHaveAttribute('data-selected', 'false');
    await page.keyboard.press('Enter');
    await expect(block).toHaveAttribute('data-selected', 'true');
    // r13-u2 (U-E7): Enter opens the block's detail card (before: the panel)
    await expect(page.getByRole('button', { name: 'Detailkarte schließen', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(block).toHaveAttribute('data-selected', 'false');
    await expect(page.getByRole('button', { name: 'Detailkarte schließen', exact: true })).toHaveCount(0);
  });

  test('Entf löscht den ausgewählten Block mit Toast, Strg+Z stellt ihn her, Strg+Y wiederholt', { tag: '@smoke' }, async ({ page }) => {
    await gotoReady(page, '/calendar');
    const { block, id } = await someBlock(page);
    await block.click();
    await expect(block).toHaveAttribute('data-selected', 'true');
    await page.keyboard.press('Delete');
    // r13-u4 (U-E9): Entf asks at the card or block, the second Entf confirms
    await expect(page.locator('[data-confirm="item"]')).toBeVisible();
    await page.keyboard.press('Delete');
    await expect(page.getByRole('alert')).toContainText('Element gelöscht');
    await expect(mounted(page, id)).toHaveCount(0);
    await page.keyboard.press('Control+z');
    await expect(block).toBeVisible();
    await page.keyboard.press('Control+y');
    await expect(mounted(page, id)).toHaveCount(0);
    await page.keyboard.press('Control+z');
    await expect(block).toBeVisible();
  });

  test('Entf trifft nur einen sichtbaren Block: nach → nichts; zurückgeblättert löscht Entf ihn auch mit Fokus auf dem Knopf, die Rücktaste nicht', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const { block, id } = await someBlock(page);
    await block.click();
    // r13-kd3 (V429): the click opened the title in the block, as on the board – Esc ends it, then the key acts on the item
    await page.keyboard.press('Escape');
    await page.keyboard.press('i');
    await expect(page.locator('[data-tabscene="active"] [data-side="details"]')).toHaveAttribute('data-sidestate', 'open');
    await block.focus();
    await expect(block).toHaveAttribute('data-selected', 'true');
    await expect(block).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(kw(page, 42)).toBeVisible();
    // fokussiert und ausgewählt, aber auf der Nachbarseite: nicht zu sehen, also weder löschen noch erledigen, die Spalte
    // ausblenden oder in eine andere Woche schieben
    for (const k of ['Delete', 'd', 'h', 'Control+Shift+ArrowDown']) await page.keyboard.press(k);
    await page.waitForTimeout(400);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(undoButton(page)).toBeDisabled();
    await expect(mounted(page, id)).toHaveCount(1);
    await expect(kw(page, 42)).toBeVisible();
    await navButton(page, 'Woche zurück').click();
    await expect(kw(page, 41)).toBeVisible();
    await expect(block).toBeVisible();
    await expect(block).toHaveAttribute('data-selected', 'true');
    // die Rücktaste trifft nur einen fokussierten Block, nie die bloße Auswahl (Review Runde 7)
    await page.keyboard.press('Backspace');
    await page.waitForTimeout(400);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(mounted(page, id)).toHaveCount(1);
    await page.keyboard.press('Delete');
    // r13-u4 (U-E9): Entf asks at the card or block, the second Entf confirms
    await expect(page.locator('[data-confirm="item"]')).toBeVisible();
    await page.keyboard.press('Delete');
    await expect(page.getByRole('alert')).toContainText('Element gelöscht');
    await expect(mounted(page, id)).toHaveCount(0);
  });

  test('gehaltenes Entf löscht nur den einen Block (ein Undo-Eintrag), nicht auch die Nachbarn, auf die der Fokus geht', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const { block, id } = await someBlock(page);
    const all = page.locator(CUR).locator('[data-itemid]');
    const before = await all.count();
    expect(before).toBeGreaterThan(2);
    await block.click();
    // r13-u2: the click opens the block's card; the keys act on the card's block. r13-kd3 (V429): the click opened the title in the
    // block too – Esc ends it, the card takes the focus
    await page.keyboard.press('Escape');
    await page.locator('[data-tabscene="active"] [data-detailcard]').focus();
    await expect(page.locator('[data-tabscene="active"] [data-detailcard]')).toBeFocused();
    // keyboard.down auf gedrückter Taste schickt Wiederholungen (repeat: true), wie das System alle ≈ 33 ms
    await page.keyboard.down('Delete');
    for (let i = 0; i < 6; i++) {
      await page.waitForTimeout(35);
      await page.keyboard.down('Delete');
    }
    await page.keyboard.up('Delete');
    // r13-u4 (U-E9): Entf asks at the card or block, the second Entf confirms
    await expect(page.locator('[data-confirm="item"]')).toBeVisible();
    await page.keyboard.press('Delete');
    await expect(page.getByRole('alert')).toContainText('Element gelöscht');
    await expect(mounted(page, id)).toHaveCount(0);
    await page.waitForTimeout(400);
    expect(await all.count()).toBe(before - 1);
    await page.keyboard.press('Control+z');
    await expect(block).toBeVisible();
    await expect(undoButton(page)).toBeDisabled();
  });

  test('Esc nach dem Anlegen beendet nur die Bearbeitung: das neue Element bleibt (r12s/p10, Robin N044; vorher verschwand es)', async ({ page }) => {
    await gotoReady(page, '/calendar');
    // r13-kd4 (KD4-E1, KD-E5 A): a click into a time range creates a task, „Neue Aufgabe“ (before „Neues Element“)
    const fresh = page.locator(`${SCENE} [aria-label^="Neue Aufgabe"]`);
    const before = await fresh.count();
    // freie Fläche im ersten Zeitband des Donnerstags (kein Block, kein Griff)
    const head = await boxOf(page.locator(CUR).locator('[aria-label="Do 8"]'));
    const x = head.x + head.width / 2;
    const spot = await page.evaluate(
      ({ px, top }) => {
        for (let y = top + 60; y < window.innerHeight - 20; y += 12) {
          const el = document.elementFromPoint(px, y);
          if (el && el.closest('[data-calpage="current"]') && !el.closest('[data-itemid]') && !el.closest('[role="button"]')) return y;
        }
        return -1;
      },
      { px: x, top: head.y + head.height },
    );
    expect(spot, 'freie Stelle im Donnerstag').toBeGreaterThan(0);
    // r14-al2 (E51; L-78 with N283): the click chooses the place, „Aufgabe“ creates
    await anlegenAmOrt(page, { x, y: spot });
    const input = page.getByRole('textbox', { name: 'Titel bearbeiten' });
    await expect(input).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(input).toHaveCount(0);
    await expect.poll(() => fresh.count()).toBe(before + 1);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// Handy (390 × 844, Touch, Details als Route): Tag | 3 Tage | Woche wählbar, Start mit 3 Tagen (r14-ka1, E14)
// ---------------------------------------------------------------------------------------------------------------------------

test.describe('Kalender-Tastatur am Handy (KAL-07)', { tag: ['@mobile', '@kalender', '@handy'] }, () => {
  // r14-ka1 (E14, Robin N235 Frage 1 „Woche“; L-78): the phone starts with three days and offers the week – until then it started
  // with the day and 7 did nothing
  test('1 / 3 / 7 wechseln (die Woche auch am Handy, Start mit 3 Tagen); → blättert einen Tag, T zurück zu heute', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await expect(viewButton(page, '3 Tage')).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => (await shownDays(page)).length).toBe(3);
    await page.keyboard.press('7');
    await expect(viewButton(page, 'Woche')).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => (await shownDays(page)).length).toBe(7);
    await page.keyboard.press('3');
    await expect(viewButton(page, '3 Tage')).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => (await shownDays(page)).length).toBe(3);
    await page.keyboard.press('1');
    await expect(viewButton(page, 'Tag')).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => shownDays(page)).toEqual(['Fr 9, heute']);
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => shownDays(page)).toEqual(['Sa 10']);
    await page.keyboard.press('t');
    await expect.poll(() => shownDays(page)).toEqual(['Fr 9, heute']);
  });

  test('erster Tipp auf einen Zeit-Block zeigt nur die Griffe; Enter öffnet dann seine Details', async ({ page }) => {
    await gotoReady(page, '/calendar');
    // r14-ka1 (requirement 5; L-78): the phone's head has no room for the pair – the menu „Ansicht“
    await kalenderModus(page, 'Stunden');
    await expect(page.getByText('10:00', { exact: true }).first()).toBeVisible();
    await page.waitForTimeout(500);
    const block = page.locator(CUR).locator('[data-itemid][aria-label*="–"]').first();
    await block.scrollIntoViewIfNeeded();
    const id = (await block.getAttribute('data-itemid'))!;
    await touchPress(page, await centerOf(block));
    await expect(block).toHaveAttribute('data-selected', 'true');
    await page.waitForTimeout(400);
    expect(new URL(page.url()).pathname, 'nur die Griffe, noch keine Details').toBe('/calendar');
    // gehalten: Wiederholungen öffnen nichts nach (sonst lägen mehrere gleiche Details-Routen im Verlauf)
    await page.keyboard.down('Enter');
    for (let i = 0; i < 4; i++) {
      await page.waitForTimeout(35);
      await page.keyboard.down('Enter');
    }
    await page.keyboard.up('Enter');
    await expect.poll(() => new URL(page.url()).pathname).toBe(`/item/${id}`);
    await page.waitForTimeout(400);
    // Esc schließt die Route (zurück): ein Schritt genügt bis in den Kalender
    await page.keyboard.press('Escape');
    await expect.poll(() => new URL(page.url()).pathname).toBe('/calendar');
  });
});
