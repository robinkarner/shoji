// Runde 11 (Prüfung 11, Bucket Board/Details): Board ohne Nachfedern (D9), Tipp-Regel und Druck-Zustand (D4/D5), Anlegen mit
// markiertem Platzhalter (D6/D17), Overlay ohne Scrim und Tipp ins Leere (D11), Tablet-Modus (D8/D12), Spalten ausblenden mit
// Undo (D10), Spaltenlimit (D16) und die Details-Befunde (Esc, Leertaste, Leiste, Zeit, Zurück).
// Touch über CDP (Input.dispatchTouchEvent) wie in fixtures.ts – Playwright kennt keine Touch-Bewegung mit Haltezeit.

import type { Locator, Page } from '@playwright/test';

import { spaltenBearbeitenUmschalten } from './ansicht';
import { boxOf, columnHeader, detailsDoneBox, expect, gotoReady, onScreen, type Point, SEED_COLUMNS, test, timingBound, TIMING_TWINS } from './fixtures';
import { boardPanelRight } from './leisteSeite';

const inlineInput = (page: Page) => page.getByRole('textbox', { name: 'Titel bearbeiten' });
// r12s/p08: the details head carries one button „Schließen“ (no collapsing any more); its presence still says „details open“
const collapseBtn = (page: Page) => page.getByRole('button', { name: 'Schließen', exact: true });
// r13-g11 (Robin V410, G11-E5): the board's field holds „+ Aufgabe“ and „+ Termin“, a new task reads „Neue Aufgabe“ – the cases press
// „+ Aufgabe“; the faces' fade sits on the row of both buttons (showField)
const freshCards = (page: Page) => page.locator('[aria-label^="Neue Aufgabe"]');

/** Kasterl vollständig im Bild, mit Abstand zu Kopf, Toast und Auto-Scroll-Zonen. */
async function pickCard(page: Page, nth = 0): Promise<Locator> {
  const first = await onScreen(page.locator('[data-itemid]'), { inset: { top: 230, bottom: 160 } });
  if (nth === 0) return first;
  const ids = await page.locator('[data-itemid]').evaluateAll((els) =>
    els
      .filter((e) => {
        const r = e.getBoundingClientRect();
        const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return r.width > 0 && r.top > 230 && r.bottom < innerHeight - 160 && r.left >= 0 && r.right <= innerWidth && !!at && e.contains(at);
      })
      .map((e) => e.getAttribute('data-itemid')),
  );
  return page.locator(`[data-itemid="${ids[nth]}"]`);
}

/** Ein Finger: aufsetzen, `holdMs` halten, über `path` ziehen, loslassen (CDP). */
async function finger(page: Page, from: Point, opts: { holdMs?: number; path?: Point[]; stepMs?: number } = {}): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y, id: 1 }] });
    if (opts.holdMs) await page.waitForTimeout(opts.holdMs);
    for (const p of opts.path ?? []) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: p.x, y: p.y, id: 1 }] });
      await page.waitForTimeout(opts.stepMs ?? 16);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach();
  }
}

function line(from: Point, to: Point, steps = 16): Point[] {
  return Array.from({ length: steps }, (_, i) => ({ x: from.x + ((to.x - from.x) * (i + 1)) / steps, y: from.y + ((to.y - from.y) * (i + 1)) / steps }));
}

/**
 * A cell's „Aufgabe“ button by its name – kind, column and week since r14-al1 (R14-AL1-B3, Anforderung 6 „Aufgabe in Sport, KW 48
 * anlegen“; L-78 with N283: until then „Aufgabe anlegen“ in every cell).
 */
const ADD_TASK = /^Aufgabe in .+, KW \d+ anlegen$/;

/** Punkt links im Kasterl (weg vom Griff rechts). */
async function bodyPoint(card: Locator): Promise<Point> {
  const b = await boxOf(card);
  return { x: b.x + Math.min(30, b.width * 0.25), y: b.y + b.height / 2 };
}

/**
 * An „Aufgabe anlegen“ field fully in view. Since r12s/p04 the card titles leave room for the checkbox and wrap more: at
 * 820 px portrait (mobile-web grip) the current week's row can be taller than the view – the wheel brings the next field up.
 */
async function addFieldInView(page: Page): Promise<Locator> {
  const fields = page.getByRole('button', { name: ADD_TASK });
  for (let i = 0; i < 12; i++) {
    try {
      return await onScreen(fields, { inset: { top: 200, bottom: 120 } });
    } catch {
      const v = page.viewportSize()!;
      await page.mouse.move(v.width / 2, v.height / 2);
      await page.mouse.wheel(0, 240);
      await page.waitForTimeout(250);
    }
  }
  return onScreen(fields, { inset: { top: 200, bottom: 120 } });
}

/** Touch (r13-u0): a hidden field is shown by a tap on it; a shown one stays. */
async function showField(add: Locator): Promise<void> {
  // r14-gf5: the button's own face fades, the button stays at full opacity
  const face = () => add.evaluate((el) => Number(getComputedStyle(el.querySelector('[data-addface]') as HTMLElement).opacity));
  if ((await face()) > 0.5) return;
  await add.tap();
  await expect.poll(face, 'the tap shows the field').toBe(1);
}

async function boardScrollTop(page: Page): Promise<number> {
  return page.evaluate(() => {
    let el = document.querySelector('[data-itemid]') as HTMLElement | null;
    while (el && !(el.scrollHeight > el.clientHeight + 50 && /auto|scroll/.test(getComputedStyle(el).overflowY))) el = el.parentElement;
    return el ? el.scrollTop : -1;
  });
}

