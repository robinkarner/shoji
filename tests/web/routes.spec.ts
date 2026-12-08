// Routen-Check (Plan §6.5, Design-Runde 3): Inspector über ?item= am Desktop, als Route item/[id] am Handy,
// Einstellungen, unbekannte Adressen und unbekannte Ids.

import type { Page } from '@playwright/test';

import { SEED_ITEM, centerOf, expect, expectAddress, gotoReady, onScreen, test } from './fixtures';

const closeButton = (page: Page) => page.getByRole('button', { name: /^(Zuklappen|Schließen)$/ });

// Desktop: Panel über ?item=
test.describe('Routen am Desktop', { tag: ['@desktop', '@navigation'] }, () => {
  test('/?item=<id> öffnet das Panel, Schließen führt auf /', async ({ page }) => {
    await gotoReady(page, `/?item=${SEED_ITEM}`);
    await expect(closeButton(page)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Element löschen' })).toBeVisible();
    await page.keyboard.press('Escape'); // Esc hebt die Auswahl auf (wie „Schließen“, r12s/p08)
    await expect(closeButton(page)).toHaveCount(0);
    await expectAddress(page, '/');
  });

  // r12fs/fs5 (Robin N056 point 2): new Soll – the calendar still shows no details of the board (V061, owner 2026-10-10), and back
  // on the board its own details stand open again (before: „zurück am Board auch nicht“)
  test('Wechsel Board → Kalender: keine Details im Kalender, zurück am Board die eigenen wieder (Robin N056)', async ({ page }) => {
    await gotoReady(page, `/?item=${SEED_ITEM}`);
    await expect(closeButton(page)).toBeVisible();
    await page.getByRole('tab', { name: 'Kalender', exact: true }).click();
    await expectAddress(page, '/calendar');
    // r13-gk5 (SPEZ-N195 §5.2): the bar's head reads „Ablage · 4 offen“ (überholt: the eyebrow „ABLAGE“) – r14-sl1 (L-78): beside
    // its stage switch in the 248-px bar „Ablage · 4“, the word „offen“ where it fits
    await expect(page.locator('[data-calsidehead]').getByText(/^Ablage · \d+( offen)?$/)).toBeVisible();
    await expect(closeButton(page)).toHaveCount(0);
    await page.getByRole('tab', { name: 'Wochenboard', exact: true }).click();
    await expectAddress(page, `/?item=${SEED_ITEM}`);
    await expect(closeButton(page)).toBeVisible();
  });

  test('Reiterwechsel legt einen Verlaufseintrag an: Board → Kalender → Zurück führt auf / (vorher verließ Zurück die App)', async ({ page }) => {
    await gotoReady(page, '/');
    await page.getByRole('tab', { name: 'Kalender', exact: true }).click();
    await expectAddress(page, '/calendar');
    await page.goBack();
    await expectAddress(page, '/');
    await expect(page.getByRole('tab', { name: 'Wochenboard', exact: true })).toHaveAttribute('aria-selected', 'true');
  });

  test('/item/<id> leitet am Desktop auf /?item=<id> um', async ({ page }) => {
    await gotoReady(page, `/item/${SEED_ITEM}`);
    await expectAddress(page, `/?item=${SEED_ITEM}`);
    await expect(closeButton(page)).toBeVisible();
  });

  test('/item/<id> nach einem Board-Aufruf (neues Dokument, kein App-Verlauf) landet auf /?item=<id>', async ({ page }) => {
    await gotoReady(page, '/');
    await gotoReady(page, `/item/${SEED_ITEM}`);
    await expectAddress(page, `/?item=${SEED_ITEM}`);
    await expect(closeButton(page)).toBeVisible();
  });

  test('Fenster wächst auf /item/<id>: zurück in den Kalender (Herkunft), Panel offen, Adresse mit ?item=', async ({ page }) => {
    // unter 768 px öffnet ein Block den Inspector als Route (r12s/p10, Anforderung 1a – vorher schon unter 1024 px, hier 900);
    // danach wird das Fenster breit
    await page.setViewportSize({ width: 760, height: 900 });
    await gotoReady(page, '/calendar');
    // below 768 px the calendar shows a single day: any block of the visible page
    const block = await onScreen(page.locator('[data-tabscene="active"] [data-calpage="current"] [data-itemid]'), { inset: { top: 120, bottom: 40 } });
    await block.click();
    await expectAddress(page, /^\/item\/it-[\w-]+$/);
    const id = new URL(page.url()).pathname.split('/').pop()!;
    await page.setViewportSize({ width: 1440, height: 900 });
    await expectAddress(page, `/calendar?item=${id}`);
    await expect(closeButton(page)).toBeVisible();
    // Herkunft Kalender: Reiter aktiv; neben den Details in-flow fehlt der Ablage-Leiste der Platz (Runde 11, K06 – mit offener
    // Leiste blieben bei 1440 px unter 110 px je Tag; core/layout/calendarSidebar): keine Leiste, die Ablage steht im Kalenderkopf
    // als Knopf mit Anzahl (r12s/p08 requirement 8: no rail any more; P08-B15: no row that comes and goes with the details)
    await expect(page.getByRole('tab', { name: 'Kalender', exact: true })).toHaveAttribute('aria-selected', 'true');
    // r14-sl1 (E17 a, L-78): beside the details' narrow stage (384) the week keeps 110 px a day next to the narrow bar (1440 − 384
    // − 248 − 37 = 771 ≥ 7 × 110) – the bar stands beside them (überholt: „neben den Details in-flow fehlt der Ablage-Leiste der
    // Platz … die Ablage steht im Kalenderkopf als Knopf“); never a rail (r12s/p08 requirement 8)
    await expect(page.locator('[data-calside="open"]')).toHaveCount(1);
    await expect.poll(async () => Math.round((await page.locator('[data-calside="open"]').boundingBox())?.width ?? 0)).toBe(248);
    await expect(page.locator('[data-calside="rail"], [data-calside="rail-forced"]')).toHaveCount(0);
  });

  test('Klick auf ein Kasterl schreibt ?item=, Schließen entfernt es wieder', async ({ page }) => {
    // Bewusst ohne Verlaufseintrag (setParams, Abweichung von §6.5 – push montiert einen zweiten Board-Screen)
    await gotoReady(page, '/');
    const card = await onScreen(page.locator('[data-itemid]'), { inset: { top: 180, bottom: 120 } });
    const id = await card.getAttribute('data-itemid');
    await card.click();
    await expectAddress(page, `/?item=${id}`);
    await expect(closeButton(page)).toBeVisible();
    // r12s/p10 (Robin N024): the first Esc ends the title edit the click opened in the card, the second clears the selection
    // (wie „Schließen“, r12s/p08)
    await page.keyboard.press('Escape');
    await expectAddress(page, `/?item=${id}`);
    await page.keyboard.press('Escape');
    await expect(closeButton(page)).toHaveCount(0);
    await expectAddress(page, '/');
  });

  test('/settings: Schließen führt auf /', async ({ page }) => {
    await gotoReady(page, '/settings');
    await expect(page.getByText('Einstellungen', { exact: true })).toBeVisible();
    await closeButton(page).click();
    await expectAddress(page, '/');
    await expect(page.getByText('KW 41', { exact: true }).first()).toBeAttached();
  });

  test('/gibts-nicht zeigt die Leerseite, „Zum Kalender“ führt auf /calendar', { tag: '@smoke' }, async ({ page }) => {
    await gotoReady(page, '/gibts-nicht');
    await expect(page.getByText('Diese Seite gibt es nicht.', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Zum Kalender' }).click();
    await expectAddress(page, '/calendar');
    // r14-sl1 (L-78): „Ablage · n“ beside the stage switch of the narrow bar, „offen“ where it fits
    await expect(page.locator('[data-calsidehead]').getByText(/^Ablage · \d+( offen)?$/)).toBeVisible();
  });

  // r13-gk3 (Robin N187 „eine neue Page quasi, die leer ist … das soll dann die erste sein, dann kommt Kalender, dann kommt
  // Wochenboard, dann Pinnwand und dann Editor und Dateien. Und Editoren und Dateien bitte nur zu Markdown-Editor umbenennen“;
  // SPEZ §5, §9 A14, R5-E1, R5-E2): /tagesplan shows the badge and the sentence word for word, / stays the week board.
  // r14-gf7 (Robin N214-9 „Wochenboard und Kalender tauschen bitte im Menü oben“; überholt: „dann kommt Kalender, dann kommt
  // Wochenboard“): the week board before the calendar.
  // r14-ro (Robin N262 „Tagesplan und Kalender tauschen, das ist logischer … Kalender will man dennoch eher links haben … Das
  // Wochenboard ist halt so in der Mitte“; überholt: N214-9's „Tagesplan · Wochenboard · Kalender“): the calendar first, the start
  // stays the week board. r14-ze (Robin N315 „markdown statz markdown-editor“): „Markdown“. r14-ph (L-78 with N314 „eine Comes
  // Later“, ME20): „Fotos“ last (its page: fotos-platzhalter.spec.ts). r14-tp2 (L-78 with N284, N291 „einfügen in das
  // Gesamtkonzept“; überholt: „Plakette und Text wörtlich“, „kein Knopf, Menü gesperrt“ – that page stays only behind DAYPLAN_LIVE
  // false, tests/components/dayplanLive.test.tsx): /tagesplan shows the day plan of 1.1 with the head of today, its menu can be pressed
  test('A14: /tagesplan zeigt den Tag mit seinem Kopf, / bleibt das Wochenboard, die Reiter in der Reihenfolge Kalender · Wochenboard · Tagesplan · Pinnwand · Markdown · Fotos', async ({ page }) => {
    await gotoReady(page, '/');
    await expect(page.getByRole('tab', { name: 'Wochenboard', exact: true })).toHaveAttribute('aria-selected', 'true');
    const order = await page.locator('[data-tabscene="active"] [role="tablist"] [role="tab"]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
    expect(order).toEqual(['Kalender', 'Wochenboard', 'Tagesplan', 'Pinnwand', 'Markdown', 'Fotos']);
    await page.getByRole('tab', { name: 'Tagesplan', exact: true }).click();
    await expectAddress(page, '/tagesplan');
    const scene = page.locator('[data-tabscene="active"]');
    await expect(scene.locator('[data-dayplan="live"]')).toBeVisible();
    await expect(scene.locator('[data-dayeyebrow]')).toHaveText(/^Heute · KW \d+$/);
    await expect(scene.getByRole('button', { name: /^Tag wählen: / })).toBeVisible();
    await expect(scene.getByText('Kommt in einer späteren Version', { exact: true })).toHaveCount(0);
    await expect(scene.locator('[data-viewmenu]')).not.toHaveAttribute('aria-disabled', 'true');
    // the address is the view: a fresh load of /tagesplan shows it, / the board
    await page.goto('/tagesplan');
    await expect(page.locator('[data-tabscene="active"] [data-dayplan="live"]')).toBeVisible();
    await gotoReady(page, '/');
    await expect(page.getByRole('tab', { name: 'Wochenboard', exact: true })).toHaveAttribute('aria-selected', 'true');
  });

  // r12c/p15a (Anf. 3): „ComingSoon“ is gone – the pinboard stands in the page shell; since r12c/p17b its surface shows the cards
  // of „Allgemein“ (the default seed's 12) instead of the one-sentence empty state of 15a (17b Anf. 1b: „der Zwischenstand der
  // Hülle aus 15a Anf. 3 entfällt“); r12c/p16a: the document view shows the library and the editor's empty state (r14-ze: its
  // name „Markdown“, N315; before „Markdown-Editor“, r13-gk3)
  test('Ansichten Pinnwand und Markdown: über die Kopfzeile erreichbar, Fläche bzw. Bibliothek, zurück zum Wochenboard', async ({ page }) => {
    await gotoReady(page, '/');
    await page.getByRole('tab', { name: 'Pinnwand', exact: true }).click();
    await expectAddress(page, '/pinnwand');
    await expect(page.locator('[data-tabscene="active"] [data-canvas]')).toBeVisible();
    await expect.poll(() => page.locator('[data-tabscene="active"] [data-canvascard]').count()).toBe(12);
    await expect(page.getByRole('tab', { name: 'Pinnwand', exact: true })).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('tab', { name: 'Markdown', exact: true }).click();
    await expectAddress(page, '/dateien');
    await expect(page.locator('[data-tabscene="active"] [data-library]')).toBeVisible();
    await expect(page.locator('[data-tabscene="active"]').getByText('Dokument wählen oder anlegen')).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Markdown', exact: true })).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('tab', { name: 'Wochenboard', exact: true }).click();
    await expectAddress(page, '/');
    await expect(await onScreen(page.getByText('KW 41', { exact: true }))).toBeVisible();
  });

  // r12fs/fs5 (Robin N056 point 2): new Soll – the board's selection is parked, not dropped: the keys on the pinboard do not reach
  // it, and back on the board it stands with its details and ?item= (before: „zurück am Board ohne ?item=“)
  test('Pinnwand: Kürzel erreichen die geparkte Board-Auswahl nicht, zurück am Board steht sie wieder mit ?item=', async ({ page }) => {
    await gotoReady(page, `/?item=${SEED_ITEM}`);
    await expect(closeButton(page)).toBeVisible();
    const doneBox = page.locator('[data-tabscene="active"] [data-panel="details"]').getByRole('checkbox', { name: 'Erledigt', exact: true });
    const done = await doneBox.getAttribute('aria-checked');
    await page.getByRole('tab', { name: 'Pinnwand', exact: true }).click();
    await expectAddress(page, '/pinnwand');
    await page.keyboard.press('d'); // erledigt umschalten – die Pinnwand hat keine Auswahl, also kein Ziel und kein Toast
    await page.waitForTimeout(300);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.getByRole('tab', { name: 'Wochenboard', exact: true }).click();
    await expectAddress(page, `/?item=${SEED_ITEM}`);
    await expect(closeButton(page)).toBeVisible();
    await expect(doneBox, 'das „d“ an der Pinnwand hat das Element nicht umgeschaltet').toHaveAttribute('aria-checked', done!);
  });

  test('Strg+Z auf /pinnwand nach einer Board-Aktion wechselt zum Board und nimmt sie sichtbar zurück (C-E2, r12c/p15a Anf. 5)', async ({ page }) => {
    await gotoReady(page, '/');
    // a card on screen (the board keeps its scroll over the switch, so it comes back at the same place)
    const card = await onScreen(page.locator('[data-tabscene="active"] [data-itemid][data-inline="1"]'), { inset: { top: 200, left: 430, bottom: 150, right: 20 } });
    const id = await card.getAttribute('data-itemid');
    await card.click();
    await page.keyboard.press('Escape'); // ends the title edit the click opened (r12s/p10)
    await page.keyboard.press('Delete');
    // r13-u4 (U-E9): Entf asks at the card or block, the second Entf confirms
    await expect(page.locator('[data-confirm="item"]')).toBeVisible();
    await page.keyboard.press('Delete');
    await expect(page.getByRole('alert')).toContainText('Element gelöscht');
    await expect(page.locator(`[data-itemid="${id}"]`)).toHaveCount(0);
    await page.getByRole('tab', { name: 'Pinnwand', exact: true }).click();
    await expectAddress(page, '/pinnwand');
    await page.keyboard.press('Control+z');
    await expectAddress(page, '/');
    await expect(page.locator(`[data-tabscene="active"] [data-itemid="${id}"]`)).toBeVisible();
    await expect(page.getByRole('alert')).toContainText('Rückgängig: Element gelöscht (Wochenboard)');
  });

  test('/?item=<unbekannt> wird zu / bereinigt', async ({ page }) => {
    await gotoReady(page, '/?item=gibts-nicht');
    await expectAddress(page, '/');
    await expect(closeButton(page)).toHaveCount(0);
  });
});

// Tablet (1024–1327 px): die Leiste zählt schon als Panel – item/[id] gehört dort nicht hin. r14-sl1 (E19, L-78): am Board steht sie
// neben dem Board (überholt: „zeigt das Overlay“)
test.describe('Routen am Tablet', { tag: ['@tablet', '@navigation'] }, () => {
  test('/item/<id> leitet auf /?item=<id> um und zeigt die Details neben dem Board', { tag: '@smoke' }, async ({ page }) => {
    await gotoReady(page, `/item/${SEED_ITEM}`);
    await expectAddress(page, `/?item=${SEED_ITEM}`);
    await expect(page.locator('[data-tabscene="active"] [data-side="details"][data-sidestate="open"]')).toBeVisible();
    await expect(closeButton(page)).toBeVisible();
  });
});

// Handy: Inspector als Vollbild-Route item/[id]
test.describe('Routen am Handy', { tag: ['@mobile', '@navigation', '@handy'] }, () => {
  test('/item/<id>: Schließen führt auf /', async ({ page }) => {
    await gotoReady(page, `/item/${SEED_ITEM}`);
    await expect(closeButton(page)).toBeVisible();
    await closeButton(page).click();
    await expectAddress(page, '/');
  });

  test('/item/<unbekannt> zeigt „Dieses Element gibt es nicht (mehr).“', async ({ page }) => {
    await gotoReady(page, '/item/gibts-nicht');
    await expect(page.getByText('Dieses Element gibt es nicht (mehr).', { exact: true })).toBeVisible();
    await expectAddress(page, '/item/gibts-nicht');
  });

  test('Tippen auf ein Kasterl öffnet /item/<id>, Zurück führt auf /', async ({ page }) => {
    await gotoReady(page, '/');
    // Kasterl = Fläche mit Kasterl-Titel (r14-ks: kein Griff mehr); Tipp in die linke Hälfte, weit weg vom Haken rechts
    const card = await onScreen(page.locator('[role="button"]:has([data-cardtitle])'), { inset: { top: 110, bottom: 120 } });
    const box = await card.boundingBox();
    const c = await centerOf(card);
    await page.touchscreen.tap(box!.x + box!.width * 0.3, c.y);
    await expectAddress(page, /^\/item\/it-[\w-]+$/);
    await expect(closeButton(page)).toBeVisible();
    await page.goBack();
    await expectAddress(page, '/');
    await expect(closeButton(page)).toHaveCount(0);
  });
});
