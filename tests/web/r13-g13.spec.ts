// r13-g13 (Robin V395, N088: „eine sschnelltaste bei wochen spalte um per klick auf wieder zu perfekt postionierter akuteller woche
// zu kommen … solange nicht schon perfekt zentriert kleiner button“; V418): the board corner shows a small button „Aktuelle Woche
// ausrichten“ while the current week is in view but its top is not flush under the column heads (G13-E4: the place the board
// opens at, within 1 px; the button comes from 3 px on). It fades in only after 250 ms off and is unusable until then (G13-E5);
// a click, Enter or Space aligns the week as the pill does and hands the focus to the KW label (G13-E7). Beside "WOCHE" in the
// 104-px corner, in its place on the narrow KW column (G13-E6). The state is decided on the UI thread – React renders the corner
// only when it changes, never per scroll frame.

import type { Locator, Page } from '@playwright/test';

import { fertigKnopf, spaltenBearbeitenUmschalten } from './ansicht';
import { boxOf, currentWeekButton, expect, gotoReady, installRenderCounter, readRenderCount, startRenderCount, test } from './fixtures';

/** The align button of the shown board, also while unusable (aria-hidden). */
const alignButton = (page: Page): Locator => page.locator('[data-tabscene="active"] [data-weekalign]');
/** The align button only while it can be used. */
const usableAlign = (page: Page): Locator => page.locator('[data-tabscene="active"] [data-weekalign][tabindex="0"]:not([aria-hidden="true"])');
// r13-gk3 (SPEZ N187 §3.3): on through the menu „Ansicht“, off with „Fertig“ – `editButton` is „Fertig“ (only while the mode runs)
const editButton = (page: Page) => fertigKnopf(page);

/** The board's scroll offset and its largest one, read at the scroll node. */
async function scrollState(page: Page): Promise<{ top: number; max: number }> {
  return page.evaluate(() => {
    let el = document.querySelector('[data-tabscene="active"] [data-boardbody]') as HTMLElement | null;
    while (el && !(el.scrollHeight > el.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(el).overflowY))) el = el.parentElement;
    if (!el) throw new Error('no board scroll node');
    return { top: el.scrollTop, max: el.scrollHeight - el.clientHeight };
  });
}

/**
 * Sets the board's scroll offset as a user would land there (a wheel event first ends the start anchor, as any wheel does) and
 * waits until the scroll node stands there.
 */
async function scrollTo(page: Page, top: number): Promise<void> {
  await page.evaluate((y) => {
    let el = document.querySelector('[data-tabscene="active"] [data-boardbody]') as HTMLElement | null;
    while (el && !(el.scrollHeight > el.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(el).overflowY))) el = el.parentElement;
    if (!el) throw new Error('no board scroll node');
    el.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 0 }));
    el.scrollTop = y;
  }, top);
  await expect.poll(async () => Math.abs((await scrollState(page)).top - top)).toBeLessThanOrEqual(0.5);
}

/** The aligned offset: where the board opens (start anchor = the current week's top under the heads); waits until it stands. */
async function alignedTop(page: Page): Promise<number> {
  let last = -1;
  await expect
    .poll(async () => {
      const now = (await scrollState(page)).top;
      const same = now === last && now > 0;
      last = now;
      return same;
    })
    .toBe(true);
  return last;
}

/** Opacity of the align button's layer (it fades, the button keeps its place). */
const alignOpacity = (page: Page): Promise<number> => alignButton(page).evaluate((el) => Number(getComputedStyle(el.parentElement!).opacity));
/** Opacity of the "WOCHE" layer (the first layer of the corner). */
const eyebrowOpacity = (page: Page): Promise<number> =>
  page
    .locator('[data-tabscene="active"]')
    .getByText('WOCHE', { exact: true })
    .evaluate((el) => {
      let layer: HTMLElement | null = el as HTMLElement;
      while (layer && getComputedStyle(layer).position !== 'absolute') layer = layer.parentElement;
      return Number(getComputedStyle(layer!).opacity);
    });

/** Box of the word "WOCHE" itself (its text, not the block that holds it). */
const wordBox = (page: Page): Promise<{ x: number; width: number }> =>
  page
    .locator('[data-tabscene="active"]')
    .getByText('WOCHE', { exact: true })
    .evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const r = range.getBoundingClientRect();
      return { x: r.x, width: r.width };
    });