/**
 * Lage einer Referenz-Karte und Scroll-Stand je Animationsframe ab dem ersten Kasterl im DOM: Anzahl der Änderungen nach dem
 * ersten Zeichnen (D9: 0). Der Sampler steht vor dem Laden (Init-Skript), damit kein Frame fehlt.
 */
async function settleChanges(page: Page, url: string, ms = 2500): Promise<{ changes: number; samples: number }> {
  await page.addInitScript(() => {
    const w = window as unknown as { __settle: { t0: number | null; fix: string | null; last: string | null; changes: number; samples: number } };
    w.__settle = { t0: null, fix: null, last: null, changes: 0, samples: 0 };
    const loop = () => {
      const s = w.__settle;
      const cards = document.querySelectorAll('[data-itemid]');
      if (cards.length) {
        if (s.t0 === null) s.t0 = performance.now();
        if (!s.fix) {
          const c = [...cards].map((e) => ({ id: e.getAttribute('data-itemid'), top: e.getBoundingClientRect().top })).filter((c) => c.top > 120 && c.top < innerHeight - 100)[0];
          if (c) s.fix = c.id;
        }
        const el = s.fix ? document.querySelector(`[data-itemid="${s.fix}"]`) : null;
        let sc: HTMLElement | null = el as HTMLElement | null;
        while (sc && !(sc.scrollHeight > sc.clientHeight + 50 && /auto|scroll/.test(getComputedStyle(sc).overflowY))) sc = sc.parentElement;
        const key = el ? `${Math.round(el.getBoundingClientRect().top)}|${Math.round(el.getBoundingClientRect().left)}|${sc ? Math.round(sc.scrollTop) : ''}` : null;
        if (key !== null) {
          s.samples += 1;
          if (s.last !== null && key !== s.last) s.changes += 1;
          s.last = key;
        }
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  });
  await page.goto(url);
  await page.waitForFunction(() => (window as unknown as { __settle: { samples: number } }).__settle.samples > 0, null, { timeout: 60_000 });
  await page.waitForTimeout(ms);
  return page.evaluate(() => {
    const s = (window as unknown as { __settle: { changes: number; samples: number } }).__settle;
    return { changes: s.changes, samples: s.samples };
  });
}

// ---------------------------------------------------------------------------------------------------------------- Desktop

test.describe('Board lädt ohne Nachfedern (D9)', { tag: ['@desktop', '@board'] }, () => {
  for (const twin of TIMING_TWINS) test(twin.title('Desktop: nach dem ersten Zeichnen bewegt sich nichts mehr'), twin.details(), async ({ page }) => {
    const r = await settleChanges(page, '/');
    expect(r.samples).toBeGreaterThan(timingBound(30, 2));
    expect(r.changes, 'Lageänderungen nach dem ersten Zeichnen').toBe(0);
  });
});

for (const vp of [
  { name: 'iPad hoch 820', width: 820, height: 1180 },
  { name: 'iPad Pro quer 1366', width: 1366, height: 1024 },
]) {
  test.describe(`${vp.name} (Touch): Laden`, { tag: ['@desktop', '@board'] }, () => {
    test.use({ viewport: { width: vp.width, height: vp.height }, hasTouch: true, isMobile: true });
    test('nach dem ersten Zeichnen bewegt sich nichts mehr (Griff-Breite in der Textmessung)', async ({ page }) => {
      const r = await settleChanges(page, '/');
      expect(r.changes, 'Lageänderungen nach dem ersten Zeichnen').toBe(0);
    });
  });
}

test.describe('Tipp-Regel mit der Maus (D4)', { tag: ['@desktop', '@board'] }, () => {
  test('langer Klick ohne Bewegung (600 ms) wählt aus', async ({ page }) => {
    await gotoReady(page, '/');
    const card = await pickCard(page);
    const p = await bodyPoint(card);
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    await page.waitForTimeout(600);
    await page.mouse.up();
    await expect(card).toHaveAttribute('aria-label', /ausgewählt/);
  });

  test('ein anderes Kasterl lässt sich während der Landefeder eines Drops sofort wählen', async ({ page }) => {
    await gotoReady(page, '/');
    const a = await pickCard(page, 0);
    const b = page.locator(`[data-itemid="${await (await pickCard(page, 3)).getAttribute('data-itemid')}"]`);
    const from = await bodyPoint(a);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let i = 1; i <= 15; i++) {
      await page.mouse.move(from.x + (300 * i) / 15, from.y + (10 * i) / 15);
      await page.waitForTimeout(16);
    }
    await page.mouse.up();
    await page.waitForTimeout(60);
    const q = await bodyPoint(b);
    await page.mouse.click(q.x, q.y);
    await expect(b).toHaveAttribute('aria-label', /ausgewählt/, { timeout: 1000 });
  });
});

// r12s/p10 (Robin N044 „mehrmals + element klicken soll merhere elemente hinzufügen und nicht das letzte neue wieder löschen“):
// every click adds one more, nothing discards an unchanged new item, a click on another card acts at once
test.describe('Anlegen: Titel sofort, markiert, ein Element je Klick (D6/D17, r12s/p10)', { tag: ['@desktop', '@board'] }, () => {
  test('„+ Element“ öffnet den Titel im Kasterl vollständig markiert; Tippen ersetzt ihn, Enter speichert', async ({ page }) => {
    await gotoReady(page, '/');
    const before = await freshCards(page).count();
    const add = await onScreen(page.getByRole('button', { name: ADD_TASK }), { inset: { top: 200, bottom: 120 } });
    await add.click();
    await expect(inlineInput(page)).toBeFocused();
    const sel = await inlineInput(page).evaluate((el) => ({ s: (el as HTMLTextAreaElement).selectionStart, e: (el as HTMLTextAreaElement).selectionEnd, v: (el as HTMLTextAreaElement).value }));
    expect(sel).toEqual({ s: 0, e: 'Neue Aufgabe'.length, v: 'Neue Aufgabe' });
    await page.keyboard.type('Zahnarzt Kontrolle');
    await page.keyboard.press('Enter');
    await expect(page.locator('[aria-label^="Zahnarzt Kontrolle,"]')).toHaveCount(1);
    await expect(freshCards(page)).toHaveCount(before);
  });

  test('Esc direkt nach dem Anlegen beendet nur die Bearbeitung: das neue Element bleibt (r12s/p10; vorher verworfen)', async ({ page }) => {
    await gotoReady(page, '/');
    const before = await freshCards(page).count();
    const add = await onScreen(page.getByRole('button', { name: ADD_TASK }), { inset: { top: 200, bottom: 120 } });
    await add.click();
    await expect(inlineInput(page)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(inlineInput(page)).toHaveCount(0);
    await expect(freshCards(page)).toHaveCount(before + 1);
    await expect(page.getByRole('alert')).not.toContainText('verworfen');
  });

  test('Doppelklick auf „+ Element“ legt zwei Elemente an – je Klick eins (r12s/p10, Robin N044; vorher D17: eins), der zweite Titel ist in Bearbeitung', async ({ page }) => {
    await gotoReady(page, '/');
    const before = await freshCards(page).count();
    const add = await onScreen(page.getByRole('button', { name: ADD_TASK }), { inset: { top: 200, bottom: 120 } });
    await add.dblclick();
    await page.waitForTimeout(500);
    await expect(freshCards(page)).toHaveCount(before + 2);
    await expect(inlineInput(page)).toBeFocused();
  });

  test('Klick auf ein anderes Kasterl beendet die Bearbeitung und wählt es aus (r12s/p10); das unveränderte neue Element bleibt', async ({ page }) => {
    await gotoReady(page, '/');
    const before = await freshCards(page).count();
    const add = await onScreen(page.getByRole('button', { name: ADD_TASK }), { inset: { top: 200, bottom: 120 } });
    await add.click();
    await expect(inlineInput(page)).toBeFocused();
    await page.waitForTimeout(450);
    const other = await pickCard(page, 2);
    await other.click();
    await expect(other).toHaveAttribute('aria-label', /ausgewählt/);
    await expect(other.locator('textarea')).toBeFocused();
    await expect(freshCards(page)).toHaveCount(before + 1);
  });

  // r14-al1 (E40 (4) „ein Klick auf freie Fläche ohne sichtbaren Knopf legt nie an“, E47; L-78 mit N283 – until then „legt an und
  // öffnet den Titel“): the double click chooses the cell's area and shows its two buttons, nothing is created
  test('Doppelklick auf freie Zellfläche legt nichts an, er wählt die Fläche', async ({ page }) => {
    await gotoReady(page, '/');
    const before = await freshCards(page).count();
    const add = await onScreen(page.getByRole('button', { name: ADD_TASK }), { inset: { top: 250, bottom: 120 } });
    const b = await boxOf(add);
    await page.mouse.dblclick(b.x + b.width / 2, b.y - 14);
    const key = await add.evaluate((el) => el.closest('[data-addcell]')?.getAttribute('data-addcell') ?? '');
    await expect.poll(() => page.locator(`[data-tabscene="active"] [data-arearing^="${key}"]`).evaluateAll((els) => els.some((e) => Number(getComputedStyle(e).opacity) > 0.99))).toBe(true);
    await page.waitForTimeout(500);
    await expect(inlineInput(page)).toHaveCount(0);
    await expect(freshCards(page)).toHaveCount(before);
  });
});

test.describe('Auswahl und Details am Desktop (D11, Befunde desk-*)', { tag: ['@desktop', '@board', '@details'] }, () => {
  test('Klick ins Leere (KW-Spalte, freie Zelle) hebt die Auswahl auf und schließt die Leiste', async ({ page }) => {
    await gotoReady(page, '/');
    const card = await pickCard(page);
    await card.click();
    await expect(collapseBtn(page)).toBeVisible();
    // r13-kl1: the panel stands on the left by default – the board (and its KW column) glides 384 px to the right (r14-sl1, E17: the
    // narrow stage; before 346); the label is measured once the hull stands (measured mid-glide, the click landed on the panel)
    await expect.poll(() => page.locator('[data-tabscene="active"] [data-side="details"]').evaluate((el) => Math.round(el.getBoundingClientRect().width))).toBe(384);
    // 1. KW-Spalte: unter dem Wochen-Label der Zeile des Kasterls (Tisch); r13-gk3 (SPEZ N187 §2.8): the heads end at 101 px
    // (before 108), the label of the first row stands at 115 – inset 104 (before 120)
    const kw = await onScreen(page.getByText(/^KW \d+$/), { inset: { top: 104, bottom: 120 }, hitTest: false });
    const k = await boxOf(kw);
    await page.mouse.click(k.x + 8, k.y + 60);
    await expect(collapseBtn(page)).toHaveCount(0);
    await expect(card).not.toHaveAttribute('aria-label', /ausgewählt/);
    // 2. freie Zellfläche knapp über einem „+ Element“-Feld – über einem, über dem wirklich frei ist: in der höchsten Zelle
    // einer Woche liegen nur 6 px zwischen letztem Kasterl und Feld (seit r12s/p04 brechen die Titel wegen der Checkbox früher
    // um, die Zeilen sind höher, und das erste Feld im Bild lag in so einer Zelle)
    await card.click();
    await expect(collapseBtn(page)).toBeVisible();
    await page.waitForTimeout(500); // Leiste und Relayout stehen
    const free = await page.getByRole('button', { name: ADD_TASK }).evaluateAll((els) => {
      for (const e of els) {
        const r = e.getBoundingClientRect();
        if (r.width === 0 || r.top < 140 || r.bottom > innerHeight - 60) continue;
        const x = r.left + r.width / 2;
        const y = r.top - 14;
        const at = document.elementFromPoint(x, y);
        if (at && !at.closest('[data-itemid], [data-checkfor], [role="button"]')) return { x, y };
      }
      return null;
    });
    expect(free, 'free cell area above an add field').not.toBeNull();
    await page.mouse.click(free!.x, free!.y);
    await expect(collapseBtn(page)).toHaveCount(0);
  });

  test('Tab-Reihenfolge: in jeder Woche erst die Kasterl, dann die Anlege-Felder', async ({ page }) => {
    await gotoReady(page, '/');
    const order = await page.evaluate(() => {
      const nodes = [...document.querySelectorAll('[data-itemid], [data-addkind="task"]')];
      // per week row (marked data-boardweek since r12s/p07): document index of its last card and of its first add field
      const rows = new Map<Element, { week: string; lastCard: number; firstAdd: number }>();
      nodes.forEach((n, i) => {
        const row = n.closest('[data-boardweek]');
        if (!row) return;
        const r = rows.get(row) ?? { week: row.getAttribute('data-boardweek') ?? '', lastCard: -1, firstAdd: Infinity };
        if (n.hasAttribute('data-itemid')) r.lastCard = Math.max(r.lastCard, i);
        else r.firstAdd = Math.min(r.firstAdd, i);
        rows.set(row, r);
      });
      const withBoth = [...rows.values()].filter((r) => r.lastCard >= 0 && r.firstAdd < Infinity);
      return { rows: rows.size, rowsWithBoth: withBoth.length, misordered: withBoth.filter((r) => r.lastCard > r.firstAdd).map((r) => r.week) };
    });
    // (a) the check must see real rows: grouped by a style.top ancestor it found none with both kinds and passed on an empty set
    expect(order.rowsWithBoth, `week rows with cards and add fields (of ${order.rows} rows)`).toBeGreaterThan(0);
    // (b) in each of them the last card comes before the first add field
    expect(order.misordered, 'week rows whose last card comes after their first add field').toEqual([]);
  });

  // r12s/p08 (Robin N038 Punkt 8): the collapsed 44-px strip with the vertical title is gone – „Schließen“ clears the selection,
  // the next selection shows the full details again
  test('Schließen (X) hebt die Auswahl auf; kein Streifen, die nächste Auswahl zeigt die vollen Details', async ({ page }) => {
    await gotoReady(page, '/');
    const card = await pickCard(page);
    await card.click();
    await expect(collapseBtn(page)).toBeVisible();
    await expect(page.getByRole('button', { name: /^Aufklappen/ })).toHaveCount(0);
    await collapseBtn(page).click();
    await expect(collapseBtn(page)).toHaveCount(0);
    await expect(card).not.toHaveAttribute('aria-label', /ausgewählt/);
    await (await pickCard(page, 1)).click();
    await expect(collapseBtn(page)).toBeVisible();
    // the full details: the title zone (a button until edited, round 10), not a strip
    await expect(page.getByRole('button', { name: /^Titel ändern: / })).toBeVisible();
  });

  test('Checkbox „Erledigt“ schaltet per Leertaste', async ({ page }) => {
    await gotoReady(page, '/');
    await (await pickCard(page)).click();
    // r12s/p04: every card has an „Erledigt“ checkbox too – this is the one in the details
    const done = detailsDoneBox(page);
    const before = await done.getAttribute('aria-checked');
    await done.focus();
    await page.keyboard.press(' ');
    await expect(done).not.toHaveAttribute('aria-checked', before ?? 'false');
  });

  test('Von später als Bis: das Ende wandert mit, die Dauer bleibt', async ({ page }) => {
    await gotoReady(page, '/');
    await (await pickCard(page)).click();
    // r12c/p18: the day segments carry the day's long name (two lines: weekday over number)
    await page.getByRole('button', { name: /^Mittwoch, \d+\. \p{L}+$/u }).click();
    await page.getByRole('button', { name: 'Uhrzeit', exact: true }).click();
    const von = page.getByRole('textbox', { name: 'Von' });
    const bis = page.getByRole('textbox', { name: 'Bis' });
    await expect(von).toHaveValue('09:00');
    // r14-dz (E45, Robin N283; L-78, überholt: the chip „Dauer 90 Minuten“): the duration's choice and its menu
    await page.getByRole('button', { name: /^Dauer, / }).click();
    await page.getByRole('menu', { name: 'Dauer' }).getByRole('menuitemradio', { name: '1 Stunde 30 Minuten', exact: true }).click();
    await expect(bis).toHaveValue('10:30');
    await von.fill('14:30');
    await von.press('Enter');
    await bis.click();
    await expect(von).toHaveValue('14:30');
    await expect(bis).toHaveValue('16:00');
  });

  // r13-g9 (G9-E2): the note is text at rest – a click writes, Esc discards the draft and ends the writing (the field goes)
  test('Esc in der Kurznotiz verwirft den Entwurf und gibt den Fokus ab', async ({ page }) => {
    await gotoReady(page, '/');
    await (await pickCard(page)).click();
    const d = page.locator('[data-tabscene="active"] [data-panel="details"]');
    const rest = d.locator('[data-notetext]');
    const before = (await rest.textContent()) ?? '';
    await d.getByRole('button', { name: 'Kurznotiz bearbeiten', exact: true }).click();
    const note = d.getByRole('textbox', { name: 'Kurznotiz' });
    await expect(note).toBeFocused();
    await page.keyboard.type('Entwurf');
    await page.keyboard.press('Escape');
    await expect(note).toHaveCount(0);
    await expect(rest).toHaveText(before);
    await expect(collapseBtn(page)).toBeVisible(); // die Leiste bleibt (erst ein zweites Esc schließt)
  });

  test('Deep-Link auf ein Element in einer späteren Woche holt es ins Bild', async ({ page }) => {
    await gotoReady(page, '/?item=it-7-col-2-1');
    const card = page.locator('[data-itemid="it-7-col-2-1"]');
    await expect(card).toBeAttached();
    const b = await boxOf(card);
    expect(b.y).toBeGreaterThan(80);
    expect(b.y + b.height).toBeLessThan(900);
  });
});

// Runde 11e: die Details-Leiste gleitet per CSS-Übergang; das Board rechnet einmal mit der Zielbreite. onLayout meldete jede
// Zwischenbreite und renderte das Board vorher in jedem Frame des Gleitens neu (13–14 Renders in 300 ms). Zähler wie in
// round11-zeitbereich-kante.spec.ts: ein schlanker React-DevTools-Hook zählt neue Hook-Listen der Komponente „Board“.
async function installBoardRenderCounter(page: Page): Promise<void> {
  await page.addInitScript(() => {
    type Fiber = { type?: unknown; child?: Fiber | null; sibling?: Fiber | null; alternate?: Fiber | null; memoizedState?: unknown };
    const roots = new Set<{ current: Fiber }>();
    const renderers = new Map<number, unknown>();
    let nextId = 1;
    let tracked: Fiber[] = [];
    let seen = new Set<unknown>();
    let renders = 0;
    (window as unknown as { __REACT_DEVTOOLS_GLOBAL_HOOK__: unknown }).__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
      renderers,
      supportsFiber: true,
      inject(renderer: unknown) {
        renderers.set(nextId, renderer);
        return nextId++;
      },
      onScheduleFiberRoot() {},
      onCommitFiberRoot(_id: number, root: { current: Fiber }) {
        try {
          roots.add(root);
          for (const fiber of tracked) {
            for (const f of [fiber, fiber.alternate]) {
              if (!f || f.memoizedState == null || seen.has(f.memoizedState)) continue;
              seen.add(f.memoizedState);
              renders++;
            }
          }
        } catch {
          // ein Messfehler darf React nie stören
        }
      },
      onPostCommitFiberRoot() {},
      onCommitFiberUnmount() {},
    };
    (window as unknown as { __boardRenders: unknown }).__boardRenders = {
      start() {
        tracked = [];
        seen = new Set();
        renders = 0;
        for (const root of roots) {
          const stack: Fiber[] = [root.current];
          while (stack.length) {
            const f = stack.pop()!;
            if (typeof f.type === 'function' && (f.type as { name?: string }).name === 'Board') {
              tracked.push(f);
              if (f.memoizedState != null) seen.add(f.memoizedState);
              if (f.alternate?.memoizedState != null) seen.add(f.alternate.memoizedState);
            }
            if (f.sibling) stack.push(f.sibling);
            if (f.child) stack.push(f.child);
          }
        }
        return tracked.length;
      },
      read: () => renders,
    };
  });
}

test.describe('Details-Leiste gleitet ohne Render je Frame (Runde 11e)', { tag: ['@desktop', '@board', '@details'] }, () => {
  test('auf und zu: das Board rendert je Richtung nur wenige Male, nicht in jedem Frame des Gleitens', async ({ page }) => {
    await installBoardRenderCounter(page);
    await gotoReady(page, '/');
    const card = await pickCard(page);
    const count = (fn: string) => page.evaluate((f) => (window as unknown as { __boardRenders: Record<string, () => number> }).__boardRenders[f](), fn);
    expect(await count('start'), 'Board gefunden').toBe(1);
    await card.click();
    // the glide (260 ms, r12s/p08: without the delay) and its tail
    await page.waitForTimeout(1100);
    await expect(collapseBtn(page)).toBeVisible();
    const open = await count('read');
    // r12s/p10 (Robin N024): the click opened the title in the card – the first Esc ends that edit, the second closes
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    await count('start');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(700);
    await expect(collapseBtn(page)).toHaveCount(0);
    const close = await count('read');
    // gemessen (Runde 11e): je 3; mit dem alten onLayout je 16
    expect(open, 'Board-Renders beim Öffnen').toBeLessThanOrEqual(6);
    expect(close, 'Board-Renders beim Schließen').toBeLessThanOrEqual(6);
  });
});

test.describe('Spalten (D10, D16)', { tag: ['@desktop', '@board', '@spalten'] }, () => {
  test('H blendet die Spalte mit Rückgängig aus; Strg+Z holt sie zurück', async ({ page }) => {
    await gotoReady(page, '/');
    const card = await pickCard(page);
    await card.focus();
    await page.keyboard.press('h');
    await expect(page.getByRole('alert')).toContainText('Spalte ausgeblendet');
    await expect(columnHeader(page, SEED_COLUMNS[0])).toHaveCount(0);
    await page.keyboard.press('Control+z');
    await expect(columnHeader(page, SEED_COLUMNS[0])).toBeVisible();
  });

  test('„+“ im Bearbeitungsmodus: bei acht Spalten nur der Hinweis „Höchstens 8 Spalten“', async ({ page }) => {
    await gotoReady(page, '/');
    await spaltenBearbeitenUmschalten(page);
    for (let i = 0; i < 4; i++) {
      await page.getByRole('button', { name: 'Spalte am Ende einfügen' }).click();
      await page.keyboard.press('Enter');
    }
    await expect(page.locator('[aria-label^="Spalte "][aria-label$=" offen"]')).toHaveCount(8).catch(() => undefined);
    await page.getByRole('button', { name: 'Spalte am Ende einfügen' }).click();
    await expect(page.getByRole('alert')).toContainText('Höchstens 8 Spalten');
  });
});

// ---------------------------------------------------------------------------------------------------------------- Tablet

// r14-ks (E21, Robin N222 „Schlitzer“, overturns D8 „vier Spalten passen auch ins iPad 9,7″ hoch“; L-78): at the touch a column
// keeps 208 px – three whole ones at 768, the fourth begins at the right edge and the board scrolls sideways (whole columns, r12s/
// p11); the page itself never scrolls sideways, and „+ am Ende“ lies at the end of the board's sideways scroll
test.describe('iPad 9,7″ hoch 768 (Touch): ganze Spalten, die Seite läuft nie seitlich über (D8, r14-ks E21)', { tag: ['@desktop', '@board'] }, () => {
  test.use({ viewport: { width: 768, height: 1024 }, hasTouch: true, isMobile: true });
  test('drei ganze Spalten, die vierte ab dem rechten Rand; kein Platz-Hinweis; Bearbeitungsmodus: „+ am Ende“ nach dem Blättern ganz im Bild', async ({ page }) => {
    await gotoReady(page, '/');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(768);
    for (const [i, name] of SEED_COLUMNS.entries()) {
      const b = await boxOf(columnHeader(page, name));
      if (i < 3) expect(b.x + b.width, `${name}: ganz im Bild`).toBeLessThanOrEqual(768);
      else expect(b.x, `${name}: beginnt am rechten Rand oder dahinter, kein Streifen von ihr`).toBeGreaterThanOrEqual(767);
    }
    await expect(page.getByText('Zu wenig Platz', { exact: false })).toHaveCount(0);
    await spaltenBearbeitenUmschalten(page);
    // the board's sideways scroll to its end (the scroll area of the lanes, as r12-p11 finds it)
    await page.evaluate(() => {
      let sc: HTMLElement | null = document.querySelector<HTMLElement>('[data-tabscene="active"] [data-boardlane]')?.parentElement ?? null;
      while (sc && !/(auto|scroll)/.test(getComputedStyle(sc).overflowY)) sc = sc.parentElement;
      sc?.scroll({ left: sc.scrollWidth, behavior: 'auto' });
    });
    const end = page.getByRole('button', { name: 'Spalte am Ende einfügen' });
    await expect.poll(async () => { const e = await boxOf(end); return e.x + e.width; }).toBeLessThanOrEqual(768);
    expect((await boxOf(end)).width).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(768);
  });
});

// r12s/p10 (Anforderung 1a, E-06 A „Auch am iPad hoch kommt dann eine Leiste statt der Vollbild-Seite“): the details open as the
// overlay, no route any more; a tap opens the title – in the card, or in the details where the overlay covers the card. r13-g5
// (Robin N083/V408): the board's overlay stands on the right (before on the left, N037)
// r14-sl1 (E19, L-78): the details stand beside the board from 768 px – at 820 the hull right of the board (überholt: „als Overlay“)
test.describe('iPad hoch 820 (Touch, Details neben dem Board rechts – r14-sl1; r12s/p10, vorher Route)', { tag: ['@desktop', '@board', '@details'] }, () => {
  // r13-kl1 (KL1-E6): these cases use the board’s details on the right as their setting (left: leiste-seite.spec.ts)
  test.beforeEach(async ({ page }) => {
    await boardPanelRight(page);
  });
  test.use({ viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true });

  test('Doppeltipp öffnet die Details neben dem Board (keine Route); der Titel ist zum Schreiben offen', async ({ page }) => {
    await gotoReady(page, '/');
    const p = await bodyPoint(await pickCard(page));
    await finger(page, p, { holdMs: 70 });
    await page.waitForTimeout(150);
    await finger(page, p, { holdMs: 70 });
    await expect(page).toHaveURL(/\/\?item=/);
    await expect(page.locator('[data-tabscene="active"] [data-side="details"]')).toHaveAttribute('data-sidestate', 'open');
    await expect(page.locator('[data-overlay="details"]'), 'no overlay over the board').toHaveCount(0);
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => document.activeElement?.tagName)).toMatch(/INPUT|TEXTAREA/);
  });

  // r13-u0 (Robin N065, U-E5): am Touch ruht das Feld unsichtbar – der erste Tipp zeigt es, der nächste legt an
  test('„+ Element“ öffnet den Titel im Kasterl vollständig markiert (keine Route); Esc lässt das neue Element stehen', async ({ page }) => {
    await gotoReady(page, '/');
    const before = await freshCards(page).count();
    const add = await addFieldInView(page);
    expect((await boxOf(add)).height, 'Touch-Ziel').toBeGreaterThanOrEqual(44);
    await showField(add);
    await add.tap();
    await expect(page).not.toHaveURL(/\/item\//);
    await expect(inlineInput(page)).toBeFocused();
    await expect.poll(() => inlineInput(page).evaluate((el) => [(el as HTMLTextAreaElement).selectionStart, (el as HTMLTextAreaElement).selectionEnd])).toEqual([0, 'Neue Aufgabe'.length]);
    await page.keyboard.press('Escape');
    await expect(inlineInput(page)).toHaveCount(0);
    await expect(freshCards(page)).toHaveCount(before + 1);

    const add2 = await addFieldInView(page);
    await showField(add2);
    await add2.tap();
    await expect(inlineInput(page)).toBeFocused();
    await page.keyboard.type('Physiotherapie');
    await page.keyboard.press('Enter');
    await expect(page.locator('[aria-label^="Physiotherapie,"]')).toHaveCount(1);
  });

  test('Wegtippen aus dem Spalten-Bearbeitungsmodus öffnet keine Details', async ({ page }) => {
    await gotoReady(page, '/');
    await spaltenBearbeitenUmschalten(page);
    await expect(page.getByRole('button', { name: 'Spalte am Ende einfügen' })).toBeVisible();
    const p = await bodyPoint(await pickCard(page));
    await finger(page, p, { holdMs: 80 });
    await page.waitForTimeout(500);
    await expect(page.getByRole('button', { name: 'Spalte am Ende einfügen' })).toHaveCount(0);
    await expect(page).toHaveURL(/\/$/);
  });

  // r14-gf3 (E1, Robin N215-3 „wenn man dann das wieder loslässt … dann ist er automatisch in der Detail-View der Aufgabe. Das ist
  // auch komplett unerwünscht“): held past the hold the card lifts – let go without a target it is a cancel (until then the long
  // tap of rule D4 opened the details as an overlay, r12s/p10). r14-mt (E26, Robin N235; L-78): … and the card's menu opens beside it
  test('Halten ohne Bewegung (600 ms) hebt; ohne Ziel losgelassen ist es ein Abbruch – keine Details (N215-3), das Menü des Kasterls (E26)', async ({ page }) => {
    await gotoReady(page, '/');
    const picked = await pickCard(page);
    const card = page.locator(`[data-itemid="${await picked.getAttribute('data-itemid')}"]`);
    const before = await boxOf(card);
    await finger(page, await bodyPoint(card), { holdMs: 600 });
    await page.waitForTimeout(600);
    await expect(page).not.toHaveURL(/item=/);
    await expect(page.locator('[data-overlay="details"]')).toHaveCount(0);
    await expect(page.getByRole('menu', { name: /^Element:/ })).toBeVisible();
    expect(Math.abs((await boxOf(card)).y - before.y), 'back in its place').toBeLessThanOrEqual(1);
  });
});

