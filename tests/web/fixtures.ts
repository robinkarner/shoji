// Gemeinsame Fixture und Helfer der Playwright-Suite (Plan §11 „Playwright (tests/web/)“).
//
// - Uhr: Date.now()/new Date() starten bei jedem Dokument-Load auf 2026-10-09 10:00 (Wien, KW 41) – damit sind Seed-Wochen,
//   „heute“, die Jetzt-Linie und die Screenshots deterministisch.
// - Jeder Test bekommt einen frischen Kontext (Playwright-Standard): leere IndexedDB, die App legt ihre Testdaten selbst an.
// - Ziel ist die Testfassung (statischer Dev-Export, r12c2/p15-tempo) oder mit APP_ZIEL=dev der Dev-Server. Die Testfassung
//   öffnet die Sockets /hot und /message ebenfalls (gemessen); der Mock unten bleibt darum für beide Ziele, der Bundle-Speicher
//   greift nur am Dev-Server (die Testfassung lädt _expo/static/js/web/*.js).
// - Dev-Server eingefroren: Bundle einmal je Worker, keine Fast-Refresh-/Reload-Nachrichten während der Tests.
// - Zeit- und lastabhängige Prüfungen nur im @timing-Zwilling eines Tests (TIMING_TWINS, isTimingRun, timingBound;
//   Auftrag runde12-tempo Anf. 8); normale Läufe prüfen Zustand und Reihenfolge.
// - Konsolenfehler (console.error) und Seitenfehler (pageerror) lassen den Test scheitern. Ignoriert wird derzeit nichts;
//   Warnungen (console.warn) zählen nicht als Fehler.
// - r13-k3: die tägliche Sicherung ist in jedem Test aus (dailyBackupOff, auch in Kontexten, die ein Spec selbst anlegt);
//   tests/web/r13-k3.spec.ts schaltet sie mit dailyBackupOn wieder ein.
// - r13-g14: the gentle snap after the mouse wheel is off in every test (wheelSnapOff, also in contexts a spec makes itself);
//   tests/web/r13-g14.spec.ts switches it on with wheelSnapOn.

import { test as base, type BrowserContext, expect, type Locator, type Page, type TestDetails } from '@playwright/test';

/** Feste Startzeit aller Tests: Freitag, 9. Oktober 2026, 10:00 Wiener Zeit (ISO-Woche 2026-W41). */
export const FIXED_NOW = new Date('2026-10-09T10:00:00+02:00').getTime();
export const CURRENT_WEEK = 'KW 41';
/** Element aus dem deterministischen Seed (Woche −4, Spalte 3 = Sport, Index 5); existiert nach dem ersten Start. */
export const SEED_ITEM = 'it-0-col-3-5';
/** Die vier Standardspalten des Seeds in Reihenfolge (src/core/store/seed.ts; Eigentümer-Entscheid 2026-10-10). */
export const SEED_COLUMNS = ['Interessen/Projekte', 'Medizin', 'Sport', 'Freunde und Unternehmungen'] as const;

export interface Point {
  x: number;
  y: number;
}

/**
 * Uhr festlegen, bevor die Seite lädt.
 *
 * Bewusst NICHT page.clock.setFixedTime(): page.clock installiert Playwrights Fake-Timer (setTimeout, rAF, performance) auch
 * bei setFixedTime/setSystemTime. Damit kommt die Frame-Schleife von Reanimated/Gesture Handler so weit ins Hintertreffen,
 * dass die Drop-Feder nie ausläuft – gemessen: nach einem Maus-Drag steht das Kasterl auch nach 3 s noch an der alten Stelle
 * (ohne page.clock: Landung nach < 300 ms). Stattdessen wird nur Date verankert; Timer, rAF und performance.now bleiben echt.
 * Die Zeit läuft ab dem Anker weiter: eine eingefrorene Uhr würde die App selbst stören (Board.tsx setzt nach dem Drag
 * setFlushTick(Date.now()) – bei gleichem Wert rendert React nicht neu und die Geometrie bliebe veraltet).
 */
export async function fixClock(page: Page, now: number = FIXED_NOW): Promise<void> {
  await page.addInitScript((anchor: number) => {
    const RealDate = Date;
    const offset = anchor - RealDate.now();
    // Funktion statt Klasse: `Date()` ohne new liefert weiter einen String; Instanzen bleiben echte Date-Objekte (instanceof gilt)
    function AnchoredDate(this: unknown, ...args: unknown[]): unknown {
      if (!new.target) return new RealDate(RealDate.now() + offset).toString();
      if (args.length === 0) return new RealDate(RealDate.now() + offset);
      return new (RealDate as unknown as new (...a: unknown[]) => Date)(...args);
    }
    AnchoredDate.prototype = RealDate.prototype;
    AnchoredDate.now = () => RealDate.now() + offset;
    AnchoredDate.parse = RealDate.parse;
    AnchoredDate.UTC = RealDate.UTC;
    (globalThis as unknown as { Date: unknown }).Date = AnchoredDate;
  }, now);
}

/** JS-Bundles je Worker-Prozess (URL → Antwort). Metro braucht pro Abruf ≈ 9 s; jeder Test hat einen frischen Kontext ohne Cache. */
const bundleCache = new Map<string, { status: number; headers: Record<string, string>; body: Buffer }>();
const DROP_HEADERS = new Set(['content-encoding', 'content-length', 'transfer-encoding', 'connection']);