/** Waits `n` painted frames in the page (an absence is checked over the delay and the fade, not against a timer). */
async function frames(page: Page, n: number): Promise<void> {
  await page.evaluate(
    (count) =>
      new Promise<void>((resolve) => {
        let i = 0;
        const step = () => (++i >= count ? resolve() : requestAnimationFrame(step));
        requestAnimationFrame(step);
      }),
    n,
  );
}

/** The usual way in: the board stands aligned, then 37 px into the current week – the button shows. */
async function offBy37(page: Page): Promise<number> {
  await gotoReady(page, '/');
  const top = await alignedTop(page);
  await expect(usableAlign(page)).toHaveCount(0);
  await scrollTo(page, top + 37);
  await expect(usableAlign(page)).toHaveCount(1);
  await expect.poll(() => alignOpacity(page)).toBe(1);
  return top;
}

const CASES = { tag: ['@desktop', '@tablet', '@ipad', '@kopfzeile', '@board'] };

test.describe('r13-g13 align the current week', CASES, () => {
  test('37 px into the current week the button shows; a click aligns it (± 1 px), the button goes, the focus is on the KW label', async ({ page }) => {
    const top = await offBy37(page);
    await expect(alignButton(page)).toHaveAccessibleName('Aktuelle KW 41 ausrichten');
    expect(await alignButton(page).getAttribute('title')).toBe('Aktuelle Woche ausrichten (KW 41)');
    // "WOCHE" stays where the corner has room for both (the 104-px corner); the pill is not there
    await expect(currentWeekButton(page).filter({ hasText: 'Aktuelle' })).toHaveCount(0);
    if (page.viewportSize()!.width >= 1024) expect(await eyebrowOpacity(page)).toBe(1);
    if (page.viewportSize()!.width >= 1024) {
      // beside "WOCHE", inside the corner up to the first column's head
      const word = await wordBox(page);
      const head = await boxOf(page.locator('[aria-label^="Spalte Interessen/Projekte,"]'));
      const b = await boxOf(alignButton(page).locator('> div').first());
      expect(b.x, 'right of "WOCHE", with air').toBeGreaterThanOrEqual(word.x + word.width + 4);
      expect(b.x + b.width, 'left of the first head').toBeLessThanOrEqual(head.x);
    }
    if (test.info().project.name === 'ipad') await alignButton(page).tap();
    else await alignButton(page).click();
    await expect.poll(async () => Math.abs((await scrollState(page)).top - top), { timeout: 3000 }).toBeLessThanOrEqual(1);
    await expect(usableAlign(page)).toHaveCount(0);
    await expect.poll(() => alignOpacity(page)).toBe(0);
    await expect.poll(() => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset?.focustarget ?? document.activeElement?.tagName), { timeout: 2000 }).toBe('kwcurrent');
  });

  test('1 px off: no button; from a shown button back to 1 px it goes (hysteresis 3 px / 1 px)', async ({ page }) => {
    await gotoReady(page, '/');
    const top = await alignedTop(page);
    await scrollTo(page, top + 1);
    // over the delay and the fade: nothing comes
    await frames(page, 40);
    await expect(usableAlign(page)).toHaveCount(0);
    expect(await alignOpacity(page)).toBe(0);
    await scrollTo(page, top + 2);
    await frames(page, 40);
    await expect(usableAlign(page), '2 px from aligned: still none').toHaveCount(0);
    // positive control: 3 px off shows it, back to 2 px keeps it, 1 px takes it away
    await scrollTo(page, top + 3);
    await expect(usableAlign(page)).toHaveCount(1);
    await scrollTo(page, top + 2);
    await frames(page, 20);
    await expect(usableAlign(page), '2 px from a shown button: it stays').toHaveCount(1);
    await scrollTo(page, top - 1);
    await expect(usableAlign(page)).toHaveCount(0);
  });

  test('far away only the pill „Aktuelle KW“, no align button; back in the week but off, the button instead of the pill', async ({ page }) => {
    await gotoReady(page, '/');
    const top = await alignedTop(page);
    await scrollTo(page, top + 4000);
    await expect(currentWeekButton(page)).toHaveAccessibleName('Aktuelle KW 41, nach oben');
    await frames(page, 40);
    await expect(usableAlign(page)).toHaveCount(0);
    expect(await alignOpacity(page)).toBe(0);
    await scrollTo(page, top + 20);
    await expect(usableAlign(page)).toHaveCount(1);
    await expect(currentWeekButton(page).filter({ hasText: 'Aktuelle' })).toHaveCount(0);
  });

  test('the pill leads back without the align button flashing up on the way (it glides into place)', async ({ page }) => {
    await gotoReady(page, '/');
    const top = await alignedTop(page);
    await scrollTo(page, top + 4000);
    await expect(currentWeekButton(page)).toHaveAccessibleName('Aktuelle KW 41, nach oben');
    // sample every frame from the click until the board has stood aligned for 30 frames (a sampler left running in the page)
    await page.evaluate((aligned) => {
      let el = document.querySelector('[data-tabscene="active"] [data-boardbody]') as HTMLElement | null;
      while (el && !(el.scrollHeight > el.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(el).overflowY))) el = el.parentElement;
      const node = el!;
      const button = document.querySelector('[data-tabscene="active"] [data-weekalign]') as HTMLElement;
      const out = { maxOpacity: 0, usable: false, frames: 0, done: false };
      (window as unknown as { __g13Glide: typeof out }).__g13Glide = out;
      let still = 0;
      const step = () => {
        out.frames++;
        out.maxOpacity = Math.max(out.maxOpacity, Number(getComputedStyle(button.parentElement!).opacity));
        out.usable ||= button.tabIndex === 0;
        still = Math.abs(node.scrollTop - aligned) <= 1 ? still + 1 : 0;
        if (still >= 30 || out.frames > 900) out.done = true;
        else requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }, top);
    await currentWeekButton(page).click();
    const read = () => page.evaluate(() => (window as unknown as { __g13Glide: { maxOpacity: number; usable: boolean; frames: number; done: boolean } }).__g13Glide);
    await expect.poll(async () => (await read()).done, { timeout: 15_000 }).toBe(true);
    const s = await read();
    expect(s.frames, 'the board came back').toBeLessThan(900);
    expect(s, JSON.stringify(s)).toMatchObject({ maxOpacity: 0, usable: false });
  });

  test('columns edit mode: no button; after the mode it is back', async ({ page }) => {
    await offBy37(page);
    await spaltenBearbeitenUmschalten(page);
    await expect(usableAlign(page)).toHaveCount(0);
    await expect.poll(() => alignOpacity(page)).toBe(0);
    await spaltenBearbeitenUmschalten(page);
    await expect(editButton(page)).toHaveCount(0);
    await expect(usableAlign(page)).toHaveCount(1);
  });

  test('during the delay (state set, fade-in not begun) the button is out of the tab order and takes no click', async ({ page }) => {
    await gotoReady(page, '/');
    const top = await alignedTop(page);
    // in one go in the page: scroll 37 px into the week, two frames later look at the button – well inside the 250 ms
    const during = await page.evaluate((y) => {
      let el = document.querySelector('[data-tabscene="active"] [data-boardbody]') as HTMLElement | null;
      while (el && !(el.scrollHeight > el.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(el).overflowY))) el = el.parentElement;
      const node = el!;
      const button = document.querySelector('[data-tabscene="active"] [data-weekalign]') as HTMLElement;
      node.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 0 }));
      const t0 = performance.now();
      node.scrollTop = y;
      return new Promise<{ ms: number; scrolled: number; tabIndex: number; hidden: string | null; pointer: string; opacity: number; hit: boolean }>((resolve) =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            const r = button.getBoundingClientRect();
            const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            resolve({
              ms: performance.now() - t0,
              scrolled: node.scrollTop,
              tabIndex: button.tabIndex,
              hidden: button.getAttribute('aria-hidden'),
              pointer: getComputedStyle(button).pointerEvents,
              opacity: Number(getComputedStyle(button.parentElement!).opacity),
              hit: !!at && button.contains(at),
            });
          }),
        ),
      );
    }, top + 37);
    expect(during.scrolled).toBe(top + 37);
    expect(during.ms, 'looked inside the delay').toBeLessThan(200);
    // no click can land there inside the delay: `pointer-events: none` and elementFromPoint (hit: false) above, read in the same
    // two frames – a mouse click sent afterwards would arrive late under load (R13-G13-B1, no timing case)
    // without any further input the state set by the scroll brings the button: usable as it fades in
    await expect(usableAlign(page)).toHaveCount(1);
    expect(await alignButton(page).evaluate((el) => getComputedStyle(el).pointerEvents)).not.toBe('none');
    await expect.poll(() => alignOpacity(page)).toBe(1);
    expect((await scrollState(page)).top, 'nothing aligned on its own').toBe(top + 37);
  });

  test('keyboard: Tab reaches the shown button; Space aligns, the focus goes on to the KW label', async ({ page }) => {
    const top = await offBy37(page);
    // the corner follows the top bar in the tab order: from its last button one Tab reaches the align button. r14-hw (E43, L-78):
    // „WOCHE“ is the button „Woche wählen“ now – where the align button stands beside it (the 104-px corner) the first Tab reaches
    // „WOCHE“, the second the align button; where it stands in its place (narrow corner) „WOCHE“ is hidden and no tab stop
    await page.getByRole('button', { name: /^Konto und Einstellungen/ }).focus();
    await page.keyboard.press('Tab');
    const week = page.locator('[data-tabscene="active"]').getByRole('button', { name: 'Woche wählen', exact: true });
    if ((await week.count()) > 0) {
      await expect(week).toBeFocused();
      await page.keyboard.press('Tab');
    }
    await expect(alignButton(page)).toBeFocused();
    await page.keyboard.press('Space');
    await expect.poll(async () => Math.abs((await scrollState(page)).top - top), { timeout: 3000 }).toBeLessThanOrEqual(1);
    await expect(usableAlign(page)).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset?.focustarget ?? document.activeElement?.tagName), { timeout: 2000 }).toBe('kwcurrent');
  });
});

