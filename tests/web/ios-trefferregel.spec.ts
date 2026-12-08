// r14-gf11 (Auftrag runde14-1.0.1 Paket GF11 requirement 3; Systemanalyse M2; Robin N214-2 „manchmal, wenn ich einfach in
// ein leeres Feld drücke … kommt es einfach nicht“): the iOS hit rule of the touch projects (fixtures.ts installHitRule) on a
// page of its own, so the rule itself is checked – the counter-probes (a touch on a control resting at opacity 0 or 0.005,
// a touch inside a control under an invisible ancestor, a touch that itself makes the control fade in) are findings; a visible
// control, react-native-web's transparent image stand-in, an invisible layer inside the touched control (R14-GF11-B1) and a
// fade driven by script frame by frame (R14-GF11-B2) are none; expectShown waits for opacity ≥ 0.01 and fails on a control
// that rests invisible. Its own touch context, so one project is enough.

import { expect, expectShown, type HiddenTouch, installHitRule, isFade, test } from './fixtures';

const BUTTON = 'position:absolute;left:0;width:120px;height:60px';
const PAGE = `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0">
<button id="seen" style="${BUTTON};top:0">sichtbar</button>
<div style="position:absolute;left:0;top:100px;opacity:0"><button id="dead" aria-label="Aufgabe anlegen" style="${BUTTON};top:0">+</button></div>
<div style="position:absolute;left:0;top:200px;width:120px;height:60px;z-index:0">
  <div style="position:absolute;inset:0;z-index:-1;background:#888"></div>
  <img id="standin" alt="Bild" style="position:absolute;left:0;top:0;width:100%;height:100%;opacity:0;z-index:-1" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">
</div>
<div style="position:absolute;left:0;top:300px;opacity:0.005"><button id="faint" style="${BUTTON};top:0">Hauch</button></div>
<div id="later" style="position:absolute;left:0;top:400px;opacity:0;transition:opacity 150ms"><button id="soon" style="${BUTTON};top:0">gleich da</button></div>
<div id="check" role="checkbox" aria-checked="false" aria-label="Erledigt" tabindex="0" style="${BUTTON};top:500px;background:#ccc">
  <div id="fill" style="position:absolute;inset:0;opacity:0;background:#3f7449">✓</div>
</div>
<div style="position:absolute;left:0;top:600px;opacity:0"><div role="button" tabindex="0" aria-label="Unter Blende" style="${BUTTON};top:0">
  <span id="deep" style="position:absolute;inset:0;opacity:0">tief</span>
</div></div>
<div id="fadein" style="position:absolute;left:0;top:700px;opacity:0"><button id="fadebutton" style="${BUTTON};top:0">blendet ein</button></div>
<div id="reveal" style="position:absolute;left:0;top:800px;opacity:0;transition:opacity 140ms"><button id="revealbutton" aria-label="Termin anlegen" style="${BUTTON};top:0">+</button></div>
</body></html>`;

test.describe('iOS-Trefferregel (Touch): Berührung auf Deckkraft < 0,01', { tag: ['@desktop'] }, () => {
  test('ruhend unsichtbar (0 und 0,005), unsichtbarer Vorfahr eines Knopfs und vom Tipp erst eingeblendet sind Funde; sichtbar, Bild-Platzhalter, unsichtbare Ebene im Knopf und Blende nicht', async ({ browser }) => {
    const context = await browser.newContext({ hasTouch: true, viewport: { width: 400, height: 900 } });
    try {
      const page = await context.newPage();
      const touches: HiddenTouch[] = await installHitRule(page);
      await page.goto(`data:text/html,${encodeURIComponent(PAGE)}`);
      const tapOn = async (id: string) => {
        const b = (await page.locator(`#${id}`).boundingBox())!;
        await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
      };
      // the browser hits the transparent <img> (it lies on top), natively the Image is one view
      expect(await page.evaluate(() => document.elementFromPoint(60, 230)?.id)).toBe('standin');
      // R14-GF11-B1: the touch starts on the invisible fill inside the checkbox (as the checkbox's fill fading out in the app)
      expect(await page.evaluate(() => document.elementFromPoint(60, 530)?.id)).toBe('fill');
      expect(await page.evaluate(() => document.elementFromPoint(60, 630)?.id)).toBe('deep');
      for (const id of ['seen', 'standin', 'fill', 'dead', 'faint', 'deep']) await tapOn(id);
      // R14-GF11-B2: a fade driven by script frame by frame (as Reanimated and Animated on the web) – no CSS animation to see;
      // it stays below 0.01 for 5 s, so the touch surely lands inside it; the touch comes after three frames of it
      await page.evaluate(
        () =>
          new Promise<void>((started) => {
            const el = document.getElementById('fadein') as HTMLElement;
            const t0 = performance.now();
            let frames = 0;
            const step = () => {
              const t = performance.now() - t0;
              el.style.opacity = t < 5000 ? String((t / 5000) * 0.009) : '1';
              if (++frames === 3) started();
              if (t < 5000) requestAnimationFrame(step);
            };
            requestAnimationFrame(step);
          }),
      );
      await tapOn('fadebutton');
      // the GF5 case: the touch itself starts the fade-in of the field it lands on – at the touch it rests at 0, iOS misses it
      await page.evaluate(() => {
        document.getElementById('revealbutton')!.addEventListener('pointerdown', () => {
          (document.getElementById('reveal') as HTMLElement).style.opacity = '1';
        });
      });
      await tapOn('revealbutton');
      await expect.poll(() => touches.length).toBe(5);
      expect(touches).toMatchObject([
        { label: 'Aufgabe anlegen', depth: 1, opacity: 0, animating: false, sinceChange: null, control: 'button „Aufgabe anlegen“' },
        { label: 'Hauch', depth: 1, opacity: 0.005, animating: false, sinceChange: null },
        // the invisible span inside the button is skipped, its invisible ancestor counts (the walk goes on above the control)
        { label: 'Unter Blende', depth: 2, opacity: 0, control: 'div role=button „Unter Blende“' },
        { label: 'blendet ein', depth: 1, animating: false },
        { label: 'Termin anlegen', depth: 1, opacity: 0, animating: false, sinceChange: null },
      ]);
      expect(touches.map(isFade)).toEqual([false, false, false, true, false]);
      // the fade-in did start (the app reacts after the rule has looked)
      await expect.poll(() => page.evaluate(() => Number(getComputedStyle(document.getElementById('reveal')!).opacity))).toBeGreaterThan(0.5);
    } finally {
      await context.close();
    }
  });

  test('expectShown wartet auf Deckkraft ≥ 0,01 und scheitert an einem ruhend unsichtbaren Knopf, den toBeVisible gelten lässt', async ({ page }) => {
    await page.goto(`data:text/html,${encodeURIComponent(PAGE)}`);
    const dead = page.locator('#dead');
    // Playwright counts opacity 0 as visible – the web assumption the rule is about
    await expect(dead).toBeVisible();
    await expect(expectShown(dead, { timeout: 500 })).rejects.toThrow(/Deckkraft/);
    await page.evaluate(() => {
      (document.getElementById('later') as HTMLElement).style.opacity = '1';
    });
    await expectShown(page.locator('#soon'));
  });
});