/**
 * Stabiler Stand für den ganzen Lauf: das Bundle wird einmal je Worker geholt und danach aus dem Speicher geliefert,
 * die Metro-Sockets (/hot = Fast Refresh, /message = Reload) werden gemockt. Sonst greifen Code-Änderungen, die während
 * eines Laufs im Repo passieren, mitten in einen Test ein (Remount → „<APP_NAME> lädt …“, verlorene Auswahl).
 */
export async function freezeDevServer(page: Page): Promise<void> {
  await page.routeWebSocket(/\/(hot|message)(\?.*)?$/, () => {
    // nicht mit dem Server verbinden: der Socket gilt als offen, Nachrichten gehen nirgends hin
  });
  await page.route(/\.bundle(\?|$)/, async (route) => {
    const url = route.request().url();
    let hit = bundleCache.get(url);
    if (!hit) {
      // unkomprimiert anfordern: der Expo-Dev-Server packt das 13-MB-Dev-Bundle je Abruf neu mit gzip/br und braucht dafür
      // ≈ 65 s (unkomprimiert über localhost ≈ 1 s) – genau das ließ die ersten Tests eines Workers in die 90 s laufen
      const response = await route.fetch({ timeout: 180_000, headers: { ...route.request().headers(), 'accept-encoding': 'identity' } });
      const headers = Object.fromEntries(Object.entries(response.headers()).filter(([k]) => !DROP_HEADERS.has(k.toLowerCase())));
      hit = { status: response.status(), headers, body: await response.body() };
      if (response.ok()) bundleCache.set(url, hit);
    }
    await route.fulfill(hit);
  });
}

/**
 * r13-k3 (Auftrag runde13-kleinpaket Paket K3 Anf. 5): the daily backup is off in every test (src/dev/backupSwitch.ts) – it
 * would start after 5 s without input and write into `boardy-backups`. A spec that checks it sets the switch again after this
 * (dailyBackupOn); the measuring tools set it in tests/perf/tools/lib.cjs.
 */
export async function dailyBackupOff(target: Page | BrowserContext): Promise<void> {
  // only when nothing set it: the order of a context's and a page's init scripts is not defined, dailyBackupOn wins either way
  await target.addInitScript(() => {
    const g = globalThis as unknown as Record<string, unknown>;
    if (!('__APP_DAILY_BACKUP__' in g)) g.__APP_DAILY_BACKUP__ = false;
  });
}

/** r13-k3: the daily backup on for this page – `'jeder-start'` also when one of today exists (backupSwitch.ts). */
export async function dailyBackupOn(page: Page, mode: true | 'jeder-start' = true): Promise<void> {
  await page.addInitScript((m: true | 'jeder-start') => {
    (globalThis as unknown as Record<string, unknown>).__APP_DAILY_BACKUP__ = m;
  }, mode);
}

/**
 * r13-g14 (Auftrag runde13-gestaltung Paket G14, G14-E7): the gentle snap after the mouse wheel is off in every test
 * (src/dev/wheelSnapSwitch.ts) – 26 specs wheel the board and read positions right after; a snap 140 ms later would make them
 * shaky. tests/web/r13-g14.spec.ts sets it again with wheelSnapOn; the measuring tools set it in tests/perf/tools/lib.cjs.
 */
export async function wheelSnapOff(target: Page | BrowserContext): Promise<void> {
  // only when nothing set it (the order of a context's and a page's init scripts is not defined): wheelSnapOn wins either way
  await target.addInitScript(() => {
    const g = globalThis as unknown as Record<string, unknown>;
    if (!('__APP_WHEEL_SNAP__' in g)) g.__APP_WHEEL_SNAP__ = false;
  });
}

/** r13-g14: the snap after the mouse wheel on for this page, as in the app; its state in `window.__appWheelSnap`. */
export async function wheelSnapOn(page: Page): Promise<void> {
  await page.addInitScript(() => {
    (globalThis as unknown as Record<string, unknown>).__APP_WHEEL_SNAP__ = true;
  });
}

export const test = base.extend<object, { offBrowser: void }>({
  // contexts a spec makes itself (two devices of a sync) get the switches as well
  offBrowser: [
    async ({ browser }, provide) => {
      const newContext = browser.newContext.bind(browser);
      browser.newContext = async (options) => {
        const context = await newContext(options);
        await dailyBackupOff(context);
        await wheelSnapOff(context);
        return context;
      };
      await provide();
    },
    { scope: 'worker', auto: true },
  ],
  page: async ({ page }, provide, testInfo) => {
    await dailyBackupOff(page);
    await wheelSnapOff(page);
    await freezeDevServer(page);
    await fixClock(page);
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    const touches = HIT_RULE_PROJECTS.has(testInfo.project.name) ? await installHitRule(page) : [];
    await provide(page);
    // Nachgeladene Bundles (z. B. md4c.bundle des Markdown-Lesers) können beim Testende noch unterwegs sein
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    expect(errors, 'Konsolen- oder Seitenfehler im Browser').toEqual([]);
    for (const t of touches.filter(isFade)) testInfo.annotations.push({ type: 'iOS-Trefferregel: Tipp in einer Blende', description: describeHiddenTouch(t) });
    expect(touches.filter((h) => !isFade(h)).map(describeHiddenTouch), HIT_RULE_MESSAGE).toEqual([]);
  },
});

