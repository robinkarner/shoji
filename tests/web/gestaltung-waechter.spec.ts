// Design guard (N187 R9/R11, Paket r13-gk1; docs/runde13/n187/SPEZ.md §8.2, §9 A9 and A15): every view in the states Z1 to Z5 of
// the one table tests/web/gestaltungZustaende.ts (the picture sheet reads it too), with the demo data, in Chrome WITH real scroll
// bars – Playwright's --hide-scrollbars hid the arrows in Robin's card from every test and picture (L-94). After each state:
// expectNoStrayScroll (no field and no small box scrolls), expectBarUniform (top bar), expectSwitchesUniform (Segmented of a row),
// expectRowsUniform (every row of three or more controls of one height, r14-gf3 for R14-GF12-B4), in Z2 expectApart (top bar and
// element panel). Exceptions only through the lists below, each with its reason and, where another package fixes it, its finding
// key – never silent.
//
// desktop (1440 mouse), tablet (1024 mouse), ipad (820 touch), mobile (390 touch): each view dark (Z1 to Z5) and light (Z1 and
// Z2, the picture sheet's scope; R13-GK1-B8); a state a device
// lacks is noted with its reason (table). desktop dark of the board is the cross-section @smoke. The pages outside the views
// (settings, sync, an item's and a document's page) in Z1 at 1440 dark and 390; settings and sync also in a low window (1280×600,
// R13-GK1-B5), where they overflow and must draw the thin bar. desktop also: the counter-case (a title field
// 1 px too low must be found, also inside the board's scroll area) and A15 (the title field of three appointments at 1440 and 1920
// × device scale 1, 1.25 and 1.5: scrollHeight == clientHeight).

import type { Page } from '@playwright/test';

import { spaltenBearbeitenUmschalten } from './ansicht';
import { colourDistance, pixelAt, pixelsOf } from './bildpunkte';
import { expect, fixClock, test } from './fixtures';
import { type CheckAllow, expectApart, expectBarUniform, expectNoStrayScroll, expectRowsUniform, expectSwitchesUniform, findStrayScroll, type ScrollAllow } from './gestaltung';
import { demoMarker, type Device, missingFor, openRow, PAGES, rowsFor, type Scheme, type StateRow, STATES, stepsFor, topBar, VIEWS, type ViewKey } from './gestaltungZustaende';
// Chrome with its scroll bars (L-94); the cloud's own Chromium stays (playwright.config.ts PW_CHROMIUM)
test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'], ...(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}) } });

const SCENE = '[data-tabscene="active"]';

/** Exceptions of expectNoStrayScroll (selector, reason, finding key). */
const SCROLL_ALLOW: readonly ScrollAllow[] = [
  {
    selector: 'input',
    nurFokus: true,
    grund: 'ein einzeiliges Feld mit dem Fokus scrollt seinen Text unter dem Cursor (Spaltennamen, SPEZ §8.3); ohne Fokus endet ein zu langer Text in „…“',
  },
  {
    selector: '[data-growfield]',
    nurBeiHoechsthoehe: true,
    grund: 'ein Schreibfeld wächst mit seinem Text bis zu seiner Höchsthöhe und scrollt erst dort (Kurznotiz in der Details-Leiste: NOTE_WRITE_LINES Zeilen, R13-GK1-B6); darunter und ohne Höchsthöhe (Karte im Kalender) wird es geprüft wie jedes Feld',
  },
];
/** Exceptions of expectBarUniform. */
const BAR_ALLOW: readonly CheckAllow[] = [
  {
    pruefung: 'unterkante',
    grund: 'Reiter und Werkzeuggruppe der Kopfzeile reichen 1 px über ihre Haarlinie in die Seite (der „Übergang“, R2: „weg damit“) – die Kopfzeile baut GK3 neu (SPEZ §2), dann fällt diese Ausnahme',
    befund: 'R13-GK1-B1',
  },
];
/** Exceptions of expectSwitchesUniform (the first matching entry takes a finding). */
const SWITCH_ALLOW: readonly CheckAllow[] = [
  {
    pruefung: 'heller',
    selector: '[role="toolbar"] [data-segmented]',
    grund: 'die gewählte Ansicht der Kopfzeile trägt den Ton der Seite (der „Übergang“, R2) und ist im Dunkeln dunkler als ihre Spur – die Kopfzeile baut GK3 neu (SPEZ §2)',
    befund: 'R13-GK1-B1',
  },
  // r13-gk2 closed R13-GK1-B2 (the one recipe: the chosen face lighter than its track, Segmented.tsx) and R13-GK1-B3 (Zeitbereiche |
  // Stunden left the top bar): their two exceptions are gone – every switch outside the top bar is checked without one
];
/**
 * Exceptions of expectRowsUniform (r14-gf3, R14-GF12-B4: every row of three or more controls in every state), each by its element:
 * two rows the guard found in Z3 and Z5 (Nachweis los-1.0.1 NACHBESSERUNG-r14-gf3.md). r14-gf8 closed the two rows of the details
 * panel („eigene“ beside the durations, „Ziel“ beside its fields).
 */
