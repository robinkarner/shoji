// Guards with the test profile „voll“ in the real formats (r14-gf12, Auftrag runde14-1.0.1 Paket GF12 requirements 1 to 3; Robin
// N218 „Bitte da von Haus aus robust arbeiten“, N222 „diese Overflows … brutale Schlitzer … nicht robust in jedem Format“).
// `?seed=voll` (src/core/store/seedVoll.ts) loads long names and titles, every field, 8 and 30 elements in a cell and the year's
// turn; the rows VOLL_STATES of the one state table (tests/web/gestaltungZustaende.ts, the picture sheet takes them with --voll)
// are walked in every format of the project – the touch context options come from the project, the size from the format:
// desktop 1920, 1440 and 600 (a window with a mouse), tablet 1024, ipad 820, 1180, 1366 × 1024, 1024 × 1366 and 744 (iPad mini,
// split screen), mobile 390, 360 and 844 × 390 (iPhone across).
//
// Per format three cases: the details panel (board, calendar, pinboard; at the phone the item's page), the calendar's detail card
// with its menu, and the rest (rest of every view, the year's turn of the board: KW cells and rows of buttons). The guards:
// expectNoOverflow (nothing over the content edge, a menu row's name never cut) and expectRowsUniform (every row of three or more
// controls of one height). Known findings run as test.fail with the package that fixes them (GF8 closed its two in r14-gf8: the
// details panel with full content and the tray's column filters, R14-GF12-B2 and B3; r14-gf17 closed the menu's „K…“ – a row's
// value gives way to its name) and Robin's open choice for the iPhone across (Überläufe Fund 7: at 844 × 390 the calendar has
// no height). The KW cells stay inside their rows in the web in every format (Robin's pictures 4 and 9 are native, GF15); the
// counter-cases show that each guard finds what it should (L-63).

import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { type CheckAllow, expectNoOverflow, expectRowsUniform, overflowFindings, rowFindings } from './gestaltung';
import { detailsPanel, type Device, FULL, loadFullProfile, openRow, type StateRow, stepsFor, touchOf, VOLL_STATES, type Width, WIDTHS } from './gestaltungZustaende';

/** The formats per project (keys of WIDTHS). */
const FORMATS: Readonly<Record<string, readonly string[]>> = {
  desktop: ['1920', '1440', '600'],
  tablet: ['1024'],
  ipad: ['820t', '1180t', '1366t', '1024t', '744t'],
  mobile: ['390', '360', '844q'],
};
const PROJECT_TAG: Readonly<Record<string, string>> = { desktop: '@desktop', tablet: '@tablet', ipad: '@ipad', mobile: '@mobile' };

/**
 * Known findings and the package that fixes them (Auftrag runde14-1.0.1). `in` names the formats where the finding shows; the
 * case runs as test.fail there and must pass elsewhere.
 */
const KNOWN = {
  // r14-gf8 closed `details` (the details panel with full content, R14-GF12-B3) and `ablage` (the tray's column filters with a
  // mouse, R14-GF12-B2): Chip.tsx at most as wide as its place, the reader breaks long words (Nachweis r14-gf8)
  // r14-gf17 closed `menue` (the context menu with a mouse cut „Kategorie“ to „K…“; Überläufe Fund 6, GF17 requirement 1): the value
  // stands as `value` and gives way, the name stays whole (ContextMenu body)
  quer: { paket: 'Robin', grund: 'Überläufe Fund 7 (Abwägung an Robin, iPhone quer): bei 844 × 390 füllen Kopfzeile, Kalenderkopf und Ablage die Höhe – der Block des Termins ist nicht zu erreichen' },
} as const;

const ALLOW_NONE: readonly CheckAllow[] = [];
/**
 * The details' one designed exception (Nacharbeit Los 1.0.2-B; r14-sl1 Entscheidungen, `dayTrackReach`): at the touch in the narrow
 * stage the day choice's track reaches at most 2 px into the 16-px padding on both sides – eight 44-px targets and the track's frame
 * (354 px) in a content box of 351 px, in one row.
 */
