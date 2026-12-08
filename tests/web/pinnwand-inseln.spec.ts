// Pinnwand-Inseln (Paket r13-gk2; Robin N187 „Also die Menüleiste oben ist Katastrophe … Dieses ganze Design ist hässlich“, „was
// ist, wenn das Seitenmenü offen ist“; docs/runde13/n187/SPEZ.md §6.1, §9 A8): what only the pinboard can do lives on its surface –
// its name with its list at the top left, the tools at the bottom in the middle, the zoom at the bottom right. Abnahme in Zahlen:
// - the islands 46 px high with the mouse (54 at the touch), 16 px from the surface's edges, the tools centred; buttons 36 / 44 px;
// - the tools are role toolbar „Werkzeuge der Pinnwand“ and stand after the top bar in the page (Esc chain: focusTopbar);
// - the surface beside and between the islands takes the press (no invisible strip over the cards);
// - „Einpassen“ keeps 78 px free at the top and the bottom: no card under an island afterwards;
// - beside the open details (overlay on the right) the tools and the zoom stand in the free room, apart from each other; with
//   the details on the left the name steps beside the overlay and stays pressable;
// - while a card is written the name and the tools step back; while a card is lifted the tools give way to the delete zone;
// - touch (iPad 820, phone 390 and 360): every control a full 44-px target; the phone has the tools only (no floating „+“);
// - „Liste“: name and the three tools for new cards stay over the list, „Auswählen“ and the zoom go, no row lies under an island.
// Rework R13-GK2-B1 (the tools and the zoom overlapped beside the open details: 52 px at 768 px touch, 26 at 820, 19 at 834; with
// the mouse 20 px at 768 – the zoom lay over „Bild einfügen“): in a narrow free room the tools step left of its middle
// (core/canvas/islands islandsLayout) – at 768, 820 and 834 px touch and 768 px mouse, details right and left: no island over
// another or under the details, tools and zoom 12 px apart, every button a free target (expectTouchZiel).
// Rework R13-GK2-G5: the keyboard's focus ring of an island button lies inside its rounded edge (radius 4 since r14-fm1, N309;
// before 8), not as a square frame over the island's round border.
// Clock: Fri 9 Oct 2026 10:00 (fixtures.ts); the default seed (12 cards on „Allgemein“).

import type { Locator, Page } from '@playwright/test';

import { ISLAND, islandsLayout, toolsIslandWidth, zoomIslandWidth } from '../../src/core/canvas/islands';

import { pinnwandMenue, pinnwandWerkzeug, pinnwandWerkzeuge } from './ansicht';
import { colourDistance, pixelAt, pixelsOf, rgbOf } from './bildpunkte';
import { boxOf, expect, openCanvasAt, test } from './fixtures';
import { expectTouchZiel } from './lesbarkeit';

const SCENE = '[data-tabscene="active"]';
const island = (page: Page, name: 'picker' | 'tools' | 'zoom' | 'mode'): Locator => page.locator(`${SCENE} [data-canvasisland="${name}"]`);
const surface = (page: Page): Locator => page.locator(`${SCENE} [data-canvas]`);
const cards = (page: Page): Locator => page.locator(`${SCENE} [data-canvascard]`);
const overlay = (page: Page): Locator => page.locator(`${SCENE} [data-overlay="details"]`);
/** r14-sl1 (E17, L-78): the overlay's narrow stage up to 1679 px – 384 px (überholt: 320 px up to 1332). */
const PANEL_W = 384;
const zoomNow = (page: Page) => page.evaluate(() => (window as unknown as { __appCanvas: { camera(): { zoom: number } } }).__appCanvas.camera().zoom);
const TOOLS = ['Auswählen', '+ Notiz', '+ Dokument', 'Bild einfügen'] as const;

/** What takes a press at a page point: the surface (or a card on it), an island, or something else. */
async function hitAt(page: Page, x: number, y: number): Promise<string> {
  return page.evaluate(
    ([px, py]) => {
      const at = document.elementFromPoint(px, py);
      if (!at) return 'nichts';
      if (at.closest('[data-canvasisland]')) return `Insel ${(at.closest('[data-canvasisland]') as HTMLElement).dataset.canvasisland}`;
      if (at.closest('[data-canvas]')) return 'Fläche';
      return `${at.tagName.toLowerCase()} ${(at.getAttribute('aria-label') ?? '').slice(0, 24)}`.trim();
    },
    [x, y],
  );
}