const ROW_ALLOW: readonly CheckAllow[] = [
  // R14-GF3S-B1 closed in the Sammelrunde Los 1.0.2-A: the column head's dot, name field and X are one height – 30 with the mouse,
  // 44 at the touch (the field's input; its frame stays 30 px behind it, the compartments row below keeps its place)
  // R14-GF3S-B2 closed in the Sammelrunde Los 1.0.1: the exception chips have the face of „+ Datum“ (32 px, at the touch 44-px hits)
];

const PROJECTS: readonly { name: string; tag: string; device: Device }[] = [
  { name: 'desktop', tag: '@desktop', device: 'maus' },
  { name: 'tablet', tag: '@tablet', device: 'maus' },
  { name: 'ipad', tag: '@ipad', device: 'touch' },
  { name: 'mobile', tag: '@mobile', device: 'handy' },
];

/** The checks after one state (A9, SPEZ §8.2; the rows since r14-gf3, R14-GF12-B4). */
async function guard(page: Page, what: string, scheme: Scheme, chosen: boolean): Promise<void> {
  await expectNoStrayScroll(page, { allow: SCROLL_ALLOW, what });
  const bar = topBar(page);
  const hasBar = (await bar.count()) > 0 && (await bar.first().isVisible());
  if (hasBar) await expectBarUniform(bar.first(), { allow: BAR_ALLOW, what });
  await expectSwitchesUniform(page, { allow: SWITCH_ALLOW, dark: scheme === 'dark', what });
  await expectRowsUniform(page, { allow: ROW_ALLOW, what });
  if (chosen && hasBar) {
    const panel = page.locator(`${SCENE} [data-panel="details"], ${SCENE} [data-overlay="details"]`).filter({ visible: true });
    if ((await panel.count()) > 0) await expectApart(bar.first(), panel.first(), { what: `${what}: Kopfzeile und Element-Leiste` });
  }
}

/** Walks the rows of one view: fresh load per row, the checks after each step. Rows with a panel side run last (the switch stays). */
async function walk(page: Page, rows: readonly StateRow[], device: Device, scheme: Scheme): Promise<void> {
  await demoMarker(page);
  const ordered = [...rows.filter((r) => !r.panelSide), ...rows.filter((r) => r.panelSide)];
  for (const row of ordered) {
    if (row.panelSide) {
      await page.addInitScript((s) => {
        const g = globalThis as unknown as Record<string, unknown>;
        g.__APP_PANEL_SIDE__ = { ...((g.__APP_PANEL_SIDE__ ?? {}) as object), ...s };
      }, row.panelSide);
    }
    await openRow(page, row);
    const ctx = { page, device };
    for (const step of stepsFor(row, device)) {
      await test.step(`${row.view} ${step.key} ${step.title}`, async () => {
        await step.run(ctx);
        await guard(page, `${row.view} ${step.key} ${scheme}`, scheme, row.state.startsWith('Z2'));
        if (step.after) await step.after(ctx);
      });
    }
  }
}

