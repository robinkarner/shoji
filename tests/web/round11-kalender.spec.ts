// Runde 11, Kalender (Prüfung 11, Entscheidungen D4–D7, D14, D15): erstes Bild = endgültiges Bild beim Wechsel in den Kalender,
// Schalter sofort / Inhalt aufgeschoben, Tipp ohne Zeitgrenze mit Druck-Zustand, frisch angelegte Blöcke reagieren, Tipp daneben
// beendet nur die Bearbeitung, Rand-Blättern über mehrere Seiten, Touch-Ziele ≥ 44 px, lesbare Titel in schmalen Spalten.
// Touch über CDP Input.dispatchTouchEvent (wie fixtures.ts touchDrag).

import type { Locator, Page } from '@playwright/test';

import { ansicht, kalenderModus } from './ansicht';
import { boxOf, expect, gotoReady, holdPointOf, holdUntilLifted, type Point, test, timingBound, TIMING_TWINS } from './fixtures';
import { anlegenAmOrt, geist, geistArt } from './kalenderFlaeche';

const CUR = '[data-calpage="current"]';
const inlineInput = (page: Page) => page.getByRole('textbox', { name: 'Titel bearbeiten' });

/** Mitte der Tagesspalte (Kopf „Mi 7“ usw.) auf der sichtbaren Seite. */
async function dayCenterX(page: Page, label: string): Promise<number> {
  const b = await boxOf(page.locator(CUR).locator(`[aria-label="${label}"]`));
  return b.x + b.width / 2;
}

/** y-Mitte eines Achs-Labels („10:00“) der Stunden-Achse. */
async function hourY(page: Page, hour: string): Promise<number> {
  const b = await boxOf(page.getByText(hour, { exact: true }).first());
  return b.y + b.height / 2;
}

/** Freie Stelle (kein Block, kein Griff) in der Tagesspalte bei der ersten passenden der Uhrzeiten, im Bild. */
async function freeSpot(page: Page, dayLabel: string, hours: string[]): Promise<Point> {
  const x = await dayCenterX(page, dayLabel);
  const vh = page.viewportSize()!.height;
  for (const h of hours) {
    const y = (await hourY(page, h)) + 6;
    if (y < 200 || y > vh - 20) continue;
    const free = await page.evaluate(
      ({ px, py }) => {
        const el = document.elementFromPoint(px, py);
        // r14-al2 (E51), r14-ak (E62): beside the chosen place's ring and bar too (a tap on them keeps it)
        return !!el && !el.closest("[data-itemid]") && !el.closest("[data-createspot], [data-createring]") &&!el.closest("[aria-label=\"Ende ändern\"], [aria-label=\"Beginn ändern\"]");
      },
      { px: x, py: y },
    );
    if (free) return { x, y };
  }
  throw new Error(`keine freie Stelle in ${dayLabel}`);
}

/** Touch-Druck per CDP: drücken, `holdMs` halten, loslassen (ohne Bewegung). */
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

/**
 * r13-kd4 (KD-E7 A, KD4-E3): at the touch the first tap into the void only shows the preview („+ Termin 11:00“, „+ Aufgabe ·
 * Ganztägig“), a tap on it creates (before: the first tap created).
 */
// r14-al2 (E51; L-78 with N283): the first tap sets the ghost with „Aufgabe“ and „Termin“ – the second tap on the kind that fits the
// place creates (before: a tap on the preview)
async function touchCreate(page: Page, at: Point): Promise<void> {
  await touchPress(page, at);
  // r14-ak (E62): the bar with the kinds stands in a layer of its own, no longer in the day
  await expect(geist(page)).toBeVisible();
  // beyond the double-tap window: a tap of its own
  await page.waitForTimeout(450);
  await touchPress(page, await centerOfBox(geistArt(page)));
}

/**
 * Double tap per CDP in one session: two presses of `holdMs`, `pauseMs` apart. The app counts from the first release to the second
 * (DOUBLE_TAP_MS 350 ms); each CDP touch event comes back only after the page has handled it (the first tap's render opens the
 * card). Measured with a pause of 180 ms: about 320 ms from release to release at rest, even in one session (two touchPress
 * calls add a CDP session each) – under the load of a full suite past 350 ms, and the second tap counted as a new single tap.
 * 100 ms is a quick human double tap and leaves the window its margin.
 */
async function touchDoubleTap(page: Page, at: Point, holdMs = 50, pauseMs = 100): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  try {
    for (let i = 0; i < 2; i++) {
      if (i > 0) await page.waitForTimeout(pauseMs);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y, id: 1 }] });
      await page.waitForTimeout(holdMs);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }
  } finally {
    await cdp.detach();
  }
}

/** Stunden-Raster einschalten (Kopfzeilen-Reiter am Desktop, Knopf im Kalenderkopf am Handy) und auf den Tagesbeginn warten. */
async function showHours(page: Page, _touch = false): Promise<void> {
  // r14-ka1 (requirement 5; L-78): in the head where it has room, on the phone in the menu „Ansicht“ (kalenderModus taps at the touch)
  await kalenderModus(page, 'Stunden');
  await expect(page.getByText('10:00', { exact: true }).first()).toBeVisible();
  await page.waitForTimeout(500);
}