async function openPinboard(page: Page, least = 6): Promise<void> {
  await openCanvasAt(page, { x: 0, y: 0, zoom: 1 }, least);
  await expect(pinnwandWerkzeuge(page)).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

/**
 * The toolbar as the rule sees it: [Auswählen] │ [Notiz] [Dokument] [Bild] │ [Pfeil] as symbols (r13-gk4, SPEZ §6.1: the arrow as
 * a third group; überholt: the four tools without it).
 */
const SYMBOL_TOOLS = [[{}], [{}, {}, {}], [{}]];

/** Chooses a card (a click, at the touch a tap) and opens its details with the key I: the overlay beside the surface. */
async function openDetails(page: Page): Promise<void> {
  const card = cards(page).nth(1);
  const c = await boxOf(card);
  if (await page.evaluate(() => navigator.maxTouchPoints > 0)) await page.touchscreen.tap(c.x + 20, c.y + 12);
  else await page.mouse.click(c.x + 20, c.y + 12);
  await expect(card).toHaveAttribute('data-chosen', '1');
  await page.keyboard.press('i');
  await expect(overlay(page)).toHaveAttribute('data-overlaystate', 'open');
}

/** The overlay has slid in and the islands have glided with it (transitions): two equal readings in a row. */
async function islandsStill(page: Page): Promise<void> {
  let last = '';
  await expect
    .poll(
      async () => {
        const now = JSON.stringify(await page.locator(`${SCENE} [data-canvasisland], ${SCENE} [data-overlay="details"]`).evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().x * 10))));
        const still = now === last;
        last = now;
        return still;
      },
      { message: 'the overlay and the islands stand' },
    )
    .toBe(true);
}

/**
 * R13-GK2-B8: a real press on `target`, held until the islands stand (two equal readings, at least 100 ms) – not Playwright's 0-ms
 * click. Closing the open details at the press let the islands glide away under a held press, and it did nothing.
 */
async function heldPress(page: Page, target: Locator): Promise<void> {
  const b = await boxOf(target);
  const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
  if (await page.evaluate(() => navigator.maxTouchPoints > 0)) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
    await islandsStill(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await islandsStill(page);
    await page.mouse.up();
  }
}

/** R13-GK2-B8: beside the open details a held press on an island's button acts – the zoom zooms, „+ Notiz“ adds a card. */
async function expectIslandsActBesideDetails(page: Page): Promise<void> {
  await openDetails(page);
  await islandsStill(page);
  const zoom = await zoomNow(page);
  await heldPress(page, pinnwandWerkzeug(page, 'Vergrößern'));
  await expect.poll(() => zoomNow(page), { message: '„Vergrößern“ beside the details zooms' }).toBeGreaterThan(zoom);
  await expect(overlay(page), 'the details stay').toHaveAttribute('data-overlaystate', 'open');
  await islandsStill(page);
  const count = await cards(page).count();
  await heldPress(page, pinnwandWerkzeug(page, '+ Notiz'));
  await expect(cards(page), '„+ Notiz“ beside the details adds a card').toHaveCount(count + 1);
}

type Box = { x: number; y: number; width: number; height: number };
const overlaps = (a: Box, b: Box): boolean => a.x < b.x + b.width - 0.5 && b.x < a.x + a.width - 0.5 && a.y < b.y + b.height - 0.5 && b.y < a.y + a.height - 0.5;

/**
 * R13-GK2-B1: beside the open details at `width` px the three islands stand in the free room – none over another or under the
 * overlay, the zoom 16 px before the room's right end, the tools `apart` left of it where the room's middle is too near (the
 * step the rule reckons), every button the top element at its centre.
 */