/**
 * iOS hit rule (r14-gf11, Systemanalyse M2; Robin N214-2 „manchmal, wenn ich einfach in ein leeres Feld drücke … kommt es
 * einfach nicht“). UIKit leaves a view and its whole subtree out of the hit test when the view's own alpha is below 0.01
 * (Fabric RCTViewComponentView `betterHitTest`); Chrome hits such an element. In the touch projects every touch that starts on
 * an element whose own opacity or an ancestor's is below 0.01 fails the test at its end – on the iPad and the iPhone that
 * touch lands on whatever lies beneath. Checked at the touch's pointerdown in the capture phase of the window, before the app
 * reacts, so it covers every way a spec touches: locator.tap, page.touchscreen.tap, CDP touch events, touchDrag, two fingers.
 * Known cases until GF5 run as test.fail with a reference to GF5. The native counterpart is expectHitTestable
 * (tests/components/hitTestable.ts, r14-gf1); pointer-events none needs no rule here, Chrome skips it like iOS.
 * Only what iOS really loses counts (R14-GF11-B1): UIKit skips the hidden subtree and hits what lies beneath, so the touch is
 * lost only when the control that answers it lies inside the hidden subtree. The control is the nearest element from the touched
 * one upwards (itself included) that answers a touch: a native control tag, contenteditable, an interactive role or tabindex ≥ 0
 * (react-native-web gives every enabled Pressable tabindex 0). A hidden element inside that control (the checkbox's fill
 * fading out, an icon's layer) is no finding – on iOS the touch lands on the control itself. Without any control above the
 * touched element every hidden element counts.
 * Two web-only things are no finding either (first full run of ipad and mobile, r14-gf11):
 * - react-native-web draws an Image as a background with a transparent <img> on top (opacity 0, z-index -1, for the browser's
 *   image menu); natively the image is one view. That <img> is skipped, its Image view counts.
 * - A touch while the element fades hits a passing frame, not a control that rests invisible; it is noted as an annotation of
 *   the test. A fade is told by its change before the touch, not by its value (R14-GF11-B2): a CSS animation or transition
 *   runs on it, or its inline opacity changed within FADE_WINDOW_MS before the touch (a MutationObserver sees what Reanimated
 *   and Animated write frame by frame, which getAnimations does not). An element resting below 0.01 is a finding at 0.005 as
 *   at 0. Not after the touch: the touch itself starts the fade-in of what it makes appear (the GF5 fields), a reading after
 *   it would call every such case a fade. A spec that taps what it just made appear waits with expectShown first.
 */
export const HIT_RULE_PROJECTS: ReadonlySet<string> = new Set(['ipad', 'mobile']);
/** UIKit's limit: a view with alpha below this is no hit-test target (nor is anything inside it). */
export const IOS_HIT_MIN_OPACITY = 0.01;
/** A fade writes its opacity every frame (16.7 ms); six frames leave room for a loaded machine, a resting element is far older. */
export const FADE_WINDOW_MS = 100;

const HIT_RULE_MESSAGE =
  'iOS-Trefferregel: Berührung auf einem Element mit Deckkraft < 0,01 (eigene oder eines Vorfahren) – auf iPad und iPhone ' +
  'nimmt UIKit es aus dem Hit-Test, der Tipp träfe, was darunter liegt';

/** One touch that started on an element iOS would not hit. */
export interface HiddenTouch {
  /** Accessible name or text of the touched control (nearest element with role, aria-label or test id). */
  label: string;
  /** The control that answers the touch (see the rule above): tag, role, aria-label; `keins` without one. */
  control: string;
  /** The element with opacity below 0.01: tag, test id and data attributes. */
  hidden: string;
  /** Its opacity at the touch. */
  opacity: number;
  /** A CSS animation or transition ran on it at the touch. */
  animating: boolean;
  /** Milliseconds since its inline opacity last changed before the touch; null = not changed in this document. */
  sinceChange: number | null;
  /** Steps from the touched element up to the hidden one (0 = the touched element itself). */
  depth: number;
  x: number;
  y: number;
}

/** The hidden element was fading (a passing frame): only an annotation, no finding (R14-GF11-B2, see the rule above). */
export const isFade = (t: HiddenTouch): boolean => t.animating || (t.sinceChange !== null && t.sinceChange <= FADE_WINDOW_MS);

const describeHiddenTouch = (t: HiddenTouch): string => {
  const motion = `${t.animating ? ', CSS-Animation läuft' : ''}${t.sinceChange !== null ? `, Deckkraft zuletzt vor ${t.sinceChange} ms geändert` : ''}`;
  return `„${t.label}“ bei (${Math.round(t.x)}, ${Math.round(t.y)}): ${t.depth === 0 ? 'selbst' : `Vorfahr ${t.depth}`} ${t.hidden} mit Deckkraft ${t.opacity}${motion}; Bedienelement ${t.control}`;
};