const DETAILS_ALLOW: readonly CheckAllow[] = [
  { pruefung: 'rand', selector: '[data-dayreach]', grund: 'r14-sl1: Tag-Wahl am Touch in der schmalen Stufe je höchstens 2 px im Rand (acht 44-px-Ziele, dayTrackReach)' },
];
/** The rest's exceptions: none since r14-gf8 (the tray's column filters end in „…“ inside the bar, R14-GF12-B2). */
const REST_ALLOW: readonly CheckAllow[] = [];

/** A fresh page at the format's size with the profile loaded. */
async function atFormat(page: Page, width: Width): Promise<void> {
  await page.setViewportSize({ width: width.width, height: width.height });
  await loadFullProfile(page);
}

/** Walks rows: each step of the device, the check after it; the mouse rests outside (a hover plate is drawn only under it). */
async function walk(page: Page, width: Width, rows: readonly StateRow[], keys: RegExp, checkAfter: (what: string) => Promise<void>): Promise<number> {
  let steps = 0;
  const ctx = { page, device: width.device as Device, touch: touchOf(width) };
  for (const row of rows) {
    if (!row.devices.includes(width.device)) continue;
    const mine = stepsFor(row, width.device).filter((s) => keys.test(s.key));
    if (!mine.length) continue;
    if (row.panelSide) {
      await page.addInitScript((s) => {
        const g = globalThis as unknown as Record<string, unknown>;
        g.__APP_PANEL_SIDE__ = { ...((g.__APP_PANEL_SIDE__ ?? {}) as object), ...s };
      }, row.panelSide);
    }
    await openRow(page, row);
    for (const step of mine) {
      await test.step(`${row.view} ${step.key} ${step.title}`, async () => {
        await step.run(ctx);
        if (!step.keepPointer && !ctx.touch) await page.mouse.move(2, Math.round(width.height / 2));
        await checkAfter(`${row.view} ${step.key} ${width.key}`);
        steps += 1;
        if (step.after) await step.after(ctx);
      });
    }
  }
  return steps;
}