async function expectIslandsBeside(page: Page, width: number, side: 'right' | 'left', touch: boolean): Promise<void> {
  const what = `${width} px, details ${side}`;
  await expect.poll(async () => Math.round((await boxOf(overlay(page))).x), { message: `${what}: the overlay stands at its edge` }).toBe(side === 'right' ? width - PANEL_W : 0);
  await islandsStill(page);
  const [s, o] = [await boxOf(surface(page)), await boxOf(overlay(page))];
  // r13-gk4: with „Pfeil“ the tools are 260 px wide at the touch – where the room keeps no 12 px between them and the zoom (the iPad
  // at 768 beside the details: 448 px), the zoom steps back by the rule (pinch zooms there); the tools stay in the room's middle
  const room = side === 'right' ? [s.x, o.x] : [o.x + o.width, s.x + s.width];
  const rule = islandsLayout({ free: room[1] - room[0], toolsWidth: toolsIslandWidth(SYMBOL_TOOLS, touch), zoomWidth: zoomIslandWidth(touch) });
  if (!rule.zoom) {
    await expect(island(page, 'zoom'), `${what}: the zoom steps back`).toHaveCount(0);
    const [picker, tools] = [await boxOf(island(page, 'picker')), await boxOf(island(page, 'tools'))];
    for (const [name, b] of [['Name', picker], ['Werkzeuge', tools]] as const) expect(overlaps(b, o), `${what}: ${name} under the details`).toBe(false);
    expect(overlaps(picker, tools), `${what}: name over tools`).toBe(false);
    expect(Math.round(tools.width), `${what}: the width the rule reckons with`).toBe(toolsIslandWidth(SYMBOL_TOOLS, touch));
    expect(Math.abs(tools.x + tools.width / 2 - (room[0] + room[1]) / 2), `${what}: the tools in the room's middle`).toBeLessThanOrEqual(1);
    for (const name of [...TOOLS, 'Pinnwände'] as const) await expectTouchZiel(pinnwandWerkzeug(page, name), touch ? 44 : 36, { name: `${what}: ${name}` });
    return;
  }
  const [picker, tools, zoom] = [await boxOf(island(page, 'picker')), await boxOf(island(page, 'tools')), await boxOf(island(page, 'zoom'))];
  test.info().annotations.push({ type: `Inseln ${what}`, description: JSON.stringify({ o: [o.x, o.x + o.width], picker: [picker.x, picker.x + picker.width], tools: [tools.x, tools.x + tools.width], zoom: [zoom.x, zoom.x + zoom.width] }) });
  const named = [['Name', picker], ['Werkzeuge', tools], ['Zoom', zoom]] as const;
  for (let i = 0; i < named.length; i++) {
    expect(overlaps(named[i][1], o), `${what}: ${named[i][0]} under the details`).toBe(false);
    for (let j = i + 1; j < named.length; j++) expect(overlaps(named[i][1], named[j][1]), `${what}: ${named[i][0]} over ${named[j][0]}`).toBe(false);
  }
  // the free room: from the surface's left edge to the overlay, or from the overlay to the surface's right edge
  const [roomLeft, roomRight] = side === 'right' ? [s.x, o.x] : [o.x + o.width, s.x + s.width];
  expect(Math.round(roomRight - (zoom.x + zoom.width)), `${what}: the zoom 16 px before the room's right end`).toBe(ISLAND.edge);
  expect(zoom.x - (tools.x + tools.width), `${what}: tools and zoom apart`).toBeGreaterThanOrEqual(ISLAND.apart - 0.5);
  expect(tools.x - roomLeft, `${what}: the tools inside the room`).toBeGreaterThanOrEqual(ISLAND.edge - 0.5);
  // the drawn islands are as wide as the rule reckons, and the tools stand where it puts them
  const [toolsWidth, zoomWidth] = [toolsIslandWidth(SYMBOL_TOOLS, touch), zoomIslandWidth(touch)];
  expect([Math.round(tools.width), Math.round(zoom.width)], `${what}: the widths the rule reckons with`).toEqual([toolsWidth, zoomWidth]);
  const lay = islandsLayout({ free: roomRight - roomLeft, toolsWidth, zoomWidth });
  expect(lay.zoom, `${what}: the zoom stays`).toBe(true);
  expect(Math.abs(tools.x + tools.width / 2 - ((roomLeft + roomRight) / 2 - lay.toolsShift)), `${what}: the tools ${lay.toolsShift} px left of the room's middle`).toBeLessThanOrEqual(1);
  // every button is reachable: the top element at its centre (at the touch a full 44-px target)
  for (const name of [...TOOLS, 'Pinnwände', 'Zoom', 'Verkleinern', 'Vergrößern'] as const) await expectTouchZiel(pinnwandWerkzeug(page, name), touch ? 44 : 36, { name: `${what}: ${name}` });
}

