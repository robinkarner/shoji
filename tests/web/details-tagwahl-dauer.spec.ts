// The details panel with full content (r14-gf8, Auftrag runde14-1.0.1 Paket GF8; Robin N218 with Bild 9: „Tag ist kaputt, Samstag,
// Sonntag wird irgendwo hin formatiert. Wieso genau eigene so viel größer ist als … 30, 45 … Bitte da von Haus aus robust
// arbeiten“). With the test profile „voll“ (`?seed=voll`: long names, every field) in the formats of the order – 1920, 1440, 1024
// with a mouse, 1180 and 820 at the iPad's touch, 390 and 360 at the phone (the item's own page):
// - the day choice stands in one row where eight cells fit, else in two rows of four inside its frame – nothing over the heading
//   „ZEIT“ (requirement 1);
// - „eigene“ is one more chip of the durations: the same visible height, font and shape, in the same row, 44 px at the touch
//   (requirement 2);
// - the time range chips of the task stay inside the panel, a long name ends in „…“, the time stays whole (requirements 5 and 6);
// - the repeat editor: the weekdays in one row or as 4 + 3 (never „So“ alone), „Alle [Feld] [Einheit]“ one height (requirement 7);
// - at the touch the week of the year's turn reads whole in the week stepper (two lines instead of „…“, requirement 3).
// The guards over all formats (no overflow, rows of one height) run in waechter-voll.spec.ts; this spec checks the package's own
// requirements by their geometry.
// r14-gf8 Nachbesserung (Prüfung 1 and the design review): every control of the repeat editor inside the content's right edge
// (R14-GF8-B2); one height per row – the details' controls 32 with a mouse, the time and repeat controls 44 at the touch, the chips
// as high as the fields beside them (G1, G2); the goal's „bis“ and „danach“ in the label column (G1, G4); the week stepper one line
// at its fixed height, a week across the year in a shorter form (G4, überholt: „zweizeilig“); the time ranges as a list of equal
// chips with the bounds in one column (G4); the documents' chips wrap, none is cut at the panel's edge (G3); the calendar card's
// time chip with a long range name inside the card, its bounds whole (G5).
// r14-dz (Auftrag runde14-1.0.2-teil-d Paket DZ Abnahme (c), E45; Robin N283; L-78): the heading „ZEIT“ and the duration's chips
// are gone – the form „Zeit“ ([data-timeform]) under the day choice, the duration one choice „1 h ˅“ whose „Eigene …“ opens a field
// of the same face; the rows never wrap.

import { chromium, type Locator, type Page } from '@playwright/test';

import { boxOf, dailyBackupOff, expect, fixClock, freezeDevServer, test, wheelSnapOff } from './fixtures';
import { FULL, loadFullProfile, touchOf, type Width, WIDTHS } from './gestaltungZustaende';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const FORMATS: readonly { project: string; tag: string; keys: readonly string[] }[] = [
  { project: 'desktop', tag: '@desktop', keys: ['1920', '1440'] },
  { project: 'tablet', tag: '@tablet', keys: ['1024'] },
  { project: 'ipad', tag: '@ipad', keys: ['820t', '1180t'] },
  { project: 'mobile', tag: '@mobile', keys: ['390', '360'] },
];

/**
 * Rows of the day choice per format: two rows of four where eight 44-px targets do not fit the content (the 360 phone). r14-sl1
 * (E17, requirement 1 „Tag-Wahl … in jeder Stufe einzeilig“, L-78): the iPad's panel is 384 px at its narrow stage – one row
 * (überholt: 4 + 4 in the 320-px overlay at 1180t and 820t).
 */
const DAY_ROWS: Readonly<Record<string, readonly number[]>> = {
  '1920': [8],
  '1440': [8],
  '1024': [8],
  '1180t': [8],
  '820t': [8],
  '390': [8],
  '360': [4, 4],
};
/** Rows of the repeat editor's weekdays: seven 44-px targets need 310 px – r14-sl1: the 384-px panel has 351 (überholt: 4 + 3 in 288). */
const WEEKDAY_ROWS: Readonly<Record<string, readonly number[]>> = {
  '1920': [7],
  '1440': [7],
  '1024': [7],
  '1180t': [7],
  '820t': [7],
  '390': [7],
  '360': [4, 3],
};

/** The details of an item: its own route (from 768 px the board with the panel beside it – r14-sl1, E19 –, at the phone a page). */
async function openDetails(page: Page, width: Width, id: string): Promise<Locator> {
  await page.setViewportSize({ width: width.width, height: width.height });
  await loadFullProfile(page);
  await page.goto(`/item/${id}`);
  const panel = page.locator(`[data-panel="details"][data-detailsitem="${id}"]`).filter({ visible: true }).first();
  await expect(panel).toBeVisible({ timeout: 60_000 });
  await expect(panel.getByText('KATEGORIE', { exact: true }).first()).toBeVisible();
  // the panel's glide and the fonts
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  return panel;
}

async function press(target: Locator, touch: boolean): Promise<void> {
  await target.scrollIntoViewIfNeeded();
  if (touch) await target.tap();
  else await target.click();
}

/** The elements' boxes grouped into rows by their top (± 1 px), the count per row. */
async function rowsOf(items: Locator): Promise<number[]> {
  const tops = (await Promise.all((await items.all()).map(boxOf))).map((b) => b.y);
  const rows: number[][] = [];
  for (const t of tops) {
    const row = rows.find((r) => Math.abs(r[0] - t) <= 1);
    if (row) row.push(t);
    else rows.push([t]);
  }
  return rows.map((r) => r.length);
}