async function centerOfBox(loc: Locator): Promise<Point> {
  const b = await boxOf(loc);
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

/** Lage des ersten Zeitband-Labels (Achse) je Bild ab jetzt, `ms` lang – für „kein Lagewechsel nach dem ersten Bild“. */
async function startBandProbe(page: Page, ms: number): Promise<void> {
  await page.evaluate((dur) => {
    const w = window as unknown as { __bands: number[][]; __bandsDone: boolean };
    w.__bands = [];
    w.__bandsDone = false;
    const t0 = performance.now();
    const loop = () => {
      const band = document.querySelector('[aria-label$="– bearbeiten"]');
      const sec = document.querySelector('[data-calpage="current"] [aria-label="Vormittag"]');
      if (band && sec) {
        const b = band.getBoundingClientRect();
        const s = sec.getBoundingClientRect();
        if (b.height > 0) w.__bands.push([Math.round(b.top), Math.round(b.height), Math.round(s.height), Math.round(s.width)]);
      }
      if (performance.now() - t0 < dur) requestAnimationFrame(loop);
      else w.__bandsDone = true;
    };
    requestAnimationFrame(loop);
  }, ms);
}

async function bandFrames(page: Page): Promise<number[][]> {
  await page.waitForFunction(() => (window as unknown as { __bandsDone: boolean }).__bandsDone);
  return page.evaluate(() => (window as unknown as { __bands: number[][] }).__bands);
}

// ---------------------------------------------------------------------------------------------------------------------------
// D14: Kalender-Montage ohne Sprung
// ---------------------------------------------------------------------------------------------------------------------------

test.describe('Kalender öffnen: erstes Bild = endgültiges Bild (D14)', { tag: ['@desktop', '@kalender'] }, () => {
  for (const vp of [
    { width: 1440, height: 900 },
    { width: 1920, height: 1080 },
  ]) {
    for (const twin of TIMING_TWINS) test(twin.title(`Wochenboard → Kalender bei ${vp.width} × ${vp.height}: Bänder stehen ab dem ersten Bild in voller Höhe`), twin.details(), async ({ page }) => {
      await page.setViewportSize(vp);
      await gotoReady(page, '/');
      await startBandProbe(page, 1200);
      await ansicht(page, 'Kalender');
      const frames = await bandFrames(page);
      expect(frames.length, 'Kalender erscheint im Messfenster').toBeGreaterThan(timingBound(5, 0));
      const distinct = [...new Set(frames.map((f) => f.join(',')))];
      // vorher: 169 → 248 px Bandhöhe über ≈ 230 ms (Übergang von der 600-px-Schätzung auf die Seitenhöhe)
      expect(distinct, 'Band- und Abschnittslage ändert sich nach dem ersten Bild nicht').toHaveLength(1);
      // der Körper füllt die Seite: das letzte Band endet nahe am unteren Rand
      const last = await boxOf(page.locator('[aria-label^="Abendaktivität, "][aria-label$=" – bearbeiten"]'));
      expect(vp.height - (last.y + last.height)).toBeLessThan(40);
    });
  }

  test('Stunden-Raster: der erste Bild steht schon auf dem Tagesbeginn (kein Nachscrollen)', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await showHours(page);
    await ansicht(page, 'Wochenboard');
    await page.waitForTimeout(600);
    await page.evaluate(() => {
      const w = window as unknown as { __axis: number[]; __axisDone: boolean };
      w.__axis = [];
      w.__axisDone = false;
      const t0 = performance.now();
      const loop = () => {
        const label = [...document.querySelectorAll('[data-calpage="current"]')].length ? [...document.querySelectorAll('div')].find((d) => d.textContent === '08:00' && d.childElementCount === 0) : undefined;
        if (label) {
          const r = label.getBoundingClientRect();
          if (r.height > 0) w.__axis.push(Math.round(r.top));
        }
        if (performance.now() - t0 < 900) requestAnimationFrame(loop);
        else w.__axisDone = true;
      };
      requestAnimationFrame(loop);
    });
    await ansicht(page, 'Kalender');
    await page.waitForFunction(() => (window as unknown as { __axisDone: boolean }).__axisDone);
    const tops = await page.evaluate(() => (window as unknown as { __axis: number[] }).__axis);
    expect(tops.length).toBeGreaterThan(3);
    expect([...new Set(tops)], '08:00 bleibt ab dem ersten Bild an seiner Stelle').toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// D15: Schalter sofort, Inhalt aufgeschoben, Nachbarseiten in Stufen
// ---------------------------------------------------------------------------------------------------------------------------

test.describe('Kalender: Ansicht und Modus umschalten (D15)', { tag: ['@desktop', '@kalender'] }, () => {
  test('3 Tage → Woche: der Schalter steht sofort, die Woche erscheint, die Nachbarwochen folgen nach', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await page.getByRole('button', { name: '3 Tage', exact: true }).click();
    await expect(page.locator(CUR).locator('[aria-label="So 11"]')).toBeVisible();
    await page.getByRole('button', { name: 'Woche', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Woche', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator(CUR).locator('[aria-label="Mo 5"]')).toBeVisible();
    // Nachbarseiten (verborgen) sind nach den Stufen wieder montiert: Vor- und Folgewoche
    await expect(page.locator('[data-calpage="near"] [aria-label="Mo 12"]').first()).toBeAttached();
    await expect(page.locator('[data-calpage="near"] [aria-label="Mo 28"]').first()).toBeAttached();
    // die Spur blieb stehen: die aktuelle Woche liegt im Bild (nicht eine Seite daneben)
    const head = await boxOf(page.locator(CUR).locator('[aria-label="Mo 5"]'));
    expect(head.x).toBeGreaterThan(0);
    expect(head.x).toBeLessThan(1440);
  });

  test('nach dem Blättern Ansicht wechseln: die neue Ansicht zeigt den Anker sofort im Bild', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await page.getByRole('button', { name: 'Woche vor', exact: true }).click();
    await page.getByRole('button', { name: 'Woche vor', exact: true }).click();
    await expect(page.locator(CUR).locator('[aria-label="Mo 19"]')).toBeVisible();
    await page.getByRole('button', { name: 'Tag', exact: true }).click();
    const day = page.locator(CUR).locator('[aria-label="Fr 23"]');
    await expect(day).toBeVisible();
    const b = await boxOf(day);
    expect(b.x, 'Tag liegt im sichtbaren Ausschnitt').toBeGreaterThan(0);
    expect(b.x + b.width).toBeLessThanOrEqual(1440);
  });

  test('Zeitbereiche ↔ Stunden: Raster wechselt, beim Zurückschalten stehen die Bänder wieder', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await showHours(page);
    await expect(page.locator('[aria-label$="– bearbeiten"]')).toHaveCount(0);
    await page.getByRole('button', { name: 'Zeitbereiche anzeigen' }).first().click();
    await expect(page.locator('[aria-label^="Vormittag, "][aria-label$=" – bearbeiten"]')).toBeVisible();
    await expect(page.locator(CUR).locator('[aria-label="Vormittag"]').first()).toBeVisible();
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// Anlegen per Klick (D6, Kalender-Teil) und Tipp ohne Zeitgrenze (D4) – Maus
// ---------------------------------------------------------------------------------------------------------------------------

test.describe('Kalender: Anlegen und Wegklicken (D6)', { tag: ['@desktop', '@kalender'] }, () => {
  test('Klick daneben beendet nur die Bearbeitung: es entsteht kein zweites Element', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await showHours(page);
    // r13-kd4 (KD4-E1, KD-E5 A): a click into the grid creates „Neuer Termin“ (before „Neues Element“); it opens the card too –
    // the click beside ends title and card and creates nothing (D6)
    const fresh = page.locator('[aria-label^="Neuer Termin, "]');
    const before = await fresh.count();
    const x = await dayCenterX(page, 'Mi 7');
    // r14-al2 (E51; L-78 with N283): the click chooses the place, „Termin“ creates
    await anlegenAmOrt(page, { x, y: (await hourY(page, '12:00')) + 6 });
    await expect(inlineInput(page)).toBeFocused();
    // ohne zu tippen woanders auf freie Fläche – r13-kd4: neben der Karte, die beim Anlegen aufgeht (ein Klick in sie beendet nur
    // das Schreiben, die Karte bleibt)
    const y15 = (await hourY(page, '15:00')) + 6;
    const awayX = await page.evaluate(
      ({ xs, py }) => xs.find((px) => !!document.elementFromPoint(px, py)?.closest('[data-calfree]')),
      { xs: [x - 150, x + 150, x - 300, x + 300].filter((v) => v > 80 && v < 1400), py: y15 },
    );
    expect(awayX, 'eine freie Stelle neben der Karte').toBeDefined();
    await page.mouse.click(awayX!, y15);
    await page.waitForTimeout(400);
    await expect(inlineInput(page)).toHaveCount(0);
    expect(await fresh.count(), 'höchstens das eine, eben angelegte Element (unverändert wird es verworfen)').toBeLessThanOrEqual(before + 1);
    // der nächste Klick wählt wieder die Fläche, „Termin“ legt an
    await anlegenAmOrt(page, { x, y: (await hourY(page, '16:00')) + 6 });
    await expect(inlineInput(page)).toBeFocused();
  });

  // r13-kd3 (V429): as on the board (r12s/p10) the click on another block saves the running title and acts at once – it selects
  // that block, its card and its title open (before: the click only ended the edit)
  test('Klick auf einen anderen Block während der Bearbeitung speichert sie und wählt ihn wie im Board (Titel offen, keine Leiste)', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await showHours(page);
    const x = await dayCenterX(page, 'Mi 7');
    await anlegenAmOrt(page, { x, y: (await hourY(page, '09:00')) + 6 });
    await expect(inlineInput(page)).toBeFocused();
    await page.keyboard.type('Erster');
    const other = page.locator(CUR).locator('[data-itemid]:not([aria-label^="Erster"])').first();
    await other.scrollIntoViewIfNeeded();
    const otherId = (await other.getAttribute('data-itemid'))!;
    await other.click();
    await expect(page.locator(CUR).locator(`[data-itemid="${otherId}"] textarea`)).toBeFocused();
    await expect(page.locator(CUR).locator('[aria-label^="Erster, Termin, 09:00–10:00"]')).toBeVisible();
    await expect(page.locator(`[data-tabscene="active"] [data-detailcard="${otherId}"]`)).toBeVisible();
    await page.waitForTimeout(500);
    await expect(page.getByRole('button', { name: 'Schließen', exact: true }), 'keine Leiste: die Karte des anderen Blocks').toHaveCount(0);
  });

  // r13-kd4 (KD4-E1): a new appointment reads „Neuer Termin“ (before „Neues Element“)
  test('frisch angelegt: „Neuer Termin“ ist markiert, Tippen ersetzt es (D6)', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await showHours(page);
    const spot = await freeSpot(page, 'Do 8', ['10:00', '11:00', '14:00', '15:00', '09:00']);
    await anlegenAmOrt(page, spot);
    await expect(inlineInput(page)).toBeFocused();
    await page.keyboard.type('Zahnarzt');
    await page.keyboard.press('Enter');
    await expect(page.locator(CUR).locator('[aria-label^="Zahnarzt, "]')).toBeVisible();
    await expect(page.locator(CUR).locator('[aria-label^="Neuer TerminZahnarzt"]')).toHaveCount(0);
  });

  test('langer Klick (600 ms, ohne Bewegung) auf einen Block wählt aus (D4)', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const block = page.locator(CUR).locator('[data-itemid]').first();
    const c = await centerOfBox(block);
    await page.mouse.move(c.x, c.y);
    await page.mouse.down();
    await page.waitForTimeout(600);
    await page.mouse.up();
    await expect(block).toHaveAttribute('data-selected', 'true');
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// Rand-Blättern über mehrere Seiten (desk-kalender-rand-drop-verloren)
// ---------------------------------------------------------------------------------------------------------------------------

test.describe('Kalender: Rand-Verweilen', { tag: ['@desktop', '@kalender'] }, () => {
  // r12c2/p15-tempo (Anf. 8): the case runs in the @timing runs alone. r14-gf3 (GF3 requirement 2, Robin N215-2): one flip per
  // visit of the edge – two weeks are two visits (before: two dwells while the pointer stayed, and the test had to leave the edge
  // right after the second)
  test('zwei Besuche am Rand, dann Drop: das Element landet zwei Wochen weiter', { tag: '@timing' }, async ({ page }) => {
    await gotoReady(page, '/calendar');
    await showHours(page);
    const x = await dayCenterX(page, 'Mi 7');
    await anlegenAmOrt(page, { x, y: (await hourY(page, '10:00')) + 6 });
    await expect(inlineInput(page)).toBeFocused();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('Randtest');
    await page.keyboard.press('Enter');
    const block = page.locator(CUR).locator('[aria-label^="Randtest, Termin, 10:00–11:00"]');
    await expect(block).toBeVisible();
    const b = await boxOf(block);
    const from = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    const vp = page.viewportSize()!;
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let i = 1; i <= 15; i++) {
      await page.mouse.move(from.x + ((vp.width - 4 - from.x) * i) / 15, from.y);
      await page.waitForTimeout(16);
    }
    // erster Besuch: am Rand verweilen, bis eine Woche weiter geblättert ist (KW 42: Mo 12) – dann bleibt der Rand verbraucht;
    // aus der Rand-Zone (24 px) heraus und wieder hinein: der zweite Besuch blättert in KW 43 (Mo 19)
    await page.waitForFunction((cur) => !!document.querySelector(`${cur} [aria-label="Mo 12"]`), CUR, { polling: 'raf', timeout: 4000 });
    const start = { x: vp.width - 80, y: from.y };
    await page.mouse.move(start.x, start.y);
    await page.waitForTimeout(100);
    await page.mouse.move(vp.width - 4, from.y);
    await page.waitForFunction((cur) => !!document.querySelector(`${cur} [aria-label="Mo 19"]`), CUR, { polling: 'raf', timeout: 4000 });
    // a third week never comes while the pointer rests there
    await page.waitForTimeout(800);
    await page.mouse.move(start.x, start.y);
    await expect(page.locator(CUR).locator('[aria-label="Mo 19"]'), 'genau zwei Wochen geblättert').toBeVisible();
    // zur Do-Spalte der neuen Woche
    const thu = await dayCenterX(page, 'Do 22');
    const steps = 15;
    for (let i = 1; i <= steps; i++) {
      await page.mouse.move(start.x + ((thu - start.x) * i) / steps, from.y);
      await page.waitForTimeout(16);
    }
    await expect(page.getByText(/^Do 22\. · \d\d:\d\d–\d\d:\d\d$/)).toBeVisible();
    await page.waitForTimeout(300);
    await page.mouse.up();
    await expect(page.getByRole('alert')).toContainText('Uhrzeit gesetzt');
    await expect(page.locator(CUR).locator('[aria-label^="Randtest, "]')).toBeVisible();
    await expect(page.locator(CUR).locator('[aria-label="Do 22"]')).toBeVisible();
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// Ablage-Chip, „+ Bereich“ (Desktop)
// ---------------------------------------------------------------------------------------------------------------------------

test.describe('Kalender: Ablage und Zeitbereiche (Desktop)', { tag: ['@desktop', '@kalender'] }, () => {
  // r13-kd3 (V429, KD-E3 A): one click on a chip opens its detail card and its title in the chip, as on the board (before r13-kd3
  // the double click wrote it in the card, the chip had no field)
  test('Klick auf einen Ablage-Chip öffnet die Detailkarte und den Titel im Chip und lässt die Auswahl stehen', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const chip = page.locator('[aria-label$=", Ablage"]').first();
    const id = (await chip.getAttribute('data-itemid'))!;
    await chip.click();
    const card = page.locator('[data-tabscene="active"] [data-detailcard]');
    // r14-bg (E31, N237; L-78: the X's name before „Karte schließen“)
    await expect(card.getByRole('button', { name: 'Detailkarte schließen', exact: true })).toBeVisible();
    const field = page.locator(`[data-tabscene="active"] [data-itemid="${id}"] textarea`);
    await expect(field).toBeFocused();
    await page.waitForTimeout(500);
    await expect(field).toBeFocused();
    await expect(card.locator('textarea, input'), 'kein Titelfeld in der Karte').toHaveCount(0);
  });

  // r14-ka1 (E12, Attrappe A „+ Bereich am Ende des Streifens“; L-78): until then „+ Bereich“ stood in the date bar's axis cell.
  // Nachbesserung R14-KA1-B1 (grobes Kriterium (d) „Blöcke wie vorher“; L-78) with R14-KL-B2: the bands fill the window as before
  // and fit it without scrolling (KV-08) – with the mouse the button stands at the strip's head, in the date bar's cell above the
  // strip, as before r14-ka1 (now a 28-px „+“ in the strip's 36 px)
  test('„+ Bereich“ steht mit der Maus in der Achszelle über dem Streifen und ist ohne Scrollen im Bild; die Bänder füllen das Fenster', async ({ page }) => {
    await page.setViewportSize({ width: 1180, height: 820 });
    await gotoReady(page, '/calendar');
    const add = page.getByRole('button', { name: 'Zeitbereich hinzufügen' });
    const lastBand = await boxOf(page.locator('[aria-label^="Abendaktivität, "][aria-label$=" – bearbeiten"]'));
    expect(lastBand.y + lastBand.height, 'the bands reach the window’s foot').toBeGreaterThanOrEqual(820 - 4 - 0.5);
    const b = await boxOf(add);
    expect(b.y).toBeGreaterThan(0);
    // über der Zeitachse (Datumsleiste), nicht unter dem letzten Band
    const firstBand = await boxOf(page.locator('[aria-label^="Vormittag, "][aria-label$=" – bearbeiten"]'));
    expect(b.y + b.height).toBeLessThanOrEqual(firstBand.y);
    await expect(add).toBeInViewport();
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// Handy (390 × 844, Touch)
// ---------------------------------------------------------------------------------------------------------------------------

test.describe('Kalender am Handy (Touch)', { tag: ['@mobile', '@kalender', '@handy'] }, () => {
  test('frisch angelegter Block: erster Tipp zeigt die Griffe, auch nach der Titelbearbeitung', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await showHours(page, true);
    const x = await dayCenterX(page, 'Fr 9, heute');
    await touchCreate(page, { x, y: (await hourY(page, '11:00')) + 6 });
    // r13-kd4 (KV-19): on the phone creating opens the details page with the title marked, as on the board (before: the title in
    // the block); back on the calendar the new block shows its grips at the first tap
    const title = page.getByRole('textbox', { name: 'Titel', exact: true });
    await expect(title).toBeFocused();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('Zahnarzt');
    await page.goBack();
    const block = page.locator(CUR).locator('[aria-label^="Zahnarzt, Termin, 11:00–12:00"]');
    await expect(block).toBeVisible();
    await page.waitForTimeout(600);
    await touchPress(page, await centerOfBox(block));
    await expect(block).toHaveAttribute('data-selected', 'true');
    await expect(page.locator(CUR).locator('[aria-label="Ende ändern"] > *')).toHaveCount(1);
  });

  // r14-ks (E22, ADR 0024; L-78): the block lifts by the hold in the mobile web as natively – let go without a target the lift is a
  // cancel (r14-gf3, E1, N215-3), nothing chosen; before the body only tapped there and the long tap chose it (D4). A tap chooses.
  // r14-mt (E26, Robin N235; L-78): let go without a move the block's menu opens beside it – it is closed before the tap
  test('langer Tipp (600 ms) ohne Bewegung hebt den Block, losgelassen ein Abbruch – nichts gewählt, das Menü des Blocks (E26); ein Tipp wählt aus (D4)', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await showHours(page, true);
    const block = page.locator(CUR).locator('[data-itemid][aria-label*="–"]').first();
    await block.scrollIntoViewIfNeeded();
    const before = await boxOf(block);
    await touchPress(page, await centerOfBox(block), 600);
    await page.waitForTimeout(500);
    await expect(block).not.toHaveAttribute('data-selected', 'true');
    await expect(page.getByRole('menu', { name: /^Element:/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu', { name: /^Element:/ })).toHaveCount(0);
    const after = await boxOf(block);
    expect(Math.abs(after.y - before.y) + Math.abs(after.x - before.x), 'back in its place').toBeLessThanOrEqual(1);
    await touchPress(page, await centerOfBox(block));
    await expect(block).toHaveAttribute('data-selected', 'true');
  });

  test('Druck-Zustand: während des Haltens ist der Block leicht kleiner, danach wieder normal (D5)', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const block = page.locator(CUR).locator('[data-itemid]').first();
    const c = await centerOfBox(block);
    const scale = () => block.evaluate((el) => new DOMMatrixReadOnly(getComputedStyle(el).transform === 'none' ? undefined : getComputedStyle(el).transform).a);
    expect(await scale()).toBeCloseTo(1, 2);
    const cdp = await page.context().newCDPSession(page);
    try {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: c.x, y: c.y, id: 1 }] });
      await page.waitForTimeout(220);
      expect(await scale(), 'gedrückt: leicht verkleinert').toBeLessThan(0.995);
      // abbrechen statt loslassen: ein Tipp öffnete am Handy die Details-Route
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    } finally {
      await cdp.detach();
    }
    await expect.poll(scale).toBeCloseTo(1, 2);
  });

  // r13-kd4 (KD-E7 A, KD4-E3, V462): at the touch the first tap into the void only shows the preview „+ Termin 15:00“ (before it
  // created at once and opened the title); a tap beside discards it – nothing is created (D6). Creating: kalender-anlegen.spec.ts
  test('Tipp daneben verwirft die Vorschau des ersten Tipps, legt nichts an', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await showHours(page, true);
    const fresh = page.locator('[aria-label^="Neuer Termin, "], [aria-label^="Neue Aufgabe, "]');
    const before = await fresh.count();
    const first = await freeSpot(page, 'Fr 9, heute', ['15:00', '14:00', '13:00', '11:00']);
    await touchPress(page, first);
    await expect(page.locator('[data-createspot]')).toHaveCount(1);
    await expect(inlineInput(page)).toHaveCount(0);
    const other = await freeSpot(page, 'Fr 9, heute', ['17:00', '16:00', '09:00', '08:00']);
    await touchPress(page, other);
    await page.waitForTimeout(500);
    await expect(page.locator('[data-createspot]')).toHaveCount(0);
    await expect(inlineInput(page)).toHaveCount(0);
    expect(await fresh.count()).toBe(before);
  });

  // r13-gk3 (SPEZ N187 §3.2): „Zeitbereiche bearbeiten …“ is a row of the menu „Ansicht“ (before a button of the bar)
  test('„Zeitbereiche bearbeiten“: das Fenster passt in die Breite, Schließen ist ein 44-px-Ziel', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await touchPress(page, await centerOfBox(page.locator('[data-tabscene="active"] [data-viewmenu]')));
    await touchPress(page, await centerOfBox(page.getByRole('menu', { name: 'Ansicht' }).getByRole('menuitem', { name: 'Zeitbereiche bearbeiten …' })));
    const dialog = page.getByRole('dialog', { name: 'Zeitbereiche' });
    await expect(dialog).toBeVisible();
    const d = await boxOf(dialog);
    expect(d.x).toBeGreaterThanOrEqual(0);
    expect(d.x + d.width).toBeLessThanOrEqual(390);
    const close = await boxOf(dialog.getByRole('button', { name: 'Schließen', exact: true }));
    expect(close.width).toBeGreaterThanOrEqual(44);
    expect(close.height).toBeGreaterThanOrEqual(44);
    // der öffnende Tipp schließt das Fenster nicht über seinen Kompatibilitäts-Klick
    await page.waitForTimeout(400);
    await expect(dialog).toBeVisible();
  });

  // r14-ks (E22, L-78): no block carries a grip any more, selected or not (before: none under 120 px without the selection)
  test('3 Tage: schmale Blöcke zeigen den Titel, kein Block einen Griff', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await touchPress(page, await centerOfBox(page.getByRole('button', { name: '3 Tage', exact: true })));
    await expect(page.locator(CUR).locator('[aria-label="So 11"]')).toBeVisible();
    await page.waitForTimeout(400);
    const withGrip = await page.locator(CUR).locator('[data-itemid]').evaluateAll((els) => els.filter((e) => e.querySelector('[aria-label="Ziehen"]')).length);
    expect(withGrip).toBe(0);
  });

  // r13-kd4 (KD4-E3, KV-19): the phone calendar has the board's floating pair now – the toast stands above it as on the phone board
  // (before: no FAB, the toast 24 px above the edge); creating opens the details page (back to the calendar, then the drop)
  test('Toast im Kalender liegt über dem schwebenden Paar wie im Handy-Board, nicht über den Blöcken', async ({ page }) => {
    await gotoReady(page, '/calendar');
    // r14-ka1 (E14; L-78): the phone starts with three days – the case drags in the day view (its block wide enough for the grip)
    await touchPress(page, await centerOfBox(page.locator('[data-tabscene="active"]').getByRole('button', { name: 'Tag', exact: true })));
    await showHours(page, true);
    const spot = await freeSpot(page, 'Fr 9, heute', ['13:00', '14:00', '15:00', '11:00', '09:00']);
    await touchCreate(page, spot);
    await expect(page.getByRole('textbox', { name: 'Titel', exact: true })).toBeFocused();
    await page.keyboard.type('Toasttest');
    await page.goBack();
    // ein Drop erzeugt einen Undo-Toast: Block nach dem Auswählen gehalten (r14-ks: kein Griff) eine Stunde tiefer
    const block = page.locator(CUR).locator('[aria-label^="Toasttest, "]');
    await touchPress(page, await centerOfBox(block));
    await expect(block).toHaveAttribute('data-selected', 'true');
    const g = await holdPointOf(block);
    const cdp = await page.context().newCDPSession(page);
    try {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: g.x, y: g.y, id: 1 }] });
      expect(await holdUntilLifted(page), 'das Halten hebt den Block').toBe(true);
      for (let i = 1; i <= 12; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: g.x, y: g.y + i * 6, id: 1 }] });
        await page.waitForTimeout(16);
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally {
      await cdp.detach();
    }
    const toast = page.getByRole('alert');
    await expect(toast).toContainText('Uhrzeit gesetzt');
    const t = await boxOf(toast);
    const pair = await boxOf(page.locator('[data-tabscene="active"] [data-createfab="pair"]'));
    expect(t.y + t.height, 'der Toast steht über dem Paar').toBeLessThanOrEqual(pair.y - 8);
    expect(pair.y - (t.y + t.height), 'mit dem Abstand des Handy-Boards (12 px)').toBeLessThan(24);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// iPad hoch (820 × 1180, Touch) und quer (1180 × 820, Touch)
// ---------------------------------------------------------------------------------------------------------------------------

test.describe('Kalender am iPad hoch (Touch)', { tag: ['@mobile', '@kalender', '@handy'] }, () => {
  test.use({ viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true });

  test('Wochen-Navigation und „+ Bereich“ sind 44-px-Ziele', async ({ page }) => {
    await gotoReady(page, '/calendar');
    for (const name of ['Woche zurück', 'Woche vor', 'Zur aktuellen KW', 'Zeitbereich hinzufügen']) {
      const b = await boxOf(page.getByRole('button', { name, exact: true }));
      expect(b.height, `${name} hoch`).toBeGreaterThanOrEqual(43.5);
      expect(b.width, `${name} breit`).toBeGreaterThanOrEqual(43.5);
    }
  });

  // r13-kd3 (V429, V461, KD-E4 B): from 768 px the first tap opens the title in the block as on the board, the double tap writes
  // there (r13-u2 to r13-kd3: in the block's detail card); the field stays focused through the compatibility click (L-41).
  // R14-GF6-G1/B1 (Robin N214-5): the week upright gives a day 99 px – too narrow for a readable field, so the title is written in
  // the card's head right below the block, the block opens no sheet; R14-GF6-B8: the second tap on the own block keeps it writing
  test('Doppeltipp auf einen kurzen Block: der Titel steht im Kopf der Karte im Schreiben und bleibt offen, das Kasterl öffnet kein Blatt', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await showHours(page, true);
    const block = page.locator(CUR).locator('[data-itemid][aria-label*="–"]').first();
    await block.scrollIntoViewIfNeeded();
    const b = await boxOf(block);
    const at = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    const id = await block.getAttribute('data-itemid');
    await touchDoubleTap(page, at);
    const card = page.locator(`[data-tabscene="active"] [data-detailcard="${id}"]`);
    const field = card.locator('[data-cardtitle="field"] textarea');
    await expect(field).toBeFocused();
    await page.waitForTimeout(500);
    await expect(field, 'Kompatibilitäts-Klick nimmt dem Feld nicht den Fokus').toBeFocused();
    await expect(page.locator(CUR).locator(`[data-itemid="${id}"] textarea`), 'kein zweites Feld im Kasterl').toHaveCount(0);
    await expect(page.locator(CUR).locator(`[data-itemid="${id}"] [data-blockedit]`), 'das Kasterl öffnet kein Blatt').toHaveCount(0);
  });

  test('Kanten-Zone der Zeitbereiche: 44 px hoch, ein Tipp öffnet das Bearbeiten-Fenster', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const edge = page.getByLabel('Ende von Vormittag ziehen');
    const e = await boxOf(edge);
    expect(e.height).toBeGreaterThanOrEqual(44);
    await touchPress(page, { x: e.x + e.width / 2, y: e.y + e.height / 2 }, 60);
    await expect(page.getByRole('dialog', { name: /Zeitbereich Vormittag/ })).toBeVisible();
  });

  test('zwei ganztägige Elemente an einem Tag stehen untereinander, jedes mit lesbarer Breite', async ({ page }) => {
    await gotoReady(page, '/calendar');
    // ein zweites ganztägiges Element am Mi 7 anlegen (Tipp in die Ganztägig-Zeile), dann ein drittes
    // r13-gk5 (K3, one name for the all-day row): from 768 px the shared axis is wide enough for „GANZTÄGIG“, below it says „TAG“
    const row = await boxOf(page.getByText(/^(GANZTÄGIG|TAG)$/).first());
    const x = await dayCenterX(page, 'Mi 7');
    for (const title of ['Feiertag A', 'Feiertag B']) {
      await touchCreate(page, { x, y: row.y + row.height / 2 });
      await expect(inlineInput(page)).toBeFocused();
      await page.keyboard.press('Control+a');
      await page.keyboard.type(title);
      await page.keyboard.press('Enter');
      await expect(page.locator(CUR).locator(`[aria-label^="${title}"]`)).toBeVisible();
      // r13-kd4: the new item stays selected with its card (the state after a click) – Esc closes it, the next tap creates again
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
    }
    const a = await boxOf(page.locator(CUR).locator('[aria-label^="Feiertag A"]'));
    const b = await boxOf(page.locator(CUR).locator('[aria-label^="Feiertag B"]'));
    expect(Math.abs(a.x - b.x), 'untereinander').toBeLessThan(2);
    expect(a.width, 'volle Spaltenbreite').toBeGreaterThan(80);
  });
});

test.describe('Kalender am iPad quer (Touch)', { tag: ['@mobile', '@kalender', '@handy'] }, () => {
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true });

  // r14-ka1 (E12, Attrappe A; Nachbesserung R14-KA1-B1; L-78): „+ Bereich“ at the strip's end below the last band, in the pair's room
  // of the scroll content – the bands keep the window's height (before: in the date bar's axis cell, without scrolling).
  // Sammelrunde Los 1.0.2-B (R14-KA1-B7, Robin V098 „+bereich unten nicht im sichtfeld“; L-78): below the last band it lay under the
  // window's edge at rest – now in the date bar's cell above the strip as with the mouse, 44 × 44, seen without scrolling
  test('„+ Bereich“ steht in der Achszelle über dem Streifen, ist ohne Scrollen sichtbar und 44 px groß; ein Tipp legt einen Bereich an', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const add = page.getByRole('button', { name: 'Zeitbereich hinzufügen' });
    await expect(add).toBeInViewport();
    const b = await boxOf(add);
    const firstBand = await boxOf(page.locator('[aria-label^="Vormittag, "][aria-label$=" – bearbeiten"]'));
    expect(b.y + b.height, 'above the bands').toBeLessThanOrEqual(firstBand.y);
    expect(b.y).toBeGreaterThan(0);
    expect(b.height).toBeGreaterThanOrEqual(44);
    expect(b.width).toBeGreaterThanOrEqual(44);
    await touchPress(page, { x: b.x + b.width / 2, y: b.y + b.height / 2 });
    await expect(page.getByRole('alert')).toContainText('Zeitbereich angelegt');
    await expect(page.getByLabel('Name des Zeitbereichs')).toBeVisible();
  });

  // r14-ks (E22, ADR 0024; L-78): the chip lifts by the hold (before the body only tapped and the long tap chose it) – let go in
  // place the lift is a cancel (E1): no card; a tap chooses it and opens its card (r13-u2, U-E7). r14-mt (E26, Robin N235; L-78):
  // let go without a move the chip's menu opens beside it – it is closed before the tap
  test('langer Tipp (500 ms) auf einen Ablage-Chip hebt ihn, losgelassen ein Abbruch ohne Karte, das Menü des Chips (E26); ein Tipp wählt aus', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const chip = page.locator('[aria-label$=", Ablage"]').first();
    // r14-bg (E31, N237; L-78: the X's name before „Karte schließen“)
    const closeCard = page.locator('[data-tabscene="active"] [data-detailcard]').getByRole('button', { name: 'Detailkarte schließen', exact: true });
    await touchPress(page, await centerOfBox(chip), 500);
    await page.waitForTimeout(500);
    await expect(closeCard).toHaveCount(0);
    await expect(page.getByRole('menu', { name: /^Element:/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu', { name: /^Element:/ })).toHaveCount(0);
    await touchPress(page, await centerOfBox(chip));
    await expect(closeCard).toBeVisible();
  });
});