test.describe('Pinnwand-Inseln, Maus 1440', { tag: ['@desktop', '@pinnwand'] }, () => {
  test('Name oben links, Werkzeuge unten mittig mit Worten, Zoom unten rechts: 46 px hoch, 16 px vom Rand; die Fläche daneben nimmt den Druck; die Werkzeugleiste steht nach der Kopfzeile', async ({ page }) => {
    await openPinboard(page);
    const s = await boxOf(surface(page));
    const [picker, tools, zoom] = [await boxOf(island(page, 'picker')), await boxOf(island(page, 'tools')), await boxOf(island(page, 'zoom'))];
    test.info().annotations.push({ type: 'Inseln 1440', description: JSON.stringify({ s, picker, tools, zoom }) });
    for (const [name, b] of [['Name', picker], ['Werkzeuge', tools], ['Zoom', zoom]] as const) expect(Math.round(b.height), `${name}: 46 px high`).toBe(46);
    expect([Math.round(picker.x - s.x), Math.round(picker.y - s.y)], 'the name 16 px from the top left').toEqual([16, 16]);
    expect(Math.round(s.y + s.height - (tools.y + tools.height)), 'the tools 16 px above the bottom').toBe(16);
    expect(Math.abs(tools.x + tools.width / 2 - (s.x + s.width / 2)), 'the tools in the middle').toBeLessThanOrEqual(1);
    expect([Math.round(s.x + s.width - (zoom.x + zoom.width)), Math.round(s.y + s.height - (zoom.y + zoom.height))], 'the zoom 16 px from the bottom right').toEqual([16, 16]);
    // the tools with their words, each button 36 px high; the plain tool is the chosen one (r13-gk4: „Pfeil“ with its key P last)
    await expect(island(page, 'tools')).toHaveText('AuswählenNotizDokumentBildPfeilP');
    for (const name of TOOLS) expect(Math.round((await boxOf(pinnwandWerkzeug(page, name))).height), name).toBe(36);
    await expect(pinnwandWerkzeug(page, 'Auswählen')).toHaveAttribute('aria-pressed', 'true');
    // one recipe: surface, a 1-px edge, radius 6 (r14-fm1, Robin N309 „maßvoll“: a surface; before 11)
    const look = await island(page, 'tools').evaluate((el) => {
      const cs = getComputedStyle(el);
      return { radius: cs.borderTopLeftRadius, edge: cs.borderTopWidth, shadow: cs.boxShadow !== 'none' };
    });
    expect(look).toEqual({ radius: '6px', edge: '1px', shadow: true });
    // role and order: the Esc chain's focusTopbar takes the scene's FIRST toolbar – the top bar
    await expect(pinnwandWerkzeuge(page)).toHaveAttribute('role', 'toolbar');
    expect(await page.locator(`${SCENE} [role="toolbar"]`).first().getAttribute('aria-label')).toBe('Kopfzeile');
    // no invisible strip: left and right of the tools and under the name the surface takes the press
    const y = tools.y + tools.height / 2;
    expect(await hitAt(page, s.x + 80, y), 'left of the tools').toBe('Fläche');
    expect(await hitAt(page, (tools.x + tools.width + zoom.x) / 2, y), 'between tools and zoom').toBe('Fläche');
    expect(await hitAt(page, picker.x + picker.width + 40, picker.y + picker.height / 2), 'right of the name').toBe('Fläche');
    expect(await hitAt(page, tools.x + 20, y)).toBe('Insel tools');
  });

  // R13-GK2-G5: after Tab (or Esc out of a menu) the ring was a square 2-px frame over the island's round edge. R13-GK2-B6: the
  // ring is drawn by the button's face, over its fill – on the button it lay under the chosen tool's face and could not be seen
  test('Tastaturfokus an den Inseln: der Ring liegt innen am runden Rand der Taste (Radius 4), nicht als eckiger Rahmen über dem Inselrand; auch am gewählten Werkzeug sichtbar', async ({ page }) => {
    await openPinboard(page);
    for (const name of ['+ Notiz', 'Auswählen', 'Zoom', 'Verkleinern', 'Pinnwände'] as const) {
      const button = pinnwandWerkzeug(page, name);
      // a key first: the focus that follows counts as the keyboard's (:focus-visible)
      await page.keyboard.press('Shift');
      await button.focus();
      const ring = await button.evaluate((el) => {
        const face = el.querySelector(':scope > [data-focusface]') ?? el;
        const cs = getComputedStyle(face);
        const isle = el.closest('[data-canvasisland]')!.getBoundingClientRect();
        const b = face.getBoundingClientRect();
        const reach = parseFloat(cs.outlineOffset) + parseFloat(cs.outlineWidth);
        return {
          visible: el.matches(':focus-visible'),
          // one ring: the button itself draws none where its face does
          own: face === el ? 'face' : getComputedStyle(el).outlineStyle,
          style: cs.outlineStyle,
          width: cs.outlineWidth,
          offset: cs.outlineOffset,
          radius: cs.borderTopLeftRadius,
          // the ring's outer edge stays inside the island's own 1-px edge on every side
          inside: b.left - reach >= isle.left + 1 && b.right + reach <= isle.right - 1 && b.top - reach >= isle.top + 1 && b.bottom + reach <= isle.bottom - 1,
        };
      });
      // r14-fm1 (N309): a control's corner, 4 (before 8)
      expect(ring, name).toEqual({ visible: true, own: 'none', style: 'solid', width: '2px', offset: '-2px', radius: '4px', inside: true });
    }
    // seen, not only set (R13-GK2-B6): the chosen tool's face is filled – at the middle of its left edge the picture shows the
    // ring's colour with the focus and the face's edge without it
    const chosen = pinnwandWerkzeug(page, 'Auswählen');
    await expect(chosen).toHaveAttribute('aria-pressed', 'true');
    const face = chosen.locator(':scope > [data-focusface]');
    await page.keyboard.press('Shift');
    await chosen.focus();
    const ringColour = rgbOf(await face.evaluate((el) => getComputedStyle(el).outlineColor));
    const f = await boxOf(face);
    const clip = { x: f.x, y: f.y, width: f.width, height: f.height };
    const edge = async () => pixelAt(await pixelsOf(page, await page.screenshot({ clip, animations: 'disabled' })), 1, f.height / 2);
    const focused = await edge();
    expect(colourDistance(focused, ringColour), `focused: the ring at the face's left edge (${focused} vs ${ringColour})`).toBeLessThanOrEqual(24);
    await chosen.evaluate((el) => (el as HTMLElement).blur());
    const plain = await edge();
    expect(colourDistance(plain, ringColour), `without the focus no ring (${plain})`).toBeGreaterThan(24);
    await page.keyboard.press('Escape');
  });

  test('neben der offenen Details-Leiste wirkt ein gehaltener Druck auf die Inseln: „+ Notiz“ legt an, „Vergrößern“ zoomt, die Leiste bleibt (R13-GK2-B8)', async ({ page }) => {
    await openPinboard(page);
    await expectIslandsActBesideDetails(page);
  });

  test('Zoom: − und + in den Stufen der Tasten, der Wert öffnet das Menü; „Einpassen“ hält oben und unten 78 px frei – keine Karte unter einer Insel; die Pinnwand-Wahl öffnet ihr Menü linksbündig', async ({ page }) => {
    await openPinboard(page);
    await expect(pinnwandWerkzeug(page, 'Zoom')).toHaveText('100 %');
    await pinnwandWerkzeug(page, 'Vergrößern').click();
    await expect(pinnwandWerkzeug(page, 'Zoom')).toHaveText('125 %');
    await pinnwandWerkzeug(page, 'Verkleinern').click();
    await pinnwandWerkzeug(page, 'Verkleinern').click();
    await expect(pinnwandWerkzeug(page, 'Zoom')).toHaveText('80 %');
    await expect(pinnwandWerkzeug(page, 'Zoom')).toHaveAccessibleName('Zoom 80 %');
    // the value keeps its place while its text changes (56 px at least)
    expect((await boxOf(pinnwandWerkzeug(page, 'Zoom'))).width).toBeGreaterThanOrEqual(55.5);
    const menu = await pinnwandMenue(page, 'Zoom');
    for (const row of ['50 %', '100 %', '200 %', 'Einpassen']) await expect(menu.getByRole('menuitem', { name: row })).toBeVisible();
    await menu.getByRole('menuitem', { name: 'Einpassen' }).click();
    await expect.poll(() => zoomNow(page)).toBeLessThan(1);
    let last = -1;
    await expect.poll(async () => {
      const z = await zoomNow(page);
      const still = z === last;
      last = z;
      return still;
    }).toBe(true);
    const s = await boxOf(surface(page));
    const rects = await cards(page).evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ top: r.top, bottom: r.bottom })));
    expect(rects.length, 'every card of the seed mounted after the fit').toBe(12);
    const top = Math.min(...rects.map((r) => r.top)) - s.y;
    const bottom = s.y + s.height - Math.max(...rects.map((r) => r.bottom));
    test.info().annotations.push({ type: 'Einpassen', description: `oben ${top.toFixed(1)} px, unten ${bottom.toFixed(1)} px, Zoom ${last}` });
    expect(top, 'free above the cards').toBeGreaterThanOrEqual(77);
    expect(bottom, 'free below the cards').toBeGreaterThanOrEqual(77);
    const [pickerBox, toolsBox] = [await boxOf(island(page, 'picker')), await boxOf(island(page, 'tools'))];
    for (const r of rects) {
      expect(r.top, 'no card under the name').toBeGreaterThanOrEqual(pickerBox.y + pickerBox.height);
      expect(r.bottom, 'no card under the tools').toBeLessThanOrEqual(toolsBox.y);
    }
    // the pinboards: the list stands under its island, left-aligned with it (r14-kw, P63; überholt: „left-aligned with the button“
    // inside the island, 5 px to its right – the exact place: menue-formen.spec.ts)
    const list = await pinnwandMenue(page, 'Pinnwände');
    const [m, b] = [await boxOf(list), await boxOf(island(page, 'picker'))];
    expect(Math.abs(m.x - b.x), 'left-aligned with the island').toBeLessThanOrEqual(2);
    expect(m.y, 'below the island').toBeGreaterThanOrEqual(b.y + b.height);
    for (const row of ['Neue Pinnwand …', 'Umbenennen …', 'Pinnwand löschen …']) await expect(list.getByRole('menuitem', { name: row })).toBeVisible();
    await expect(list.getByRole('menuitemradio', { name: 'Allgemein' })).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Escape');
  });

  test('Schreiben in einer Karte: Name und Werkzeuge treten zurück, der Zoom bleibt, Esc bringt sie wieder; eine gehobene Karte: die Werkzeuge weichen der Löschfläche', async ({ page }) => {
    await openPinboard(page);
    const s = await boxOf(surface(page));
    await page.mouse.move(s.x + 700, s.y + 520);
    await page.keyboard.press('n');
    await expect(page.locator(`${SCENE} [data-cardediting]`)).toHaveCount(1);
    await expect(island(page, 'picker')).toBeHidden();
    await expect(island(page, 'tools')).toBeHidden();
    await expect(island(page, 'zoom')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(island(page, 'picker')).toBeVisible();
    await expect(island(page, 'tools')).toBeVisible();
    await page.keyboard.press('Escape');
    // a lifted card: the delete zone shows where the tools stand – they fade (only opacity, no render)
    const opacity = () => island(page, 'tools').evaluate((el) => Number(getComputedStyle(el.parentElement!).opacity));
    expect(await opacity()).toBe(1);
    const c = await boxOf(cards(page).nth(1));
    await page.mouse.move(c.x + c.width / 2, c.y + 12);
    await page.mouse.down();
    for (let i = 1; i <= 6; i++) await page.mouse.move(c.x + c.width / 2 + i * 6, c.y + 12 + i * 4, { steps: 2 });
    await expect(page.locator(`${SCENE} [data-canvaszone]`)).toHaveCSS('opacity', '1');
    await expect.poll(opacity, { message: 'the tools give way to the delete zone' }).toBe(0);
    for (let i = 6; i >= 0; i--) await page.mouse.move(c.x + c.width / 2 + i * 6, c.y + 12 + i * 4, { steps: 2 });
    await page.mouse.up();
    await expect.poll(opacity, { message: 'and come back' }).toBe(1);
  });

  test('„Liste“: Name und Werkzeuge bleiben über der Liste, der Zoom geht; keine Zeile liegt unter einer Insel; „+ Notiz“ legt auch hier an', async ({ page }) => {
    await openPinboard(page);
    // r13-gk3 (SPEZ N187 §3.2): „Als Liste zeigen“ is a switch of the menu „Ansicht“ (before the bar's „Liste“)
    await pinnwandMenue(page, 'Ansicht', 'Als Liste zeigen');
    await page.keyboard.press('Escape');
    const rows = page.locator(`${SCENE} [data-canvasrow]`);
    await expect(rows).toHaveCount(12);
    await expect(island(page, 'picker')).toBeVisible();
    await expect(island(page, 'tools')).toBeVisible();
    await expect(island(page, 'zoom')).toHaveCount(0);
    // no surface, no tool to choose: only what puts a new card on the pinboard
    await expect(pinnwandWerkzeug(page, 'Auswählen'), 'nothing to select on a surface in the list').toHaveCount(0);
    await expect(island(page, 'tools')).toHaveText('NotizDokumentBild');
    const [first, picker] = [await boxOf(rows.first()), await boxOf(island(page, 'picker'))];
    expect(first.y, 'the first row below the name').toBeGreaterThanOrEqual(picker.y + picker.height);
    // every „⋯“ in view takes the press (no strip over the rows)
    const free = await page.locator(`${SCENE} [data-canvaslist]`).getByRole('button', { name: 'Kartenmenü' }).evaluateAll((els) =>
      els
        .map((el) => el.getBoundingClientRect())
        .filter((b) => b.width > 0 && b.bottom > 0 && b.top < innerHeight)
        .map((b) => !!document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)?.closest('[aria-label="Kartenmenü"]')),
    );
    expect(free.length).toBeGreaterThan(2);
    expect(free.every(Boolean), `every row's „⋯“ free: ${JSON.stringify(free)}`).toBe(true);
    await pinnwandWerkzeug(page, '+ Notiz').click();
    await expect(rows).toHaveCount(13);
  });
});