/** Installs the rule on `page` before its next document; returns the list it fills (the fixture fails on it at the test's end). */
export async function installHitRule(page: Page): Promise<HiddenTouch[]> {
  const found: HiddenTouch[] = [];
  // a binding survives navigations and reports at once, also when the touch navigates away
  await page.exposeBinding('__appHiddenTouch', (_source, touch: HiddenTouch) => {
    found.push(touch);
  });
  await page.addInitScript((minOpacity: number) => {
    const describe = (el: Element): string => {
      const data = [...el.attributes].filter((a) => a.name.startsWith('data-') || a.name === 'style').map((a) => `${a.name}=${a.value}`);
      return [el.tagName.toLowerCase(), ...data].join(' ').slice(0, 240);
    };
    const labelOf = (el: Element): string => {
      for (let n: Element | null = el; n; n = n.parentElement) {
        const name = n.getAttribute('aria-label') ?? (n.getAttribute('role') || n.getAttribute('data-testid') ? (n.textContent ?? '').trim() : '');
        if (name) return name.slice(0, 60);
      }
      return (el.textContent ?? '').trim().slice(0, 60);
    };
    // R14-GF11-B1: what answers a touch. A name (aria-label) alone does not – react-native-web puts it on images and plain views
    // as well; a disabled Pressable gets tabindex -1 and answers nothing.
    const CONTROL_TAGS = new Set(['A', 'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA']);
    const CONTROL_ROLES = new Set(['button', 'checkbox', 'combobox', 'link', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'option', 'radio', 'searchbox', 'slider', 'spinbutton', 'switch', 'tab', 'textbox', 'treeitem']);
    const isControl = (el: Element): boolean =>
      CONTROL_TAGS.has(el.tagName) ||
      (el instanceof HTMLElement && el.isContentEditable) ||
      CONTROL_ROLES.has(el.getAttribute('role') ?? '') ||
      Number(el.getAttribute('tabindex') ?? -1) >= 0;
    const controlOf = (el: Element): Element | null => {
      for (let n: Element | null = el; n; n = n.parentElement) if (isControl(n)) return n;
      return null;
    };
    const nameOf = (el: Element | null): string =>
      el ? [el.tagName.toLowerCase(), el.getAttribute('role') && `role=${el.getAttribute('role')}`, el.getAttribute('aria-label') && `„${el.getAttribute('aria-label')}“`].filter(Boolean).join(' ') : 'keins';
    // react-native-web's transparent <img> over an Image's background (Image/index.js `accessibilityImage`: absolute, opacity 0,
    // z-index -1, as a class): natively no view
    const imageStandIn = (el: Element): boolean => {
      if (!(el instanceof HTMLImageElement)) return false;
      const cs = getComputedStyle(el);
      return cs.opacity === '0' && cs.zIndex === '-1' && cs.position === 'absolute';
    };
    // R14-GF11-B2: when each element's inline opacity last changed – Reanimated and Animated write it frame by frame on the web
    // (setNativeProps or element.style), invisible to getAnimations. Values are compared, so a style rewrite that keeps the
    // opacity (a transform in the same animated style) is no change.
    const OPACITY = /(?:^|;)\s*opacity\s*:\s*([^;]+)/;
    const opacityChange = new WeakMap<Element, { value: string; at: number }>();
    new MutationObserver((records) => {
      const at = performance.now();
      for (const r of records) {
        const el = r.target as HTMLElement;
        const value = el.style?.opacity ?? '';
        const last = opacityChange.get(el);
        const before = last ? last.value : (OPACITY.exec(r.oldValue ?? '')?.[1]?.trim() ?? '');
        if (value !== before) opacityChange.set(el, { value, at });
        else if (!last) opacityChange.set(el, { value, at: Number.NEGATIVE_INFINITY });
      }
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ['style'], attributeOldValue: true });
    const report = (t: unknown) => (globalThis as unknown as { __appHiddenTouch?: (t: unknown) => void }).__appHiddenTouch?.(t);
    addEventListener(
      'pointerdown',
      (e) => {
        if (e.pointerType !== 'touch' || !(e.target instanceof Element)) return;
        let depth = imageStandIn(e.target) ? 1 : 0;
        const control = controlOf(e.target);
        for (let n: Element | null = depth ? e.target.parentElement : e.target; n; n = n.parentElement, depth++) {
          const opacity = Number(getComputedStyle(n).opacity);
          if (opacity >= minOpacity) continue;
          // inside the control: iOS skips it and hits the control (or what lies beneath within it) – look further up
          if (control && control !== n && control.contains(n)) continue;
          const animating = n.getAnimations().some((a) => a.playState === 'running');
          const changedAt = opacityChange.get(n)?.at ?? Number.NEGATIVE_INFINITY;
          const sinceChange = Number.isFinite(changedAt) ? Math.round(performance.now() - changedAt) : null;
          report({ label: labelOf(e.target), control: nameOf(control), hidden: describe(n), opacity, animating, sinceChange, depth, x: e.clientX, y: e.clientY });
          return;
        }
      },
      { capture: true },
    );
  }, IOS_HIT_MIN_OPACITY);
  return found;
}

/**
 * Like toBeVisible, but as iOS sees it (r14-gf11, M2): Playwright counts an element with opacity 0 as visible, UIKit neither
 * shows nor hits it. Waits until the element is visible and neither it nor an ancestor rests below opacity 0.01. Use it in the
 * touch projects wherever a spec checks that something appears to be tapped next.
 */
export async function expectShown(locator: Locator, opts: { timeout?: number; message?: string } = {}): Promise<void> {
  await expect(locator, opts.message).toBeVisible({ timeout: opts.timeout });
  await expect
    .poll(
      () =>
        locator.evaluate((el, min) => {
          for (let n: Element | null = el; n; n = n.parentElement) {
            const opacity = Number(getComputedStyle(n).opacity);
            if (opacity < min) return `${n.tagName.toLowerCase()} mit Deckkraft ${opacity}`;
          }
          return null;
        }, IOS_HIT_MIN_OPACITY),
      { message: `${opts.message ?? String(locator)}: gezeigt wie auf iOS (Deckkraft ≥ 0,01)`, timeout: opts.timeout },
    )
    .toBeNull();
}

export { expect };

/** The tag of the timing twin (Auftrag runde12-tempo, Anf. 8). */
export const TIMING_TAG = '@timing';

/** True inside the @timing twin of a test (TIMING_TWINS): only there the time- and load-dependent bounds apply. */
export function isTimingRun(): boolean {
  return test.info().tags.includes(TIMING_TAG);
}

