// Choosing a week on the board from 768 px, and the window of rows reaching every week (Paket r14-hw, Auftrag runde14-1.0.2-teil-d
// E43; Systemanalyse N2 „Im Wochenboard fehlt die Wochenwahl“, N3 „Das Board ab 768 px erreicht nur einen Ausschnitt der Wochen,
// Handy und Kalender alle“; Robin N222-2 „Funktionen überall gleich“). The clock stands on Fri 9 Oct 2026 (KW 41); the board's rows
// start at 2025-W41 and reach 2027-W41.
// - The corner „WOCHE“ is the button „Woche wählen“ (44 px at the touch; since r14-nf, E63, with the calendar title's ˅): it opens the calendar's window
//   „Springen zu“ under it; Esc closes it and the focus goes back. While „Aktuelle KW“ stands in its place it is no target.
// - A week ten weeks on (KW 51) and one beyond the loaded rows (KW 5 2028) stand on top under the column heads (± 2 px).
// - Nachbesserung (R14-HW-B2, B5): after a jump „Aktuelle KW“ stands in the corner – the menu „Ansicht“ › „Woche wählen …“ opens the
//   same window under the menu's button (Esc: the focus back to it); a week the loaded rows hold glides there as „Aktuelle KW“ does.
// - Scrolled to an end of the loaded rows, the window grows by a block and the row in view keeps its place (± 2 px).

import type { Locator, Page } from '@playwright/test';

import { expect, gotoReady, test } from './fixtures';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const SCENE = '[data-tabscene="active"]';

async function nextFrames(page: Page, n: number): Promise<void> {
  await page.evaluate(
    (count) =>
      new Promise<void>((resolve) => {
        let i = 0;
        const tick = () => (++i >= count ? resolve() : requestAnimationFrame(tick));
        requestAnimationFrame(tick);
      }),
    n,
  );
}

/** A tap at the touch, a click with the mouse. */
async function press(page: Page, target: Locator): Promise<void> {
  if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) await target.tap();
  else await target.click();
}

const corner = (page: Page) => page.locator(SCENE).getByRole('button', { name: 'Woche wählen', exact: true });
const picker = (page: Page) => page.getByRole('dialog', { name: 'Woche wählen' });

/** The board's scroll area, the bottom of the column heads, and the top of `week`'s row from there (undefined: not mounted). */
async function rowOnTop(page: Page, week: string): Promise<{ rowTop: number | undefined; scrollTop: number; scrollHeight: number }> {
  return page.evaluate(
    ([scene, w]) => {
      const any = document.querySelector<HTMLElement>(`${scene} [data-boardweek]`);
      let area = any?.parentElement ?? null;
      while (area && !(area.scrollHeight > area.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(area).overflowY))) area = area.parentElement;
      if (!area) throw new Error('kein Scroll-Bereich des Boards');
      const head = document.querySelector<HTMLElement>(`${scene} [data-colhead]`);
      const top = head ? head.getBoundingClientRect().bottom : area.getBoundingClientRect().top;
      const row = document.querySelector<HTMLElement>(`${scene} [data-boardweek="${w}"]`);
      return { rowTop: row ? Math.round((row.getBoundingClientRect().top - top) * 10) / 10 : undefined, scrollTop: area.scrollTop, scrollHeight: area.scrollHeight };
    },
    [SCENE, week] as const,
  );
}

/**
 * Sets the board's scroll top as the user's scroll – a turn of the wheel first (the board's own scrolls, the start anchor among them,
 * are not the user's: a set scroll top alone would leave the start anchor in charge) – and lets it settle.
 */
async function scrollBoardTo(page: Page, y: number | 'end'): Promise<void> {
  const vp = page.viewportSize()!;
  await page.mouse.move(vp.width / 2, vp.height / 2);
  await page.mouse.wheel(0, 120);
  await nextFrames(page, 6);
  await page.evaluate(
    ([scene, to]) => {
      const any = document.querySelector<HTMLElement>(`${scene} [data-boardweek]`);
      let area = any?.parentElement ?? null;
      while (area && !(area.scrollHeight > area.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(area).overflowY))) area = area.parentElement;
      if (!area) throw new Error('kein Scroll-Bereich des Boards');
      area.scrollTop = to === 'end' ? area.scrollHeight : Number(to);
    },
    [SCENE, String(y)] as const,
  );
  await nextFrames(page, 4);
}