test.describe('Pinnwand-Inseln am Tablet 1024 (Maus): neben der offenen Leiste', { tag: ['@tablet', '@pinnwand'] }, () => {
  test('mit Details rechts stehen Werkzeuge und Zoom im freien Raum links der Leiste, getrennt voneinander; die Werkzeuge zeigen dann Symbole', async ({ page }) => {
    await openPinboard(page);
    // 1024 px of free width: the words (r13-gk4: „Pfeil“ with its key P last)
    await expect(island(page, 'tools')).toHaveText('AuswählenNotizDokumentBildPfeilP');
    const card = cards(page).nth(1);
    const c = await boxOf(card);
    await page.mouse.click(c.x + 20, c.y + 12);
    await expect(card).toHaveAttribute('data-chosen', '1');
    await page.keyboard.press('i');
    await expect(overlay(page)).toHaveAttribute('data-overlaystate', 'open');
    await expect(island(page, 'tools')).toHaveText('');
    // the overlay slides in and the islands glide with it (transitions): wait until both stand
    await expect.poll(async () => Math.round((await boxOf(overlay(page))).x), { message: 'the overlay stands at the right edge' }).toBe(1024 - PANEL_W);
    const o = await boxOf(overlay(page));
    let lastX = -1;
    await expect
      .poll(async () => {
        const x = (await boxOf(island(page, 'zoom'))).x;
        const still = Math.abs(x - lastX) < 0.05;
        lastX = x;
        return still;
      }, { message: 'the islands have glided' })
      .toBe(true);
    const [tools, zoom] = [await boxOf(island(page, 'tools')), await boxOf(island(page, 'zoom'))];
    expect(Math.round(o.x - (zoom.x + zoom.width)), 'the zoom 16 px left of the overlay').toBe(16);
    test.info().annotations.push({ type: 'Inseln 1024 mit Details', description: JSON.stringify({ o, tools, zoom }) });
    expect(tools.x + tools.width, 'tools and zoom apart').toBeLessThanOrEqual(zoom.x - 8);
    const s = await boxOf(surface(page));
    expect(Math.abs(tools.x + tools.width / 2 - (s.x + o.x) / 2), 'the tools in the middle of the free room').toBeLessThanOrEqual(1.5);
    for (const name of TOOLS) await expect(pinnwandWerkzeug(page, name), `${name}: reachable beside the overlay`).toBeVisible();
  });

  test('mit Details links tritt der Name der Pinnwand neben die Leiste und bleibt drückbar; die Werkzeuge stehen mittig im freien Raum rechts davon', async ({ page }) => {
    await openPinboard(page);
    await pinnwandMenue(page, 'Ansicht', 'Links');
    await page.keyboard.press('Escape');
    const card = cards(page).nth(1);
    const c = await boxOf(card);
    await page.mouse.click(c.x + 20, c.y + 12);
    await expect(card).toHaveAttribute('data-chosen', '1');
    await page.keyboard.press('i');
    await expect(overlay(page)).toHaveAttribute('data-overlaystate', 'open');
    await expect.poll(async () => Math.round((await boxOf(overlay(page))).x), { message: 'the overlay stands at the left edge' }).toBe(0);
    const o = await boxOf(overlay(page));
    let lastX = -1;
    await expect
      .poll(async () => {
        const x = (await boxOf(island(page, 'picker'))).x;
        const still = Math.abs(x - lastX) < 0.05;
        lastX = x;
        return still;
      }, { message: 'the islands have glided' })
      .toBe(true);
    const [picker, tools, zoom] = [await boxOf(island(page, 'picker')), await boxOf(island(page, 'tools')), await boxOf(island(page, 'zoom'))];
    test.info().annotations.push({ type: 'Inseln 1024 mit Details links', description: JSON.stringify({ o, picker, tools, zoom }) });
    expect(Math.round(picker.x - (o.x + o.width)), 'the name 16 px right of the overlay').toBe(16);
    expect(await hitAt(page, picker.x + 24, picker.y + picker.height / 2), 'the name takes the press').toBe('Insel picker');
    const s = await boxOf(surface(page));
    expect(Math.abs(tools.x + tools.width / 2 - (o.x + o.width + s.x + s.width) / 2), 'the tools in the middle of the free room').toBeLessThanOrEqual(1.5);
    expect(tools.x, 'the tools right of the overlay').toBeGreaterThanOrEqual(o.x + o.width + 8);
    expect(tools.x + tools.width, 'tools and zoom apart').toBeLessThanOrEqual(zoom.x - 8);
  });

  // R13-GK2-B1: with the mouse the tools and the zoom overlapped by 20 px at 768 px (9 px up to 806)
  for (const side of ['right', 'left'] as const) {
    test(`768 und 800 px mit der Maus, Details ${side === 'right' ? 'rechts' : 'links'}: die Werkzeuge rücken links neben den Zoom – keine Insel über einer anderen, jede Taste erreichbar`, async ({ page }) => {
      await page.setViewportSize({ width: 768, height: 900 });
      await openPinboard(page);
      if (side === 'left') {
        await pinnwandMenue(page, 'Ansicht', 'Links');
        await page.keyboard.press('Escape');
      }
      await openDetails(page);
      for (const width of [768, 800]) {
        await page.setViewportSize({ width, height: 900 });
        await expectIslandsBeside(page, width, side, false);
      }
      // the details closed: the tools glide back into the middle of the surface
      await page.keyboard.press('Escape');
      await expect(overlay(page)).toHaveCount(0);
      await islandsStill(page);
      const [s, tools] = [await boxOf(surface(page)), await boxOf(island(page, 'tools'))];
      expect(Math.abs(tools.x + tools.width / 2 - (s.x + s.width / 2)), 'back in the middle').toBeLessThanOrEqual(1);
    });
  }
});