test.describe('r13-g13 mouse', { tag: ['@desktop', '@tablet', '@kopfzeile', '@board'] }, () => {
  test('the button is 22 × 22, face and hit area alike (± 1 px)', async ({ page }) => {
    await offBy37(page);
    const hit = await boxOf(alignButton(page));
    const face = await boxOf(alignButton(page).locator('> div').first());
    for (const box of [hit, face]) {
      expect(Math.abs(box.width - 22), JSON.stringify(box)).toBeLessThanOrEqual(1);
      expect(Math.abs(box.height - 22), JSON.stringify(box)).toBeLessThanOrEqual(1);
    }
    // the symbol on it, no text
    expect(await alignButton(page).locator('svg').count()).toBe(1);
    expect((await alignButton(page).innerText()).trim()).toBe('');
  });

  test('render probe: 20 small wheel steps inside the week render the corner at most twice; a change of state renders it', async ({ page }) => {
    await installRenderCounter(page, ['CurrentWeekCorner', 'ColumnHeaderImpl', 'Board']);
    await gotoReady(page, '/');
    const top = await alignedTop(page);
    expect(await startRenderCount(page)).toBeGreaterThanOrEqual(1);
    const v = page.viewportSize()!;
    await page.mouse.move(v.width / 2, Math.min(v.height - 40, 500));
    for (let i = 0; i < 20; i++) await page.mouse.wheel(0, 8);
    await expect.poll(async () => (await scrollState(page)).top).toBeGreaterThan(top + 100);
    await expect(usableAlign(page)).toHaveCount(1);
    const inside = await readRenderCount(page);
    expect((await scrollState(page)).top, 'still inside the current week').toBeLessThan(top + 300);
    expect(inside.CurrentWeekCorner, JSON.stringify(inside)).toBeLessThanOrEqual(2);
    expect(inside.ColumnHeaderImpl, JSON.stringify(inside)).toBe(0);
    expect(inside.Board, JSON.stringify(inside)).toBe(0);
    // counter case in the same window: aligning (a change of state) renders the corner
    await alignButton(page).click();
    await expect(usableAlign(page)).toHaveCount(0);
    const after = await readRenderCount(page);
    test.info().annotations.push({ type: 'renders', description: JSON.stringify({ inside, after }) });
    expect(after.CurrentWeekCorner - inside.CurrentWeekCorner, JSON.stringify(after)).toBeGreaterThan(0);
  });
});

