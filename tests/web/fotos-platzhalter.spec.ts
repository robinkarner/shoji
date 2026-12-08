// The sixth view „Fotos“ (r14-ph, ME20, ADR 0025; Robin N314 „Und dann fügst du noch jetzt einmal in der 1.1 eine Comes Later, wie
// wir es ursprünglich auch dann in Tagesplan hatten … Zwar mit dem Namen, ich bin mir noch unsicher“, N319 „das Foto ist mir
// wurscht“): a page that only says it comes later – reachable through the bar, the phone's menu and its address /fotos; browser
// back and forward; Rückgängig as in every view; `/` stays the week board; the page mounts only when it is opened. Its sketch,
// badge, heading (not on the phone) and sentence word for word; no button; the menu „Ansicht“ disabled; the sketch hidden from
// screen readers. Readable and 44-px targets at 820 (iPad) and 390 (phone).

import type { Page } from '@playwright/test';

import { ansicht, ansichtMenue, ansichtReiter, ansichtUmschalter, kopfzeile } from './ansicht';
import { expect, gotoReady, SEED_COLUMNS, test } from './fixtures';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const BADGE = 'Kommt in einer späteren Version';
const SENTENCE = 'Hier bekommen deine Fotos und Videos einen Platz: auf einer Zeitleiste, leicht zu finden und verbunden mit deinen Wochen, Terminen und Dokumenten.';

const scene = (page: Page) => page.locator('[data-tabscene="active"]');
const photosPage = (page: Page) => scene(page).locator('[data-photos]');

/** The page as ME20 says: sketch hidden from screen readers, badge, heading (not on the phone), the sentence; nothing to press. */
async function expectPhotosPage(page: Page, phone: boolean): Promise<void> {
  await expect(page).toHaveURL(/\/fotos$/);
  await expect(photosPage(page)).toBeVisible();
  await expect(photosPage(page).getByText(BADGE, { exact: true })).toBeVisible();
  await expect(photosPage(page).getByText(SENTENCE, { exact: true })).toBeVisible();
  await expect(photosPage(page).getByRole('heading', { name: 'Fotos', exact: true })).toHaveCount(phone ? 0 : 1);
  await expect(photosPage(page).getByRole('button')).toHaveCount(0);
  // the sketch's days are drawn, but hidden from screen readers
  await expect(photosPage(page).getByText('Sa', { exact: true })).toBeVisible();
  await expect(photosPage(page).locator('[aria-hidden="true"]').getByText('Sa', { exact: true })).toHaveCount(1);
  // the menu „Ansicht“ disabled, its tooltip says why
  const menu = scene(page).locator('[data-viewmenu]');
  await expect(menu).toHaveAttribute('aria-disabled', 'true');
}