/** The week of the topmost row more than half below the heads. */
async function weekOnTop(page: Page): Promise<string | undefined> {
  return page.evaluate((scene) => {
    const head = document.querySelector<HTMLElement>(`${scene} [data-colhead]`);
    const top = head ? head.getBoundingClientRect().bottom : 0;
    const rows = [...document.querySelectorAll<HTMLElement>(`${scene} [data-boardweek]`)].map((r) => ({ w: r.dataset.boardweek!, rect: r.getBoundingClientRect() })).sort((a, b) => a.rect.top - b.rect.top);
    return rows.find((r) => r.rect.bottom - Math.max(r.rect.top, top) > r.rect.height / 2)?.w;
  }, SCENE);
}

test.describe('Woche wählen im Wochenboard über die Ecke „WOCHE“ (E43)', { tag: ['@desktop', '@ipad', '@board'] }, () => {
  test('„WOCHE“ ist der Knopf „Woche wählen“: öffnet „Springen zu“ unter der Ecke; Esc schließt, der Fokus kehrt zurück', async ({ page }) => {
    await gotoReady(page, '/');
    const button = corner(page);
    await expect(button).toBeVisible();
    await expect(button).toHaveText('WOCHE');
    if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) {
      await expectTouchZiel(button, 44, { name: 'Ecke „WOCHE“' });
      await expectLesbar(button, { name: 'Ecke „WOCHE“' });
    }
    await press(page, button);
    await expect(picker(page)).toBeVisible();
    await expect(page.locator('[data-datepicker="docked"]')).toBeVisible();
    const b = (await button.boundingBox())!;
    const p = (await picker(page).boundingBox())!;
    expect(p.y, 'under the corner').toBeGreaterThanOrEqual(b.y + b.height - 1);
    await page.keyboard.press('Escape');
    await expect(picker(page)).toBeHidden();
    await expect(button).toBeFocused();
    // the keyboard: Enter on the corner opens it again
    await page.keyboard.press('Enter');
    await expect(picker(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(picker(page)).toBeHidden();
  });

  // r14-nf (E63, R14-HW-G3): „WOCHE“ carries the calendar title's ˅ – beside the word in the wide corner, under it in the narrow one
  test('„WOCHE“ trägt das ˅ des Kalendertitels: breit daneben (16, Abstand 10), schmal in zweiter Zeile (12); „ausrichten“ steht an seiner Stelle', async ({ page }) => {
    await gotoReady(page, '/');
    const button = corner(page);
    await expect(button).toBeVisible();
    const mark = button.locator('[data-weekchevron]');
    const svg = mark.locator('svg');
    const word = (await button.evaluate((el) => {
      const text = [...el.querySelectorAll('*')].find((e) => e.childElementCount === 0 && e.textContent === 'WOCHE')!;
      const range = document.createRange();
      range.selectNodeContents(text);
      const r = range.getBoundingClientRect();
      return { left: r.left, right: r.right, mid: r.top + r.height / 2 };
    }));
    const b = (await button.boundingBox())!;
    const s = (await svg.boundingBox())!;
    expect(await svg.getAttribute('stroke-width')).toBe('2');
    const ink2 = await svg.getAttribute('stroke');
    const head = (await page.locator(`${SCENE} [data-colhead]`).first().boundingBox())!;
    expect(s.x + s.width - s.width / 4, 'its stroke ends before the first column').toBeLessThanOrEqual(head.x - 2 + 0.5);
    const wide = page.viewportSize()!.width >= 1440;
    if (wide) {
      await expect(mark).toHaveAttribute('data-weekchevron', 'beside');
      expect(s.width).toBe(16);
      expect(Math.abs(s.x - word.right - 10), 'titleGap after the word').toBeLessThanOrEqual(0.5);
      expect(Math.abs(s.y + s.height / 2 - word.mid), 'on the word`s middle line').toBeLessThanOrEqual(0.5);
      // the mouse over it: ink, as the calendar's title
      await button.hover();
      await expect.poll(() => svg.getAttribute('stroke')).not.toBe(ink2);
      await page.mouse.move(700, 600);
      await expect.poll(() => svg.getAttribute('stroke')).toBe(ink2);
      // off its place: the align button fades in over the arrow, the word stays; nothing moves
      await page.evaluate((scene) => {
        let area = document.querySelector<HTMLElement>(`${scene} [data-boardweek]`)?.parentElement ?? null;
        while (area && !(area.scrollHeight > area.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(area).overflowY))) area = area.parentElement;
        area!.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 0 }));
        area!.scrollTop += 40;
      }, SCENE);
      const align = page.locator(`${SCENE} [data-weekalign][tabindex="0"]`);
      await expect(align).toBeVisible();
      await expect.poll(() => mark.evaluate((el) => getComputedStyle(el).opacity), { message: 'the arrow transparent under the button' }).toBe('0');
      const al = (await align.boundingBox())!;
      const s2 = (await svg.boundingBox())!;
      expect([s2.x, s2.y], 'the arrow keeps its place').toEqual([s.x, s.y]);
      expect(al.x, 'the button covers the arrow`s place').toBeLessThanOrEqual(s.x + 4);
      expect(al.x + al.width).toBeGreaterThanOrEqual(s.x + s.width - 4);
      expect((await button.boundingBox())!.width, '„WOCHE“ ends with the word meanwhile, as before').toBeLessThanOrEqual(word.right - b.x + 8.5);
    } else {
      // the iPad upright: the corner is 64 px – two lines, the group in the middle of the 44-px head
      await expect(mark).toHaveAttribute('data-weekchevron', 'below');
      expect(s.width).toBe(12);
      expect(Math.abs(s.x + 3 - word.left), 'its stroke starts with the word').toBeLessThanOrEqual(1);
      expect(s.y, 'under the word').toBeGreaterThanOrEqual(word.mid + 6);
      expect(s.y + s.height, 'inside the hit area').toBeLessThanOrEqual(b.y + b.height);
      expect(Math.abs((word.mid + (s.y + s.height / 2)) / 2 - (b.y + b.height / 2)), 'both lines in the middle').toBeLessThanOrEqual(1);
      await expectTouchZiel(button, 44, { name: 'Ecke „WOCHE“' });
    }
  });

  // Nachbesserung r14-nf (R14-NF-B1): the frozen 88-px pane – the arrow's stroke touched the end of the face (hover, press, open)
  test('ein Wochenboard, das seitlich rollt (Ecke 88 px): der Strich des ˅ hält mindestens 4 px zum Rand der Fläche, auch offen', async ({ page }) => {
    // the mouse at 1440; the iPad lying (1180 × 820)
    if (page.viewportSize()!.width < 1440) await page.setViewportSize({ width: 1180, height: 820 });
    await gotoReady(page, '/?seed=42&weeks=8&cols=9&perCell=2');
    const button = corner(page);
    await expect(button).toBeVisible();
    const look = () =>
      button.evaluate((el) => {
        const face = el.querySelector('[data-focusface]')!;
        const f = face.getBoundingClientRect();
        // the drawn stroke: the path's box and half its stroke on both sides
        const path = el.querySelector<SVGPathElement>('[data-weekchevron] svg path')!;
        const p = path.getBoundingClientRect();
        const half = (parseFloat(getComputedStyle(path).strokeWidth) * (path.closest('svg')!.getBoundingClientRect().width / 24)) / 2;
        const text = [...el.querySelectorAll('*')].find((e) => e.childElementCount === 0 && e.textContent === 'WOCHE')!;
        const range = document.createRange();
        range.selectNodeContents(text);
        const w = range.getBoundingClientRect();
        return { left: w.left - f.left, after: p.left - half - w.right, right: f.right - (p.right + half), faceRight: f.right, color: getComputedStyle(face).backgroundColor };
      });
    const check = (m: Awaited<ReturnType<typeof look>>, at: string) => {
      expect(m.right, `${at}: Luft zwischen Strich und Rand der Fläche (${JSON.stringify(m)})`).toBeGreaterThanOrEqual(4);
      expect(m.after, `${at}: Luft zwischen Wort und Strich`).toBeGreaterThanOrEqual(4);
      expect(m.faceRight, `${at}: die Fläche endet vor der 88-px-Ecke`).toBeLessThanOrEqual(88 - 2 + 0.5);
    };
    await expect(button.locator('[data-weekchevron]')).toHaveAttribute('data-weekchevron', 'beside');
    const rest = await look();
    check(rest, 'Ruhe');
    expect(rest.color, 'in Ruhe keine Fläche').toBe('rgba(0, 0, 0, 0)');
    await press(page, button);
    await expect(picker(page)).toBeVisible();
    const open = await look();
    expect(open.color, 'offen: die Fläche ist zu sehen').not.toBe('rgba(0, 0, 0, 0)');
    check(open, 'offen');
    expect({ ...open, color: '' }, 'nichts bewegt sich').toEqual({ ...rest, color: '' });
    await page.keyboard.press('Escape');
    await expect(picker(page)).toBeHidden();
  });

  test('Sprung zehn Wochen voraus (KW 51): die Woche steht danach unter den Spaltenköpfen (± 2 px); „Aktuelle KW“ steht dann in der Ecke', async ({ page }) => {
    await gotoReady(page, '/');
    await press(page, corner(page));
    await expect(picker(page)).toBeVisible();
    await press(page, picker(page).getByRole('button', { name: 'Nächster Monat' }));
    await press(page, picker(page).getByRole('button', { name: 'Nächster Monat' }));
    // web: the grid's days are grid cells (natively buttons)
    await press(page, picker(page).getByRole('gridcell', { name: /^Mittwoch, 16\. Dezember 2026/ }));
    await expect(picker(page)).toBeHidden();
    await expect.poll(async () => (await rowOnTop(page, '2026-W51')).rowTop, { message: 'KW 51 on top under the heads', timeout: 5000 }).toBeDefined();
    await expect.poll(async () => Math.abs((await rowOnTop(page, '2026-W51')).rowTop ?? 99), { timeout: 5000 }).toBeLessThanOrEqual(2);
    // the current week is out of view: the pill stands in the corner, „WOCHE“ is no target there
    await expect(page.locator(`${SCENE} [role="button"][aria-label^="Aktuelle KW 41"]:not([aria-hidden="true"])`)).toBeVisible();
    await expect(corner(page)).toHaveCount(0);
    // Nachbesserung (R14-HW-B2; Robin N222 „Funktionen überall gleich“): chosen again at once – the menu „Ansicht“ › „Woche wählen …“
    // opens the same window under the menu's button (the pill stays as it is)
    const menuButton = page.getByRole('button', { name: /^Ansicht/ }).first();
    await press(page, menuButton);
    await press(page, page.getByRole('menuitem', { name: 'Woche wählen …' }));
    await expect(picker(page)).toBeVisible();
    const m = (await menuButton.boundingBox())!;
    expect((await picker(page).boundingBox())!.y, 'under the menu button').toBeGreaterThanOrEqual(m.y + m.height - 1);
    await press(page, picker(page).getByRole('button', { name: /^Nächste Woche/ }));
    await expect(picker(page)).toBeHidden();
    // „Nächste Woche“ counts from today (KW 41): KW 42 on top
    await expect.poll(async () => Math.abs((await rowOnTop(page, '2026-W42')).rowTop ?? 99), { message: 'KW 42 on top under the heads', timeout: 5000 }).toBeLessThanOrEqual(2);
  });

  test('Menü „Ansicht“ › „Woche wählen …“: Esc schließt, der Fokus kehrt zum Menüknopf zurück', async ({ page }) => {
    await gotoReady(page, '/');
    const menuButton = page.getByRole('button', { name: /^Ansicht/ }).first();
    await press(page, menuButton);
    const row = page.getByRole('menuitem', { name: 'Woche wählen …' });
    await expect(row).toBeVisible();
    if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) await expectTouchZiel(row, 44, { name: 'Zeile „Woche wählen …“' });
    await press(page, row);
    await expect(picker(page)).toBeVisible();
    // Sammelrunde Los 1.0.2-D (R14-HW-B6): the corner did not open this window – it neither says so nor lights its face
    const face = (button: Locator) => button.locator('[data-focusface]').evaluate((el) => getComputedStyle(el).backgroundColor);
    await page.mouse.move(2, page.viewportSize()!.height - 2);
    const own = page.locator(`${SCENE} [role="button"][aria-label="Woche wählen"]`);
    await expect(own).toHaveAttribute('aria-expanded', 'false');
    await expect.poll(() => face(own), { message: 'the face at rest' }).toBe('rgba(0, 0, 0, 0)');
    await page.keyboard.press('Escape');
    await expect(picker(page)).toBeHidden();
    await expect(menuButton).toBeFocused();
    // opened by itself it does both
    await press(page, corner(page));
    await expect(picker(page)).toBeVisible();
    await expect(own).toHaveAttribute('aria-expanded', 'true');
    expect(await face(own)).not.toBe('rgba(0, 0, 0, 0)');
  });

  test('Sprung in der Nähe (In 2 Wochen) gleitet wie „Aktuelle KW“ und steht danach unter den Spaltenköpfen (± 2 px)', async ({ page }) => {
    await gotoReady(page, '/');
    await press(page, corner(page));
    await expect(picker(page)).toBeVisible();
    // Nachbesserung (R14-HW-B5): the window's focus going back to the corner (focus() without preventScroll) ended the board's smooth
    // scroll in its first frame – the pick now waits for it; the scroll passes through the way to KW 43
    await page.evaluate((scene) => {
      const any = document.querySelector<HTMLElement>(`${scene} [data-boardweek]`);
      let area = any?.parentElement ?? null;
      while (area && !(area.scrollHeight > area.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(area).overflowY))) area = area.parentElement;
      const w = window as unknown as { __ys: number[] };
      w.__ys = [];
      const t0 = performance.now();
      const tick = () => {
        w.__ys.push(Math.round(area?.scrollTop ?? -1));
        if (performance.now() - t0 < 2500) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }, SCENE);
    await press(page, picker(page).getByRole('button', { name: /^In 2 Wochen/ }));
    await expect(picker(page)).toBeHidden();
    await expect.poll(async () => Math.abs((await rowOnTop(page, '2026-W43')).rowTop ?? 99), { message: 'KW 43 on top under the heads', timeout: 5000 }).toBeLessThanOrEqual(2);
    const ys = await page.evaluate(() => (window as unknown as { __ys: number[] }).__ys);
    const first = ys[0];
    const last = (await rowOnTop(page, '2026-W43')).scrollTop;
    const between = new Set(ys.filter((y) => y > Math.min(first, last) + 2 && y < Math.max(first, last) - 2));
    expect(between.size, `glided through the way (${first} → ${last})`).toBeGreaterThanOrEqual(3);
  });

  test('Sprung außerhalb der geladenen Wochen (KW 5 2028): das Fenster wächst, die Woche steht oben (± 2 px)', async ({ page }) => {
    await gotoReady(page, '/');
    expect((await rowOnTop(page, '2028-W05')).rowTop, 'beyond the loaded rows at the start').toBeUndefined();
    await press(page, corner(page));
    await expect(picker(page)).toBeVisible();
    const field = picker(page).locator('[data-dpinput]');
    await press(page, field);
    await field.fill('kw 5 2028');
    await page.keyboard.press('Enter');
    await expect(picker(page)).toBeHidden();
    await expect.poll(async () => (await rowOnTop(page, '2028-W05')).rowTop, { message: 'the row of KW 5 2028 is there', timeout: 5000 }).toBeDefined();
    await expect.poll(async () => Math.abs((await rowOnTop(page, '2028-W05')).rowTop ?? 99), { timeout: 5000 }).toBeLessThanOrEqual(2);
    expect(await weekOnTop(page)).toBe('2028-W05');
  });
});