/** The visible face of a chip (its button's first child) – its height, rounded to half pixels. */
async function faceHeight(chip: Locator): Promise<number> {
  return chip.evaluate((el) => Math.round((el.firstElementChild as HTMLElement).getBoundingClientRect().height * 2) / 2);
}

/**
 * The details' content edge on the right: the day choice's track stretches over the content's width – r14-sl1: less its reach into
 * the padding at the touch in the narrow stage (dayTrackReach; the heading „TAG“ stands at the content's left edge).
 */
async function contentRight(panel: Locator): Promise<number> {
  const day = await boxOf(panel.locator('[data-segmented]').filter({ has: panel.page().getByRole('button', { name: 'kein Tag', exact: true }) }).first());
  const reach = Math.max(0, Math.round((await boxOf(panel.getByText('TAG', { exact: true }).first())).x - day.x));
  return day.x + day.width - reach;
}

/** Every switch, button and field inside `scope` ends at the content's right edge (R14-GF8-B2: a switch 2 px over it). */
async function expectInsideRight(scope: Locator, right: number, what: string): Promise<void> {
  const over = await scope.evaluate((root, edge) => {
    const els = [...root.querySelectorAll('[data-segmented], [role="button"], input, textarea')] as HTMLElement[];
    return els
      .map((el) => ({ name: el.getAttribute('aria-label') ?? el.textContent?.slice(0, 30) ?? el.tagName, right: el.getBoundingClientRect().right }))
      .filter((e) => e.right > edge + 0.5)
      .map((e) => `${e.name}: ${e.right.toFixed(1)} > ${edge.toFixed(1)}`);
  }, right);
  expect(over, `${what}: nichts über den rechten Inhaltsrand`).toEqual([]);
}

/** Opens „Wiederholen › Benutzerdefiniert …“ of the panel's item. */
async function openRepeatEditor(panel: Locator, touch: boolean): Promise<Locator> {
  await press(panel.locator('[data-repeatpick]'), touch);
  await press(panel.page().getByRole('menuitem', { name: 'Benutzerdefiniert …' }), touch);
  const editor = panel.locator('[data-repeateditor]');
  await expect(editor).toBeVisible();
  return editor;
}