test.describe('Fotos: die sechste Ansicht (r14-ph, ME20)', { tag: ['@desktop', '@navigation'] }, () => {
  test('N314: „Fotos“ ganz rechts, über die Kopfzeile und die Adresse erreichbar, zurück und vor im Browser, / bleibt das Wochenboard', async ({ page }) => {
    await gotoReady(page, '/');
    await expect(ansichtReiter(page, 'Wochenboard')).toHaveAttribute('aria-selected', 'true');
    // the page mounts only when it is opened (the start does not load it)
    await expect(page.locator('[data-photos]')).toHaveCount(0);
    const order = await kopfzeile(page).locator('[role="tab"]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
    expect(order).toEqual(['Kalender', 'Wochenboard', 'Tagesplan', 'Pinnwand', 'Markdown', 'Fotos']);
    await ansicht(page, 'Fotos');
    await expectPhotosPage(page, false);
    await expect(ansichtReiter(page, 'Fotos')).toHaveAttribute('aria-selected', 'true');
    await expect(scene(page).locator('[data-viewmenu]')).toHaveAttribute('title', 'Für „Fotos“ gibt es noch keine Einstellungen');
    // browser back: the week board; forward: the photos page again
    await page.goBack();
    await expect(page).not.toHaveURL(/\/fotos$/);
    await expect(ansichtReiter(page, 'Wochenboard')).toHaveAttribute('aria-selected', 'true');
    await page.goForward();
    await expectPhotosPage(page, false);
    // the address is the view: a fresh load of /fotos shows it, / the week board
    await page.goto('/fotos');
    await expectPhotosPage(page, false);
    await gotoReady(page, '/');
    await expect(ansichtReiter(page, 'Wochenboard')).toHaveAttribute('aria-selected', 'true');
  });

  test('N314: Rückgängig auf der Fotos-Seite wie in jeder Ansicht – es wechselt ins Wochenboard und nimmt die Änderung zurück', async ({ page }) => {
    await gotoReady(page, '/');
    const head = scene(page).locator('[data-colhead]').filter({ hasText: SEED_COLUMNS[1] });
    await expect(head.first()).toBeVisible();
    await ansichtMenue(page, SEED_COLUMNS[1]);
    await expect(head).toHaveCount(0);
    await page.keyboard.press('Escape');
    await ansicht(page, 'Fotos');
    await expectPhotosPage(page, false);
    const undo = kopfzeile(page).getByRole('button', { name: /^Rückgängig/ });
    await expect(undo).toHaveAccessibleName(/\(Wochenboard\)$/);
    await undo.click();
    await expect(page).not.toHaveURL(/\/fotos$/);
    await expect(ansichtReiter(page, 'Wochenboard')).toHaveAttribute('aria-selected', 'true');
    await expect(scene(page).locator('[data-colhead]').filter({ hasText: SEED_COLUMNS[1] }).first()).toBeVisible();
  });
});

test.describe('Fotos am iPad hoch (r14-ph)', { tag: ['@ipad', '@navigation'] }, () => {
  test('820 px: Seite lesbar, Plakette und Satz ganz, der Reiter „Fotos“ 44 px', async ({ page }) => {
    await gotoReady(page, '/');
    await ansicht(page, 'Fotos');
    await expectPhotosPage(page, false);
    await expectLesbar(photosPage(page).getByText(SENTENCE, { exact: true }), { name: '820 Satz' });
    await expectLesbar(photosPage(page).getByText(BADGE, { exact: true }), { name: '820 Plakette' });
    await expectTouchZiel(ansichtReiter(page, 'Fotos'), 44, { name: '820 Reiter Fotos' });
  });
});

test.describe('Fotos am Handy (r14-ph)', { tag: ['@mobile', '@navigation'] }, () => {
  test('390 px: über das Menü erreichbar, ohne Überschrift, lesbar, Umschalter 44 px', async ({ page }) => {
    await gotoReady(page, '/');
    await ansicht(page, 'Fotos');
    await expectPhotosPage(page, true);
    await expect(ansichtUmschalter(page)).toHaveAccessibleName('Ansicht wechseln: Fotos');
    await expectLesbar(photosPage(page).getByText(SENTENCE, { exact: true }), { name: '390 Satz' });
    await expectLesbar(photosPage(page).getByText(BADGE, { exact: true }), { name: '390 Plakette' });
    await expectTouchZiel(ansichtUmschalter(page), 44, { name: '390 Umschalter' });
  });

  // r14-ph: the phone across (844 × 390) has less room under the bar than the column needs – before, the centred block slid up
  // under the bar (the day plan's page too, same frame). Nachbesserung (R14-PH-G1): there the sketch stands beside badge and
  // sentence, so the whole page fits without scrolling (the iPhone hides the scroll bar; the sentence was cut at the bottom).
  // Überholt: „der Satz ist durch Rollen erreichbar“ (r14-ph before the Nachbesserung)
  // r14-tp2 (L-78 with N291): the day plan's page of 1.0 stands only behind DAYPLAN_LIVE false (dayplanLive.test.tsx) – „Fotos“ alone
  test('844 × 390 quer: Skizze links, Plakette und Satz rechts, alles ganz zu sehen ohne Rollen, nichts unter der Kopfzeile', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    for (const [name, mark] of [['Fotos', '[data-photos]']] as const) {
      await gotoReady(page, '/');
      await ansicht(page, name);
      const pageBox = scene(page).locator(mark);
      await expect(pageBox).toBeVisible();
      const barBottom = await kopfzeile(page).evaluate((b) => b.getBoundingClientRect().bottom);
      const sketch = await pageBox.locator('[aria-hidden="true"]').first().evaluate((s) => s.getBoundingClientRect().toJSON() as DOMRect);
      // at least 16 px under the bar's hairline (PlaceholderPage ROOM), not on it
      expect(sketch.top, `${name}: die Skizze beginnt mindestens 16 px unter der Kopfzeile (${barBottom})`).toBeGreaterThanOrEqual(barBottom + 16 - 0.5);
      const sentence = pageBox.getByText(name === 'Fotos' ? SENTENCE : /^Hier planst du bald/);
      const badge = pageBox.getByText(BADGE, { exact: true });
      // nothing to scroll: badge and sentence whole in the window as the page opens
      expect(await pageBox.evaluate((p) => p.scrollHeight - p.clientHeight), `${name}: die Seite rollt nicht`).toBeLessThanOrEqual(0);
      await expect(badge, `${name}: Plakette ganz zu sehen`).toBeInViewport({ ratio: 1 });
      await expect(sentence, `${name}: Satz ganz zu sehen`).toBeInViewport({ ratio: 1 });
      // side by side: the words start right of the sketch, 32 px apart, left-aligned; both centred on one line (± 1)
      const words = await sentence.evaluate((s) => s.getBoundingClientRect().toJSON() as DOMRect);
      const badgeBox = await badge.evaluate((s) => s.parentElement!.getBoundingClientRect().toJSON() as DOMRect);
      expect(Math.abs(badgeBox.left - (sketch.right + 32)), `${name}: Plakette 32 px rechts der Skizze`).toBeLessThanOrEqual(0.5);
      expect(Math.abs(words.left - badgeBox.left), `${name}: Satz linksbündig unter der Plakette`).toBeLessThanOrEqual(0.5);
      expect(Math.abs((badgeBox.top + words.bottom) / 2 - (sketch.top + sketch.bottom) / 2), `${name}: Wörter mittig neben der Skizze`).toBeLessThanOrEqual(1);
      await expectLesbar(sentence, { name: `844 quer ${name} Satz` });
    }
  });

  // Sammelrunde 1.1-M (R14-PH-B5; R13-GK3-G6 „keine Zeile beginnt mit dem Gedankenstrich“): the iPhone SE across (667 × 375) – the
  // words keep the phone's measure of 304 px, only the sketch gives way; before they shrank to 276 and a line began with „– mit …“
  test('667 × 375 quer: die Wörter behalten 304 px, keine Zeile beginnt mit dem Gedankenstrich', async ({ page }) => {
    await page.setViewportSize({ width: 667, height: 375 });
    // r14-tp2 (L-78 with N291): „Fotos“ alone – the day plan's page of 1.0 stands only behind DAYPLAN_LIVE false
    for (const [name, mark] of [['Fotos', '[data-photos]']] as const) {
      await gotoReady(page, '/');
      await ansicht(page, name);
      const pageBox = scene(page).locator(mark);
      await expect(pageBox).toBeVisible();
      const sentence = pageBox.getByText(name === 'Fotos' ? SENTENCE : /^Hier planst du bald/);
      const column = await pageBox.getByText(BADGE, { exact: true }).evaluate((s) => s.parentElement!.parentElement!.getBoundingClientRect().width);
      expect(Math.abs(column - 304), `${name}: die Spalte der Wörter ${column} px`).toBeLessThanOrEqual(0.5);
      const dashStartsLine = await sentence.evaluate((el) => {
        const left = el.getBoundingClientRect().left;
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          const t = n.textContent ?? '';
          for (let i = t.indexOf('–'); i >= 0; i = t.indexOf('–', i + 1)) {
            const r = document.createRange();
            r.setStart(n, i);
            r.setEnd(n, i + 1);
            if (Math.abs(r.getBoundingClientRect().left - left) < 1) return true;
          }
        }
        return false;
      });
      expect(dashStartsLine, `${name}: eine Zeile beginnt mit „–“`).toBe(false);
      await expect(sentence, `${name}: Satz ganz zu sehen`).toBeInViewport({ ratio: 1 });
    }
  });
});
