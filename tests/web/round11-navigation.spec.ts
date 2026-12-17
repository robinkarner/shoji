// Prüfung 11, Bucket „navigation-global“: Ansichten als Reiter (D2), Geisterklick-Schild (D1), Hell/Dunkel im Hintergrund (D3),
// Esc-Ebenen und Menü-Tastatur (D18), „+ Spalte“ ohne Sperre (D16), Touch-Ziele der Kopfzeile (D7).
// Touch per CDP (Input.dispatchTouchEvent) wie fixtures.ts: Chrome erzeugt danach die Kompatibilitäts-Mausereignisse
// (mousedown/mouseup/click) genau wie ein echtes Gerät – das ist der Geisterklick, den der Schild abfangen muss.

import type { Locator, Page } from '@playwright/test';

import { ansicht, ansichtMenue } from './ansicht';
import { boxOf, expect, expectAddress, gotoReady, onScreen, pathAndSearch, test, timingBound, TIMING_TWINS } from './fixtures';
import { boardPanelRight } from './leisteSeite';

const closeButton = (page: Page) => page.getByRole('button', { name: /^(Zuklappen|Schließen)$/ });
const avatar = (page: Page) => page.getByRole('button', { name: /^Konto und Einstellungen/ });
// r13-gk3 (SPEZ N187 §2.7): the chosen view is a tab with aria-selected (before a pressed button)
const pressedView = (page: Page) => page.locator('[role="tab"][aria-selected="true"]').filter({ visible: true });

/** Ein Tipp per CDP: Finger auf, `holdMs` halten, Finger ab – danach schickt Chrome mousedown/mouseup/click. */
async function tap(page: Page, x: number, y: number, holdMs = 60): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
    await page.waitForTimeout(holdMs);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach();
  }
}

async function tapLocator(page: Page, loc: Locator, fx = 0.5, fy = 0.5): Promise<void> {
  const b = await boxOf(loc);
  await tap(page, b.x + b.width * fx, b.y + b.height * fy);
}

/** Scroll-Container des Boards in der sichtbaren Szene (erster scrollbarer Vorfahr eines sichtbaren Kasterls). */
async function boardScroll(page: Page): Promise<{ top: number; tagged: boolean }> {
  return page.evaluate(() => {
    const card = [...document.querySelectorAll<HTMLElement>('[data-itemid]')].find((el) => !el.closest('[data-tabscene="hidden"]'));
    let el: HTMLElement | null = card ?? null;
    while (el && !(el.scrollHeight > el.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(el).overflowY))) el = el.parentElement;
    if (!el) throw new Error('kein Scroll-Container');
    const w = el as HTMLElement & { __r11?: boolean };
    const tagged = !!w.__r11;
    w.__r11 = true;
    return { top: el.scrollTop, tagged };
  });
}

/** Lage der sichtbaren Kasterl (Id → gerundetes Rechteck) – zum Vergleich „steht das Board still?“. */
async function cardRects(page: Page): Promise<Record<string, string>> {
  return page.evaluate(() => {
    const out: Record<string, string> = {};
    for (const el of document.querySelectorAll<HTMLElement>('[data-itemid]')) {
      if (el.closest('[data-tabscene="hidden"]')) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.bottom < 0 || r.top > innerHeight) continue;
      out[el.dataset.itemid!] = `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)},${Math.round(r.height)}`;
    }
    return out;
  });
}

// ── D2: Ansichten als Reiter ──

