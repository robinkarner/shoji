// r13-k4 (Auftrag runde13-kleinpaket Paket K4 requirements 1 and 2, K-E4): the version line of the account menu – the state
// from /stand.json (only a JSON answer with text in `commit` counts), natively from EXPO_PUBLIC_COMMIT, the build number in
// brackets only with a value, the date, and the sync part below it – core/domain/versionLine.

import { describe, expect, it } from 'vitest';

import {
  buildNumberText,
  DEV_STAND_TEXT,
  LOCAL_ONLY_TEXT,
  standDate,
  standFromEnv,
  standFromResponse,
  standText,
  syncFooterText,
  UNKNOWN_STAND_TEXT,
  versionLine,
} from '../../src/core/domain/versionLine';

const STABLE = JSON.stringify({ commit: '1746014abcdef0123456789', titel: 'Runde 13', datum: '2026-10-31 18:05', sauber: true, version: '0.1.0' });
const MEASURE = JSON.stringify({ werkzeug: 'serve-dist', commit: '2c4521f9999', kurz: '2c4521f', sauber: false, geaendert: [' M app.json'], datum: '2026-11-01 21:43:07', bau: '2' });

describe('standFromResponse', () => {
  it('a stand.json of build-stable: short commit, clean, date as D.M.YYYY, no build number without `bau`', () => {
    expect(standFromResponse(200, STABLE)).toEqual({ kind: 'build', short: '1746014', clean: true, date: '31.10.2026', build: undefined });
  });

  it('a stand.json of serve-dist from a changed tree: not clean, its `bau` as build number', () => {
    expect(standFromResponse(200, MEASURE)).toEqual({ kind: 'build', short: '2c4521f', clean: false, date: '1.11.2026', build: '2' });
  });

  it('no file, an HTML page, broken JSON, JSON without text in `commit` → development state', () => {
    expect(standFromResponse(404, 'Not found')).toEqual({ kind: 'dev' });
    expect(standFromResponse(500, STABLE)).toEqual({ kind: 'dev' });
    expect(standFromResponse(304, STABLE)).toEqual({ kind: 'dev' });
    expect(standFromResponse(200, '<!DOCTYPE html><html></html>')).toEqual({ kind: 'dev' });
    expect(standFromResponse(200, '{"commit":')).toEqual({ kind: 'dev' });
    for (const body of ['null', '[]', '"abc"', '{}', '{"commit":""}', '{"commit":"   "}', '{"commit":42}']) {
      expect(standFromResponse(200, body), body).toEqual({ kind: 'dev' });
    }
  });

  it('a missing `sauber` counts as clean (only `false` says changed); odd date and build values are left out', () => {
    expect(standFromResponse(200, '{"commit":"abc"}')).toEqual({ kind: 'build', short: 'abc', clean: true, date: undefined, build: undefined });
    expect(standFromResponse(200, '{"commit":"abcdef12","sauber":"nein","datum":"gestern","bau":"2b"}')).toMatchObject({ clean: true, date: undefined, build: undefined });
  });
});

describe('standFromEnv', () => {
  it('a native build with EXPO_PUBLIC_COMMIT: short commit, clean, the build date', () => {
    expect(standFromEnv('48688752638462896cef31efac77ed5e357322e4', '2026-10-10')).toEqual({ kind: 'build', short: '4868875', clean: true, date: '10.10.2026' });
    expect(standFromEnv(' 4868875 ')).toEqual({ kind: 'build', short: '4868875', clean: true, date: undefined });
  });

  it('without EXPO_PUBLIC_COMMIT → unknown state', () => {
    expect(standFromEnv(undefined)).toEqual({ kind: 'unknown' });
    expect(standFromEnv('  ', '2026-10-10')).toEqual({ kind: 'unknown' });
  });
});