/** `timing` in the @timing twin, `normal` in the normal run – e.g. a minimum number of frames in a fixed window, a short timeout. */
export function timingBound<T>(timing: T, normal: T): T {
  return isTimingRun() ? timing : normal;
}

export interface TimingTwin {
  title(title: string): string;
  details(details?: TestDetails): TestDetails;
}

const tagsOf = (details: TestDetails): string[] => (details.tag === undefined ? [] : Array.isArray(details.tag) ? details.tag : [details.tag]);

/**
 * A test declared twice (r12c2/p15-tempo, Anf. 8): the normal case checks state, order and geometry; its twin „… · Zeit“ carries
 * @timing and also checks what depends on time or load (bounds in ms, frames in a fixed window, CPU ×4) – read inside the body
 * with isTimingRun()/timingBound(). Normal runs leave @timing out; `npm run test:timing` runs the twins alone, one run, no retry.
 * The loop stays in the spec, so Playwright reports the spec's file and line (a helper calling test() would be reported instead):
 *
 *   for (const twin of TIMING_TWINS) test(twin.title('…'), twin.details({ tag: '@desktop' }), async ({ page }) => { … });
 */
export const TIMING_TWINS: readonly TimingTwin[] = [
  { title: (title) => title, details: (details = {}) => details },
  { title: (title) => `${title} · Zeit`, details: (details = {}) => ({ ...details, tag: [...tagsOf(details), TIMING_TAG] }) },
];

/**
 * Wartet, bis die App steht: ein bekannter Text ist da (Board/Kalender „KW n“, Einstellungen, Leerseiten), die Schriften sind
 * geladen (document.fonts.ready, höchstens 5 s – es kann hängen) und das Layout hatte 800 ms zum Nachmessen.
 * r12c2/p15-tempo (Anf. 7) hat die 800 ms durch eine Bedingung ersetzt (sechs ruhige Frames: gleiche Zahl an Kasterln, gleiche
 * Lage an zwei Punkten) und zurückgenommen: in der ganzen Suite wurden 5 Fälle rot, weil die App nach dem ersten ruhigen Bild
 * per Timer weiterarbeitet, ohne dass sich die Lage ändert (Kalender: publishGeometry nach WEB_TRANSITION_MS + 120 ms; Handy:
 * gestaffelter Aufbau der Seiten; ?seed= lädt asynchron). Eine sichere Bedingung braucht ein Bereit-Signal der App (Nachweis).
 */
export async function waitReady(page: Page): Promise<void> {
  await page.waitForFunction(() => /KW \d+|Einstellungen|Nicht gefunden|gibt es nicht/i.test(document.body?.innerText ?? ''), null, { timeout: 60_000 });
  await page.evaluate(() => Promise.race([document.fonts.ready.then(() => true), new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 5000))]));
  await page.waitForTimeout(800);
}

export async function gotoReady(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await waitReady(page);
}

/**
 * R13-G29-B1 (L-42: no fixed waits for a time window): waits until every scrim opened so far is armed – useScrimGuard's
 * SCRIM_ARM_MS after opening, from which a press beside closes and the opening tap's compatibility click is behind. The app
 * keeps that moment in `globalThis.__appScrimArmedAt` (performance.now() time); call it after the popup is visible.
 */
export async function scrimArmed(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const at = (globalThis as unknown as { __appScrimArmedAt?: number }).__appScrimArmedAt;
    return at !== undefined && performance.now() >= at;
  }, null, { timeout: 5_000 });
}

export interface OnScreenOptions {
  /** Ränder, um die der Viewport schrumpft (z. B. Kopfzeilen oder Auto-Scroll-Zonen meiden). */
  inset?: { top?: number; right?: number; bottom?: number; left?: number };
  /** Mitte des Elements muss das Element selbst treffen (nicht verdeckt). Standard: true. */
  hitTest?: boolean;
}

/**
 * Erstes Element, dessen Rechteck vollständig im (geschrumpften) Viewport liegt und nicht verdeckt ist.
 * Board und Handy montieren mehrere Wochen/Seiten außerhalb des Sichtbereichs – `.first()` träfe oft eine unsichtbare Kopie.
 * Mehrere Locator werden der Reihe nach geprüft.
 */
export async function onScreen(locators: Locator | Locator[], options: OnScreenOptions = {}): Promise<Locator> {
  const list = Array.isArray(locators) ? locators : [locators];
  const inset = { top: 0, right: 0, bottom: 0, left: 0, ...options.inset };
  const hitTest = options.hitTest ?? true;
  for (const locator of list) {
    const index = await locator.evaluateAll(
      (els, args) => {
        const { inset: m, hitTest: hit } = args;
        for (let i = 0; i < els.length; i++) {
          const r = els[i].getBoundingClientRect();
          if (r.width <= 0 || r.height <= 0) continue;
          if (r.left < m.left || r.top < m.top || r.right > window.innerWidth - m.right || r.bottom > window.innerHeight - m.bottom) continue;
          if (hit) {
            const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            if (!at || !els[i].contains(at)) continue;
          }
          return i;
        }
        return -1;
      },
      { inset, hitTest },
    );
    if (index >= 0) return locator.nth(index);
  }
  throw new Error(`Kein Element vollständig im Viewport: ${list.map(String).join(' | ')}`);
}

export async function boxOf(locator: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  const box = await locator.boundingBox();
  if (!box) throw new Error(`Kein Rechteck für ${String(locator)}`);
  return box;
}

