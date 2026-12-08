// Runde 11, Handy-Board (390 × 844, Touch über CDP): Pager ohne Neuaufbau und mit jedem Tipp (D13, handy-14), langer Druck
// auf den Abschnittstitel öffnet das Spalten-Menü statt still auszublenden (D10, handy-03), das Kasterl scrollt beim Streifen
// und hebt nach dem Halten (handy-13; r14-ks, E22, Robin N236, L-78: am Körper statt am Griff, der Griff ist weg), Tipp-Regel und
// Druck-Rückmeldung (D4, D5), FAB-Menü über dem Toast (handy-11), Touch-Ziele (D7).

import type { CDPSession, Locator, Page } from '@playwright/test';

import { boxOf, CURRENT_WEEK, expect, gotoReady, holdUntilLifted, onScreen, type Point, SEED_COLUMNS, test, timingBound, TIMING_TWINS } from './fixtures';

const W41 = '2026-W41';

async function cdpOf(page: Page): Promise<CDPSession> {
  return page.context().newCDPSession(page);
}

async function touchStart(cdp: CDPSession, p: Point): Promise<void> {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y, id: 1 }] });
}
async function touchMove(cdp: CDPSession, p: Point): Promise<void> {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: p.x, y: p.y, id: 1 }] });
}
async function touchEnd(cdp: CDPSession): Promise<void> {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

/**
 * Finger auflegen, `holdMs` ruhig halten (`lift`: bis das Kasterl gehoben ist, der Geist erscheint – L-42), dann in Schritten à
 * 16 ms nach `to` und loslassen (ohne `to`: an Ort und Stelle).
 */
async function touchGesture(page: Page, from: Point, opts: { holdMs?: number; lift?: boolean; to?: Point; steps?: number; stepMs?: number } = {}): Promise<void> {
  const cdp = await cdpOf(page);
  try {
    await touchStart(cdp, from);
    if (opts.lift) expect(await holdUntilLifted(page), 'das Halten hebt das Kasterl').toBe(true);
    if (opts.holdMs) await page.waitForTimeout(opts.holdMs);
    if (opts.to) {
      const steps = opts.steps ?? 12;
      for (let i = 1; i <= steps; i++) {
        await touchMove(cdp, { x: from.x + ((opts.to.x - from.x) * i) / steps, y: from.y + ((opts.to.y - from.y) * i) / steps });
        await page.waitForTimeout(opts.stepMs ?? 16);
      }
    }
    await touchEnd(cdp);
  } finally {
    await cdp.detach();
  }
}

/** KW-Beschriftung im Wochenkopf (zwischen den Pfeilen; die Wochen-Kanten tragen eigene Labels). */
async function headWeek(page: Page): Promise<string> {
  const text = await page.getByRole('button', { name: 'Vorwoche' }).locator('xpath=..').innerText();
  return /KW \d+/.exec(text)?.[0] ?? '';
}

/** Linke Kante der Wochenseite (data-mpage) im Fenster; außerhalb des Bildes weit weg von 0. */
async function pageX(page: Page, week: string): Promise<number> {
  return page.locator(`[data-mpage="${week}"]`).evaluate((el) => el.getBoundingClientRect().x);
}

async function mountedWeeks(page: Page): Promise<string[]> {
  return page.locator('[data-mpage]').evaluateAll((els) => els.map((e) => e.getAttribute('data-mpage') ?? ''));
}

/** Abschnittstitel der sichtbaren Seite (der aktiven Woche). */
async function sectionTitle(page: Page, column: string, state: 'ausgeklappt' | 'eingeklappt' = 'ausgeklappt'): Promise<Locator> {
  return onScreen(page.locator(`[data-mpage="${W41}"] [role="button"][aria-label="${column}, ${state}"]`));
}

/** Sichtbares Kasterl der aktiven Seite (sein Label endet auf eine Spalte), frei von Kopf und FAB. */
async function visibleCard(page: Page): Promise<Locator> {
  return onScreen(page.locator(`[data-mpage="${W41}"] [role="button"][aria-label$=", ${SEED_COLUMNS[0]}"]`), { inset: { top: 160, bottom: 140 } });
}

/** Wo der Finger ein Kasterl hält: im linken Teil des Körpers, weg vom Haken und von der rechten Wochenkante (r14-ks: kein Griff). */
async function bodyOf(card: Locator): Promise<Point> {
  const b = await boxOf(card);
  return { x: b.x + 40, y: b.y + b.height / 2 };
}

/** Scroll-Container der aktiven Seite: scrollTop. */
async function pageScrollTop(page: Page): Promise<number> {
  return page.locator(`[data-mpage="${W41}"]`).evaluate((root) => {
    const all = [root, ...Array.from(root.querySelectorAll<HTMLElement>('*'))] as HTMLElement[];
    const sc = all.find((n) => n.scrollHeight > n.clientHeight + 10 && /(auto|scroll)/.test(getComputedStyle(n).overflowY));
    return sc ? sc.scrollTop : -1;
  });
}

test.describe('Runde 11: Handy-Board', { tag: ['@mobile', '@handy'] }, () => {
  test.beforeEach(async ({ page }) => {
    await gotoReady(page, '/');
  });

  test('Pager: Vorrat von zwei Wochen je Richtung, jede Woche fest an ihrem Platz', { tag: '@smoke' }, async ({ page }) => {
    await expect.poll(() => mountedWeeks(page)).toEqual(['2026-W39', '2026-W40', W41, '2026-W42', '2026-W43']);
    expect(Math.abs(await pageX(page, W41))).toBeLessThan(1);
    expect(Math.round(await pageX(page, '2026-W42'))).toBe(390);
    expect(await headWeek(page)).toBe(CURRENT_WEEK);
  });

  for (const twin of TIMING_TWINS) test(twin.title('Pfeil: zwei schnelle Tipps blättern zwei Wochen, der Kopf zeigt jede sofort'), twin.details(), async ({ page }) => {
    const next = page.getByRole('button', { name: 'Folgewoche' });
    const b = await boxOf(next);
    const at = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    await page.touchscreen.tap(at.x, at.y);
    // der Kopf wechselt mit dem Tipp, nicht erst nach der Feder (vorher ≈ 430 ms)
    await expect.poll(() => headWeek(page), { timeout: timingBound(150, undefined) }).toBe('KW 42');
    await page.waitForTimeout(80);
    await page.touchscreen.tap(at.x, at.y);
    await expect.poll(() => headWeek(page), { timeout: timingBound(150, undefined) }).toBe('KW 43');
    // die Spur kommt auf KW 43 zur Ruhe, der Vorrat wandert in Ruhe nach
    await expect.poll(() => pageX(page, '2026-W43').then((x) => Math.round(x)), { timeout: 3000 }).toBe(0);
    await expect.poll(() => mountedWeeks(page), { timeout: 4000 }).toEqual(['2026-W41', '2026-W42', '2026-W43', '2026-W44', '2026-W45']);
  });

  for (const twin of TIMING_TWINS) test(twin.title('Wischen: nach der Feder montiert nichts neu; der Vorrat wandert erst in Ruhe nach'), twin.details(), async ({ page }) => {
    const before = ['2026-W39', '2026-W40', W41, '2026-W42', '2026-W43'];
    await expect.poll(() => mountedWeeks(page)).toEqual(before);
    // ein DOM-Knoten der Folgewoche vor dem Wischen
    const marker = await page.locator('[data-mpage="2026-W42"] [role="button"]').first().elementHandle();
    expect(marker).not.toBeNull();
    await touchGesture(page, { x: 330, y: 480 }, { to: { x: 60, y: 480 }, steps: 12 });
    await expect.poll(() => headWeek(page), { timeout: timingBound(300, undefined) }).toBe('KW 42');
    await expect.poll(() => pageX(page, '2026-W42').then((x) => Math.round(x)), { timeout: 3000 }).toBe(0);
    expect(await mountedWeeks(page), 'beim Ankommen dieselben Seiten wie vorher').toEqual(before);
    await expect.poll(() => mountedWeeks(page), { timeout: 4000 }).toEqual(['2026-W40', W41, '2026-W42', '2026-W43', '2026-W44']);
    expect(await marker!.evaluate((el) => el.isConnected), 'Seite der Folgewoche ist dieselbe geblieben').toBe(true);
    // zurück
    await touchGesture(page, { x: 60, y: 480 }, { to: { x: 330, y: 480 }, steps: 12 });
    await expect.poll(() => headWeek(page), { timeout: timingBound(300, undefined) }).toBe(CURRENT_WEEK);
    await expect.poll(() => pageX(page, W41).then((x) => Math.round(x)), { timeout: 3000 }).toBe(0);
  });

  test('Langer Druck auf den Abschnittstitel öffnet das Spalten-Menü, der Nachbar bleibt unberührt', async ({ page }) => {
    const [first, second] = SEED_COLUMNS;
    const title = await sectionTitle(page, first);
    const b = await boxOf(title);
    await touchGesture(page, { x: b.x + 60, y: b.y + b.height / 2 }, { holdMs: 750 });
    const menu = page.getByRole('menu', { name: `Spalte: ${first}` });
    await expect(menu).toBeVisible();
    // der click beim Loslassen schließt das Menü nicht und trifft keinen Nachbarn
    await page.waitForTimeout(500);
    await expect(menu).toBeVisible();
    await expect(page.locator(`[data-mpage="${W41}"] [aria-label="${first}, ausgeklappt"]`)).toHaveCount(1);
    await expect(page.locator(`[data-mpage="${W41}"] [aria-label="${second}, ausgeklappt"]`)).toHaveCount(1);
    // Ausblenden erst nach Wahl im Menü; mit Rückgängig (D10)
    const hide = menu.getByRole('menuitem', { name: 'Spalte ausblenden' });
    const hb = await boxOf(hide);
    await page.touchscreen.tap(hb.x + hb.width / 2, hb.y + hb.height / 2);
    await expect(menu).toHaveCount(0);
    await expect(page.locator(`[data-mpage="${W41}"] [aria-label="${first}, ausgeklappt"]`)).toHaveCount(0);
    await expect(page.locator(`[data-mpage="${W41}"] [aria-label="${first} einblenden"]`)).toHaveCount(1);
    await expect(page.locator(`[data-mpage="${W41}"] [aria-label="${second}, ausgeklappt"]`)).toHaveCount(1);
    await expect(page.getByRole('alert')).toContainText('ausgeblendet');
    // Einblenden: Touch-Ziel mindestens 44 × 44 (D7)
    const show = page.locator(`[data-mpage="${W41}"] [aria-label="${first} einblenden"]`);
    const sb = await boxOf(show);
    expect(sb.width).toBeGreaterThanOrEqual(44);
    expect(sb.height).toBeGreaterThanOrEqual(44);
  });

  test('Spalten-Menü: Tipp daneben schließt, ohne etwas zu verändern', async ({ page }) => {
    const title = await sectionTitle(page, SEED_COLUMNS[1]);
    const b = await boxOf(title);
    await touchGesture(page, { x: b.x + 60, y: b.y + b.height / 2 }, { holdMs: 700 });
    const menu = page.getByRole('menu', { name: `Spalte: ${SEED_COLUMNS[1]}` });
    await expect(menu).toBeVisible();
    await page.waitForTimeout(400);
    await page.touchscreen.tap(30, 820);
    await expect(menu).toHaveCount(0);
    await expect(page.locator(`[data-mpage="${W41}"] [aria-label="${SEED_COLUMNS[1]}, ausgeklappt"]`)).toHaveCount(1);
  });

  test('Spalten-Menü „Umbenennen“ bearbeitet den Namen im Abschnittskopf', async ({ page }) => {
    const column = SEED_COLUMNS[1];
    const title = await sectionTitle(page, column);
    const b = await boxOf(title);
    await touchGesture(page, { x: b.x + 60, y: b.y + b.height / 2 }, { holdMs: 700 });
    const menu = page.getByRole('menu', { name: `Spalte: ${column}` });
    await expect(menu).toBeVisible();
    await page.waitForTimeout(400);
    const rename = menu.getByRole('menuitem', { name: 'Umbenennen' });
    const rb = await boxOf(rename);
    await page.touchscreen.tap(rb.x + rb.width / 2, rb.y + rb.height / 2);
    const input = page.getByRole('textbox', { name: `Spalte ${column} umbenennen` });
    await expect(input).toBeFocused();
    // der alte Name ist ganz markiert: Tippen ersetzt ihn
    expect(await input.evaluate((el) => [(el as HTMLInputElement).selectionStart, (el as HTMLInputElement).selectionEnd])).toEqual([0, column.length]);
    await page.keyboard.type('Arzt');
    await page.keyboard.press('Enter');
    await expect(page.locator(`[data-mpage="${W41}"] [aria-label="Arzt, ausgeklappt"]`)).toHaveCount(1);
    await expect(page.getByRole('alert')).toContainText('Spalte umbenannt: Arzt');
  });

  test('Kasterl: senkrechtes Streifen scrollt die Seite, nichts wird umsortiert', async ({ page }) => {
    const card = await visibleCard(page);
    const before = await pageScrollTop(page);
    expect(before).toBeGreaterThanOrEqual(0);
    const from = await bodyOf(card);
    // 150 px in ≈ 200 ms nach oben (Daumen scrollt die Liste)
    await touchGesture(page, from, { to: { x: from.x, y: from.y - 150 }, steps: 12, stepMs: 16 });
    await page.waitForTimeout(600);
    expect(await pageScrollTop(page), 'die Seite ist gescrollt').toBeGreaterThan(before + 60);
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('Kasterl: Halten am Körper hebt, Ziehen in den nächsten Abschnitt kategorisiert um', async ({ page }) => {
    const [fromCol, toCol] = SEED_COLUMNS;
    // the drop point 24 px below the next section's title must lie clear of the „Löschen“ bar at the bottom (the place of the „+“):
    // since r13-u13 the touch bar is 6 px taller and the title stood at 705 px, its drop point on the bar – the page first scrolls
    // the title up to 480 px (the hand and the check stay as they were)
    await page.locator(`[data-mpage="${W41}"] [role="button"][aria-label="${toCol}, ausgeklappt"]`).evaluate((el) => {
      let n = el.parentElement;
      while (n && !(n.scrollHeight > n.clientHeight + 10 && /(auto|scroll)/.test(getComputedStyle(n).overflowY))) n = n.parentElement;
      if (n) n.scrollTop += el.getBoundingClientRect().top - 480;
    });
    await page.waitForTimeout(300);
    const target = await sectionTitle(page, toCol);
    const tb = await boxOf(target);
    // unterstes sichtbares Kasterl des ersten Abschnitts
    const cards = page.locator(`[data-mpage="${W41}"] [role="button"][aria-label$=", ${fromCol}"]`);
    const idx = await cards.evaluateAll((els, limit) => {
      let best = -1;
      let bestY = -1;
      els.forEach((e, i) => {
        const r = e.getBoundingClientRect();
        if (r.y >= 120 && r.bottom <= limit && r.y > bestY) {
          best = i;
          bestY = r.y;
        }
      });
      return best;
    }, tb.y);
    // r13-h6 (IC-19): the seed always puts such a card on screen – an expectation instead of a skip, so a layout change fails here
    expect(idx, 'kein Kasterl des ersten Abschnitts über dem zweiten im Bild').toBeGreaterThanOrEqual(0);
    const from = await bodyOf(cards.nth(idx));
    await touchGesture(page, from, { lift: true, to: { x: 200, y: tb.y + tb.height + 24 }, steps: 20 });
    await expect(page.getByRole('alert')).toContainText('Umkategorisiert');
  });

  // r12c2/p15-tempo (Anf. 8): „exactly one week“ holds only when the test leaves the edge within a frame of the paging – under
  // load it stays longer and the edge rightly pages again (Plan §5.6); so the case runs in the @timing runs alone
  // r14-nf (Robin N305 „rechts nächste Woche“; L-78): the next week lies at the right edge by default, as before r14-hw
  test('Kasterl: über die rechte Kante gezogen blättert die Woche, das Kasterl landet in KW 42', { tag: '@timing' }, async ({ page }) => {
    const card = await visibleCard(page);
    const label = (await card.getAttribute('aria-label'))!;
    const inWeek = (w: string) => page.locator(`[data-mpage="${w}"] [role="button"][aria-label="${label}"]`);
    const before41 = await inWeek(W41).count();
    const before42 = await inWeek('2026-W42').count();
    const from = await bodyOf(card);
    const cdp = await cdpOf(page);
    try {
      await touchStart(cdp, from);
      expect(await holdUntilLifted(page), 'das Halten hebt das Kasterl').toBe(true);
      // r14-ks (L-78): am Körper links gehalten liegt der Finger außerhalb der Kanten-Zonen (vorher lag der Griff in der rechten
      // und musste erst heraus) – an die rechte Kante und verweilen
      for (let i = 1; i <= 14; i++) {
        await touchMove(cdp, { x: from.x + ((385 - from.x) * i) / 14, y: from.y });
        await page.waitForTimeout(16);
      }
      // Verweilen, bis die Kante blättert (der Kopf zeigt KW 42) – im Browser je Frame geprüft, dann sofort aus der Zone.
      // expect.poll fragte erst nach 100/250/500 ms wieder nach: der Finger blieb so unter Last 335–375 ms nach dem ersten
      // Blättern an der Kante, und sie blätterte – wie verlangt (Plan §5.6: der Countdown startet neu, solange der Finger
      // bleibt) – nach 322–372 ms ein zweites Mal (KW 43; Messung Runde 11e, CPU ×4 5 von 5). Je Frame erkannt verlässt der
      // Finger die Zone 30–70 ms nach dem Blättern (×1 bis ×4: 15 von 15 in KW 42).
      await page.waitForFunction(
        () => /KW \d+/.exec(document.querySelector<HTMLElement>('[role="button"][aria-label="Vorwoche"]')?.parentElement?.innerText ?? '')?.[0] === 'KW 42',
        null,
        { polling: 'raf', timeout: 2000 },
      );
      // zurück in die Mitte der neuen Woche (der erste Schritt verlässt die 44-px-Zone), dort loslassen
      for (let i = 0; i < 8; i++) {
        await touchMove(cdp, { x: 330 - (130 * i) / 7, y: from.y });
        await page.waitForTimeout(16);
      }
      expect(await headWeek(page), 'genau eine Woche geblättert').toBe('KW 42');
      await page.waitForTimeout(300);
      await touchEnd(cdp);
    } finally {
      await cdp.detach();
    }
    await expect(page.getByRole('alert')).toContainText('In KW 42 verschoben');
    await expect(inWeek('2026-W42')).toHaveCount(before42 + 1);
    await expect(inWeek(W41)).toHaveCount(before41 - 1);
    await expect.poll(() => pageX(page, '2026-W42').then((x) => Math.round(x)), { timeout: 3000 }).toBe(0);
  });

  // r14-gf3 (E1, Robin N215-3 „wenn man dann das wieder loslässt … dann ist er automatisch in der Detail-View der Aufgabe. Das ist
  // auch komplett unerwünscht“): the hold lifts – let go there without a target, the lift is a cancel: no details, the card back in
  // its place (until then the long tap of rule D4 opened the details). r14-ks (E22, ADR 0024; L-78): the body lifts in the mobile
  // web as natively (before only the grip did, and a calm press on the body stayed a tap however long) – a tap opens the details.
  // r14-mt (E26, Robin N235; L-78): let go without a move after the lift, the card's menu opens beside it (until then nothing
  // showed) – it is closed before the tap
  test('Körper gehalten und ohne Ziel losgelassen ist ein Abbruch – keine Details (N215-3, wie nativ), das Menü des Kasterls öffnet sich (E26); ein Tipp öffnet die Details', async ({ page }) => {
    const card = await visibleCard(page);
    const label = await card.getAttribute('aria-label');
    const before = await boxOf(card);
    await touchGesture(page, await bodyOf(card), { lift: true, holdMs: 200 });
    await page.waitForTimeout(600);
    await expect(page).not.toHaveURL(/\/item\//);
    await expect(page.getByRole('menu', { name: /^Element:/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu', { name: /^Element:/ })).toHaveCount(0);
    const same = page.locator(`[data-mpage="${W41}"] [role="button"][aria-label="${label}"]`);
    await expect(same).toHaveCount(1);
    const after = await boxOf(same);
    expect(Math.abs(after.y - before.y), 'back in its place').toBeLessThanOrEqual(1);
    const body = await boxOf(same);
    await page.touchscreen.tap(body.x + body.width * 0.3, body.y + body.height / 2);
    await expect(page).toHaveURL(/\/item\//);
  });

  // r14-ks (E22, L-78): the held body lifts after 250 ms now (before only the grip did) and the lift lets the press go – the scale
  // shows between 120 ms (PRESS_DELAY_MS) and the lift: read in every frame of the hold, its smallest value
  test('Druck-Rückmeldung: das gehaltene Kasterl gibt leise nach, bevor es sich hebt (scale 0,98, D5)', async ({ page }) => {
    const card = await visibleCard(page);
    const body = await boxOf(card);
    // the card's positioned view carries the scale; since r12s/p04 the gesture area (and the checkbox beside it) sits in between
    await card.evaluate((el) => {
      const w = window as unknown as { __pressMin?: number; __pressStop?: boolean };
      w.__pressMin = 1;
      w.__pressStop = false;
      const tick = () => {
        let t = 'none';
        for (let p = el.parentElement; p && t === 'none'; p = p.parentElement) t = getComputedStyle(p).transform;
        const m = /matrix\(([^,]+),/.exec(t);
        w.__pressMin = Math.min(w.__pressMin ?? 1, m ? Number(m[1]) : 1);
        if (!w.__pressStop) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    const cdp = await cdpOf(page);
    try {
      await touchStart(cdp, { x: body.x + body.width * 0.3, y: body.y + body.height / 2 });
      expect(await holdUntilLifted(page), 'das Halten hebt das Kasterl').toBe(true);
      const scale = await page.evaluate(() => {
        const w = window as unknown as { __pressMin?: number; __pressStop?: boolean };
        w.__pressStop = true;
        return w.__pressMin ?? 1;
      });
      expect(scale).toBeGreaterThan(0.975);
      expect(scale).toBeLessThan(0.99);
      await touchEnd(cdp);
    } finally {
      await cdp.detach();
    }
  });

  test('FAB-Menü liegt frei vom Toast; Esc und Tipp daneben schließen es', async ({ page }) => {
    // r13-g12 (Robin V410, G12-E6): the floating „+“ is „Aufgabe anlegen“ (beside it „Termin anlegen“), its chips „Aufgabe in …“
    const fab = page.locator('[data-createfab="task"] [role="button"]');
    const tapOn = async (loc: Locator) => {
      const b = await boxOf(loc);
      await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
    };
    // Spalte einklappen: ein Toast ist nicht nötig, aber ein beliebiger Toast entsteht beim Anlegen über das Menü.
    // r14-al1 (E48, L-78 mit N214-12/N283): das „+“ öffnet das Blatt „Neu“ (Spalten-Chips, „Aufgabe“, „Termin“) – es liegt modal über
    // allem, auch über dem Toast: jedes seiner Ziele nimmt den Tipp selbst (bis dahin die Spaltenwahl neben dem Toast)
    const sheet = page.getByRole('dialog', { name: 'Neu', exact: true });
    await tapOn(fab);
    await expect(sheet).toBeVisible();
    await page.waitForTimeout(350);
    await tapOn(sheet.getByRole('button', { name: SEED_COLUMNS[0], exact: true }));
    await tapOn(sheet.getByRole('button', { name: new RegExp(`^Aufgabe in ${SEED_COLUMNS[0].replace('/', '\\/')}, KW \\d+ anlegen$`) }));
    await expect(page).toHaveURL(/\/item\//);
    await page.goBack();
    await expect(page).not.toHaveURL(/\/item\//);
    await expect(page.getByRole('alert')).toBeVisible();
    // FAB erneut, solange der Toast steht
    await tapOn(fab);
    const chips = sheet.getByRole('button');
    await expect(sheet).toBeVisible();
    await page.waitForTimeout(200);
    for (const c of await chips.all()) {
      const cb = await boxOf(c);
      expect(cb.height, 'Ziel ≥ 44 px (D7)').toBeGreaterThanOrEqual(44);
      const hit = await c.evaluate((el, p) => {
        const at = document.elementFromPoint(p.x, p.y);
        return !!at && el.contains(at);
      }, { x: cb.x + cb.width / 2, y: cb.y + cb.height / 2 });
      expect(hit, `${await c.getAttribute('aria-label')} ist frei`).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(chips).toHaveCount(0);
    // wieder auf, Tipp aufs Abdunkeln schließt (nach der Schonfrist)
    await tapOn(fab);
    await expect(chips.first()).toBeVisible();
    await page.waitForTimeout(350);
    await page.touchscreen.tap(40, 300);
    await expect(chips).toHaveCount(0);
  });

  test('Touch-Ziele im Wochenkopf: Pfeile mindestens 44 × 44 (D7)', async ({ page }) => {
    for (const name of ['Vorwoche', 'Folgewoche']) {
      const b = await boxOf(page.getByRole('button', { name }));
      expect(b.width).toBeGreaterThanOrEqual(44);
      expect(b.height).toBeGreaterThanOrEqual(44);
    }
  });
});

test.describe('Runde 11: Handy-Board im schmalen Desktop-Fenster (Maus)', { tag: ['@desktop', '@handy'] }, () => {
  test.use({ viewport: { width: 600, height: 900 } });

  test.beforeEach(async ({ page }) => {
    await gotoReady(page, '/');
  });

  for (const twin of TIMING_TWINS) test(twin.title('Doppelklick auf „Folgewoche“ blättert zwei Wochen'), twin.details(), async ({ page }) => {
    const next = page.getByRole('button', { name: 'Folgewoche' });
    await next.click();
    await page.waitForTimeout(80);
    await next.click();
    await expect.poll(() => headWeek(page), { timeout: timingBound(300, undefined) }).toBe('KW 43');
    await expect.poll(() => pageX(page, '2026-W43').then((x) => Math.round(x)), { timeout: 3000 }).toBe(0);
  });

  test('Rechtsklick auf den Abschnittstitel öffnet das Spalten-Menü, Esc schließt es', async ({ page }) => {
    const title = await sectionTitle(page, SEED_COLUMNS[0]);
    await title.click({ button: 'right' });
    const menu = page.getByRole('menu', { name: `Spalte: ${SEED_COLUMNS[0]}` });
    await expect(menu).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(page.locator(`[data-mpage="${W41}"] [aria-label="${SEED_COLUMNS[0]}, ausgeklappt"]`)).toHaveCount(1);
  });
});