for (const { project, tag, keys } of FORMATS) {
  test.describe(`Details-Leiste voll · ${project}`, { tag: [tag, '@details'] }, () => {
    for (const key of keys) {
      const width = WIDTHS.find((w) => w.key === key)!;
      const touch = touchOf(width);

      test(`${key}: Termin – Tag-Wahl im Rahmen, „eigene“ wie die Dauer-Knöpfe, Wochentage und „Alle [Feld] [Einheit]“ im Wiederholen`, async ({ page }) => {
        test.setTimeout(120_000);
        const panel = await openDetails(page, width, FULL.item);

        // requirement 1 (N218-1): every day inside the track, the rows as the width allows, „ZEIT“ below the track
        const track = panel.locator('[data-segmented]').filter({ has: page.getByRole('button', { name: 'kein Tag', exact: true }) }).first();
        await track.scrollIntoViewIfNeeded();
        const tb = await boxOf(track);
        const days = track.getByRole('button');
        await expect(days).toHaveCount(8);
        for (const b of await Promise.all((await days.all()).map(boxOf))) {
          expect(b.x, 'Tag links im Rahmen').toBeGreaterThanOrEqual(tb.x - 0.5);
          expect(b.x + b.width, 'Tag rechts im Rahmen').toBeLessThanOrEqual(tb.x + tb.width + 0.5);
          expect(b.y, 'Tag oben im Rahmen').toBeGreaterThanOrEqual(tb.y - 0.5);
          expect(b.y + b.height, 'Tag unten im Rahmen').toBeLessThanOrEqual(tb.y + tb.height + 0.5);
        }
        expect(await rowsOf(days), 'Zeilen der Tag-Wahl').toEqual(DAY_ROWS[key]);
        // r14-dz (E45, N283; L-78, überholt: the heading „ZEIT“): the form from „Zeit“ on stands under the day choice
        const zeit = await boxOf(panel.locator('[data-timeform]'));
        expect(zeit.y, 'die Form „Zeit“ steht unter der Tag-Wahl').toBeGreaterThanOrEqual(tb.y + tb.height);
        if (touch) await expectTouchZiel(track.getByRole('button', { name: /^Sonntag/ }), 44);

        // requirement 2 (N218-2) – r14-dz (E45, N283; L-78, überholt: „eigene“ as one more chip of the duration row): the duration is
        // a choice „1 h ˅“ with the field's edge; „Eigene …“ turns it into its field – the visible face as high and wide as the
        // choice's, the same corners and frame, the same mono font
        const pick = panel.getByRole('button', { name: /^Dauer, / });
        await pick.scrollIntoViewIfNeeded();
        // the chip's face is its button's child, the field's the drawn face before it (ChipField)
        const pickFace = await pick.evaluate((el) => {
          const f = el.firstElementChild as HTMLElement;
          const cs = getComputedStyle(f);
          return { h: Math.round(f.getBoundingClientRect().height * 2) / 2, w: Math.round(f.getBoundingClientRect().width), radius: cs.borderTopLeftRadius, border: cs.borderTopWidth };
        });
        const pickFont = await pick.locator('div[dir="auto"]').first().evaluate((el) => `${getComputedStyle(el).fontFamily} ${getComputedStyle(el).fontSize}`);
        await press(pick, touch);
        await press(page.getByRole('menu', { name: 'Dauer' }).getByRole('menuitem', { name: 'Eigene …' }), touch);
        const field = panel.getByRole('textbox', { name: 'Dauer eigene' });
        await expect(field).toBeFocused();
        const fieldFace = await field.evaluate((el) => {
          const f = el.parentElement!.firstElementChild as HTMLElement;
          const cs = getComputedStyle(f);
          return { h: Math.round(f.getBoundingClientRect().height * 2) / 2, w: Math.round(f.getBoundingClientRect().width), radius: cs.borderTopLeftRadius, border: cs.borderTopWidth };
        });
        expect(fieldFace, '„eigene“: sichtbare Höhe, Breite, Ecken und Rahmen wie die Auswahl').toEqual(pickFace);
        // the field paints over its face (in light the face is white: under it the text was gone) – the face made hittable for a moment
        const fieldOnTop = await field.evaluate((el) => {
          const f = el.parentElement!.firstElementChild as HTMLElement;
          f.style.setProperty('pointer-events', 'auto', 'important');
          const r = el.getBoundingClientRect();
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          f.style.removeProperty('pointer-events');
          return hit === el;
        });
        expect(fieldOnTop, '„eigene“: das Feld liegt über seiner Fläche, sein Text ist sichtbar').toBe(true);
        // R14-GF8-G2: the details' one height – 32 with a mouse, 44 at the touch – for the durations, „ohne“ in their mono
        const rowH = touch ? 44 : 32;
        expect(fieldFace.h).toBe(rowH);
        // the switch „Nur Tag | Zeitbereich | Uhrzeit“ and the clock fields as high as the durations (one height per rank)
        const zeitSwitch = panel.locator('[data-segmented]').filter({ has: page.getByRole('button', { name: 'Uhrzeit', exact: true }) }).first();
        expect((await boxOf(zeitSwitch)).height, 'Schalter „Zeit“ so hoch wie die Dauer-Knöpfe').toBeCloseTo(rowH, 0);
        expect((await boxOf(panel.getByRole('textbox', { name: 'Von', exact: true }))).height, 'Feld „Von“').toBeCloseTo(rowH, 0);
        const font = (el: Element) => `${getComputedStyle(el).fontFamily} ${getComputedStyle(el).fontSize}`;
        expect(await field.evaluate(font), '„eigene“: Schrift wie die Auswahl').toBe(pickFont);
        if (touch) await expectTouchZiel(field, 44);
        // Esc: back to the choice, nothing changed
        await field.press('Escape');
        await expect(pick).toBeVisible();
        await expect(field).toHaveCount(0);
        if (touch) await expectTouchZiel(pick, 44);

        // requirement 7: the repeat editor – the weekdays in one row or as 4 + 3, „Alle [Feld] [Einheit]“ one height
        const editor = await openRepeatEditor(panel, touch);
        const weekdays = editor.locator('[data-weekday]');
        await expect(weekdays).toHaveCount(7);
        await weekdays.last().scrollIntoViewIfNeeded();
        expect(await rowsOf(weekdays), 'Zeilen der Wochentage („So“ nie allein)').toEqual(WEEKDAY_ROWS[key]);
        if (touch) await expectTouchZiel(editor.getByRole('button', { name: 'Sonntag', exact: true }), 44);
        const every = await boxOf(editor.getByLabel(/^Alle wie viele/));
        const unit = await boxOf(editor.locator('[data-segmented]').first());
        expect(Math.abs(every.height - unit.height), `„Alle [Feld] [Einheit]“ gleich hoch (${every.height} / ${unit.height})`).toBeLessThanOrEqual(0.5);
        expect(every.height).toBe(rowH);
        // side by side where the width holds both (the 461-px panel at 1920), else the switch wraps under „Alle [Feld]“
        if (unit.y < every.y + every.height) expect(Math.abs(every.y + every.height / 2 - (unit.y + unit.height / 2)), 'auf einer Mittellinie').toBeLessThanOrEqual(0.5);
        // R14-GF8-G1: the weekdays and the buttons as high as the fields and switches around them (before 32 among 44 at the touch)
        expect(await faceHeight(editor.getByRole('button', { name: 'Sonntag', exact: true })), 'Wochentag so hoch wie die Felder').toBe(rowH);
        expect(await faceHeight(editor.getByRole('button', { name: 'Fertig', exact: true })), '„Fertig“ so hoch wie die Felder').toBe(rowH);
        // R14-GF8-B2: no switch of the editor over the content's right edge (the week modes reached 2 px over it at 277 px)
        await expectInsideRight(editor, await contentRight(panel), 'Wiederholen');
      });

      // r14-sl1 (requirement 1 and Abnahme (a): „Tag-Wahl einzeilig in jeder Stufe bei 1440, 1180t, 1024“; E17): narrow and wide
      if (['1440', '1024', '1180t', '820t'].includes(key))
        test(`${key}: Tag-Wahl einzeilig in jeder Stufe (schmal und breit, r14-sl1)`, async ({ page }) => {
          test.setTimeout(120_000);
          const panel = await openDetails(page, width, FULL.item);
          const days = () => panel.locator('[data-segmented]').filter({ has: page.getByRole('button', { name: 'kein Tag', exact: true }) }).first().getByRole('button');
          await days().first().scrollIntoViewIfNeeded();
          expect(await rowsOf(days()), 'schmal: eine Zeile').toEqual([8]);
          if (touch) await expectTouchZiel(days().last(), 44);
          await press(panel.getByRole('button', { name: 'Leiste breiter', exact: true }), touch);
          await expect(panel.getByRole('button', { name: 'Leiste schmaler', exact: true })).toBeVisible();
          await page.waitForTimeout(400);
          await days().first().scrollIntoViewIfNeeded();
          expect(await rowsOf(days()), 'breit: eine Zeile').toEqual([8]);
          // every day inside its track in both stages
          const track = await boxOf(panel.locator('[data-segmented]').filter({ has: page.getByRole('button', { name: 'kein Tag', exact: true }) }).first());
          for (const b of await Promise.all((await days().all()).map(boxOf))) expect(b.x + b.width, 'Tag im Rahmen').toBeLessThanOrEqual(track.x + track.width + 0.5);
        });

      // r14-dz (E45, N283 „C, aber etwas noch krasser verbessert“; L-78, überholt: the duration's chips in one row per stage,
      // R14-SL1-G2, R14-SZ-G3): the duration is one choice in its row in every stage – nothing wraps; its name in the form's column
      // on its middle line where the time switch keeps its labels whole beside the column, else above it; its menu has „Ohne Dauer“
      // only without a clock time (the task)
      if (['1920', '1440', '1024', '1180t', '820t'].includes(key))
        test(`${key}: Dauer als Auswahl in jeder Stufe – eine Zeile mit ihrem Namen, „Ohne Dauer“ nur ohne Uhrzeit (N283)`, async ({ page }) => {
          test.setTimeout(150_000);
          const expectRow = async (panel: Locator, what: string) => {
            const row = panel.locator('[data-formrow="Dauer"]');
            await row.scrollIntoViewIfNeeded();
            const place = await panel.locator('[data-timeform]').getAttribute('data-timeform');
            const name = await boxOf(row.getByText('Dauer', { exact: true }));
            const pb = await boxOf(row.getByRole('button', { name: /^Dauer, / }));
            if (place === 'left') {
              expect(Math.abs(name.y + name.height / 2 - (pb.y + pb.height / 2)), `${what}: Name und Auswahl auf einer Mittellinie`).toBeLessThanOrEqual(1);
              expect(name.x + name.width, `${what}: der Name links der Auswahl`).toBeLessThanOrEqual(pb.x);
            } else expect(name.y + name.height, `${what}: der Name über der Auswahl`).toBeLessThanOrEqual(pb.y + 0.5);
            expect(pb.height, `${what}: eine Zeile`).toBeLessThanOrEqual(touch ? 44.5 : 32.5);
            await expectInsideRight(row, await contentRight(panel), what);
          };
          for (const id of [FULL.task, FULL.item]) {
            const panel = await openDetails(page, width, id);
            await expectRow(panel, `${id} schmal`);
            await press(panel.getByRole('button', { name: /^Dauer, / }), touch);
            const menu = page.getByRole('menu', { name: 'Dauer' });
            await expect(menu).toBeVisible();
            await expect(menu.getByRole('menuitemradio', { name: 'Ohne Dauer' })).toHaveCount(id === FULL.task ? 1 : 0);
            await expect(menu.getByRole('menuitem', { name: 'Eigene …' })).toBeVisible();
            await page.keyboard.press('Escape');
            await expect(menu).toHaveCount(0);
            if (touch) {
              await press(panel.getByRole('button', { name: 'Leiste breiter', exact: true }), touch);
              await expect(panel.getByRole('button', { name: 'Leiste schmaler', exact: true })).toBeVisible();
              await page.waitForTimeout(400);
              await expectRow(panel, `${id} breit`);
              await press(panel.getByRole('button', { name: 'Leiste schmaler', exact: true }), touch);
            }
          }
        });

      test(`${key}: Aufgabe – Zeitbereich-Chips im Rand, der Name gekürzt, die Uhrzeit ganz`, async ({ page }) => {
        test.setTimeout(90_000);
        const panel = await openDetails(page, width, FULL.task);
        const chips = panel.getByRole('button', { name: /\d{2}:\d{2}–\d{2}:\d{2}$/ });
        await expect(chips).toHaveCount(7);
        // the content's right edge: the day choice's track stretches over the content's width – r14-sl1 (dayTrackReach): at the touch
        // in the 384-px panel it reaches 2 px into the padding on each side; the content is the track less that reach (the heading
        // „TAG“ stands at the content's left edge)
        const track = await boxOf(panel.locator('[data-segmented]').filter({ has: page.getByRole('button', { name: 'kein Tag', exact: true }) }).first());
        const headLeft = (await boxOf(panel.getByText('TAG', { exact: true }).first())).x;
        const reach = Math.max(0, Math.round(headLeft - track.x));
        expect(reach, 'höchstens 2 px in den Rand').toBeLessThanOrEqual(2);
        const dayTrack = { x: track.x + reach, width: track.width - 2 * reach };
        const content = dayTrack.x + dayTrack.width;
        let cut = 0;
        const widths: number[] = [];
        const timeRights: number[] = [];
        for (const c of await chips.all()) {
          await c.scrollIntoViewIfNeeded();
          const b = await boxOf(c);
          const aria = (await c.getAttribute('aria-label')) ?? '';
          expect(b.x + b.width, `${aria}: im Rand`).toBeLessThanOrEqual(content + 0.5);
          widths.push(b.width);
          const time = c.getByText(/^\d{2}:\d{2}–\d{2}:\d{2}$/);
          const t = await time.evaluate((el) => ({ whole: el.scrollWidth <= el.clientWidth + 1, right: el.getBoundingClientRect().right, face: el.parentElement!.getBoundingClientRect().right }));
          expect(t.whole, `${aria}: die Uhrzeit ist nie gekürzt`).toBe(true);
          expect(t.right, `${aria}: die Uhrzeit steht in der Fläche`).toBeLessThanOrEqual(t.face + 0.5);
          timeRights.push(t.right);
          const name = c.getByText(aria.replace(/ \d{2}:\d{2}–\d{2}:\d{2}$/, ''), { exact: true });
          if (await name.evaluate((el) => el.scrollWidth > el.clientWidth + 1)) cut += 1;
        }
        // the profile's names reach 40 characters: in a 320-px panel and the 360 phone some end in „…“, at none the time
        if (dayTrack.width <= 330) expect(cut, 'lange Namen enden in „…“').toBeGreaterThan(0);
        // R14-GF8-G4: a list of equal chips, the bounds in one column at their end – r14-dz (E45, N283; L-78, überholt: „the content's
        // width“): the controls' width of the form's row „Bereich“, from the switch's edge above to the content's right edge;
        // Nachbesserung (R14-DZ-G3; L-78, überholt: „always the controls' width“): where a name would be cut beside the form's
        // column (the profile's 40 characters), the list stands under its name „Bereich“ over the content's whole width
        const controls = await boxOf(panel.locator('[data-formrow="Zeitangabe"] [data-segmented]'));
        const rangeName = await boxOf(panel.locator('[data-formrow="Bereich"]').getByText('Bereich', { exact: true }));
        const firstChip = await boxOf(chips.first());
        const above = rangeName.y + rangeName.height <= firstChip.y + 0.5;
        if (above) expect(Math.abs(rangeName.x - dayTrack.x), '„Bereich“ über der Liste am Inhaltsrand').toBeLessThanOrEqual(0.5);
        const column = content - (above ? dayTrack.x : controls.x);
        for (const w of widths) expect(Math.abs(w - column), `Zeitbereich-Chip so breit wie die Steuerungen (${w} / ${column})`).toBeLessThanOrEqual(0.5);
        for (const r of timeRights) expect(Math.abs(r - timeRights[0]), 'Uhrzeiten in einer Spalte').toBeLessThanOrEqual(0.5);
        if (touch) await expectLesbar(chips.first().getByText(/^\d{2}:\d{2}–\d{2}:\d{2}$/));
      });

      test(`${key}: Aufgabe – Ziel im Wiederholen: eine Höhe je Reihe, „bis“ und „danach“ in der Spalte der Beschriftungen`, async ({ page }) => {
        test.setTimeout(120_000);
        const panel = await openDetails(page, width, FULL.task);
        const editor = await openRepeatEditor(panel, touch);
        const counts = editor.locator('[data-repeatcounts]');
        await counts.scrollIntoViewIfNeeded();
        if ((await counts.getAttribute('aria-pressed')) !== 'true') await press(counts, touch);
        const goal = editor.locator('[data-repeatgoal]');
        await expect(goal).toBeVisible();
        if ((await goal.getAttribute('aria-pressed')) !== 'true') await press(goal, touch);
        const target = editor.getByRole('textbox', { name: /^Ziel: wie oft/ });
        await expect(target).toBeVisible();
        await editor.getByRole('button', { name: 'Fertig', exact: true }).scrollIntoViewIfNeeded();
        const rowH = touch ? 44 : 32;
        // R14-GF8-G1: „Ziel“ and „Als Routine zählen“ as high as the field beside them (before 32 beside 44 at the touch)
        expect(await faceHeight(goal), '„Ziel“ so hoch wie sein Feld').toBe(rowH);
        expect(await faceHeight(counts), '„Als Routine zählen“ so hoch wie die Felder').toBe(rowH);
        const tb = await boxOf(target);
        expect(tb.height).toBe(rowH);
        // „bis [Datum]“ and „danach [Schalter]“: rows of the label column, their controls where „Beginn“'s date stands
        const label = (text: string) => boxOf(editor.getByText(text, { exact: true }));
        const [beginn, bis, danach] = [await label('Beginn'), await label('bis'), await label('danach')];
        expect(Math.abs(bis.x - beginn.x), '„bis“ in der Spalte von „Beginn“').toBeLessThanOrEqual(0.5);
        expect(Math.abs(danach.x - beginn.x), '„danach“ in der Spalte von „Beginn“').toBeLessThanOrEqual(0.5);
        const start = await boxOf(editor.getByRole('button', { name: /^Beginn/ }));
        const by = await boxOf(editor.getByRole('button', { name: /^Ziel bis/ }));
        const at = await boxOf(editor.locator('[data-segmented]').filter({ has: page.getByRole('button', { name: 'beenden', exact: true }) }));
        expect(Math.abs(by.x - start.x), 'Datum „bis“ unter dem Datum „Beginn“').toBeLessThanOrEqual(0.5);
        expect(Math.abs(at.x - start.x), 'Schalter „danach“ unter dem Datum „Beginn“').toBeLessThanOrEqual(0.5);
        // R14-GF8-B5: „wie oft [30]“ a row of the column too – the field where „Beginn“'s date stands (before 11 px right of it)
        expect(Math.abs(tb.x - start.x), 'Zahl „wie oft“ unter dem Datum „Beginn“').toBeLessThanOrEqual(0.5);
        expect(Math.abs((await label('wie oft')).x - beginn.x), '„wie oft“ in der Spalte von „Beginn“').toBeLessThanOrEqual(0.5);
        // „bis“ and its date on one middle line, never broken apart
        expect(Math.abs(bis.y + bis.height / 2 - (by.y + by.height / 2)), '„bis“ und Datum auf einer Mittellinie').toBeLessThanOrEqual(0.5);
        expect(by.height).toBe(rowH);
        expect(at.height).toBe(rowH);
        await expectInsideRight(editor, await contentRight(panel), 'Wiederholen mit Ziel');
      });

      test(`${key}: Termin – Dokumente brechen um, kein Reiter am Rand geschnitten, nichts rollt seitlich`, async ({ page }) => {
        test.setTimeout(90_000);
        const panel = await openDetails(page, width, FULL.item);
        const row = panel.locator('[data-docchips="ready"]');
        await expect(row).toBeVisible({ timeout: 15_000 });
        await row.scrollIntoViewIfNeeded();
        const tabs = row.getByRole('tab');
        await expect(tabs).toHaveCount(2);
        const rb = await boxOf(row);
        const right = await contentRight(panel);
        for (const t of await tabs.all()) {
          // the chip around the tab (its face and „⋯“) inside the row and the content
          const chip = await boxOf(t.locator('xpath=ancestor::*[@data-docchip][1]'));
          const name = (await t.getAttribute('aria-label')) ?? '';
          expect(chip.x, `${name}: links im Rand`).toBeGreaterThanOrEqual(rb.x - 0.5);
          expect(chip.x + chip.width, `${name}: rechts im Rand`).toBeLessThanOrEqual(Math.min(rb.x + rb.width, right) + 0.5);
          // the title whole or ending in „…“ – never cut by the panel's edge
          const title = t.locator('div[dir="auto"]').last();
          const s = await title.evaluate((el) => ({ over: el.scrollWidth > el.clientWidth + 1, ellipsis: getComputedStyle(el).textOverflow }));
          if (s.over) expect(s.ellipsis, `${name}: ein langer Titel endet in „…“`).toBe('ellipsis');
          // and only where its chip fills its line – never cut while there is room beside it
          if (s.over) expect(chip.width, `${name}: gekürzt nur, wo der Chip die Zeile füllt`).toBeGreaterThanOrEqual(rb.width - 1);
        }
        // nothing in the row scrolls sideways (G6: before, a sideways scroll box with the second chip cut at its edge)
        const stray = await row.evaluate((el) => [el, ...el.querySelectorAll('*')].filter((n) => n.scrollWidth - n.clientWidth >= 1 && /(auto|scroll)/.test(getComputedStyle(n).overflowX)).length);
        expect(stray, 'kein seitlicher Bildlauf in der Reihe').toBe(0);
        if (touch) await expectTouchZiel(tabs.last(), 44);
      });

      if (key === '820t' || key === '390' || key === '1024') {
        // r14-gf8 Nachbesserung (R14-GF8-G4; überholt: „zwei Zeilen statt …“ – the second line broke inside the date, „– 3.“ /
        // „Jän 2027“, and the stepper grew): one line at the stepper's fixed height, the week in the longest form that fits
        test(`${key}: Woche über den Jahreswechsel im Wochen-Schalter ganz lesbar (eine Zeile, Höhe fest, nie mitten im Datum getrennt)`, async ({ page }) => {
          test.setTimeout(120_000);
          const panel = await openDetails(page, width, FULL.item);
          const next = panel.getByRole('button', { name: 'Woche vor', exact: true });
          const pick = panel.getByRole('button', { name: /^Woche wählen: / });
          for (let i = 0; i < 60 && !((await pick.getAttribute('aria-label')) ?? '').includes('2027'); i++) await press(next, touch);
          // assistive technology hears the whole week, the stepper shows what fits; r14-gf15 (Auftrag GF15 requirement 1, L-82): the
          // stages of isoWeek weekRangeForms with a no-break space inside each date and before the dash (\s), one stage more at the end
          await expect(pick).toHaveAttribute('aria-label', /KW 53 · 28\.\sDez\s2026\s– 3\.\sJän\s2027/);
          const text = pick.getByText(/^KW 53/);
          await expect(text).toHaveText(/^KW 53 · (28\.\sDez\s2026\s–\s3\.\sJän\s2027|28\.\sDez\s–\s3\.\sJän\s2027|28\.12\.–3\.1\.27|28\.12\.–3\.1\.)$/);
          const whole = await text.evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
          expect(whole, 'Wochen-Schalter KW 53: nichts abgeschnitten').toBe(true);
          const sb = await boxOf(pick.locator('xpath=..'));
          const lb = await boxOf(text);
          expect(sb.height, 'der Schalter behält seine Höhe').toBeCloseTo(touch ? 44 : 32, 0);
          expect(lb.height, 'eine Zeile').toBeLessThanOrEqual(19);
          if (touch) await expectLesbar(text, { name: 'Wochen-Schalter KW 53' });
        });
      }
    }
  });
}