for (const p of PROJECTS) {
  test.describe(`gestaltung-waechter · ${p.name}`, { tag: [p.tag, '@waechter'] }, () => {
    for (const view of VIEWS) {
      for (const scheme of ['dark', 'light'] as const) {
        const smoke = p.name === 'desktop' && view === 'wochenboard' && scheme === 'dark';
        const lacks = missingFor(view, p.device).map((m) => `${m.state}: ${m.reason}`);
        test(`${view} ${scheme === 'dark' ? 'dunkel: Z1 bis Z5' : 'hell: Z1 und Z2'} ohne Bildlaufleiste, Leiste und Umschalter einheitlich`, smoke ? { tag: '@smoke' } : {}, async ({ page }) => {
          test.setTimeout(240_000);
          if (lacks.length) test.info().annotations.push({ type: 'fehlende Zustände', description: lacks.join(' · ') });
          await page.emulateMedia({ colorScheme: scheme });
          // R13-GK1-B8: light only Z1 and Z2 (the picture sheet's scope) – Z3 to Z5 change no geometry between the schemes, and
          // the one colour check (chosen lighter than its track) is the dark one; saves about 40 % of the run
          const rows = rowsFor(view, p.device).filter((r) => scheme === 'dark' || /^Z[12]/.test(r.state));
          await walk(page, rows, p.device, scheme);
        });
      }
    }
    if (p.name === 'desktop' || p.name === 'mobile') {
      for (const view of PAGES) {
        test(`Seite ${view} dunkel: Z1 ohne Bildlaufleiste`, async ({ page }) => {
          await page.emulateMedia({ colorScheme: 'dark' });
          await walk(page, rowsFor(view, p.device), p.device, 'dark');
        });
      }
    }
  });
}

/** The board's Z1 row (A15 and the counter-case start there). */
const BOARD: StateRow = STATES.find((r) => r.view === ('wochenboard' as ViewKey) && r.state === 'Z1')!;
const card = (page: Page, id: string) => page.locator(`${SCENE} [data-itemid="${id}"][data-inline="1"]`).first();
const field = (page: Page) => page.locator(`${SCENE} textarea[aria-label="Titel bearbeiten"]`).first();