for (const [project, keys] of Object.entries(FORMATS)) {
  test.describe(`waechter-voll · ${project}`, { tag: [PROJECT_TAG[project], '@waechter'] }, () => {
    for (const key of keys) {
      const width = WIDTHS.find((w) => w.key === key)!;
      const wide = width.device !== 'handy';

      // r14-gf8 closed KNOWN.details (Robin N218, GF8 requirements 2, 3, 5 and 6): chips at most as wide as their place, the range's
      // name cut and its time whole, „eigene“ a chip of the row, the editor's controls one height, long words broken in the reader
      test(`${key}: Details-Leiste mit allen Feldern – kein Überlauf, Reihen einheitlich`, async ({ page }) => {
        test.setTimeout(240_000);
        await atFormat(page, width);
        const rows = wide ? VOLL_STATES.filter((r) => ['wochenboard', 'kalender', 'pinnwand'].includes(r.view)) : VOLL_STATES.filter((r) => r.view === 'element');
        const steps = await walk(page, width, rows, wide ? /^V2[trd]?$/ : /^V1t?$/, async (what) => {
          const panel = detailsPanel(page);
          if (!wide || (await panel.count()) > 0) {
            await expectNoOverflow(page, { allow: DETAILS_ALLOW, what });
            await expectRowsUniform(wide ? panel : page, { allow: ALLOW_NONE, what });
          }
        });
        expect(steps, 'the details were shown').toBeGreaterThan(0);
      });

      test(`${key}: Detailkarte und ihr Menü – kein Überlauf, Zeilenname nie gekürzt`, async ({ page }) => {
        test.skip(!wide, 'unter 768 px öffnet ein Block die Details als Seite – keine Detailkarte, kein Menü daran (der Fall „Details-Leiste“ prüft die Seite)');
        // measured (Nachweis r14-gf12): with a mouse the menu showed the value and the keys beside the names – „K…“; r14-gf17: the
        // value gives way, the name stands whole in every format (at the touch the value shows now too). At 844 × 390 the calendar
        // has no height left (Überläufe Fund 7)
        const known = key === '844q' ? KNOWN.quer.grund : null;
        test.fail(!!known, known ?? '');
        test.setTimeout(180_000);
        await atFormat(page, width);
        // the hour grid first: there the full appointment is a block of its own (in its range it may sit under „+ n weitere“).
        // r14-kl (E4, L-78): the card's „⋯“ and with it the step „V2m“ (its menu) are gone (gestaltungZustaende.ts) – two steps
        // now: the hour grid and the card; the card's sections stand where the menu's ways were (V2ks2 … scroll them, not here)
        const steps = await walk(page, width, VOLL_STATES.filter((r) => r.view === 'kalender'), /^(V1s|V2k)$/, async (what) => {
          const card = page.locator('[data-detailcard], [role="menu"]').filter({ visible: true });
          if ((await card.count()) === 0) return;
          if (what.includes('V2k')) await expect(page.locator(`[data-detailcard="${FULL.item}"]`), 'the card is the full appointment’s').toHaveCount(1);
          await expectNoOverflow(page, { allow: ALLOW_NONE, what });
          await expectRowsUniform(card.first(), { allow: ALLOW_NONE, what });
        });
        expect(steps).toBe(2);
      });

      test(`${key}: Ruhe in jeder Ansicht und der Jahreswechsel – KW-Zellen und Reihen ohne Befund`, async ({ page }) => {
        test.setTimeout(240_000);
        await atFormat(page, width);
        // the item's own page is the details panel's case
        const steps = await walk(page, width, VOLL_STATES.filter((r) => r.view !== 'element'), /^V1[js]?$/, async (what) => {
          await expectNoOverflow(page, { allow: REST_ALLOW, what });
          await expectRowsUniform(page, { allow: ALLOW_NONE, what });
        });
        expect(steps).toBeGreaterThanOrEqual(wide ? 8 : 7);
      });
    }
  });
}