export async function centerOf(locator: Locator): Promise<Point> {
  const b = await boxOf(locator);
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

/** Maus-Drag wie ein Mensch (Plan §11): drücken → in Schritten à 16 ms bewegen → loslassen; `during` läuft vor dem Loslassen. */
export async function mouseDrag(page: Page, from: Point, to: Point, opts: { steps?: number; stepMs?: number; during?: () => Promise<void> } = {}): Promise<void> {
  const steps = opts.steps ?? 20;
  const stepMs = opts.stepMs ?? 16;
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps);
    await page.waitForTimeout(stepMs);
  }
  if (opts.during) await opts.during();
  await page.mouse.up();
}

/**
 * r14-ks (E22, Robin N236): the hold that lifts an element at the touch (GESTURE.holdMs 250 ms) – the mobile web has no grip any
 * more; every element lifts at its body after the hold, as natively.
 */
export const TOUCH_HOLD_MS = 250;

/**
 * The finger holds still until a drag ghost shows (at most `maxMs`): the hold is Gesture Handler's timer, which fires only when the
 * page's thread is free – a user holds until the element lifts, the test does the same instead of moving after a fixed time (L-42;
 * the pattern of ziehen-touch.spec.ts). Resolves false when none showed.
 */
export async function holdUntilLifted(page: Page, maxMs = 4000): Promise<boolean> {
  return page.evaluate(
    (max) =>
      new Promise<boolean>((resolve) => {
        const t0 = performance.now();
        const step = () => {
          const shown = [...document.querySelectorAll<HTMLElement>('[data-dragghost]')].some((g) => Number(getComputedStyle(g).opacity) > 0.01 && g.getBoundingClientRect().width > 0);
          if (shown) return resolve(true);
          if (performance.now() - t0 > max) return resolve(false);
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
    maxMs,
  );
}

/**
 * r14-ks (E22): a point of the element's own body where a finger can hold it – a press there reaches the element itself, not its
 * checkbox, an edge handle or something lying over it (the detail card) – scanned from its top left in 3-px steps.
 */
export async function holdPointOf(locator: Locator): Promise<Point> {
  const p = await locator.evaluate((el) => {
    const r = el.getBoundingClientRect();
    for (let y = r.top + 4; y <= r.bottom - 4; y += 3)
      for (let x = r.left + 6; x <= r.right - 6; x += 3) {
        const at = document.elementFromPoint(x, y);
        if (at && el.contains(at) && !at.closest('[data-checkfor], [data-calhandle]')) return { x, y };
      }
    return null;
  });
  if (!p) throw new Error(`kein freier Punkt am Element: ${String(locator)}`);
  return p;
}

/**
 * Touch-Drag über CDP (Playwright kennt keine Touch-Bewegung, nur Chromium-CDP). `hold` (r14-ks, E22): the finger holds still at
 * `from` until the element has lifted (holdUntilLifted, at least TOUCH_HOLD_MS) – the mobile web lifts at the body after the hold
 * as natively; without `hold` the moves start at once (a swipe, or a surface that drags without a hold). `during` runs before the
 * finger lifts (r12fs/fs3, like mouseDrag).
 */
export async function touchDrag(page: Page, from: Point, to: Point, opts: { steps?: number; stepMs?: number; hold?: boolean; during?: () => Promise<void> } = {}): Promise<void> {
  const steps = opts.steps ?? 20;
  const stepMs = opts.stepMs ?? 16;
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y, id: 1 }] });
    if (opts.hold) await holdUntilLifted(page);
    for (let i = 1; i <= steps; i++) {
      const x = from.x + ((to.x - from.x) * i) / steps;
      const y = from.y + ((to.y - from.y) * i) / steps;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y, id: 1 }] });
      await page.waitForTimeout(stepMs);
    }
    if (opts.during) await opts.during();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach();
  }
}

/** Mouse whose events carry the time they happen at (timedMouse); `at` = ms after the start of the sequence. */
export interface TimedMouse {
  down(x: number, y: number, at: number, clickCount?: number): Promise<void>;
  move(x: number, y: number, at: number): Promise<void>;
  up(x: number, y: number, at: number, clickCount?: number): Promise<void>;
  /** Press at `at`, release `CLICK_HOLD_MS` later. */
  click(x: number, y: number, at: number, clickCount?: number): Promise<void>;
  detach(): Promise<void>;
}

/** How long a timed click holds the button (a quick human click). */
export const CLICK_HOLD_MS = 40;

/**
 * Mouse input that keeps its rhythm however long the page takes (r12c/p15-test, L-42). Playwright sends a mouse event only once
 * the page has handled the one before, and the event is stamped when it is sent: after a heavy click (selection, details,
 * relayout – 300 ms and more on the dev server under two workers) a second click „150 ms later“ was stamped 450–550 ms after the
 * first, outside the double-tap window (DOUBLE_TAP_MS 350), and the app rightly took it for a click of its own. A user's second
 * press waits in the browser's input queue meanwhile and keeps the time it happened (`event.timeStamp`), which the app judges
 * by (secondTapGuard.web.ts). CDP mouse events carry such a time (`Input.dispatchMouseEvent`, `timestamp`), measured to arrive
 * as `event.timeStamp` (Nachweis p15-test). The events are still sent one after another – a later one is simply stamped with
 * the moment it stands for, which may lie in the past. Never in the future (P15-TEST-B4): an event whose moment has not come yet
 * (the page handled the one before faster, e.g. the release CLICK_HOLD_MS after a quick press) waits for it – no event reaches
 * the page before the time it carries, so a duration from `timeStamp` is never negative.
 */