// R14-GF8-G5 (requirement 6, StageChip of the calendar's card): the task of the profile lies in a range of 40 characters – its card's
// time chip stays inside the card, the range's bounds whole, the name gives way. Where the task's block stands in the calendar's
// first page (1440 and the iPad upright); at 1180 and the phone the first page shows it not.
const CARD_FORMATS: readonly { project: string; tag: string; keys: readonly string[] }[] = [
  { project: 'desktop', tag: '@desktop', keys: ['1440'] },
  { project: 'ipad', tag: '@ipad', keys: ['820t'] },
];
for (const { project, tag, keys } of CARD_FORMATS) {
  test.describe(`Kalender-Detailkarte voll · ${project}`, { tag: [tag, '@kalender'] }, () => {
    for (const key of keys) {
      const width = WIDTHS.find((w) => w.key === key)!;
      const touch = touchOf(width);
      test(`${key}: Zeit-Chip der Karte mit langem Zeitbereich – im Rand der Karte, die Grenzen ganz`, async ({ page }) => {
        test.setTimeout(90_000);
        await page.setViewportSize({ width: width.width, height: width.height });
        await loadFullProfile(page);
        await page.goto('/calendar');
        const block = page.locator(`[data-tabscene="active"] [data-calpage="current"] [data-itemid="${FULL.task}"]`).filter({ visible: true }).first();
        // r14-ka1 (E12; L-78, Nachbesserung R14-KA1-B2): with the strip of 44 px a day at 820t is 110 px – wide enough that the
        // stock's longest all-day title wraps (r13-u2 U-E6, as at 1180 and 1440 before) and the row takes 115 instead of 36 px; the
        // task's morning section then shows it under „+ 1 weitere“ – the section opened first (the card's chip is the case here)
        const mores = page.locator('[data-tabscene="active"] [data-calpage="current"] [aria-label*=" weitere in "]');
        await expect(block.or(mores).first()).toBeVisible({ timeout: 60_000 });
        if (!(await block.isVisible())) {
          // the „+ n weitere“ of the task's day (Wednesday 7 October, under its day's head)
          const head = await boxOf(page.locator('[data-tabscene="active"] [data-calpage="current"] [aria-label^="Mi 7"]').first());
          let more: Locator | null = null;
          for (let i = 0; i < (await mores.count()) && !more; i++) {
            const m = await boxOf(mores.nth(i));
            if (m.x >= head.x - 1 && m.x + m.width <= head.x + head.width + 1) more = mores.nth(i);
          }
          expect(more, '„+ n weitere“ im Tag der Aufgabe').not.toBeNull();
          if (touch) await more!.tap();
          else await more!.click();
        }
        await expect(block).toBeVisible({ timeout: 60_000 });
        await page.evaluate(() => document.fonts.ready);
        await block.scrollIntoViewIfNeeded();
        // the block's top left corner: its check sits at the right
        if (touch) await block.tap({ position: { x: 6, y: 6 } });
        else await block.click({ position: { x: 6, y: 6 } });
        const card = page.locator('[data-tabscene="active"] [data-detailcard]').first();
        await expect(card).toBeVisible();
        const stage = card.getByRole('button', { name: /^Zeit: / });
        await expect(stage).toBeVisible();
        const cb = await boxOf(card);
        const sb = await boxOf(stage);
        expect(sb.x + sb.width, 'Zeit-Chip im Rand der Karte').toBeLessThanOrEqual(cb.x + cb.width + 0.5);
        // two texts: the range's name (it may end in „…“) and its bounds or load, never cut
        const texts = await stage.evaluate((el) =>
          [...el.querySelectorAll('div[dir="auto"]')].map((t) => ({ text: t.textContent ?? '', over: t.scrollWidth > t.clientWidth + 1, ellipsis: getComputedStyle(t).textOverflow, right: t.getBoundingClientRect().right })),
        );
        expect(texts.length, 'Name und Grenzen als zwei Texte').toBeGreaterThanOrEqual(2);
        const trail = texts[texts.length - 1];
        expect(trail.over, `die Grenzen „${trail.text}“ ganz`).toBe(false);
        expect(trail.right, 'die Grenzen in der Fläche').toBeLessThanOrEqual(sb.x + sb.width + 0.5);
        const name = texts[texts.length - 2];
        if (name.over) expect(name.ellipsis, 'ein langer Name endet in „…“').toBe('ellipsis');
        if (touch) await expectLesbar(stage.getByText(trail.text, { exact: true }), { name: 'Zeit-Chip: Grenzen' });
        await page.screenshot({ path: test.info().outputPath(`karte-zeit-${key}.png`), clip: { x: cb.x, y: cb.y, width: cb.width, height: cb.height } });
      });
    }
  });
}