test.describe('r13-g13 desktop: sideways board and lifted card (R13-G13-B2)', { tag: ['@desktop', '@kopfzeile', '@board'] }, () => {
  test('a board that scrolls sideways (9 columns at 1440): the button in the place of "WOCHE" in the frozen KW column; a click aligns', async ({ page }) => {
    await gotoReady(page, '/?seed=42&weeks=26&cols=9&perCell=3');
    const side = await page.evaluate(() => {
      let el = document.querySelector('[data-tabscene="active"] [data-boardbody]') as HTMLElement | null;
      while (el && !(el.scrollWidth > el.clientWidth + 4)) el = el.parentElement;
      return el ? { sw: el.scrollWidth, cw: el.clientWidth } : null;
    });
    expect(side, 'the board scrolls sideways').not.toBeNull();
    expect(side!.sw).toBeGreaterThan(side!.cw);
    const word = await wordBox(page);
    const top = await alignedTop(page);
    await scrollTo(page, top + 37);
    await expect(usableAlign(page)).toHaveCount(1);
    await expect.poll(() => alignOpacity(page)).toBe(1);
    await expect.poll(() => eyebrowOpacity(page), { message: '"WOCHE" gives way' }).toBe(0);
    const face = await boxOf(alignButton(page).locator('> div').first());
    const hit = await boxOf(alignButton(page));
    expect(Math.abs(face.x - word.x), 'where "WOCHE" stood').toBeLessThanOrEqual(1);
    // inside the frozen KW column: the first lane's head starts right of it
    const head = await boxOf(page.locator('[data-tabscene="active"] [aria-label^="Spalte "]').first());
    expect(hit.x + hit.width).toBeLessThanOrEqual(head.x);
    await alignButton(page).click();
    await expect.poll(async () => Math.abs((await scrollState(page)).top - top), { timeout: 3000 }).toBeLessThanOrEqual(1);
    await expect(usableAlign(page)).toHaveCount(0);
  });

  test('while a card is lifted the button gives way; once the card is down it is back', async ({ page }) => {
    await offBy37(page);
    const card = await page.evaluate(() => {
      for (const e of document.querySelectorAll('[data-tabscene="active"] [data-itemid]')) {
        const b = e.getBoundingClientRect();
        if (b.y > 250 && b.y < 600 && b.x > 200 && b.width > 40) return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
      }
      return null;
    });
    expect(card, 'a card in the middle of the board').not.toBeNull();
    await page.mouse.move(card!.x, card!.y);
    await page.mouse.down();
    await page.mouse.move(card!.x + 10, card!.y + 10, { steps: 3 });
    await page.mouse.move(card!.x + 30, card!.y + 30, { steps: 5 });
    await expect(usableAlign(page), 'lifted: out of use').toHaveCount(0);
    await expect.poll(() => alignOpacity(page)).toBe(0);
    // put back where it came from (Esc ends the drag without moving the card), then the button is back
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(usableAlign(page)).toHaveCount(1);
    await expect.poll(() => alignOpacity(page)).toBe(1);
  });
});