export async function timedMouse(page: Page): Promise<TimedMouse> {
  const cdp = await page.context().newCDPSession(page);
  const start = Date.now();
  let buttons = 0;
  const send = async (type: 'mouseMoved' | 'mousePressed' | 'mouseReleased', x: number, y: number, at: number, clickCount = 1) => {
    const ahead = start + at - Date.now();
    if (ahead > 0) await new Promise((resolve) => setTimeout(resolve, ahead));
    await cdp.send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' && !buttons ? 'none' : 'left', buttons, clickCount, timestamp: (start + at) / 1000 });
  };
  const mouse: TimedMouse = {
    async down(x, y, at, clickCount = 1) {
      await send('mouseMoved', x, y, at);
      buttons = 1;
      await send('mousePressed', x, y, at, clickCount);
    },
    async move(x, y, at) {
      await send('mouseMoved', x, y, at);
    },
    async up(x, y, at, clickCount = 1) {
      buttons = 0;
      await send('mouseReleased', x, y, at, clickCount);
    },
    async click(x, y, at, clickCount = 1) {
      await mouse.down(x, y, at, clickCount);
      await mouse.up(x, y, at + CLICK_HOLD_MS, clickCount);
    },
    detach: () => cdp.detach(),
  };
  return mouse;
}

/** Pfad + Suchteil der aktuellen Adresse, z. B. „/?item=it-0-col-3-5“. */
export function pathAndSearch(page: Page): string {
  const u = new URL(page.url());
  return u.pathname + u.search;
}

export async function expectAddress(page: Page, expected: string | RegExp, opts: { timeout?: number } = {}): Promise<void> {
  const poll = expect.poll(() => pathAndSearch(page), { message: `Adresse soll ${String(expected)} sein`, timeout: opts.timeout });
  if (typeof expected === 'string') await poll.toBe(expected);
  else await poll.toMatch(expected);
}

/** Spaltenkopf des Boards (HeadCell: „Spalte <Name>, <n> offen“). */
export function columnHeader(page: Page, name: string): Locator {
  return page.locator(`[aria-label^="Spalte ${name},"]`);
}

/** Render counts per component name between `startRenderCount` and `readRenderCount` (plus the number of commits). */
export type RenderCounts = Record<string, number> & { commits: number };

/**
 * Render counter without app code (as in round11-zeitbereich-kante.spec.ts): a slim React-DevTools hook, set before the bundle,
 * sees every commit and counts per component whether its hook list is new – React creates it on every function call, a cloned
 * or skipped fiber keeps it. Only the fiber of the committed tree counts (R13-KD3-B5, Nacharbeit Los M): an interrupted
 * transition leaves its discarded attempt in the alternate fiber with a new hook list, and a commit of other work in between
 * counted it as a render (day bodies 25–27 instead of 21 in 1 of 6 openings of the calendar's panel). Call before `gotoReady`.
 */
export async function installRenderCounter(page: Page, names: readonly string[]): Promise<void> {
  await page.addInitScript((tracked: readonly string[]) => {
    type Fiber = { type?: unknown; child?: Fiber | null; sibling?: Fiber | null; alternate?: Fiber | null; return?: Fiber | null; memoizedState?: unknown };
    type Root = { current: Fiber };
    const roots = new Set<Root>();
    /**
     * Whether `f` belongs to the tree `root` just committed: every parent up to the committed root lists it among its children (a
     * discarded attempt hangs below a parent of that attempt; React reuses the root fiber itself, so the top alone tells nothing).
     */
    const committed = (f: Fiber, root: Root): boolean => {
      let node = f;
      while (node.return) {
        let c = node.return.child;
        while (c && c !== node) c = c.sibling;
        if (!c) return false;
        node = node.return;
      }
      return node === root.current;
    };
    let nextId = 1;
    let on = false;
    let fibers: { name: string; fiber: Fiber }[] = [];
    let seen = new Set<unknown>();
    let counts: Record<string, number> = {};
    const nameOf = (f: Fiber): string | undefined => (typeof f.type === 'function' ? (f.type as { name?: string }).name : undefined);
    const hook = {
      renderers: new Map<number, unknown>(),
      supportsFiber: true,
      inject(renderer: unknown) {
        const id = nextId++;
        hook.renderers.set(id, renderer);
        return id;
      },
      onScheduleFiberRoot() {},
      onCommitFiberRoot(_id: number, root: Root) {
        try {
          roots.add(root);
          if (!on) return;
          counts.commits = (counts.commits ?? 0) + 1;
          for (const { name, fiber } of fibers) {
            for (const f of [fiber, fiber.alternate]) {
              if (!f || f.memoizedState == null || seen.has(f.memoizedState) || !committed(f, root)) continue;
              seen.add(f.memoizedState);
              counts[name] = (counts[name] ?? 0) + 1;
            }
          }
        } catch {
          // a measuring error must never disturb React
        }
      },
      onPostCommitFiberRoot() {},
      onCommitFiberUnmount() {},
    };
    const w = window as unknown as Record<string, unknown>;
    w.__REACT_DEVTOOLS_GLOBAL_HOOK__ = hook;
    w.__renderCounter = {
      start() {
        fibers = [];
        seen = new Set();
        counts = {};
        for (const root of roots) {
          const stack: Fiber[] = [root.current];
          while (stack.length) {
            const f = stack.pop()!;
            const name = nameOf(f);
            if (name && tracked.includes(name)) {
              fibers.push({ name, fiber: f });
              if (f.memoizedState != null) seen.add(f.memoizedState);
              if (f.alternate?.memoizedState != null) seen.add(f.alternate.memoizedState);
            }
            if (f.sibling) stack.push(f.sibling);
            if (f.child) stack.push(f.child);
          }
        }
        on = true;
        return fibers.length;
      },
      read() {
        const out: Record<string, number> = { commits: counts.commits ?? 0 };
        for (const n of tracked) out[n] = counts[n] ?? 0;
        return out;
      },
    };
  }, names);
}