test.describe('Pinnwand-Inseln am iPad (Touch 820)', { tag: ['@ipad', '@pinnwand'] }, () => {
  test('drei Inseln 54 px hoch, jede Taste ein volles 44-px-Ziel, Werkzeuge als Symbole; „Mehrere auswählen“ steht im Menü „Ansicht“, eine Leiste über den Werkzeugen beendet es', async ({ page }) => {
    await openPinboard(page);
    const s = await boxOf(surface(page));
    for (const name of ['picker', 'tools', 'zoom'] as const) expect(Math.round((await boxOf(island(page, name))).height), name).toBe(54);
    const tools = await boxOf(island(page, 'tools'));
    expect(Math.abs(tools.x + tools.width / 2 - (s.x + s.width / 2)), 'the tools in the middle').toBeLessThanOrEqual(1);
    await expect(island(page, 'tools'), 'symbols only at the touch').toHaveText('');
    for (const name of [...TOOLS, 'Pinnwände', 'Zoom', 'Verkleinern', 'Vergrößern'] as const) await expectTouchZiel(pinnwandWerkzeug(page, name), 44, { name });
    // the plain tool is chosen at rest; the mode in which every tap adds a card is a row of the menu
    await expect(pinnwandWerkzeug(page, 'Auswählen')).toHaveAttribute('aria-pressed', 'true');
    await expect(island(page, 'mode')).toHaveCount(0);
    await pinnwandMenue(page, 'Ansicht', 'Mehrere auswählen');
    await expect(island(page, 'mode')).toContainText('Mehrere auswählen');
    const done = island(page, 'mode').getByRole('button', { name: 'Fertig', exact: true });
    await expectTouchZiel(done, 44, { name: 'Fertig' });
    const mode = await boxOf(island(page, 'mode'));
    expect(mode.y + mode.height, 'the mode bar above the tools').toBeLessThanOrEqual(tools.y);
    await done.tap();
    await expect(island(page, 'mode')).toHaveCount(0);
    // the menu's row says what a press does
    const menu = await pinnwandMenue(page, 'Ansicht');
    await expect(menu.getByRole('menuitem', { name: 'Mehrere auswählen', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
  });

  // r14-sl1 (E17, L-78): beside the 384-px overlay the iPad upright keeps no room for the zoom (it steps back by the rule, pinch zooms)
  // – the held press runs at the iPad across, where both islands stand beside the details
  test('neben der offenen Details-Leiste (iPad quer 1180) wirkt ein gehaltener Tipp auf die Inseln: „+ Notiz“ legt an, „Vergrößern“ zoomt, die Leiste bleibt (R13-GK2-B8)', async ({ page }) => {
    await page.setViewportSize({ width: 1180, height: 820 });
    await openPinboard(page);
    await expectIslandsActBesideDetails(page);
  });

  // R13-GK2-B1 (Robin N187 „was ist, wenn das Seitenmenü offen ist“): the iPad upright with the details open – the tools and the
  // zoom overlapped by 52 px at 768 px (the zoom lay over „Bild einfügen“), by 26 at 820 and by 19 at 834
  for (const side of ['right', 'left'] as const) {
    test(`neben der offenen Details-Leiste ${side === 'right' ? 'rechts' : 'links'} (768, 820, 834 px): Werkzeuge und Zoom 12 px getrennt, keine Insel über einer anderen oder unter der Leiste, jede Taste ein freies 44-px-Ziel`, async ({ page }) => {
      await openPinboard(page);
      if (side === 'left') {
        await pinnwandMenue(page, 'Ansicht', 'Links');
        await page.keyboard.press('Escape');
      }
      await openDetails(page);
      for (const [width, height] of [[820, 1180], [768, 1024], [834, 1194]] as const) {
        await page.setViewportSize({ width, height });
        await expectIslandsBeside(page, width, side, true);
      }
      // across (1180 px): room for the tools in the middle again
      await page.setViewportSize({ width: 1180, height: 820 });
      await islandsStill(page);
      const [s, o, tools, zoom] = [await boxOf(surface(page)), await boxOf(overlay(page)), await boxOf(island(page, 'tools')), await boxOf(island(page, 'zoom'))];
      const middle = side === 'right' ? (s.x + o.x) / 2 : (o.x + o.width + s.x + s.width) / 2;
      expect(Math.abs(tools.x + tools.width / 2 - middle), '1180: the tools in the middle of the free room').toBeLessThanOrEqual(1);
      expect(zoom.x - (tools.x + tools.width), '1180: apart').toBeGreaterThanOrEqual(ISLAND.apart);
    });
  }
});

test.describe('Pinnwand-Inseln am Handy (390 und 360)', { tag: ['@mobile', '@pinnwand'] }, () => {
  test('nur die Werkzeuge, unten mittig, statt des schwebenden „+“; jede Taste 44 px; die Pinnwand-Wahl steht in der Kopfzeile', async ({ page }) => {
    // the phone's window mounts fewer cards at 100 %
    await openPinboard(page, 2);
    for (const width of [390, 360]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 800 });
      await expect(island(page, 'picker')).toHaveCount(0);
      await expect(island(page, 'zoom')).toHaveCount(0);
      await expect(page.locator(SCENE).getByRole('button', { name: 'Notiz anlegen', exact: true }), 'no floating „+“').toHaveCount(0);
      const s = await boxOf(surface(page));
      const tools = await boxOf(island(page, 'tools'));
      expect(Math.round(tools.height), `${width}: 54 px high`).toBe(54);
      expect(Math.abs(tools.x + tools.width / 2 - (s.x + s.width / 2)), `${width}: in the middle`).toBeLessThanOrEqual(1);
      expect(tools.x, `${width}: inside the window`).toBeGreaterThanOrEqual(8);
      expect(tools.x + tools.width, `${width}: inside the window`).toBeLessThanOrEqual(width - 8);
      expect(Math.round(s.y + s.height - (tools.y + tools.height)), `${width}: 16 px above the bottom`).toBe(16);
      for (const name of TOOLS) await expectTouchZiel(pinnwandWerkzeug(page, name), 44, { name: `${width} ${name}` });
    }
    // r13-gk3 (SPEZ N187 §3.2): the pinboards are the first row of the menu „Ansicht“ on the phone (the chip left the bar)
    await expect(page.locator(`${SCENE} [role="toolbar"][aria-label="Kopfzeile"] [data-canvaschip]`), 'no pinboards’ chip in the bar').toHaveCount(0);
    const menu = await pinnwandMenue(page, 'Ansicht');
    await expect(menu.getByRole('menuitem', { name: /^Pinnwand · / })).toBeVisible();
    await page.keyboard.press('Escape');
    // the surface beside the tools takes the press
    const tools = await boxOf(island(page, 'tools'));
    expect(await hitAt(page, 20, tools.y + tools.height / 2)).toBe('Fläche');
  });
});