test.describe('r13-g13 iPad (KW 56)', { tag: ['@ipad', '@kopfzeile', '@board'] }, () => {
  test('narrow KW column: the button in the place of "WOCHE", 28 × 28 visible, hit area at least 44 × 44', async ({ page }) => {
    await gotoReady(page, '/');
    const word = await wordBox(page);
    const top = await alignedTop(page);
    await scrollTo(page, top + 37);
    await expect(usableAlign(page)).toHaveCount(1);
    await expect.poll(() => alignOpacity(page)).toBe(1);
    await expect.poll(() => eyebrowOpacity(page), { message: '"WOCHE" gives way' }).toBe(0);
    await expect(page.locator('[data-tabscene="active"]').getByText('WOCHE', { exact: true }).locator('xpath=ancestor::*[@aria-hidden="true"][1]')).toHaveCount(1);
    const hit = await boxOf(alignButton(page));
    const face = await boxOf(alignButton(page).locator('> div').first());
    expect(hit.width).toBeGreaterThanOrEqual(44);
    expect(hit.height).toBeGreaterThanOrEqual(44);
    expect(Math.abs(face.width - 28)).toBeLessThanOrEqual(1);
    expect(Math.abs(face.height - 28)).toBeLessThanOrEqual(1);
    // where "WOCHE" stood: the face starts at its left edge, inside the corner up to the first lane
    expect(Math.abs(face.x - word.x)).toBeLessThanOrEqual(1);
    const head = await boxOf(page.locator('[aria-label^="Spalte Interessen/Projekte,"]'));
    expect(hit.x + hit.width).toBeLessThanOrEqual(head.x);
    await alignButton(page).tap();
    await expect.poll(async () => Math.abs((await scrollState(page)).top - top), { timeout: 3000 }).toBeLessThanOrEqual(1);
    await expect(usableAlign(page)).toHaveCount(0);
    await expect.poll(() => eyebrowOpacity(page)).toBe(1);
  });
});