/** Starts counting; returns how many tracked component instances are mounted. */
export async function startRenderCount(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as { __renderCounter: { start(): number } }).__renderCounter.start());
}

export async function readRenderCount(page: Page): Promise<RenderCounts> {
  return page.evaluate(() => (window as unknown as { __renderCounter: { read(): RenderCounts } }).__renderCounter.read());
}

/**
 * Button "Aktuelle KW" of the visible view (r12s/p06, replaces "Heute" in the top bar): the board's corner cell or the phone's
 * week header. Only while it is shown – faded out it is aria-hidden and not a target.
 */
export function currentWeekButton(page: Page): Locator {
  return page.locator('[data-tabscene="active"] [role="button"][aria-label^="Aktuelle KW"]:not([aria-hidden="true"])');
}

/**
 * Board (≥ 768 px): back to the current week as the old "Heute" did – current week at the top. Is it in view already (no
 * button), the board first scrolls away so the button shows, then the button leads back; waits until the scroll stands.
 */
export async function goToCurrentWeek(page: Page): Promise<void> {
  const button = currentWeekButton(page);
  if ((await button.count()) === 0) {
    const v = page.viewportSize()!;
    await page.mouse.move(v.width / 2, v.height / 2);
    for (let i = 0; i < 8 && (await button.count()) === 0; i++) {
      await page.mouse.wheel(0, 1200);
      await page.waitForTimeout(150);
    }
  }
  await button.click();
  const top = () =>
    page.evaluate(() => {
      const scene = document.querySelector('[data-tabscene="active"]');
      const el = scene && [...scene.querySelectorAll<HTMLElement>('div')].find((e) => /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 10);
      return el ? Math.round(el.scrollTop) : -1;
    });
  let last = -2;
  for (let i = 0; i < 30; i++) {
    await page.waitForTimeout(100);
    const now = await top();
    if (now === last) break;
    last = now;
  }
  await page.waitForTimeout(200);
}

/**
 * The done checkbox of the open details (r12s/p04): every card, block and chip carries an „Erledigt“ checkbox too, so lookups
 * of the details' one go through its panel (`data-panel="details"`). `scope`: a container such as the overlay.
 */
export function detailsDoneBox(scope: Page | Locator): Locator {
  return scope.locator('[data-panel="details"]').getByRole('checkbox', { name: 'Erledigt', exact: true });
}

/** A pinboard camera (world units, zoom). */
export interface CanvasCamera {
  x: number;
  y: number;
  zoom: number;
}

/**
 * Opens the default pinboard at a remembered view (r12fs/fs10, Anf. 5): the first visit shows the start view (the phone 100 %,
 * from 768 px 80 % at the top-left corner), where cards on the right lie off screen. A case that needs another part in view starts
 * where the user left the pinboard: the view in the flag store (`canvas.viewport.<id>`, canvasViewStore), then a reload. Waits
 * for the app's own first write of the view (300 ms after placing it), else that write would overwrite this one.
 */
export async function openCanvasAt(page: Page, cam: CanvasCamera, least = 1): Promise<void> {
  const scene = '[data-tabscene="active"]';
  const key = 'canvas.viewport.canvas-allgemein';
  const cards = page.locator(`${scene} [data-canvascard]`);
  await page.goto('/pinnwand');
  await expect.poll(() => cards.count(), { timeout: 60_000 }).toBeGreaterThan(0);
  const flag = (value?: string) =>
    page.evaluate(
      ({ k, v }) =>
        new Promise<string | undefined>((resolve, reject) => {
          const req = indexedDB.open('boardy');
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            const db = req.result;
            const tx = db.transaction('settings', v === undefined ? 'readonly' : 'readwrite');
            const store = tx.objectStore('settings');
            if (v === undefined) {
              const get = store.get(k);
              get.onsuccess = () => resolve((get.result as { value?: string } | undefined)?.value);
            } else store.put({ key: k, value: v });
            tx.oncomplete = () => {
              db.close();
              if (v !== undefined) resolve(v);
            };
            tx.onerror = () => reject(tx.error);
          };
        }),
      { k: key, v: value },
    );
  await expect.poll(async () => (await flag()) ?? '', { timeout: 10_000 }).not.toBe('');
  await flag(JSON.stringify(cam));
  await page.reload();
  await expect.poll(() => cards.count(), { timeout: 60_000 }).toBeGreaterThanOrEqual(least);
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __appCanvas?: { camera(): CanvasCamera | null } }).__appCanvas?.camera()?.zoom ?? 0))
    .toBeCloseTo(cam.zoom, 6);
  await page.evaluate(() => document.fonts.ready);
}

/**
 * „Einpassen“ on the shown pinboard (the key 1, from 768 px) and wait until the camera stands still (r12fs/fs10, Anf. 5): for
 * cases laid out for every card in view – the first visit at 768–1439 px shows the start view (80 %) instead.
 */
export async function fitCanvas(page: Page): Promise<void> {
  await page.keyboard.press('1');
  const zoom = () => page.evaluate(() => JSON.stringify((window as unknown as { __appCanvas?: { camera(): CanvasCamera | null } }).__appCanvas?.camera() ?? null));
  let last = '';
  await expect
    .poll(
      async () => {
        const now = await zoom();
        const still = now === last;
        last = now;
        return still;
      },
      { intervals: [250], timeout: 10_000 },
    )
    .toBe(true);
}