test.describe('gestaltung-waechter · Gegenfall und A15 (Maus)', { tag: ['@desktop', '@waechter'] }, () => {
  test('Gegenfall: ein Titelfeld 1 px zu niedrig wird gefunden, auch in der Scrollfläche des Boards', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await demoMarker(page);
    await openRow(page, BOARD);
    await card(page, 'el-team-runde').click({ position: { x: 24, y: 10 } });
    await expect(field(page)).toBeVisible();
    await expectNoStrayScroll(page, { allow: SCROLL_ALLOW, what: 'vor dem Gegenfall' });
    const h = await field(page).evaluate((t: HTMLTextAreaElement) => {
      const before = t.clientHeight;
      t.style.setProperty('height', `${before - 1}px`, 'important');
      t.style.setProperty('flex', 'none', 'important');
      t.style.setProperty('min-height', '0', 'important');
      return { before, after: t.clientHeight, scroll: t.scrollHeight, inArea: !!t.parentElement?.closest('[data-scrollarea]') };
    });
    test.info().annotations.push({ type: 'Gegenfall', description: JSON.stringify(h) });
    expect(h.after, 'the test style makes the field 1 px lower').toBe(h.before - 1);
    const found = await findStrayScroll(page, SCROLL_ALLOW);
    expect(found.filter((f) => f.allowedBy < 0).map((f) => f.text).join('\n'), 'the guard reports the field').toContain('Titel bearbeiten');
    // the wanted scroll areas draw thin bars (SPEZ §8.3: 10 px without arrows instead of Windows' 15 px)
    const bars = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-tabscene="active"] [data-scrollarea]')].map((el) => el.offsetWidth - el.clientWidth).filter((w) => w > 0));
    test.info().annotations.push({ type: 'Balkenbreiten', description: JSON.stringify(bars) });
    expect(bars.length, 'the board and the details draw a bar').toBeGreaterThan(0);
    for (const w of bars) expect(w, 'a thin bar').toBeLessThanOrEqual(10);
  });

  // R13-GK1-G3 (mock-up w-1440-*-seitenleiste.png: the week's band and line run to the window's edge, only the thumb lies over
  // them): the bar's lane showed the flat page tone, a 10-px strip in front of the current week's band
  test('Bahn des Board-Balkens: neben dem Inhalt trägt sie Ton und Wochenlinie der Zeile (aktuelle Woche, dunkel und hell)', async ({ page }) => {
    for (const scheme of ['dark', 'light'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await demoMarker(page);
      await openRow(page, BOARD);
      const lane = page.locator(`${SCENE} [data-barlane]`);
      await expect(lane).toHaveCount(1);
      // the current week's row (its KW label is the focus target), pulled into the middle of the view
      const row = page.locator(`${SCENE} [data-boardweek]`).filter({ has: page.locator('[data-focustarget="kwcurrent"]') });
      await row.evaluate((el) => {
        let n = el.parentElement;
        while (n && !(n.scrollHeight > n.clientHeight + 10 && /(auto|scroll)/.test(getComputedStyle(n).overflowY))) n = n.parentElement;
        n!.scrollTop += el.getBoundingClientRect().top - 300;
      });
      await page.mouse.move(700, 880);
      await page.waitForTimeout(300);
      const [l, r] = [await lane.boundingBox(), await row.boundingBox()];
      const pixels = await pixelsOf(page, await page.screenshot({ animations: 'disabled' }));
      // the lane's outer columns (the 6-px thumb stands 2 px in from both sides of the 10-px lane) against the KW column of the row
      const kwX = r!.x + 4;
      for (const y of [r!.y + 20, r!.y + r!.height - 1]) {
        const want = pixelAt(pixels, kwX, y);
        for (const x of [l!.x, l!.x + l!.width - 1]) {
          const got = pixelAt(pixels, x, y);
          expect(colourDistance(got, want), `${scheme}: lane at x ${x}, y ${Math.round(y)} (${got}) like the row's KW column (${want})`).toBeLessThanOrEqual(2);
        }
      }
    }
  });

  // R13-GK1-B6 (SPEZ §8.2: fields are always checked): the note's field in the details grows up to six lines and scrolls only there
  test('Gegenfall Kurznotiz: unter der Höchsthöhe meldet der Wächter 1 px Überlauf, an der Höchsthöhe ist das Scrollen gewollt', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await demoMarker(page);
    const row = STATES.find((r) => r.view === 'wochenboard' && r.state === 'Z2')!;
    await openRow(page, row);
    for (const step of stepsFor(row, 'maus')) await step.run({ page, device: 'maus' });
    const panel = page.locator(`${SCENE} [data-panel="details"]`).filter({ visible: true }).first();
    await panel.getByText('Kurznotiz hinzufügen', { exact: true }).click();
    const note = panel.locator('textarea[aria-label="Kurznotiz"]');
    await expect(note).toBeVisible();
    await expect(note).toHaveAttribute('data-growfield', '1');
    await expectNoStrayScroll(page, { allow: SCROLL_ALLOW, what: 'Kurznotiz, eine Zeile' });
    const noteHit = async () => (await findStrayScroll(page, SCROLL_ALLOW)).find((f) => f.text.includes('Kurznotiz'));
    // one line, the field 1 px too low (below its max height): a finding the exceptions do not admit
    await note.evaluate((t: HTMLTextAreaElement) => t.style.setProperty('height', `${t.offsetHeight - 1}px`, 'important'));
    expect((await noteHit())?.allowedBy, 'below its max height the field is checked like every field').toBe(-1);
    await note.evaluate((t: HTMLTextAreaElement) => t.style.removeProperty('height'));
    // eight lines: the field stands at its max height and scrolls – wanted, admitted only there
    for (let i = 1; i <= 8; i++) {
      await page.keyboard.type(`Zeile ${i}`);
      if (i < 8) await page.keyboard.press('Shift+Enter');
    }
    const hit = await noteHit();
    test.info().annotations.push({ type: 'Kurznotiz', description: hit?.text ?? 'kein Überlauf' });
    expect(hit, 'eight lines overflow the six-line field').toBeDefined();
    expect(hit!.allowedBy, 'admitted at its max height').toBeGreaterThanOrEqual(0);
    await page.keyboard.press('Escape');
  });

  // R13-GK1-B5 (SPEZ §8.3): at 1440×900 the pages fit – in a low window they overflow, and then their bar must be the thin one
  test('Seiten Einstellungen und Sync & Geräte im niedrigen Fenster (1280×600): die Seite scrollt mit dem dünnen Balken', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 600 });
    await page.emulateMedia({ colorScheme: 'dark' });
    await demoMarker(page);
    for (const view of ['einstellungen', 'abgleich'] as const) {
      await openRow(page, rowsFor(view, 'maus')[0]);
      await expectNoStrayScroll(page, { allow: SCROLL_ALLOW, what: `Seite ${view} 1280×600` });
      const areas = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('*')]
          .filter((el) => el.scrollHeight - el.clientHeight >= 1 && ['auto', 'scroll'].includes(getComputedStyle(el).overflowY) && el.clientHeight > 300)
          .map((el) => ({ marked: el.hasAttribute('data-scrollarea'), bar: el.offsetWidth - el.clientWidth })),
      );
      test.info().annotations.push({ type: `Seite ${view}`, description: JSON.stringify(areas) });
      expect(areas.length, `${view}: the page overflows at 1280×600`).toBeGreaterThan(0);
      for (const a of areas) {
        expect(a.marked, `${view}: the page's scroll area carries data-scrollarea`).toBe(true);
        expect(a.bar, `${view}: a thin bar`).toBeLessThanOrEqual(10);
      }
    }
  });

  test('Spaltennamen im Modus „Bearbeiten“ (1024): ohne Fokus „…“, mit Fokus scrollt der Text nur über die Fokus-Ausnahme', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.emulateMedia({ colorScheme: 'dark' });
    await demoMarker(page);
    await openRow(page, BOARD);
    // r13-gk3 (SPEZ N187 §3.3): the menu „Ansicht“ › „Spalten bearbeiten …“ starts the mode
    await spaltenBearbeitenUmschalten(page);
    const name = page.locator(`${SCENE} input[aria-label="Spaltenname Familie & Freunde"]`);
    await expect(name).toBeVisible();
    const m = await name.evaluate((el: HTMLInputElement) => ({ client: el.clientWidth, scroll: el.scrollWidth, cut: getComputedStyle(el).textOverflow }));
    test.info().annotations.push({ type: 'Spaltenname', description: JSON.stringify(m) });
    expect(m.scroll, 'the name is longer than its field at 1024').toBeGreaterThan(m.client);
    expect(m.cut, 'at rest it ends in „…“').toBe('ellipsis');
    await expectNoStrayScroll(page, { allow: SCROLL_ALLOW, what: 'Spaltennamen ohne Fokus' });
    // the state before r13-gk1 (no „…“): the guard finds the name
    await name.evaluate((el: HTMLInputElement) => el.style.setProperty('text-overflow', 'clip', 'important'));
    expect((await findStrayScroll(page)).map((f) => f.text).join('\n'), 'without „…“ the cut name is a finding').toContain('Familie & Freunde');
    await name.evaluate((el: HTMLInputElement) => el.style.removeProperty('text-overflow'));
    // with the focus the text scrolls in the field: a finding the focus exception admits, and only it
    await name.focus();
    const hit = (await findStrayScroll(page, SCROLL_ALLOW)).find((f) => f.text.includes('Familie & Freunde'));
    expect(hit, 'the focused name overflows its field').toBeDefined();
    expect(hit!.allowedBy, 'admitted by the focus exception').toBeGreaterThanOrEqual(0);
    await page.keyboard.press('Escape');
  });

  test('A15: das Titelfeld dreier Termine scrollt nie – 1440 und 1920 × Skalierung 1, 1,25 und 1,5', async ({ browser, baseURL }) => {
    test.setTimeout(300_000);
    const measured: string[] = [];
    for (const width of [1440, 1920]) {
      for (const scale of [1, 1.25, 1.5]) {
        const context = await browser.newContext({ viewport: { width, height: width === 1920 ? 1080 : 900 }, deviceScaleFactor: scale, colorScheme: 'dark', locale: 'de-AT', timezoneId: 'Europe/Vienna', baseURL });
        const errors: string[] = [];
        try {
          const page = await context.newPage();
          page.on('pageerror', (e) => errors.push(e.message));
          await fixClock(page);
          await demoMarker(page);
          await openRow(page, BOARD);
          for (const [id, title] of [
            ['el-a+1b', 'Angebot präsentieren'],
            ['el-team-runde', 'Team-Runde'],
            ['el-kino', 'Kino mit Tim'],
          ] as const) {
            const c = card(page, id);
            await c.scrollIntoViewIfNeeded();
            await c.click({ position: { x: 24, y: 10 } });
            await expect(field(page)).toBeVisible();
            await expect(field(page)).toHaveValue(title);
            await page.waitForTimeout(400);
            const m = await field(page).evaluate((t: HTMLTextAreaElement) => ({ client: t.clientHeight, scroll: t.scrollHeight }));
            measured.push(`${width}×${scale} ${title}: ${m.client}/${m.scroll}`);
            expect.soft(m.scroll, `${title} bei ${width} px × ${scale}: scrollHeight == clientHeight`).toBe(m.client);
            await expectNoStrayScroll(page, { allow: SCROLL_ALLOW, what: `${title} ${width}×${scale}` });
            await page.keyboard.press('Escape');
          }
        } finally {
          await context.close();
        }
        expect(errors, `Seitenfehler bei ${width}×${scale}`).toEqual([]);
      }
    }
    test.info().annotations.push({ type: 'A15', description: measured.join(' · ') });
  });
});