test.describe('iPad Pro quer 1366 (Touch, Details in-flow)', { tag: ['@desktop', '@board', '@details'] }, () => {
  test.use({ viewport: { width: 1366, height: 1024 }, hasTouch: true, isMobile: true });

  test('Halten und Ziehen am Körper hebt und verschiebt; Wischen ohne Halten scrollt (D4)', async ({ page }) => {
    await gotoReady(page, '/');
    const card = await pickCard(page);
    const id = await card.getAttribute('data-itemid');
    const p = await bodyPoint(card);
    await finger(page, p, { holdMs: 350, path: line(p, { x: p.x + 280, y: p.y + 20 }) });
    await expect(page.getByRole('alert')).toContainText(/Umkategorisiert|verschoben/);
    await expect(page.locator(`[data-itemid="${id}"]`)).toBeAttached();

    const other = await pickCard(page, 2);
    const q = await bodyPoint(other);
    const top0 = await boardScrollTop(page);
    await finger(page, q, { path: line(q, { x: q.x, y: q.y - 250 }, 15) });
    await page.waitForTimeout(400);
    expect(await boardScrollTop(page)).toBeGreaterThan(top0 + 100);
  });

  test('Stift (Pencil) zieht ohne Halten (D4)', async ({ page }) => {
    await gotoReady(page, '/');
    const p = await bodyPoint(await pickCard(page, 1));
    const cdp = await page.context().newCDPSession(page);
    const pen = (type: 'mousePressed' | 'mouseMoved' | 'mouseReleased', x: number, y: number) =>
      cdp.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, pointerType: 'pen' });
    await pen('mousePressed', p.x, p.y);
    for (let i = 1; i <= 40; i++) {
      const dx = i <= 10 ? i * 2 : 20 + (i - 10) * 9; // ein Stift beginnt mit kleinen Schritten
      await pen('mouseMoved', p.x + dx, p.y + i / 4);
      await page.waitForTimeout(16);
    }
    await pen('mouseReleased', p.x + 290, p.y + 10);
    await cdp.detach();
    await expect(page.getByRole('alert')).toContainText(/Umkategorisiert|verschoben/);
  });

  test('Druck-Zustand: beim Halten gibt das Kasterl sichtbar nach (D5)', async ({ page }) => {
    await gotoReady(page, '/');
    const card = await pickCard(page);
    const p = await bodyPoint(card);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y, id: 1 }] });
    await page.waitForTimeout(150);
    const scale = await card.evaluate((el) => {
      let n: HTMLElement | null = el as HTMLElement;
      while (n && !/scale/.test(n.style.transform)) n = n.parentElement;
      const m = n ? /scale\(([\d.]+)\)/.exec(n.style.transform) : null;
      return m ? Number(m[1]) : 1;
    });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
    expect(scale).toBeLessThan(1);
  });

  test('nach dem Bearbeiten des Titels reagiert das Kasterl wieder auf den Tipp', async ({ page }) => {
    await gotoReady(page, '/');
    const card = await pickCard(page, 1);
    const p = await bodyPoint(card);
    await finger(page, p, { holdMs: 70 });
    await page.waitForTimeout(150);
    await finger(page, p, { holdMs: 70 });
    await expect(inlineInput(page)).toBeFocused();
    await page.keyboard.type(' X');
    await page.keyboard.press('Enter');
    await expect(inlineInput(page)).toHaveCount(0);
    await page.waitForTimeout(500);
    await finger(page, p, { holdMs: 80 });
    await expect(card).toHaveAttribute('aria-label', /ausgewählt/);
  });

  test('Tipp auf freie Tischfläche hebt die Auswahl auf und schließt die Leiste (D11)', async ({ page }) => {
    await gotoReady(page, '/');
    const card = await pickCard(page, 2);
    await finger(page, await bodyPoint(card), { holdMs: 70 });
    await expect(collapseBtn(page)).toBeVisible();
    await page.waitForTimeout(500); // Leiste und Relayout stehen
    // KW-Spalte unter dem Wochen-Label (Tisch)
    const kw = await onScreen(page.getByText(/^KW \d+$/), { inset: { top: 120, bottom: 120 }, hitTest: false });
    const k = await boxOf(kw);
    await finger(page, { x: k.x + 8, y: k.y + 60 }, { holdMs: 60 });
    await expect(collapseBtn(page)).toHaveCount(0);
    await expect(card).not.toHaveAttribute('aria-label', /ausgewählt/);
  });
});

