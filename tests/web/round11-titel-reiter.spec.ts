// Runde 11 (Blocker Datenverlust): Titel bei montierten Reitern. Wochenboard und Kalender bleiben montiert (D2) und zeigen
// dasselbe Element, useTitleEdit gilt app-weit. Vorher montierte das verborgene Board für das im Kalender angelegte Element ein
// zweites Titelfeld, dessen Abbau „Neues Element“ über den getippten Titel schrieb (zweiter Undo-Eintrag „Titel geändert“).
// Jetzt: ein Titelfeld je Bearbeitung, nur in der Szene, deren Feld sie zuerst zeigte (useTitleEdit.scene, claimScene im
// Titelfeld; Card.tsx und InlineTitle.tsx prüfen sie), und ein Abbau speichert, was in DIESEM Feld getippt wurde, auch wenn ein
// anderes Feld die Bearbeitung übernommen hat (InlineTitle.tsx).
// Zwei Wege, auf denen die Bearbeitung beim Reiterwechsel endet: per Blur (Mausklick auf den Reiter nimmt dem Feld den Fokus)
// und OHNE Blur (Tipp in iOS-Safari, nativ, Browser-Zurück): dann endet sie nur über den Abbau des Felds. Der zweite Weg wird
// hier nachgestellt, indem ein Druck auf einen Knopf dem Feld den Fokus nicht nimmt (mousedown ohne Standardverhalten), und
// zwar auch beim ersten Besuch der Zielansicht (Reiter sind lazy: sie montiert erst mitten in der Bearbeitung).
// Geprüft: Board montiert → im Kalender angelegt, Kalender montiert → im Board angelegt, Handy 390, iPad quer 1180 (Touch);
// Titel tippen, Reiter wechseln, neu laden; Undo/Redo. Die Datenbank (IndexedDB „boardy“) wird direkt gelesen: Titel und
// Undo-Einträge. Uhr fest auf Fr 9.10.2026 10:00 (KW 41, fixtures.ts).

import type { Page } from '@playwright/test';

import { boxOf, expect, gotoReady, onScreen, type Point, test, waitReady } from './fixtures';
import { boardPanelRight } from './leisteSeite';
import { ansicht, kalenderModus } from './ansicht';
import { anlegenAmOrt } from './kalenderFlaeche';

const SCENE = '[data-tabscene="active"]';
const CUR = '[data-calpage="current"]';
/** r13-kd4 (KD4-E1, KD-E5 A): a click into the calendar's hour grid creates „Neuer Termin“ (before „Neues Element“). */
const FRESH = 'Neuer Termin';
/** r13-g11 (G11-E5): the board's „+ Aufgabe“ creates „Neue Aufgabe“. */
const FRESH_TASK = 'Neue Aufgabe';
const inlineInput = (page: Page) => page.getByRole('textbox', { name: 'Titel bearbeiten' });
/** Alle Titelfelder im Dokument, auch in verborgenen Reitern. */
const titleFields = (page: Page) => page.locator('textarea[aria-label="Titel bearbeiten"]');
// r13-gk3 (SPEZ N187 §2.7): a view is a tab of the bar
const tabButton = (page: Page, name: 'Wochenboard' | 'Kalender') => page.locator(SCENE).getByRole('tab', { name, exact: true }).first();
/** Element im sichtbaren Reiter (Board-Kasterl bzw. Kalender-Block tragen data-itemid). */
const inScene = (page: Page, id: string) => page.locator(`${SCENE} [data-itemid="${id}"]`).first();
const WEEK = ['Di 6', 'Mi 7', 'Do 8', 'Mo 5', 'Sa 10', 'So 11', 'Fr 9, heute'];

// ── Helfer ──

/** Gespeicherter Titel eines Elements in der Web-Datenbank (undefined: gibt es nicht). */
async function dbTitle(page: Page, id: string): Promise<string | undefined> {
  return page.evaluate(
    (itemId) =>
      new Promise<string | undefined>((resolve, reject) => {
        const open = indexedDB.open('boardy');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const req = db.transaction('items', 'readonly').objectStore('items').get(itemId);
          req.onsuccess = () => {
            db.close();
            resolve((req.result as { title?: string } | undefined)?.title);
          };
          req.onerror = () => {
            db.close();
            reject(req.error);
          };
        };
      }),
    id,
  );
}

