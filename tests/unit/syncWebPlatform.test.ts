// The browser side of the sync's HTTP (r13-s2 requirement 8, SNC-41): Safari in a tab is told about its 7-day rule, a web app on
// the home screen and other browsers are not; the persistence request is asked once and a refusal is no error; the HTTP port
// says „browser“ and reads the online state.

import { afterEach, describe, expect, it, vi } from 'vitest';

import { httpPort, persistStorage, safariDeletesStorage } from '../../src/platform/sync/http.web';

const SAFARI_MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_6) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
const SAFARI_IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const CHROME_IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0 Mobile/15E148 Safari/604.1';
const CHROME_WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

function browser(ua: string, opts: { standalone?: boolean; displayStandalone?: boolean; onLine?: boolean; persist?: () => Promise<boolean> } = {}) {
  vi.stubGlobal('navigator', { userAgent: ua, standalone: opts.standalone, onLine: opts.onLine ?? true, storage: opts.persist ? { persist: opts.persist } : undefined });
  vi.stubGlobal('window', { matchMedia: () => ({ matches: !!opts.displayStandalone }) });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('http.web', () => {
  it('Safari in a tab yes; home screen, Chrome on iOS and Chrome on Windows no', () => {
    browser(SAFARI_MAC);
    expect(safariDeletesStorage()).toBe(true);
    browser(SAFARI_IOS);
    expect(safariDeletesStorage()).toBe(true);
    browser(SAFARI_IOS, { standalone: true });
    expect(safariDeletesStorage()).toBe(false);
    browser(SAFARI_MAC, { displayStandalone: true });
    expect(safariDeletesStorage()).toBe(false);
    browser(CHROME_IOS);
    expect(safariDeletesStorage()).toBe(false);
    browser(CHROME_WIN);
    expect(safariDeletesStorage()).toBe(false);
  });

  it('asks for persistent storage; a refusal or a missing API is no error', async () => {
    const persist = vi.fn(async () => false);
    browser(CHROME_WIN, { persist });
    await persistStorage();
    expect(persist).toHaveBeenCalledTimes(1);
    browser(CHROME_WIN, { persist: async () => Promise.reject(new Error('nein')) });
    await expect(persistStorage()).resolves.toBeUndefined();
    browser(CHROME_WIN);
    await expect(persistStorage()).resolves.toBeUndefined();
  });

  it('the HTTP port is a browser port with the online state', () => {
    browser(CHROME_WIN, { onLine: false });
    const port = httpPort();
    expect(port.browser).toBe(true);
    expect(port.isOnline?.()).toBe(false);
    expect(port.now()).toBeGreaterThan(0);
  });
});