/**
 * Sammelrunde Los 1.0.1 (R14-GF8-B6, G4 Ruhe; GEMEINSAM „Details-Latenz“): the item's two long document titles wrap into two lines
 * – the row before `ready` (its placeholder) is as high as the chips after it, so nothing below moves when they mount (before:
 * one line, then two – the document's text jumped by 38 px with the mouse, 44 at the touch). A screen tall enough that the row
 * stands in view at the first frame; sampled every frame from the click on.
 */
async function expectDocRowSteady(page: Page, touch: boolean): Promise<void> {
  await loadFullProfile(page);
  await page.goto('/');
  const card = page.locator(`[data-tabscene="active"] [data-itemid="${FULL.item}"]`).first();
  await expect(card).toBeVisible({ timeout: 60_000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    const w = window as unknown as { __docRows: { state: string | null; h: number; gap: number | null }[] };
    w.__docRows = [];
    const t0 = performance.now();
    const tick = () => {
      const row = document.querySelector('[data-tabscene="active"] [data-docchips]') ?? document.querySelector('[data-docchips]');
      if (row) {
        const r = row.getBoundingClientRect();
        const next = row.parentElement?.nextElementSibling ?? row.nextElementSibling;
        w.__docRows.push({ state: row.getAttribute('data-docchips'), h: r.height, gap: next ? next.getBoundingClientRect().top - r.top : null });
      }
      if (performance.now() - t0 < 2500) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  if (touch) await card.tap();
  else await card.click();
  await expect(page.locator('[data-docchips="ready"]').first()).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(400);
  const samples = await page.evaluate(() => (window as unknown as { __docRows: { state: string | null; h: number; gap: number | null }[] }).__docRows);
  const ready = samples.filter((s) => s.state === 'ready');
  expect(ready.length, 'die Chips sind da').toBeGreaterThan(0);
  const last = ready[ready.length - 1];
  const lineH = touch ? 44 : 32;
  expect(last.h, 'zwei lange Titel: zwei Zeilen').toBeGreaterThan(lineH + 1);
  for (const s of samples) {
    expect(Math.abs(s.h - last.h), `Reihe ${s.state} so hoch wie die Chips danach`).toBeLessThanOrEqual(0.5);
    if (s.gap !== null && last.gap !== null) expect(Math.abs(s.gap - last.gap), `${s.state}: das Element darunter steht still`).toBeLessThanOrEqual(0.5);
  }
}

// Nachbesserung r14-sl1 (R14-SL1-B2, G2): with Robin's scroll bars (Windows Chrome, the bars take 10 px). Playwright hides them
// (--hide-scrollbars), so the case starts its own Chrome with them (as kalender-kopf.spec.ts). The details' bar lies in their right
// padding (its lane kept, SCROLL_AREA_STABLE): the content keeps the width it has where bars float – the day choice in one row at
// the touch in the narrow stage (before 341 px: 4 + 4), the durations in one row with the mouse, and nothing of them under the bar.
test.describe('Details mit echten Bildlaufleisten (R14-SL1-B2, G2)', () => {
  for (const [label, w, h, touch] of [
    ['1180 × 820 Touch', 1180, 820, true],
    ['820 × 1180 Touch', 820, 1180, true],
    ['1440 × 900 Maus', 1440, 900, false],
  ] as const) {
    test(`${label}: Tag-Wahl einzeilig in der schmalen Stufe, die Leiste im rechten Rand, nichts darunter`, { tag: ['@desktop', '@details'] }, async ({ baseURL }) => {
      test.setTimeout(150_000);
      const own = await chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'], ...(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : { channel: 'chrome' }) });
      try {
        const context = await own.newContext({ viewport: { width: w, height: h }, hasTouch: touch, locale: 'de-AT', timezoneId: 'Europe/Vienna', baseURL });
        await dailyBackupOff(context);
        await wheelSnapOff(context);
        const page = await context.newPage();
        const errors: string[] = [];
        page.on('pageerror', (e) => errors.push(e.message));
        await freezeDevServer(page);
        await fixClock(page);
        await loadFullProfile(page);
        for (const id of [FULL.item, FULL.task]) {
          await page.goto(`/item/${id}`);
          const panel = page.locator(`[data-panel="details"][data-detailsitem="${id}"]`).filter({ visible: true }).first();
          await expect(panel).toBeVisible({ timeout: 60_000 });
          await page.evaluate(() => document.fonts.ready);
          await page.waitForTimeout(400);
          expect(Math.round((await boxOf(panel)).width), `${id}: die schmale Stufe`).toBe(384);
          const track = panel.locator('[data-segmented]').filter({ has: page.getByRole('button', { name: 'kein Tag', exact: true }) }).first();
          await track.scrollIntoViewIfNeeded();
          // the bar takes room here (else the case proves nothing)
          const area = await track.evaluate((el) => {
            const s = el.closest('[data-scrollarea]') as HTMLElement;
            const r = s.getBoundingClientRect();
            return { lane: s.offsetWidth - s.clientWidth, laneLeft: r.left + s.clientLeft + s.clientWidth };
          });
          expect(area.lane, `${id}: die Bildlaufleiste nimmt Platz`).toBeGreaterThan(0);
          const days = track.getByRole('button');
          expect(await rowsOf(days), `${id}: Tag-Wahl einzeilig`).toEqual([8]);
          if (touch) await expectTouchZiel(days.last(), 44);
          // r14-dz (E45, N283; L-78, überholt: the duration's chips in one row): the row „Dauer“ with its one choice
          const durations = panel.locator('[data-formrow="Dauer"]');
          await durations.scrollIntoViewIfNeeded();
          // nothing of the content under the bar's lane
          for (const [what, box] of [
            ['Tag-Wahl', await boxOf(track)],
            ['Dauer', await boxOf(durations)],
          ] as const)
            expect(box.x + box.width, `${id}: ${what} endet vor der Bildlaufleiste`).toBeLessThanOrEqual(area.laneLeft + 0.5);
        }
        expect(errors).toEqual([]);
      } finally {
        await own.close();
      }
    });
  }
});

test.describe('Dokument-Chips beim Öffnen der Leiste (R14-GF8-B6)', () => {
  test('1440 × 2400 (Maus): der Platzhalter hält die zwei Zeilen der Chips, darunter rückt nichts', { tag: ['@desktop', '@details'] }, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1440, height: 2400 });
    await expectDocRowSteady(page, false);
  });

  test('820 × 2400 (Touch): der Platzhalter hält die zwei Zeilen der Chips, darunter rückt nichts', { tag: ['@ipad', '@details'] }, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 820, height: 2400 });
    await expectDocRowSteady(page, true);
  });
});