/**
 * Undo-Einträge für dieses Element (undo_log; Rückgängig nimmt den obersten heraus). r14-gl9 (GL9 Anf. 2, GPV10): der erste Titel
 * eines eben angelegten Elements geht in den Eintrag des Anlegens ein – gezählt wird darum jeder Eintrag, der das Element berührt
 * (vorher nur „Titel geändert“): ein frisches Element hat genau einen („… angelegt“ samt Titel), ein vorhandenes umbenanntes einen
 * („Titel geändert“); ein Zurückschreiben aus dem verborgenen Reiter gäbe einen zweiten.
 */
async function titleUndoEntries(page: Page, id: string): Promise<number> {
  return page.evaluate(
    (itemId) =>
      new Promise<number>((resolve, reject) => {
        const open = indexedDB.open('boardy');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const req = db.transaction('undo_log', 'readonly').objectStore('undo_log').getAll();
          req.onsuccess = () => {
            db.close();
            const rows = req.result as { label: string; patches: string }[];
            resolve(rows.filter((r) => r.patches.includes(itemId)).length);
          };
          req.onerror = () => {
            db.close();
            reject(req.error);
          };
        };
      }),
    id,
  );
}

/**
 * Id des Elements, dessen Titelfeld gerade offen ist. R14-GF6-G1 (N214-5): where the day is too narrow at the touch (the
 * iPad's week, 1180 across) the title is written in the card's head – its item is the card's.
 */
async function editedId(page: Page): Promise<string> {
  const id = await inlineInput(page).evaluate(
    (el) => el.closest('[data-itemid]')?.getAttribute('data-itemid') ?? el.closest('[data-cardtitle="field"]')?.closest('[data-detailcard]')?.getAttribute('data-detailcard') ?? '',
  );
  expect(id, 'Titelfeld liegt in einem Element mit data-itemid').toMatch(/\S/);
  return id;
}

async function showHours(page: Page, _touch = false): Promise<void> {
  // r14-ka1 (requirement 5; L-78): in the head where it has room, on the phone in the menu „Ansicht“
  await kalenderModus(page, 'Stunden');
  // the hour axis of the visible scene: since r14-gf9 a card of the hidden board carries its start „10:00“ as a text of its own
  await expect(page.locator(SCENE).getByText('10:00', { exact: true }).first()).toBeVisible();
  await page.waitForTimeout(500);
}

/** Höhe der Stundenlinie `hour` („10:00“) im Fenster (das Achs-Label sitzt mittig auf der Linie). */
async function hourY(page: Page, hour: string): Promise<number> {
  const b = await boxOf(page.locator(SCENE).getByText(hour, { exact: true }).first());
  return b.y + b.height / 2;
}

/** Liegt an (x, y) freie Fläche der Tagesspalte (kein Block, kein Griff, kein Knopf)? */
async function isFree(page: Page, x: number, y: number): Promise<boolean> {
  return page.evaluate(
    ({ px, py }) => {
      const el = document.elementFromPoint(px, py);
      return !!el && !el.closest('[data-itemid]') && !el.closest('[role="button"]') && !el.closest('[aria-label="Ende ändern"], [aria-label="Beginn ändern"]');
    },
    { px: x, py: y },
  );
}

/** Freier Punkt knapp unter einer der Stundenlinien in einer der Tagesspalten (mit `room` px Platz darunter). */
async function freeSpot(page: Page, labels: string[], hours: string[], room: number): Promise<Point & { hour: string }> {
  const vh = page.viewportSize()!.height;
  for (const hour of hours) {
    const y = (await hourY(page, hour)) + 6;
    if (y < 200 || y + room > vh - 60) continue;
    for (const label of labels) {
      const head = page.locator(SCENE).locator(CUR).locator(`[aria-label="${label}"]`);
      if ((await head.count()) === 0) continue;
      const b = await boxOf(head);
      const x = b.x + b.width / 2;
      let free = true;
      for (let yy = y - 4; yy <= y + room && free; yy += 8) free = await isFree(page, x, yy);
      if (free) return { x, y, hour };
    }
  }
  throw new Error('keine freie Stelle im Kalender');
}

/**
 * Im Kalender per Klick (Maus) bzw. Tipp (Touch) anlegen; das Titelfeld ist danach offen, FRESH markiert. r13-kd4 (KD-E7 A): am
 * Touch zeigt der erste Tipp die Vorschau, ein Tipp darauf legt an; am Handy öffnet das Anlegen die Details-Seite mit markiertem
 * Titel (wie im Board) – dann steht der Titel dort, nicht im Kasterl.
 */
