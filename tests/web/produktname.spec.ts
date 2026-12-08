// Produktname Shoji (r13-sn1, Robin N177): Was Menschen lesen, heißt „Shoji“ – die Marke in der Kopfzeile, die Versionszeile im
// Konto-Menü, die Texte unter „Sync & Geräte“ und die Web-Hülle (Manifest, Titel am Home-Bildschirm, Symbole). Am Touch
// (820 und 390 px) ganz lesbar und bedienbar (tests/web/lesbarkeit.ts). Die gespeicherten Namen bleiben
// (tests/unit/storedNames.test.ts); die Breite der Marke misst tests/web/topbar.spec.ts.

import { expect, gotoReady, test } from './fixtures';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

test.describe('Produktname Shoji am Desktop', { tag: ['@desktop', '@kopfzeile'] }, () => {
  test('Web-Hülle: Manifest „Shoji: Kalender mit Kanban“, am Home-Bildschirm und im Browser-Tab „Shoji“, die Symbole des neuen Zeichens; die Kopfzeile sagt nirgends „boardy“', async ({ page }) => {
    await gotoReady(page, '/');
    // the tab title is app.json web.name (%WEB_TITLE% in public/index.html), „Shoji“ since r13-rv0
    await expect(page).toHaveTitle('Shoji');
    const manifest = (await (await page.request.get('/manifest.json')).json()) as { name: string; short_name: string; icons: { src: string }[] };
    expect([manifest.name, manifest.short_name]).toEqual(['Shoji: Kalender mit Kanban', 'Shoji']);
    expect(await page.locator('meta[name="apple-mobile-web-app-title"]').getAttribute('content')).toBe('Shoji');
    for (const { src } of manifest.icons) {
      const res = await page.request.get(src);
      expect(res.status(), src).toBe(200);
      expect(res.headers()['content-type'], src).toContain('image/png');
    }
    const bar = page.getByRole('toolbar', { name: 'Kopfzeile' });
    await expect(bar.getByRole('heading', { name: 'Shoji', exact: true })).toBeVisible();
    await expect(bar.getByText(/boardy/i)).toHaveCount(0);
  });
});

test.describe('Produktname Shoji am Touch', { tag: ['@ipad', '@mobile', '@kopfzeile', '@einstellungen'] }, () => {
  test('Versionszeile im Konto-Menü und der Hinweis unter „Speicherort verbinden“ ganz lesbar; die Versionszeile mindestens 44 px', async ({ page }) => {
    await gotoReady(page, '/');
    await page.getByRole('button', { name: /^Konto und Einstellungen/ }).tap();
    const foot = page.getByRole('menu', { name: 'Konto' }).getByRole('menuitem', { name: /^Versionszeile kopieren: Shoji / });
    await expect(foot).toBeVisible();
    await expectLesbar(foot.getByText(/^Shoji \d/), { name: 'Versionszeile' });
    await expectTouchZiel(foot, 44, { name: 'Versionszeile' });
    // „Sync & Geräte“ directly (waitReady looks for texts of the views and the settings, like r13-s2's gotoSync)
    await page.goto('/sync');
    await expect(page.getByTestId('sync-state-label')).toBeVisible({ timeout: 60_000 });
    const hint = page.getByText(/^Ein Konto, das du schon hast – kein Shoji-Konto\./);
    await expect(hint).toBeVisible();
    await expectLesbar(hint, { name: 'Hinweis „Speicherort verbinden“' });
  });
});