test.describe('Fenster der Wochen am Rand (SA-N3)', { tag: ['@desktop', '@board'] }, () => {
  test('Bildlauf an den Anfang der geladenen Wochen lädt weiter, die sichtbare Zeile springt nicht (± 2 px)', async ({ page }) => {
    await gotoReady(page, '/');
    // the first loaded row (2025-W41) on top: the rows in view are within the window's edge – it grows by a block before it
    await scrollBoardTo(page, 0);
    await expect.poll(async () => (await rowOnTop(page, '2025-W41')).rowTop, { message: 'the first row in view' }).toBeDefined();
    const at = (await rowOnTop(page, '2025-W41')).rowTop!;
    await expect.poll(async () => (await rowOnTop(page, '2025-W41')).scrollTop, { message: 'rows were added above', timeout: 5000 }).toBeGreaterThan(1000);
    const after = await rowOnTop(page, '2025-W41');
    expect(Math.abs((after.rowTop ?? 99) - at), `the row in view kept its place (${at} → ${after.rowTop})`).toBeLessThanOrEqual(2);
    expect(await weekOnTop(page)).toBe('2025-W41');
    // and the weeks before it are reachable now
    await scrollBoardTo(page, after.scrollTop - 1500);
    await expect.poll(() => weekOnTop(page), { message: 'a week of 2025 before KW 41' }).toMatch(/^2025-W([0-3]\d|40)$/);
  });

  test('Bildlauf an das Ende der geladenen Wochen lädt weiter, die sichtbare Zeile springt nicht (± 2 px)', async ({ page }) => {
    await gotoReady(page, '/');
    const start = await rowOnTop(page, '2026-W41');
    await scrollBoardTo(page, 'end');
    await expect.poll(() => weekOnTop(page), { message: 'near the last loaded row (2027-W41)' }).toMatch(/^2027-W[0-4]\d$/);
    const top = await weekOnTop(page);
    const before = await rowOnTop(page, top!);
    await expect.poll(async () => (await rowOnTop(page, top!)).scrollHeight, { message: 'rows were added below', timeout: 5000 }).toBeGreaterThan(start.scrollHeight + 1000);
    const after = await rowOnTop(page, top!);
    expect(Math.abs((after.rowTop ?? 99) - (before.rowTop ?? 0)), 'the row in view kept its place').toBeLessThanOrEqual(2);
    expect(Math.abs(after.scrollTop - before.scrollTop), 'growing below does not scroll').toBeLessThanOrEqual(2);
  });
});