test.describe('Ansichten als Reiter (D2)', { tag: ['@desktop', '@navigation', '@kopfzeile'] }, () => {
  test('jeder Reiterwechsel ist ein Verlaufseintrag: Browser-Zurück führt zur vorigen Ansicht, nicht aus der App', { tag: '@smoke' }, async ({ page }) => {
    await gotoReady(page, '/');
    await ansicht(page, 'Kalender');
    await expectAddress(page, '/calendar');
    await ansicht(page, 'Pinnwand');
    await expectAddress(page, '/pinnwand');
    await page.goBack();
    await expectAddress(page, '/calendar');
    await expect(pressedView(page).filter({ hasText: 'Kalender' })).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Woche vor' })).toBeVisible();
    await page.goBack();
    await expectAddress(page, '/');
    // das Board ist wieder da (r13-gk3: sein Reiter gewählt; vorher trug sein Reiter „Bearbeiten“, r12s/p06)
    await expect(pressedView(page).filter({ hasText: 'Wochenboard' })).toHaveCount(1);
    await expect(page.locator('[data-tabscene="active"] [data-colhead]').first()).toBeVisible();
    // vorwärts geht es wieder in den Kalender
    await page.goForward();
    await expectAddress(page, '/calendar');
  });

  // r12fs/fs5 (N056 point 2, V284): new Soll – each view keeps its own selection over back/forward (before: it dropped
  // „wie beim Reiterwechsel“); the frame-by-frame check is in r12-fs-zustand.spec.ts
  test('Browser-Zurück/Vor zwischen Ansichten mit Auswahl: bleibt in der App, jede Ansicht behält ihre eigene Auswahl', async ({ page }) => {
    await gotoReady(page, '/');
    const card = await onScreen(page.locator('[data-itemid]'), { inset: { top: 230, bottom: 150 } });
    const id = await card.getAttribute('data-itemid');
    await card.click();
    await expectAddress(page, `/?item=${id}`);
    await ansicht(page, 'Kalender');
    await expectAddress(page, '/calendar');
    const block = await onScreen(page.locator('[data-calpage="current"] [data-itemid][role="button"]').filter({ visible: true }), { inset: { top: 200, bottom: 100 } });
    const blockId = await block.getAttribute('data-itemid');
    await block.click();
    // r13-u2 (U-E7): the click opens the detail card (no address); the panel – and with it ?item= – opens with the key I
    await expect(page.locator(`[data-tabscene="active"] [data-detailcard="${blockId}"]`)).toHaveCount(1);
    // r13-kd3 (V429): the click opened the title in the block, as on the board – Esc ends it, then the key acts on the item
    await page.keyboard.press('Escape');
    await page.keyboard.press('i');
    await expectAddress(page, `/calendar?item=${blockId}`);
    // vorher: setParams beim Fokus verschmolz mit dem Zurück – die App landete auf about:blank
    await page.goBack();
    await expectAddress(page, `/?item=${id}`);
    await expect(page.locator(`[data-tabscene="active"] [data-panel="details"][data-detailsitem="${id}"]`), 'Zurück: das Board zeigt sein Kasterl').toHaveCount(1);
    await page.goForward();
    await expectAddress(page, `/calendar?item=${blockId}`);
    await expect(page.locator(`[data-tabscene="active"] [data-panel="details"][data-detailsitem="${blockId}"]`), 'Vor: der Kalender zeigt seinen Block').toHaveCount(1);
    await expect(page.locator(`[data-tabscene="active"] [data-panel="details"][data-detailsitem="${id}"]`), 'nie die Details des Boards (V061)').toHaveCount(0);
  });

  // r14-wo (N224 zu Frage 10, E5): seither nimmt der Kalender die Woche des Boards mit – vorher blätterte
  // dieser Fall den Kalender eine Woche vor und erwartete das Board unverändert. Hier bleibt es beim Kern (montiert, bei gleicher
  // Woche unverändert); das Mitnehmen einer anderen Woche prüft woche-im-blick.spec.ts.
  test('die Ansichten bleiben montiert: Board-Scroll und Kalender-Woche überstehen einen Wechsel, nichts baut sich neu auf', async ({ page }) => {
    await gotoReady(page, '/');
    const start = await boardScroll(page);
    await page.mouse.move(700, 500);
    await page.mouse.wheel(0, 900);
    await page.waitForTimeout(500);
    const scrolled = await boardScroll(page);
    expect(scrolled.tagged, 'derselbe Scroll-Container').toBe(true);
    expect(scrolled.top).toBeGreaterThan(start.top + 300);

    await ansicht(page, 'Kalender');
    // the calendar shows the board's week in view (its first day head); it stays through the round trip
    const firstDay = page.locator('[data-tabscene="active"] [data-calpage="current"] [aria-label^="Mo "]').filter({ visible: true }).first();
    await expect(firstDay).toBeVisible();
    const monday = await firstDay.getAttribute('aria-label');
    await ansicht(page, 'Wochenboard');
    await expectAddress(page, '/');
    const back = await boardScroll(page);
    expect(back.tagged, 'Board nicht neu montiert (Marke am Scroll-Container bleibt)').toBe(true);
    expect(Math.abs(back.top - scrolled.top), 'Scroll-Lage unverändert (gleiche Woche)').toBeLessThanOrEqual(1);

    await ansicht(page, 'Kalender');
    await expect(page.locator(`[data-tabscene="active"] [data-calpage="current"] [aria-label="${monday}"]`).filter({ visible: true }), 'Kalender steht noch auf der Woche').toHaveCount(1);
  });

  test('die verborgene Ansicht ist übersprungen: nicht zu treffen, kein Tab-Halt, für Bedienhilfen unsichtbar', async ({ page }) => {
    await gotoReady(page, '/');
    const card = await onScreen(page.locator('[data-itemid]'), { inset: { top: 200, bottom: 120 } });
    const c = await boxOf(card);
    await ansicht(page, 'Kalender');
    await expect(page.getByRole('button', { name: 'Woche vor' })).toBeVisible();
    const scene = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-tabscene]')].map((e) => e.dataset.tabscene));
    expect(scene.filter((s) => s === 'active')).toHaveLength(1);
    // an der Stelle des Kasterls liegt jetzt der Kalender
    const hitHidden = await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('[data-tabscene="hidden"]'), { x: c.x + c.width / 2, y: c.y + c.height / 2 });
    expect(hitHidden).toBe(false);
    // Tab läuft nie in die verborgene Szene
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press('Tab');
      const inHidden = await page.evaluate(() => !!document.activeElement?.closest('[data-tabscene="hidden"]'));
      expect(inHidden, `Tab ${i + 1} landete in der verborgenen Ansicht`).toBe(false);
    }
    // die Leiste des verborgenen Boards ist für Bedienhilfen nicht da (r13-gk3: eine Kopfzeile, ein gewählter Reiter)
    await expect(page.getByRole('toolbar', { name: 'Kopfzeile' })).toHaveCount(1);
    await expect(page.getByRole('tab', { name: 'Wochenboard', exact: true })).toHaveCount(1);
  });

  test('Einstellungen öffnen und mit Esc schließen: das Board steht unverändert da, die Auswahl bleibt', async ({ page }) => {
    await gotoReady(page, '/');
    const card = await onScreen(page.locator('[data-itemid]'), { inset: { top: 230, bottom: 150 } });
    const id = await card.getAttribute('data-itemid');
    await card.click();
    await expectAddress(page, `/?item=${id}`);
    await expect(closeButton(page)).toBeVisible();
    await page.waitForTimeout(700);
    const scrollBefore = await boardScroll(page);
    const before = await cardRects(page);
    await avatar(page).click();
    await page.getByRole('menuitem', { name: 'Einstellungen' }).click();
    await expectAddress(page, '/settings');
    await page.keyboard.press('Escape');
    await expectAddress(page, `/?item=${id}`);
    await expect(page.getByRole('button', { name: 'Schließen', exact: true })).toBeVisible();
    // gleich danach und über 800 ms: keine Bewegung, gleiche Scroll-Lage (vorher: display:none → neu messen → federn)
    for (let i = 0; i < 8; i++) {
      expect(await cardRects(page)).toEqual(before);
      await page.waitForTimeout(100);
    }
    const scrollAfter = await boardScroll(page);
    expect(scrollAfter.tagged, 'Board nicht neu montiert').toBe(true);
    expect(scrollAfter.top).toBe(scrollBefore.top);
  });
});