// Counter-cases (L-63): each guard reports what it should – a row with one control 4 px higher, a KW cell lower than its range,
// a chip of the details panel wider than its edge. Desktop only (the guards measure the same in every format).
test.describe('waechter-voll · Gegenfälle', { tag: ['@desktop', '@waechter'] }, () => {
  test('Gegenfall: eine Reihe mit einem 4 px höheren Knopf, eine zu niedrige KW-Zelle und ein zu breiter Chip werden gemeldet', async ({ page }) => {
    const width = WIDTHS.find((w) => w.key === '1440')!;
    await atFormat(page, width);
    const board = VOLL_STATES.find((r) => r.view === 'wochenboard' && r.state === 'V')!;
    await openRow(page, board);
    expect(await rowFindings(page), 'the board at rest has no uneven row').toEqual([]);
    // the top bar's views: five tabs of one height – one of them 4 px higher
    await page.locator('[data-tabscene="active"] [role="tablist"] [role="tab"]').first().evaluate((el: HTMLElement) => el.style.setProperty('height', `${el.getBoundingClientRect().height + 4}px`, 'important'));
    expect((await rowFindings(page)).map((f) => f.text).join('\n'), 'the higher tab is found').toMatch(/Reihe .* px/);
    // the current week's KW cell 20 px high: its range reaches below it
    await page.locator('[data-tabscene="active"] [data-focustarget="kwcurrent"]').first().evaluate((line: HTMLElement) => {
      const cell = line.parentElement!;
      cell.style.setProperty('height', '20px', 'important');
      cell.style.setProperty('overflow', 'visible', 'important');
    });
    const kw = (await overflowFindings(page)).map((f) => f.text).join('\n');
    expect(kw, 'the KW cell is found').toMatch(/KW-Zelle KW \d+: .* unten \+/);
    // the details of the full item: its first column chip 120 px wider than the panel's edge allows
    const details = stepsFor(board, 'maus').find((s) => s.key === 'V2')!;
    await details.run({ page, device: 'maus' });
    await page.mouse.move(2, 450);
    const before = (await overflowFindings(page)).filter((f) => f.text.startsWith('Details-Leiste') && f.text.includes('Interessen, Projekte'));
    expect(before, 'the active column chip fits before').toEqual([]);
    await detailsPanel(page).getByRole('button', { name: /^Interessen, Projekte und Weiterbildung/ }).first().evaluate((el: HTMLElement) => {
      const face = (el.firstElementChild as HTMLElement | null) ?? el;
      face.style.setProperty('width', `${el.getBoundingClientRect().width + 120}px`, 'important');
      face.style.setProperty('max-width', 'none', 'important');
    });
    const after = (await overflowFindings(page)).map((f) => f.text).join('\n');
    expect(after, 'the widened chip is found').toMatch(/Details-Leiste: div „Interessen, Projekte.* rechts \+/);
    // r14-gf8: a text is measured by its glyphs – the hint line under the details kept on one line runs over and is found (a
    // space hanging past a wrapped line's end is no glyph and no finding)
    await detailsPanel(page)
      .locator('[data-detailshint] *')
      .first()
      .evaluate((el: HTMLElement) => el.style.setProperty('white-space', 'nowrap', 'important'));
    const hint = (await overflowFindings(page)).map((f) => f.text).join('\n');
    expect(hint, 'the unwrapped hint is found').toMatch(/Details-Leiste: Text „Interessen, Projekte.* rechts \+/);
  });

  // r14-gf3 (R14-GF12-B2): the calendar's tray is guarded – a card of the tray 300 px wider than its bar is found; r14-gf8: the
  // column filters end inside the bar, nothing of the tray is excepted any more
  test('Gegenfall: eine zu breite Karte der Kalender-Ablage wird gemeldet, ohne Ausnahme in der Ablage', async ({ page }) => {
    const width = WIDTHS.find((w) => w.key === '1440')!;
    await atFormat(page, width);
    await openRow(page, VOLL_STATES.find((r) => r.view === 'kalender' && r.state === 'V')!);
    await page.mouse.move(700, 450);
    const side = page.locator('[data-tabscene="active"] [data-calside="open"]');
    await expect(side, 'the tray stands open as the side bar at 1440').toHaveCount(1);
    const card = side.locator('[data-itemid]').first();
    const id = await card.getAttribute('data-itemid');
    const before = await overflowFindings(page, REST_ALLOW);
    expect(before.filter((f) => f.allowedBy < 0).map((f) => f.text), 'no finding before').toEqual([]);
    // Nacharbeit Los 1.0.2-D: an icon counts by its strokes – the plus of „+ Aufgabe“ stands at the edge (the empty rim of its box
    // lies outside); 3 px further out its stroke is over the edge and found
    const plus = side.locator('[data-trayaction="task"] svg').first();
    await plus.evaluate((el) => (el as unknown as HTMLElement).style.setProperty('transform', 'translateX(-3px)'));
    const pushed = (await overflowFindings(page, REST_ALLOW)).filter((f) => f.allowedBy < 0).map((f) => f.text);
    expect(pushed.join('\n'), 'the pushed icon is found').toMatch(/^Ablage: svg .* links \+[23]\.\d$/m);
    expect(pushed, 'only it').toHaveLength(1);
    await plus.evaluate((el) => (el as unknown as HTMLElement).style.removeProperty('transform'));
    // the card and its face (the drawn box) 300 px wider
    await card.evaluate((el: HTMLElement) => {
      const w = `${el.getBoundingClientRect().width + 300}px`;
      for (const e of [el, el.firstElementChild as HTMLElement | null]) {
        e?.style.setProperty('width', w, 'important');
        e?.style.setProperty('max-width', 'none', 'important');
      }
    });
    const open = (await overflowFindings(page, REST_ALLOW)).filter((f) => f.allowedBy < 0).map((f) => f.text);
    expect(open.join('\n'), `the widened card ${id} is found`).toMatch(/^Ablage: .* rechts \+/m);
  });
});