async function createInCalendar(page: Page, touch: boolean): Promise<{ id: string; hour: string }> {
  await expect(page.locator(SCENE).locator(CUR).first()).toBeVisible();
  await showHours(page, touch);
  const spot = await freeSpot(page, touch ? ['Fr 9, heute'] : WEEK, ['11:00', '13:00', '14:00', '15:00', '16:00', '10:00'], 90);
  // r14-al2 (E51; L-78 with N283): mouse and touch alike – the first press chooses the place, the second on „Termin“ (the hour grid's
  // kind) creates (before: the mouse's click created, the touch tapped the preview)
  await anlegenAmOrt(page, spot, { touch });
  if (page.viewportSize()!.width < 768) {
    const title = page.getByRole('textbox', { name: 'Titel', exact: true });
    await expect(title).toBeFocused();
    await expect(title).toHaveValue(FRESH);
    await expect(page).toHaveURL(/\/item\//);
    return { id: decodeURIComponent(/\/item\/([^/?#]+)/.exec(page.url())![1]), hour: spot.hour };
  }
  await expect(inlineInput(page)).toBeFocused();
  await expect(inlineInput(page)).toHaveValue(FRESH);
  return { id: await editedId(page), hour: spot.hour };
}

/** Neu laden und warten, bis die App steht. */
async function reload(page: Page): Promise<void> {
  await page.reload();
  await waitReady(page);
}

/**
 * Reiterwechsel ohne Fokuswechsel (wie ein Tipp in iOS-Safari): ein Druck auf einen Knopf nimmt dem Titelfeld den Fokus nicht
 * (mousedown ohne Standardverhalten, der Klick selbst kommt an). Vor dem ersten Seitenaufruf rufen.
 */
async function keepFocusOnButtons(page: Page): Promise<void> {
  await page.addInitScript(() => {
    document.addEventListener(
      'mousedown',
      (e) => {
        const t = e.target as Element | null;
        // r13-gk3: the views are tabs of the bar (role tab) – pressed like buttons
        if (t?.closest?.('[role="button"], [role="tab"]') && !t.closest('textarea')) e.preventDefault();
      },
      true,
    );
  });
}

/**
 * Zählt echte Fokusverluste des offenen Titelfelds. Chrome meldet auch beim Entfernen des fokussierten Felds ein blur – mitten im
 * React-Commit, wo React keine Ereignisse weitergibt (die App sieht es nicht). Das zählt nicht: danach hängt das Feld nicht mehr
 * im Dokument (geprüft im Microtask nach dem Ereignis, vor jedem Render, den ein echter Blur auslöst).
 */
async function watchBlur(page: Page): Promise<void> {
  await inlineInput(page).evaluate((el) => {
    const w = window as unknown as { __titleBlurs: number };
    w.__titleBlurs = 0;
    el.addEventListener('blur', () => {
      queueMicrotask(() => {
        if (el.isConnected) w.__titleBlurs += 1;
      });
    });
  });
}

async function blurCount(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as { __titleBlurs?: number }).__titleBlurs ?? -1);
}

/** Szenen im Dokument (montierte Reiter). */
async function sceneCount(page: Page): Promise<number> {
  return page.locator('[data-tabscene]').count();
}

// ── Board montiert, im Kalender angelegt ──

test.describe('Board montiert, im Kalender angelegt (1440 × 900)', { tag: ['@desktop', '@details', '@navigation'] }, () => {
  test('Titel tippen, Reiter wechseln (ohne Enter), neu laden: der getippte Titel bleibt – ein Feld, ein Undo-Eintrag', async ({ page }) => {
    await gotoReady(page, '/');
    await tabButton(page, 'Kalender').click();
    const { id, hour } = await createInCalendar(page, false);
    // genau ein Titelfeld im Dokument: das verborgene Board montiert keines
    await expect(titleFields(page)).toHaveCount(1);
    await page.keyboard.type('Zahnarzt');
    // Reiterwechsel beendet die Bearbeitung (Blur speichert)
    await tabButton(page, 'Wochenboard').click();
    await expect(inScene(page, id)).toHaveAttribute('aria-label', /^Zahnarzt, /);
    await page.waitForTimeout(800);
    await expect(titleFields(page)).toHaveCount(0);
    await expect(inScene(page, id)).toHaveAttribute('aria-label', /^Zahnarzt, /);
    expect(await dbTitle(page, id)).toBe('Zahnarzt');
    expect(await titleUndoEntries(page, id), 'genau eine Titeländerung (kein Zurückschreiben aus dem verborgenen Board)').toBe(1);
    await tabButton(page, 'Kalender').click();
    // r13-kd4 (KD-E5 A): created in the hour grid it is an appointment – „<title>, Termin, <time>“
    await expect(inScene(page, id)).toHaveAttribute('aria-label', new RegExp(`^Zahnarzt, Termin, ${hour}–`));

    await reload(page);
    await expect(inScene(page, id)).toHaveAttribute('aria-label', /^Zahnarzt, /);
    await tabButton(page, 'Wochenboard').click();
    await expect(inScene(page, id)).toHaveAttribute('aria-label', /^Zahnarzt, /);
    expect(await dbTitle(page, id)).toBe('Zahnarzt');
  });

  // r14-gl9 (GL9 Anf. 2, GPV10): Anlegen samt erstem Titel ist ein Schritt – vorher stellte das erste Strg+Z „Neuer Termin“ her
  // und erst das zweite nahm das Anlegen zurück
  test('mit Enter benannt: Strg+Z nimmt das Anlegen samt Titel in einem Schritt zurück; Strg+Y bringt es benannt wieder', async ({ page }) => {
    await gotoReady(page, '/');
    await tabButton(page, 'Kalender').click();
    const { id } = await createInCalendar(page, false);
    await page.keyboard.type('T2');
    await page.keyboard.press('Enter');
    await expect(inScene(page, id)).toHaveAttribute('aria-label', /^T2, /);
    await page.waitForTimeout(800);
    await expect(inScene(page, id)).toHaveAttribute('aria-label', /^T2, /);
    expect(await titleUndoEntries(page, id)).toBe(1);
    await tabButton(page, 'Wochenboard').click();
    await expect(inScene(page, id)).toHaveAttribute('aria-label', /^T2, /);

    // vorher (Runde 11): der erste Schritt zurück zeigte wieder „T2“ (der zweite Eintrag mit dem frischen Titel lag obenauf)
    await page.keyboard.press('Control+z');
    await expect(page.locator(`[data-itemid="${id}"]`)).toHaveCount(0);
    await page.keyboard.press('Control+y');
    await expect(inScene(page, id)).toHaveAttribute('aria-label', /^T2, /);
    await page.waitForTimeout(500);
    expect(await dbTitle(page, id)).toBe('T2');
    await reload(page);
    await expect(inScene(page, id)).toHaveAttribute('aria-label', /^T2, /);
  });

  test('vorhandenes Element im Kalender umbenannt: Strg+Z stellt den vorherigen Titel her', async ({ page }) => {
    await gotoReady(page, '/');
    await tabButton(page, 'Kalender').click();
    await expect(page.locator(SCENE).locator(CUR).first()).toBeVisible();
    // „Konzert“ (Seed, KW 41): im Kalender sichtbar, im verborgenen Board montiert
    const id = 'it-4-col-4-3';
    const block = inScene(page, id);
    await expect(block).toHaveAttribute('aria-label', /^Konzert, /);
    await block.click();
    // r13-kd3 (V429, KD3-E3): one click opens the title in the block, as on the board (before: a double click wrote it in the
    // card) – one title field in the whole document, none in the hidden board
    const field = block.locator('textarea');
    await expect(field).toBeFocused();
    await expect(page.getByRole('textbox', { name: /^Titel( bearbeiten)?$/, includeHidden: true })).toHaveCount(1);
    // the one field is the block's (r13-kd3), none in the hidden board
    await expect(titleFields(page)).toHaveCount(1);
    await expect(block.locator('textarea[aria-label="Titel bearbeiten"]')).toHaveCount(1);
    await page.keyboard.press('End');
    await page.keyboard.type(' Wien');
    await page.keyboard.press('Enter');
    await expect(block).toHaveAttribute('aria-label', /^Konzert Wien, /);
    await page.waitForTimeout(800);
    expect(await titleUndoEntries(page, id)).toBe(1);
    await tabButton(page, 'Wochenboard').click();
    await expect(inScene(page, id)).toHaveAttribute('aria-label', /^Konzert Wien, /);
    await page.keyboard.press('Control+z');
    await expect(inScene(page, id)).toHaveAttribute('aria-label', /^Konzert, /);
    await page.waitForTimeout(500);
    expect(await dbTitle(page, id)).toBe('Konzert');
    await tabButton(page, 'Kalender').click();
    await expect(inScene(page, id)).toHaveAttribute('aria-label', /^Konzert, /);
  });
});

// ── Kalender montiert, im Board angelegt ──

test.describe('Kalender montiert, im Board angelegt (1440 × 900)', { tag: ['@desktop', '@details', '@navigation'] }, () => {
  // r14-gl9 (GL9 Anf. 2): ein Undo nimmt das Anlegen samt Titel zurück (vorher stellte es „Neue Aufgabe“ her, ein zweites nahm es weg)
  test('„+ Aufgabe“, Titel tippen, Reiter wechseln (ohne Enter), neu laden: der Titel bleibt; ein Undo nimmt das Anlegen samt Titel zurück', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await expect(page.locator(SCENE).locator(CUR).first()).toBeVisible();
    await page.waitForTimeout(500);
    await tabButton(page, 'Wochenboard').click();
    // r14-al1 (R14-AL1-B3, L-78 with N283): a cell's button is named with its column and week –
    const add = await onScreen(page.locator(SCENE).getByRole('button', { name: /^Aufgabe in .+, KW \d+ anlegen$/ }), { inset: { top: 200, bottom: 120 } });
    await add.click();
    await expect(inlineInput(page)).toBeFocused();
    await expect(inlineInput(page)).toHaveValue(FRESH_TASK);
    const id = await editedId(page);
    // ein Titelfeld – das sagt hier wenig über den Kalender: „+ Element“ legt ohne Datum an, der Kalender zeigt das Element nur
    // als Ablage-Chip (ohne Titelfeld). Die Rückrichtung prüft der datierte Fall („Konzert“) unten und in kalender-gesten.
    await expect(titleFields(page)).toHaveCount(1);
    await page.keyboard.type('Board-Neu');
    await tabButton(page, 'Kalender').click();
    await page.waitForTimeout(800);
    await expect(titleFields(page)).toHaveCount(0);
    expect(await dbTitle(page, id)).toBe('Board-Neu');
    expect(await titleUndoEntries(page, id)).toBe(1);
    await tabButton(page, 'Wochenboard').click();
    await expect(inScene(page, id)).toHaveAttribute('aria-label', /^Board-Neu, /);

    await page.keyboard.press('Control+z');
    await expect(page.locator(`[data-itemid="${id}"]`)).toHaveCount(0);
    await page.keyboard.press('Control+y');
    await expect(inScene(page, id)).toHaveAttribute('aria-label', /^Board-Neu, /);
    await page.waitForTimeout(500);

    await reload(page);
    await expect(inScene(page, id)).toHaveAttribute('aria-label', /^Board-Neu, /);
    expect(await dbTitle(page, id)).toBe('Board-Neu');
  });
});

// ── Handy 390 ──

test.describe('Handy 390: Board montiert, im Kalender angelegt', { tag: ['@mobile', '@details', '@navigation', '@handy'] }, () => {
  // r13-kd4 (KD-E7 A, KV-19): the first tap shows the preview, a tap on it creates and opens the details page with the title marked
  // (as on the board; before: the title opened in the block) – typed there, back, then the tab: the typed title stays
  test('Tipp auf freie Fläche und auf die Vorschau, Titel in der Details-Seite tippen, zurück, Reiter wechseln, neu laden: der getippte Titel bleibt', async ({ page }) => {
    await gotoReady(page, '/');
    // r13-gk3 (SPEZ N187 §2.6): the phone changes the view through the switcher and its menu (no tabs below 768 px)
    await ansicht(page, 'Kalender');
    const { id } = await createInCalendar(page, true);
    await expect(titleFields(page), 'kein Titelfeld im Kasterl: der Titel steht in der Details-Seite').toHaveCount(0);
    await page.keyboard.type('Handy1');
    await page.goBack();
    await expect(inScene(page, id)).toHaveAttribute('aria-label', /^Handy1, /);
    await ansicht(page, 'Wochenboard');
    await page.waitForTimeout(800);
    await expect(titleFields(page)).toHaveCount(0);
    expect(await dbTitle(page, id)).toBe('Handy1');
    expect(await titleUndoEntries(page, id)).toBe(1);
    // Handy-Kasterl tragen am Touch kein data-itemid: über die Beschriftung
    await expect(page.locator(SCENE).locator('[aria-label^="Handy1, "]').first()).toBeAttached();
    await ansicht(page, 'Kalender');
    await expect(inScene(page, id)).toHaveAttribute('aria-label', /^Handy1, /);

    await reload(page);
    await expect(inScene(page, id)).toHaveAttribute('aria-label', /^Handy1, /);
    expect(await dbTitle(page, id)).toBe('Handy1');
  });
});

// ── Ohne Blur: die Bearbeitung endet nur über den Abbau des Felds (Tipp in iOS-Safari, nativ, Browser-Zurück) ──
// Vorher (Befund titel-board): montierte die Zielansicht erst mitten in der Bearbeitung (lazy, erster Besuch), hielt ihr Kasterl
// bzw. Block die eigene Szene für die, in der die Bearbeitung begann, und öffnete ein zweites Feld. Das holte sich per Fokus die
// Bearbeitung, der Abbau des echten Felds verwarf den getippten Titel, und Enter im zweiten Feld verwarf das frische Element.

const KONZERT = 'it-4-col-4-3';
/** „Blog-Artikel“ (Seed, KW 41, Fr 12:30): dated, in the first column. */
const BLOG = 'it-4-col-1-1';

/**
 * Nach dem Reiterwechsel ohne Blur: kein Titelfeld mehr, Titel im sichtbaren Reiter und in der Datenbank, genau ein Undo-Eintrag
 * „Titel geändert“, das Feld hat den Fokus nie verloren, und ein Enter danach verwirft nichts.
 */
async function expectSavedWithoutBlur(page: Page, id: string, title: string): Promise<void> {
  await expect(inScene(page, id)).toHaveAttribute('aria-label', new RegExp(`^${title}, `));
  await page.waitForTimeout(800);
  await expect(titleFields(page), 'kein Titelfeld mehr (auch keines im eben montierten Reiter)').toHaveCount(0);
  await expect(inScene(page, id)).toHaveAttribute('aria-label', new RegExp(`^${title}, `));
  expect(await dbTitle(page, id)).toBe(title);
  expect(await titleUndoEntries(page, id), 'genau eine Titeländerung').toBe(1);
  // sonst prüfte der Fall nur den Blur-Weg (finish), nicht den Abbau
  expect(await blurCount(page), 'kein Fokusverlust vor dem Abbau').toBe(0);
  // vorher verwarf Enter im übrig gebliebenen Feld das frische Element samt Titel
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500);
  expect(await dbTitle(page, id)).toBe(title);
  await expect(page.getByRole('alert').filter({ hasText: 'verworfen' })).toHaveCount(0);
}

test.describe('Ohne Blur (1440 × 900): Reiterwechsel, ohne dass das Titelfeld den Fokus verliert', { tag: ['@desktop', '@details', '@navigation'] }, () => {
  test('Board noch nie montiert: im Kalender angelegt und benannt, Reiter zum Board – Titel bleibt, kein zweites Feld', async ({ page }) => {
    await keepFocusOnButtons(page);
    await gotoReady(page, '/calendar');
    expect(await sceneCount(page), 'nur der Kalender ist montiert').toBe(1);
    const { id } = await createInCalendar(page, false);
    await page.keyboard.type('Lazy1');
    await watchBlur(page);
    await tabButton(page, 'Wochenboard').click();
    expect(await sceneCount(page), 'das Board montiert erst jetzt').toBe(2);
    await expectSavedWithoutBlur(page, id, 'Lazy1');
    await tabButton(page, 'Kalender').click();
    await expect(inScene(page, id)).toHaveAttribute('aria-label', /^Lazy1, /);

    await reload(page);
    await expect(inScene(page, id)).toHaveAttribute('aria-label', /^Lazy1, /);
    expect(await dbTitle(page, id)).toBe('Lazy1');
  });

  test('Kalender noch nie montiert: „Konzert“ im Board umbenannt, Reiter zum Kalender – Titel bleibt, kein Feld im Kalender', async ({ page }) => {
    await keepFocusOnButtons(page);
    await gotoReady(page, '/');
    expect(await sceneCount(page), 'nur das Board ist montiert').toBe(1);
    // datiert (Seed, KW 41): der Kalender zeigt es als Block mit Titel – dort könnte ein zweites Feld montieren
    const card = inScene(page, KONZERT);
    await expect(card).toHaveAttribute('aria-label', /^Konzert, /);
    await card.dblclick();
    await expect(inlineInput(page)).toBeFocused();
    await page.keyboard.press('End');
    await page.keyboard.type(' Wien');
    await watchBlur(page);
    await tabButton(page, 'Kalender').click();
    expect(await sceneCount(page), 'der Kalender montiert erst jetzt').toBe(2);
    await expectSavedWithoutBlur(page, KONZERT, 'Konzert Wien');
    await tabButton(page, 'Wochenboard').click();
    await expect(inScene(page, KONZERT)).toHaveAttribute('aria-label', /^Konzert Wien, /);

    await reload(page);
    await expect(inScene(page, KONZERT)).toHaveAttribute('aria-label', /^Konzert Wien, /);
    expect(await dbTitle(page, KONZERT)).toBe('Konzert Wien');
  });

  test('beide montiert: „Konzert“ im Board umbenannt, Reiter zum Kalender – der verborgene Kalender schreibt nichts zurück', async ({ page }) => {
    await keepFocusOnButtons(page);
    await gotoReady(page, '/');
    await tabButton(page, 'Kalender').click();
    await expect(inScene(page, KONZERT)).toHaveAttribute('aria-label', /^Konzert, /);
    await page.waitForTimeout(500);
    await tabButton(page, 'Wochenboard').click();
    const card = inScene(page, KONZERT);
    await card.dblclick();
    await expect(inlineInput(page)).toBeFocused();
    await expect(titleFields(page), 'der verborgene Kalender montiert für den Block kein Feld').toHaveCount(1);
    await page.keyboard.press('End');
    await page.keyboard.type(' Graz');
    await watchBlur(page);
    await tabButton(page, 'Kalender').click();
    await expectSavedWithoutBlur(page, KONZERT, 'Konzert Graz');
  });

  test('beide montiert: im Kalender angelegt und benannt, Browser-Zurück zum Board – Titel bleibt', async ({ page }) => {
    await gotoReady(page, '/');
    await tabButton(page, 'Kalender').click();
    const { id } = await createInCalendar(page, false);
    await page.keyboard.type('Zurueck1');
    await watchBlur(page);
    await page.goBack();
    await expect(page.locator(SCENE).getByRole('button', { name: /^Aufgabe (in .+, KW \d+ )?anlegen$/ }).first()).toBeAttached();
    await expectSavedWithoutBlur(page, id, 'Zurueck1');
  });
});

test.describe('Ohne Blur am iPad quer 1180 (Touch)', { tag: ['@desktop', '@details', '@navigation'] }, () => {
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true });

  test('Board noch nie montiert: im Kalender per Tipp angelegt, Reiter-Tipp zum Board – Titel bleibt, kein zweites Feld', async ({ page }) => {
    await keepFocusOnButtons(page);
    await gotoReady(page, '/calendar');
    const { id } = await createInCalendar(page, true);
    await page.keyboard.type('iPad1');
    await watchBlur(page);
    await tabButton(page, 'Wochenboard').tap();
    await expectSavedWithoutBlur(page, id, 'iPad1');
  });

  test('Kalender noch nie montiert: „Blog-Artikel“ per Doppeltipp umbenannt, Reiter-Tipp zum Kalender – Titel bleibt', async ({ page }) => {
    await keepFocusOnButtons(page);
    // r13-kl1 (KL1-E6): the board's details on the right as the setting – the first column then stands beside the overlay (with
    // the default on the left the overlay covers it and the double tap renames in the details: leiste-seite.spec.ts)
    await boardPanelRight(page);
    await gotoReady(page, '/');
    // r13-g5 (G5-E4): at 1180 the details overlay covers the right column, a double tap there renames in the details – this case
    // checks the card's own field, so it takes a dated card of the first column, left of the overlay (R13-G8-B1)
    const card = inScene(page, BLOG);
    await expect(card).toHaveAttribute('aria-label', /^Blog-Artikel, /);
    const c = await boxOf(card);
    await page.touchscreen.tap(c.x + c.width / 2, c.y + c.height / 2);
    await page.waitForTimeout(120);
    await page.touchscreen.tap(c.x + c.width / 2, c.y + c.height / 2);
    await expect(inlineInput(page)).toBeFocused();
    await page.keyboard.press('End');
    await page.keyboard.type(' Linz');
    await watchBlur(page);
    await tabButton(page, 'Kalender').tap();
    await expectSavedWithoutBlur(page, BLOG, 'Blog-Artikel Linz');
  });
});