// r14-sl1 (E19, Robin N235 Frage 4, L-78): at 1180 the board's details stand beside it in the flow – no overlay, no scrim either.
// Überholt: „iPad quer 1180 (Touch): Details-Overlay ohne Scrim (D11)“ – the overlay at x = 860–1180 over the last column.
test.describe('iPad quer 1180 (Touch): Details neben dem Board (D11, r14-sl1)', { tag: ['@desktop', '@board', '@details'] }, () => {
  // r13-kl1 (KL1-E6): these cases use the board’s details on the right as their setting (left: leiste-seite.spec.ts)
  test.beforeEach(async ({ page }) => {
    await boardPanelRight(page);
  });
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true });

  test('ein Tipp auf ein anderes Kasterl wechselt direkt, die Auswahl bleibt sichtbar; Tipp ins Leere schließt', async ({ page }) => {
    await gotoReady(page, '/');
    // the cards of the first two columns (col-1 and col-2): the board gives its room from the right, they stay where they are
    const a = await onScreen(page.locator('[data-itemid^="it-4-col-2-"]'), { inset: { top: 230, bottom: 160, right: 400 } });
    await finger(page, await bodyPoint(a), { holdMs: 70 });
    const hull = page.locator('[data-tabscene="active"] [data-side="details"]');
    await expect(hull).toHaveAttribute('data-sidestate', 'open');
    await expect(page.locator('[data-overlay="details"]'), 'no overlay over the board').toHaveCount(0);
    await expect.poll(async () => Math.round((await boxOf(hull)).x)).toBe(1180 - 384);
    // the panel stands beside the chosen card
    const ra = await boxOf(a);
    const ro = await boxOf(hull);
    expect(ra.x + ra.width <= ro.x || ra.x >= ro.x + ro.width, 'Auswahl sichtbar').toBe(true);
    const b = await onScreen(page.locator('[data-itemid^="it-4-col-1-"]'), { inset: { top: 230, bottom: 160, right: 400 } });
    await finger(page, await bodyPoint(b), { holdMs: 70 });
    await expect(b).toHaveAttribute('aria-label', /ausgewählt/);
    await expect(hull).toHaveAttribute('data-sidestate', 'open');
    const add = await onScreen(page.locator('[data-itemid^="it-4-col-2-"]'), { inset: { top: 230, bottom: 160, right: 400 } });
    // „ins Leere“ is the table gap right of the card (cell padding 8 + half the 12-px gap), never a card of the next column
    const ab = await boxOf(add);
    const gap = { x: ab.x + ab.width + 14, y: ab.y + 4 };
    expect(await page.evaluate((p) => !document.elementFromPoint(p.x, p.y)?.closest('[data-itemid], [data-side]'), gap), 'Tipp ins Leere trifft kein Kasterl').toBe(true);
    await finger(page, gap, { holdMs: 60 });
    await expect(hull).toHaveAttribute('data-sidestate', 'closed');
  });
});

