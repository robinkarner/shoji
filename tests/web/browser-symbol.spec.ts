// Das Browser-Symbol und die Bilder der Web-Hülle (r14-ze, ME9; Robin N291 „natürlich auch das Logo ist noch alt“; Auftrag
// runde14-1.1-marke-2, Paket ZE Anf. 3 und 11 (c)): alle aus assets/marke/ gerendert (scripts/app-icons.mjs --web). Geprüft:
// - die <link>-Zeilen im Kopf der Seite in der Reihenfolge favicon.svg (Vorrang), PNG 32, PNG 16, apple-touch-icon 180;
//   Expo hängt danach /favicon.ico an (aus assets/images/favicon.png, app.json expo.web.favicon);
// - jede verlinkte Datei und jedes Bild des Manifests kommt mit 200 und ihrem Bildtyp;
// - das Manifest nennt 512 und 1024 („any“) und 512 als „maskable“.

import { expect, gotoReady, test } from './fixtures';

test.describe('Browser-Symbol (r14-ze, ME9)', { tag: ['@desktop', '@kopfzeile'] }, () => {
  test('die <link>-Zeilen: SVG zuerst, dann PNG 32 und 16, dann apple-touch-icon 180; jede Datei kommt mit 200', async ({ page }) => {
    await gotoReady(page, '/');
    const links = await page
      .locator('head link[rel="icon"], head link[rel="apple-touch-icon"]')
      .evaluateAll((els) => els.map((e) => ({ rel: e.getAttribute('rel'), href: e.getAttribute('href'), type: e.getAttribute('type'), sizes: e.getAttribute('sizes') })));
    expect(links.slice(0, 4)).toEqual([
      { rel: 'icon', href: '/icons/favicon.svg', type: 'image/svg+xml', sizes: null },
      { rel: 'icon', href: '/icons/favicon-32.png', type: 'image/png', sizes: '32x32' },
      { rel: 'icon', href: '/icons/favicon-16.png', type: 'image/png', sizes: '16x16' },
      { rel: 'apple-touch-icon', href: '/icons/apple-touch-icon-180.png', type: null, sizes: '180x180' },
    ]);
    // Expo's own line from app.json may follow – never before ours
    for (const extra of links.slice(4)) expect(extra.href, 'nur Expos favicon.ico folgt').toBe('/favicon.ico');
    for (const l of links) {
      const res = await page.request.get(new URL(l.href!, page.url()).href);
      expect(res.status(), l.href!).toBe(200);
      expect(res.headers()['content-type'], l.href!).toMatch(l.href!.endsWith('.svg') ? /^image\/svg\+xml/ : l.href!.endsWith('.ico') ? /^image\/(x-icon|vnd\.microsoft\.icon)/ : /^image\/png/);
    }
  });

  test('das Manifest: 512 und 1024 „any“, 512 „maskable“ – jedes Bild kommt mit 200 als PNG', async ({ page }) => {
    await gotoReady(page, '/');
    const href = await page.locator('head link[rel="manifest"]').getAttribute('href');
    const res = await page.request.get(new URL(href!, page.url()).href);
    expect(res.status()).toBe(200);
    const manifest = (await res.json()) as { icons: { src: string; sizes: string; purpose: string }[] };
    expect(manifest.icons.map((i) => `${i.sizes} ${i.purpose}`)).toEqual(['512x512 any', '1024x1024 any', '512x512 maskable']);
    for (const icon of manifest.icons) {
      const img = await page.request.get(new URL(icon.src, page.url()).href);
      expect(img.status(), icon.src).toBe(200);
      expect(img.headers()['content-type'], icon.src).toMatch(/^image\/png/);
    }
  });
});
