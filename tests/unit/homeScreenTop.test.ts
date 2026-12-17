// N422 (N415, N422: the blurred band at the top of the web app on the iPad's home screen; docs/wissen GSF-02, GSF-04):
// (a) the rule core/layout/homeScreenTop.ts – the reserve only in an Apple home-screen web app under the status bar;
// (b) the settings of the web shell it rests on (public/index.html, public/manifest.json): the page lies under the status bar
//     (viewport-fit=cover, black-translucent), opens as a web app (standalone). Expo copies index.html into the export; the spec
//     tests/web/geraetesonderfaelle.spec.ts checks the same tags in the exported page.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  HOME_SCREEN_TOP_RESERVE,
  type HomeScreenEnv,
  homeScreenTopReserve,
  isAppleHomeScreenWebApp,
  isAppleTouchDevice,
} from '../../src/core/layout/homeScreenTop';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');

// agents as the devices send them (iPadOS asks for the desktop site by default)
const IPAD_DESKTOP = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const IPAD_MOBILE = 'Mozilla/5.0 (iPad; CPU OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const MAC_SAFARI = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15';
const WIN_CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36';
const ANDROID = 'Mozilla/5.0 (Linux; Android 16; Pixel 9a) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36';

const env = (over: Partial<HomeScreenEnv>): HomeScreenEnv => ({
  displayStandalone: false,
  navigatorStandalone: undefined,
  userAgent: WIN_CHROME,
  maxTouchPoints: 0,
  ...over,
});

describe('homeScreenTop (N422): Reserve unter der Statusleiste nur in der Web-App auf Apples Home-Bildschirm', () => {
  it('Apple-Touchgeräte: iPhone, iPad mit eigener Kennung, iPad mit Mac-Kennung und Touchpunkten; kein Mac, kein PC, kein Android', () => {
    expect(isAppleTouchDevice(IPHONE, 5)).toBe(true);
    expect(isAppleTouchDevice(IPAD_MOBILE, 5)).toBe(true);
    expect(isAppleTouchDevice(IPAD_DESKTOP, 5)).toBe(true);
    expect(isAppleTouchDevice(MAC_SAFARI, 0)).toBe(false);
    expect(isAppleTouchDevice(WIN_CHROME, 10)).toBe(false);
    expect(isAppleTouchDevice(ANDROID, 5)).toBe(false);
  });

  it('Web-App auf dem Home-Bildschirm: navigator.standalone (nur iOS/iPadOS) oder standalone mit Apple-Touchgerät', () => {
    expect(isAppleHomeScreenWebApp(env({ navigatorStandalone: true, userAgent: IPAD_DESKTOP, maxTouchPoints: 5 }))).toBe(true);
    expect(isAppleHomeScreenWebApp(env({ displayStandalone: true, userAgent: IPAD_DESKTOP, maxTouchPoints: 5 }))).toBe(true);
    expect(isAppleHomeScreenWebApp(env({ displayStandalone: true, userAgent: IPHONE, maxTouchPoints: 5 }))).toBe(true);
    // Safari-Tab auf dem iPad, installierte App am PC, am Mac (Dock) und unter Android: nicht
    expect(isAppleHomeScreenWebApp(env({ navigatorStandalone: false, userAgent: IPAD_DESKTOP, maxTouchPoints: 5 }))).toBe(false);
    expect(isAppleHomeScreenWebApp(env({ displayStandalone: true }))).toBe(false);
    expect(isAppleHomeScreenWebApp(env({ displayStandalone: true, userAgent: MAC_SAFARI }))).toBe(false);
    expect(isAppleHomeScreenWebApp(env({ displayStandalone: true, userAgent: ANDROID, maxTouchPoints: 5 }))).toBe(false);
  });

  it('Reserve 40 px nur mit Abstand oben > 0; sonst 0 (Statusleiste „default“, iPhone quer, Tab, PC, nativ)', () => {
    const ipadApp = env({ displayStandalone: true, navigatorStandalone: true, userAgent: IPAD_DESKTOP, maxTouchPoints: 5 });
    expect(HOME_SCREEN_TOP_RESERVE).toBe(40);
    expect(homeScreenTopReserve(ipadApp, 32)).toBe(40);
    expect(homeScreenTopReserve(ipadApp, 24)).toBe(40);
    expect(homeScreenTopReserve(ipadApp, 0)).toBe(0);
    expect(homeScreenTopReserve(env({ userAgent: IPAD_DESKTOP, maxTouchPoints: 5 }), 24)).toBe(0);
    expect(homeScreenTopReserve(env({ displayStandalone: true, userAgent: ANDROID, maxTouchPoints: 5 }), 24)).toBe(0);
    expect(homeScreenTopReserve(null, 32)).toBe(0);
  });
});

describe('Web-Hülle (N422): die Einstellungen, auf denen die Reserve beruht', () => {
  const html = read('public/index.html');
  const meta = (name: string) => html.match(new RegExp(`<meta\\s+name="${name}"\\s+content="([^"]*)"`))?.[1];

  it('die Seite liegt unter der Statusleiste und öffnet als Web-App', () => {
    expect(meta('viewport')).toMatch(/viewport-fit=cover/);
    expect(meta('apple-mobile-web-app-capable')).toBe('yes');
    expect(meta('mobile-web-app-capable')).toBe('yes');
    // Wer den Stil ändert, prüft die Reserve neu: mit „default“ beginnt die Seite unter der Leiste (Abstand 0, keine Reserve),
    // gelesen wird der Stil nur beim Hinzufügen zum Home-Bildschirm (GSF-09, GSF-11)
    expect(meta('apple-mobile-web-app-status-bar-style'), 'Statusleisten-Stil (GSF-08 bis GSF-11)').toBe('black-translucent');
    expect(html).toMatch(/<link rel="manifest" href="\/manifest\.json"/);
    const manifest = JSON.parse(read('public/manifest.json')) as { display: string };
    expect(manifest.display).toBe('standalone');
  });
});