// ── D18: Tastatur ──

test.describe('Tastatur: Esc-Ebenen, Menüs, Wiederholen (D18)', { tag: ['@desktop', '@navigation'] }, () => {
  test('Esc schließt nur die oberste Ebene: erst das Konto-Menü, dann den Spalten-Bearbeitungsmodus', async ({ page }) => {
    await gotoReady(page, '/');
    // r13-gk3 (SPEZ N187 §3.3): „Spalten bearbeiten …“ is a row of the menu „Ansicht“
    await ansichtMenue(page, 'Spalten bearbeiten');
    await expect(page.getByRole('button', { name: 'Fertig', exact: true })).toBeVisible();
    // per Tastatur öffnen: ein Klick außerhalb der Spaltenköpfe beendet den Modus schon selbst (gewollt)
    await avatar(page).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menu', { name: 'Konto' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Fertig', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu', { name: 'Konto' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Fertig', exact: true }), 'Modus bleibt beim ersten Esc').toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Fertig', exact: true }), 'das zweite Esc beendet den Modus').toHaveCount(0);
  });

  test('Konto-Menü per Tastatur: erster Eintrag fokussiert, Pfeile mit Umlauf, Dialog und Menü geben den Fokus an den Avatar zurück', async ({ page }) => {
    await gotoReady(page, '/');
    await avatar(page).focus();
    await page.keyboard.press('Enter');
    const menu = page.getByRole('menu', { name: 'Konto' });
    await expect(menu).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Einstellungen' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('menuitem', { name: 'Tastenkürzel' })).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    // r13-k4 (Anf. 1 und 2): der letzte Eintrag ist die Versionszeile (Enter kopiert sie), darüber „Sync & Geräte“
    await expect(page.getByRole('menuitem', { name: /^Versionszeile kopieren: Shoji / }), 'Umlauf nach oben auf den letzten Eintrag').toBeFocused();
    await page.keyboard.press('ArrowUp');
    // r13-s2 (Anf. 6): „Sync & Geräte“ ist wählbar (vorher „Konto und Sync – bald“, übersprungen)
    await expect(page.getByRole('menuitem', { name: 'Sync & Geräte – Nicht verbunden' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(avatar(page)).toBeFocused();
    // Tastenkürzel-Dialog: Strg+Y steht dabei, Esc schließt nur ihn, der Fokus kehrt zum Avatar zurück
    await page.keyboard.press('Enter');
    // Keys only, as a person does: the menu puts the focus on its first row one frame after it opens (useMenuKeyboard). A
    // locator.press on „Tastenkürzel“ could focus that row before this frame, and the frame then moved the focus to
    // „Einstellungen“ under the Enter (full suite under load: the settings page opened, no dialog).
    await expect(page.getByRole('menuitem', { name: 'Einstellungen' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('menuitem', { name: 'Tastenkürzel' })).toBeFocused();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Tastenkürzel' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('Y', { exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(avatar(page)).toBeFocused();
  });

  test('Strg+Y wiederholt (wie Strg+Shift+Z), der Fokus bleibt beim Kasterl', async ({ page }) => {
    await gotoReady(page, '/');
    const card = await onScreen(page.locator('[data-itemid]'), { inset: { top: 230, bottom: 260 } });
    const id = (await card.getAttribute('data-itemid'))!;
    const item = page.locator(`[data-itemid="${id}"]`).filter({ visible: true });
    // Lage im Inhalt des Boards (der Fokus scrollt das Kasterl ins Bild – die Lage im Fenster allein sagt nichts)
    const contentY = () =>
      item.evaluate((el) => {
        let s = el.parentElement;
        while (s && !(s.scrollHeight > s.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(s).overflowY))) s = s.parentElement;
        return Math.round(el.getBoundingClientRect().y + (s ? s.scrollTop : 0));
      });
    const home = await contentY();
    await item.focus();
    await page.keyboard.press('Control+Shift+ArrowDown'); // eine Woche später
    await expect.poll(contentY).toBeGreaterThan(home + 100);
    await page.waitForTimeout(600);
    const moved = await contentY();
    await page.keyboard.press('Control+z');
    await expect.poll(contentY).toBe(home);
    await expect(item, 'Fokus nach Rückgängig beim Kasterl').toBeFocused();
    await page.keyboard.press('Control+y');
    await expect.poll(contentY).toBe(moved);
    await expect(item, 'Fokus nach Wiederholen beim Kasterl').toBeFocused();
  });

  test('Rechtsklick auf ein anderes Kasterl bei offenem Menü öffnet das Menü dort', async ({ page }) => {
    await gotoReady(page, '/');
    const cards = page.locator('[data-itemid]').filter({ visible: true });
    const a = await onScreen(cards, { inset: { top: 230, bottom: 300 } });
    const aBox = await boxOf(a);
    const aTitle = (await a.getAttribute('aria-label'))!.split(',')[0];
    // ein Kasterl in einer anderen Spalte (≥ 200 px entfernt)
    const b = await cards.evaluateAll((els, ax) => {
      for (let i = 0; i < els.length; i++) {
        const r = els[i].getBoundingClientRect();
        if (Math.abs(r.x - ax) < 200 || r.top < 230 || r.bottom > innerHeight - 150) continue;
        const at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        if (at && els[i].contains(at)) return i;
      }
      return -1;
    }, aBox.x);
    expect(b).toBeGreaterThanOrEqual(0);
    const bLoc = cards.nth(b);
    const bTitle = (await bLoc.getAttribute('aria-label'))!.split(',')[0];
    expect(bTitle).not.toBe(aTitle);
    await a.click({ button: 'right' });
    await expect(page.getByRole('menu', { name: `Element: ${aTitle}` })).toBeVisible();
    const bBox = await boxOf(bLoc);
    await page.mouse.click(bBox.x + bBox.width / 2, bBox.y + bBox.height / 2, { button: 'right' });
    await expect(page.getByRole('menu', { name: `Element: ${bTitle}` })).toBeVisible();
    await expect(page.getByRole('menu')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
  });
});

// ── Kopfzeile: D16, D3 ──

test.describe('Kopfzeile: Spalte anlegen und Hell/Dunkel', { tag: ['@desktop', '@kopfzeile', '@spalten'] }, () => {
  // r12s/p06 (N038 Punkt 4): kein „+ Spalte“ mehr; die Grenze von acht (D16) meldet der
  // Bearbeitungsmodus erst beim Versuch (tests/web/round11-board.spec.ts), hier der Weg über das Spalten-Menü
  test('kein „+ Spalte“ in der Kopfzeile; das Spalten-Menü legt nichts an, sondern führt in „Bearbeiten“', async ({ page }) => {
    await gotoReady(page, '/');
    await expect(page.getByRole('button', { name: 'Spalte anlegen' })).toHaveCount(0);
    await page.locator('[aria-label^="Spalte Medizin,"]').click({ button: 'right' });
    await expect(page.getByRole('menu', { name: 'Spalte: Medizin' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Neue Spalte' })).toHaveCount(0);
    await page.getByRole('menuitem', { name: 'Spalten bearbeiten' }).click();
    await expect(page.getByRole('button', { name: 'Fertig', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Spalte am Ende einfügen' })).toBeVisible();
    await expect(page.getByText(/Maximal \d+ Spalten/)).toHaveCount(0);
  });

  for (const twin of TIMING_TWINS) test(twin.title('Hell/Dunkel: der Knopf zeigt die Wahl sofort, die Farben folgen; eine verborgene Ansicht zieht nach'), twin.details(), async ({ page }) => {
    await gotoReady(page, '/');
    await ansicht(page, 'Kalender');
    await ansicht(page, 'Wochenboard');
    const bg = () => page.evaluate(() => getComputedStyle([...document.querySelectorAll<HTMLElement>('[data-tabscene="active"] > *')][0] ?? document.body).backgroundColor);
    const light = await bg();
    await page.getByRole('button', { name: 'Dunkle Darstellung' }).click();
    // der Knopf selbst wechselt im selben Takt, unabhängig vom Nachzeichnen der Seite
    await expect(page.getByRole('button', { name: 'Helle Darstellung' })).toBeVisible({ timeout: timingBound(300, undefined) });
    await expect.poll(bg, { timeout: 3000 }).not.toBe(light);
    const dark = await bg();
    await ansicht(page, 'Kalender');
    await expect.poll(bg, { timeout: 3000 }).toBe(dark);
  });
});

// ── D1: Geisterklick, Touch ──

/** Indizes der Handy-Kasterl, die ganz im Bild liegen (der Wochen-Pager montiert Nachbarseiten links und rechts). */
async function mobileCardsOnScreen(page: Page, count: number): Promise<Locator[]> {
  // a phone card: a button with a card title (r14-ks: no grip to find it by any more)
  const cards = page.locator('[role="button"]:has([data-cardtitle])');
  const idx = await cards.evaluateAll((els) =>
    els
      .map((el, i) => ({ i, r: el.getBoundingClientRect(), el }))
      .filter(({ r, el }) => r.left >= 0 && r.right <= innerWidth && r.top >= 110 && r.bottom <= innerHeight - 120 && el.contains(document.elementFromPoint(r.left + r.width * 0.3, r.top + r.height / 2)))
      .map(({ i }) => i),
  );
  return idx.slice(0, count).map((i) => cards.nth(i));
}

test.describe('Geisterklick am Handy (D1)', { tag: ['@mobile', '@navigation', '@handy'] }, () => {
  test('ein Tipp auf ein Kasterl öffnet nur die Details: Kategorie, Woche und Tag bleiben (vorher traf der Klick den neuen Schirm)', async ({ page }) => {
    await gotoReady(page, '/');
    const picks = await mobileCardsOnScreen(page, 3);
    expect(picks.length).toBe(3);
    for (const card of picks) {
      const label = (await card.getAttribute('aria-label'))!;
      const category = label.split(', ').pop()!;
      const box = await boxOf(card);
      await tapLocator(page, card, 0.3, 0.5);
      await expectAddress(page, /^\/item\/it-[\w-]+$/);
      const id = pathAndSearch(page).split('/').pop()!;
      await page.waitForTimeout(500);
      // die aktive Kategorie im Detail ist die des Kasterls; die Woche ist KW 41
      await expect(page.locator('[role="button"][aria-pressed="true"]').filter({ visible: true }).filter({ hasText: category })).toHaveCount(1);
      await expect(page.getByText(/^KW 41 ·/).filter({ visible: true }).first()).toBeVisible();
      await tapLocator(page, closeButton(page));
      await expectAddress(page, '/');
      // an derselben Stelle liegt dasselbe Kasterl mit derselben Beschriftung (Tag, Zeit, Kategorie) – Titel kommen im Seed
      // mehrfach vor, am Touch tragen Handy-Kasterl kein data-itemid
      const afterLabel = await page.evaluate(
        ({ x, y }) => document.elementFromPoint(x, y)?.closest('[role="button"][aria-label]')?.getAttribute('aria-label') ?? null,
        { x: box.x + box.width * 0.3, y: box.y + box.height / 2 },
      );
      expect(afterLabel, `Kasterl unverändert (${id})`).toBe(label);
    }
  });

  test('Rückkehr aus der Details-Route hinterlässt keine Auswahl; Esc schließt die Route', async ({ page }) => {
    await gotoReady(page, '/');
    const [card] = await mobileCardsOnScreen(page, 1);
    await tapLocator(page, card, 0.3, 0.5);
    await expectAddress(page, /^\/item\//);
    await page.goBack();
    await expectAddress(page, '/');
    await expect(page.locator('[aria-label*="ausgewählt"]').filter({ visible: true })).toHaveCount(0);
    // Esc auf der Route wirkt wie Schließen
    await tapLocator(page, card, 0.3, 0.5);
    await expectAddress(page, /^\/item\//);
    await page.keyboard.press('Escape');
    await expectAddress(page, '/');
    expect(pathAndSearch(page)).toBe('/');
  });

  test('Kalender: Rückkehr aus der Details-Route lässt keinen Block ausgewählt, der nächste Tipp auf freie Fläche legt an', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const block = await onScreen(page.locator('[data-calpage="current"] [data-itemid][role="button"]').filter({ visible: true }), { inset: { top: 160, bottom: 120 } });
    await tapLocator(page, block);
    // am Touch kann der erste Tipp auf einen Uhrzeit-Block nur die Griffe zeigen: dann ein zweiter
    if (!/^\/item\//.test(pathAndSearch(page))) {
      await page.waitForTimeout(400);
      if (!/^\/item\//.test(pathAndSearch(page))) await tapLocator(page, block);
    }
    await expectAddress(page, /^\/item\//);
    await page.goBack();
    await expectAddress(page, '/calendar');
    await expect(page.locator('[data-calpage="current"] [aria-label*="ausgewählt"]').filter({ visible: true })).toHaveCount(0);
    await expect(page.locator('[data-calpage="current"] [aria-label="Ende ändern"]').filter({ visible: true })).toHaveCount(0);
  });
});

// ── iPad hoch (820 × 1180, Touch): Details als Route ──

// r12s/p10 (Anforderung 1a, E-06 A): 820 px zeigt die Details
// als Overlay statt als Route (seit r13-g5 rechts, vorher links) – die Geisterklick-Fälle laufen gegen das Overlay; die Schonfrist
// der Route prüft das Handy
// r14-sl1 (E19, L-78): since then the board's details stand beside it (on the left by default, BM-06): opening and closing order
// the board anew once – the cases wait for that one new order and then ask that nothing moves any more and that the board stands as
// before the details opened (überholt: the overlay over a board that never moved)
test.describe('iPad hoch: Details-Leiste ohne Geisterklick, Board steht nach dem Schließen (r12s/p10, vorher Route)', { tag: ['@tablet', '@navigation', '@details'] }, () => {
  test.use({ viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true });
  const side = (page: Page) => page.locator('[data-tabscene="active"] [data-side="details"]');
  /** The panel has glided out and the board's one new order stands: two equal readings of every card 100 ms apart. */
  async function boardStands(page: Page): Promise<void> {
    await expect(side(page)).toHaveAttribute('data-sidestate', 'closed');
    let last = '';
    await expect
      .poll(async () => {
        const now = JSON.stringify(await cardRects(page));
        const still = now === last;
        last = now;
        return still;
      }, { message: 'the board stands', intervals: [100] })
      .toBe(true);
  }

  test('Tipp auf Kasterl unter der Tag-Leiste der Details: der Tag bleibt, nichts ändert sich', async ({ page }) => {
    await gotoReady(page, '/');
    const cards = page.locator('[data-itemid]').filter({ visible: true });
    // Kasterl, deren Mitte auf Höhe von Tag-Chips und Zeit-Segmenten der Details liegt (y 270–460)
    const indices = await cards.evaluateAll((els) =>
      els
        .map((el, i) => ({ i, r: el.getBoundingClientRect() }))
        .filter(({ r }) => r.y + r.height / 2 > 270 && r.y + r.height / 2 < 460 && r.x > 60)
        .slice(0, 3)
        .map(({ i }) => i),
    );
    expect(indices.length).toBeGreaterThan(0);
    const targets = [];
    for (const i of indices) targets.push({ id: (await cards.nth(i).getAttribute('data-itemid'))!, label: (await cards.nth(i).getAttribute('aria-label'))! });
    for (const { id, label } of targets) {
      const card = page.locator(`[data-itemid="${id}"]`).filter({ visible: true }).first();
      await tapLocator(page, card);
      await expectAddress(page, `/?item=${id}`);
      await page.waitForTimeout(400);
      await tapLocator(page, closeButton(page));
      await expectAddress(page, '/');
      await boardStands(page);
      // Tag, Zeit und Kategorie stehen in der Beschriftung des Kasterls – sie ist nach dem Tipp dieselbe
      await expect(card, `unverändert: ${label}`).toHaveAttribute('aria-label', label.replace(/, ausgewählt$/, ''));
    }
  });

  test('nach dem Schließen der Details bewegt sich das Board nicht (kein Nachfedern, kein Scroll-Sprung)', async ({ page }) => {
    await gotoReady(page, '/');
    await page.waitForTimeout(800);
    const scrollBefore = await boardScroll(page);
    const before = await cardRects(page);
    const card = await onScreen(page.locator('[data-itemid]'), { inset: { top: 200, bottom: 200 } });
    await tapLocator(page, card);
    await expectAddress(page, /^\/\?item=/);
    await page.waitForTimeout(300);
    await tapLocator(page, closeButton(page));
    await expectAddress(page, '/');
    await boardStands(page);
    for (let i = 0; i < 16; i++) {
      const now = await cardRects(page);
      for (const [id, rect] of Object.entries(before)) if (now[id] !== undefined) expect(now[id], `${id} nach ${i * 50} ms`).toBe(rect);
      await page.waitForTimeout(50);
    }
    const scrollAfter = await boardScroll(page);
    expect(scrollAfter.tagged, 'Board nicht neu montiert').toBe(true);
    expect(scrollAfter.top).toBe(scrollBefore.top);
  });
});

// The route (now only on the phone, r12s/p10) takes no tap in its first 300 ms – the second finger of a quick double tap
test.describe('Handy: Details-Route ohne Geisterklick', { tag: ['@mobile', '@navigation', '@details', '@handy'] }, () => {
  test('die Details-Route nimmt in den ersten 300 ms keinen Tipp an (zweiter Tipp eines Doppeltipps), danach normal', async ({ page }) => {
    await gotoReady(page, '/');
    // phone cards carry no data-itemid at the touch: a button with a card title is a card (r14-ks: no grip any more)
    const card = await onScreen(page.locator('[data-mpage="2026-W41"] [role="button"]:has([data-cardtitle])'), { inset: { top: 200, bottom: 200 } });
    await tapLocator(page, card, 0.3);
    await page.waitForFunction(() => location.pathname.startsWith('/item/'));
    // ein nicht gewählter Wochentag der Details – ein Tipp darauf setzt den Tag
    const chip = await page.evaluate(() => {
      const el = [...document.querySelectorAll<HTMLElement>('[role="button"][aria-pressed="false"]')].find(
        // r12c/p18: the day segment has two lines – the weekday and the number („Mo19“, at the month change „So1.11.“)
        (e) => !e.closest('[data-tabscene]') && /^(Mo|Di|Mi|Do|Fr|Sa|So)\d{1,2}(\.\d{1,2}\.)?$/.test((e.textContent ?? '').trim()),
      );
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2, name: (el.textContent ?? '').trim() };
    });
    expect(chip, 'Wochentag-Chip in den Details').not.toBeNull();
    // the chip by its name, wherever it stands now: the route still glides in during the first taps (P10-B9 – read once, the
    // place was 32 px off after the glide and the second tap hit „kein Tag“)
    const chipNow = () =>
      page.evaluate((name) => {
        const el = [...document.querySelectorAll<HTMLElement>('[role="button"][aria-pressed]')].find((e) => !e.closest('[data-tabscene]') && (e.textContent ?? '').trim() === name)!;
        const r = el.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2, pressed: el.getAttribute('aria-pressed') };
      }, chip!.name);
    await tap(page, chip!.x, chip!.y); // noch in der Schonfrist (der zweite Finger eines schnellen Doppeltipps)
    await page.waitForTimeout(450);
    expect((await chipNow()).pressed, `früher Tipp auf ${chip!.name} ändert nichts`).toBe('false');
    // the route stands: the chip's place twice the same
    await expect.poll(async () => { const a = await chipNow(); await page.waitForTimeout(50); const b = await chipNow(); return Math.abs(a.x - b.x) + Math.abs(a.y - b.y); }).toBeLessThan(0.5);
    const settled = await chipNow();
    await tap(page, settled.x, settled.y);
    await expect.poll(async () => (await chipNow()).pressed, { message: 'danach wirkt der Tipp' }).toBe('true');
  });
});

// ── iPad quer (1180 × 820, Touch): Details als Overlay ──

test.describe('iPad quer: Tipp öffnet die Details und sie bleiben offen', { tag: ['@tablet', '@navigation', '@details'] }, () => {
  // r13-kl1 (KL1-E6): these cases use the board’s details on the right as their setting (left: leiste-seite.spec.ts)
  test.beforeEach(async ({ page }) => {
    await boardPanelRight(page);
  });
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true });

  // R13-G5-B7 (r13-g6, Anf. 4; N083/V408): the overlay stands on the right since r13-g5 – the cards beside it are the ones
  // left of its 320 px (before: right of it, „Spalte 2–4“ beside the overlay on the left); a covered card would be edited in the
  // details' title (G5-E4), which is not this case
  test('Kasterl neben dem Overlay (links davon): der Geisterklick schließt das eben geöffnete Overlay nicht', async ({ page }) => {
    await gotoReady(page, '/');
    const cards = page.locator('[data-itemid]').filter({ visible: true });
    const picks = await cards.evaluateAll((els) => {
      const out: number[] = [];
      const seen = new Set<number>();
      els.forEach((el, i) => {
        const r = el.getBoundingClientRect();
        const col = Math.floor(r.x / 260);
        if (r.x > 60 && r.right < innerWidth - 340 && r.y > 200 && r.bottom < innerHeight - 80 && !seen.has(col)) {
          seen.add(col);
          out.push(i);
        }
      });
      return out.slice(0, 3);
    });
    expect(picks.length).toBeGreaterThan(0);
    for (const i of picks) {
      const card = cards.nth(i);
      const id = await card.getAttribute('data-itemid');
      await tapLocator(page, card);
      await page.waitForTimeout(900);
      await expect(page.getByRole('button', { name: 'Schließen', exact: true }), `Details offen nach Tipp auf ${id}`).toBeVisible();
      await expectAddress(page, `/?item=${id}`);
      // r12s/p10 (N024): the tap also opened the title in the card – the first Esc ends that edit, the second closes
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await expect(page.getByRole('button', { name: 'Schließen', exact: true })).toHaveCount(0);
    }
  });

  test('Kopfzeile am Touch: alle Bedienziele mindestens 44 × 44 px (D7)', async ({ page }) => {
    await gotoReady(page, '/');
    const small = await page.evaluate(() => {
      const bar = [...document.querySelectorAll('[role="toolbar"][aria-label="Kopfzeile"]')].find((b) => !b.closest('[data-tabscene="hidden"]'))!;
      return [...bar.querySelectorAll('[role="button"]')]
        .map((el) => ({ name: el.getAttribute('aria-label') || el.textContent, r: el.getBoundingClientRect() }))
        .filter(({ r }) => r.width < 44 || r.height < 44)
        .map(({ name, r }) => `${name} ${Math.round(r.width)}×${Math.round(r.height)}`);
    });
    expect(small).toEqual([]);
    await avatar(page).click();
    const rows = await page.getByRole('menuitem').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
    expect(Math.min(...rows)).toBeGreaterThanOrEqual(44);
  });
});