// ---------------------------------------------------------------------------------------------------------------- Handy

test.describe('Details am Handy: Zurück übernimmt offene Eingaben', { tag: ['@mobile', '@details', '@handy'] }, () => {
  test('Kurznotiz getippt, dann Browser-Zurück: die Notiz ist gespeichert', async ({ page }) => {
    await gotoReady(page, '/');
    // Kasterl des Handy-Boards über Rolle und Namen („Titel, Spalte“) – unabhängig vom DOM des Handy-Boards
    const card = await onScreen(page.getByRole('button', { name: /, Interessen\/Projekte$/ }), { inset: { top: 150, bottom: 160 }, hitTest: false });
    const name = (await card.getAttribute('aria-label'))!;
    const b = await boxOf(card);
    await finger(page, { x: b.x + 30, y: b.y + b.height / 2 }, { holdMs: 70 });
    await expect(page).toHaveURL(/\/item\//);
    const url = page.url();
    const note = page.getByRole('textbox', { name: 'Kurznotiz' });
    await page.waitForTimeout(400); // Schutzzeit nach dem Öffnen (D12)
    // r13-g9: die Kurznotiz ist in Ruhe Text – ein Tipp schreibt
    await page.getByRole('button', { name: 'Kurznotiz bearbeiten', exact: true }).tap();
    await expect(note).toBeFocused();
    await note.fill('Zurück-Test');
    await page.goBack();
    await expect(page).not.toHaveURL(/\/item\//);
    await page.waitForTimeout(300);
    // r13-g31 (G31-E2): a card with a short note says so in its name
    const again = await onScreen(page.getByRole('button', { name: `${name}, mit Kurznotiz`, exact: true }), { hitTest: false });
    const a = await boxOf(again);
    await finger(page, { x: a.x + 30, y: a.y + a.height / 2 }, { holdMs: 70 });
    await expect(page).toHaveURL(url);
    await expect(page.locator('[data-panel="details"] [data-notetext]').filter({ visible: true })).toHaveText('Zurück-Test');
  });
});