describe('standDate and buildNumberText', () => {
  it('dates: the day of „YYYY-MM-DD“ with or without time, nothing else', () => {
    expect(standDate('2026-11-01')).toBe('1.11.2026');
    expect(standDate('2026-11-01T20:43:07.000Z')).toBe('1.11.2026');
    expect(standDate('2026-12-24 07:30')).toBe('24.12.2026');
    for (const v of [undefined, 20261101, '', '01.11.2026', '2026-13-01', '2026-00-10', '2026-11-00', '2026-11-32', '2026-11-01x']) {
      expect(standDate(v), String(v)).toBeUndefined();
    }
  });

  it('build numbers: positive whole numbers as number or digits', () => {
    expect(buildNumberText(2)).toBe('2');
    expect(buildNumberText(' 17 ')).toBe('17');
    for (const v of [undefined, null, 0, -1, 2.5, '', '0', '02', '1.0', 'zwei', Number.NaN]) {
      expect(buildNumberText(v), String(v)).toBeUndefined();
    }
  });
});

describe('standText', () => {
  it('names the four states', () => {
    expect(standText({ kind: 'build', short: '1746014', clean: true })).toBe('Stand 1746014');
    expect(standText({ kind: 'build', short: '2c4521f', clean: false })).toBe('Stand 2c4521f (geändert, nicht geprüft)');
    expect(standText({ kind: 'dev' })).toBe(DEV_STAND_TEXT);
    expect(standText({ kind: 'unknown' })).toBe(UNKNOWN_STAND_TEXT);
    expect(DEV_STAND_TEXT).toBe('Entwicklungsstand (nicht geprüft)');
    expect(UNKNOWN_STAND_TEXT).toBe('Stand unbekannt');
  });
});

describe('versionLine', () => {
  const checked = { kind: 'build', short: '1746014', clean: true, date: '31.10.2026' } as const;

  it('version, build number in brackets, state and date', () => {
    // r13-sn1 (Robin N177): the product name is Shoji
    expect(versionLine({ version: '1.0.0', build: '2', stand: checked })).toBe('Shoji 1.0.0 (2) · Stand 1746014 · 31.10.2026');
  });

  it('without a build number no brackets; a changed tree says so', () => {
    expect(versionLine({ version: '0.1.0', stand: checked })).toBe('Shoji 0.1.0 · Stand 1746014 · 31.10.2026');
    expect(versionLine({ version: '0.1.0', build: '', stand: { ...checked, clean: false } })).toBe('Shoji 0.1.0 · Stand 1746014 (geändert, nicht geprüft) · 31.10.2026');
  });

  it('on the web the stand’s `bau` fills in; the binary’s own number wins', () => {
    expect(versionLine({ version: '0.2.0', stand: { ...checked, build: '2' } })).toBe('Shoji 0.2.0 (2) · Stand 1746014 · 31.10.2026');
    expect(versionLine({ version: '0.2.0', build: '3', stand: { ...checked, build: '2' } })).toBe('Shoji 0.2.0 (3) · Stand 1746014 · 31.10.2026');
  });

  it('development and unknown state carry no date; while loading only the version', () => {
    expect(versionLine({ version: '0.1.0', stand: { kind: 'dev' } })).toBe('Shoji 0.1.0 · Entwicklungsstand (nicht geprüft)');
    expect(versionLine({ version: '0.1.0', build: '1', stand: { kind: 'unknown' } })).toBe('Shoji 0.1.0 (1) · Stand unbekannt');
    expect(versionLine({ version: '0.1.0', stand: null })).toBe('Shoji 0.1.0');
    expect(versionLine({ version: '', stand: null })).toBe('Shoji');
    expect(versionLine({ version: '0.1.0', stand: { kind: 'build', short: 'abc', clean: true } })).toBe('Shoji 0.1.0 · Stand abc');
  });
});

describe('syncFooterText', () => {
  it('the sync part as before: provider or „Daten nur auf diesem Gerät“', () => {
    expect(syncFooterText('GitHub')).toBe('Sync über GitHub');
    expect(syncFooterText(undefined)).toBe(LOCAL_ONLY_TEXT);
    expect(syncFooterText('')).toBe('Daten nur auf diesem Gerät');
  });
});
