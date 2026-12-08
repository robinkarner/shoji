import { describe, expect, it } from 'vitest';

import {
  compareHlc,
  HLC_MAX_COUNTER,
  hlcWall,
  isDeviceId,
  normalizeDeviceId,
  packHlc,
  receiveHlc,
  tickHlc,
  unpackHlc,
  zeroHlc,
} from '../../src/core/sync/hlc';

const T = Date.UTC(2026, 9, 9, 12, 0, 0);

describe('packHlc / unpackHlc', () => {
  it('packt mit fester Breite und liest verlustfrei zurück', () => {
    const h = { wall: T, counter: 7, node: 'dev-a' };
    const s = packHlc(h);
    expect(s).toMatch(/^[0-9a-z]{9}-0007-dev-a$/);
    expect(unpackHlc(s)).toEqual(h);
    expect(hlcWall(s)).toBe(T);
  });

  it('String-Ordnung = Ordnung nach (Wandzeit, Zähler, Gerät)', () => {
    const list = [
      { wall: T, counter: 0, node: 'b' },
      { wall: T - 1, counter: 999, node: 'z' },
      { wall: T, counter: 1, node: 'a' },
      { wall: T, counter: 0, node: 'a' },
      { wall: 5, counter: 0, node: 'a' },
    ];
    const byString = [...list].sort((x, y) => compareHlc(packHlc(x), packHlc(y)));
    const byTuple = [...list].sort((x, y) => x.wall - y.wall || x.counter - y.counter || (x.node < y.node ? -1 : 1));
    expect(byString).toEqual(byTuple);
  });

  it('weist kaputte Zeitstempel ab, statt sie halb zu deuten', () => {
    for (const s of ['', 'abc', '00000000-0000-dev', '0000000000-0000-dev', '000000000-0000-DEV', '000000000-0000-', 42, null]) {
      expect(unpackHlc(s), String(s)).toBeUndefined();
    }
    expect(() => packHlc({ wall: -1, counter: 0, node: 'a' })).toThrow();
    expect(() => packHlc({ wall: 0, counter: HLC_MAX_COUNTER + 1, node: 'a' })).toThrow();
    expect(() => packHlc({ wall: 0, counter: 0, node: 'A B' })).toThrow();
  });
});

describe('Geräte-ID', () => {
  it('ist zugleich Dateiname: nur [a-z0-9_-]', () => {
    expect(isDeviceId('3f2a-9c')).toBe(true);
    expect(isDeviceId('Dev')).toBe(false);
    expect(isDeviceId('a.b')).toBe(false);
    expect(isDeviceId('-a')).toBe(false);
  });

  it('normalisiert eine iOS-UUID in Großbuchstaben', () => {
    expect(normalizeDeviceId('3F2A9C1E-0B7D-4E21-9A55-0C1D2E3F4A5B')).toBe('3f2a9c1e-0b7d-4e21-9a55-0c1d2e3f4a5b');
    expect(() => normalizeDeviceId('###')).toThrow();
  });
});

describe('tickHlc', () => {
  it('folgt der Uhr und zählt innerhalb derselben Millisekunde hoch', () => {
    const a = tickHlc(zeroHlc('d'), T);
    expect(a).toEqual({ wall: T, counter: 0, node: 'd' });
    expect(tickHlc(a, T)).toEqual({ wall: T, counter: 1, node: 'd' });
    expect(tickHlc(a, T + 5)).toEqual({ wall: T + 5, counter: 0, node: 'd' });
  });

  it('bleibt monoton, wenn die Gerätezeit zurückspringt', () => {
    let h = tickHlc(zeroHlc('d'), T);
    const seen = [packHlc(h)];
    for (const now of [T - 60_000, T - 1, T - 3_600_000, T + 1, T]) {
      h = tickHlc(h, now);
      seen.push(packHlc(h));
    }
    for (let i = 1; i < seen.length; i++) expect(compareHlc(seen[i - 1], seen[i])).toBe(-1);
  });

  it('weicht beim Zählerüberlauf auf die nächste Millisekunde aus', () => {
    expect(tickHlc({ wall: T, counter: HLC_MAX_COUNTER, node: 'd' }, T)).toEqual({ wall: T + 1, counter: 0, node: 'd' });
  });

  it('nimmt eine ungültige Uhr als 0 (die Ordnung bleibt)', () => {
    const h = { wall: T, counter: 3, node: 'd' };
    expect(tickHlc(h, Number.NaN)).toEqual({ wall: T, counter: 4, node: 'd' });
  });
});

describe('receiveHlc', () => {
  it('liegt hinter lokal und fremd und behält die eigene Geräte-ID', () => {
    const local = { wall: T, counter: 2, node: 'a' };
    const remote = { wall: T + 10_000, counter: 5, node: 'b' };
    const r = receiveHlc(local, remote, T);
    expect(r).toEqual({ wall: T + 10_000, counter: 6, node: 'a' });
    expect(compareHlc(packHlc(r), packHlc(remote))).toBe(1);
  });

  it('gleiche Wandzeit: Maximum der Zähler + 1', () => {
    expect(receiveHlc({ wall: T, counter: 4, node: 'a' }, { wall: T, counter: 9, node: 'b' }, T - 5)).toEqual({ wall: T, counter: 10, node: 'a' });
  });

  it('die eigene Uhr ist voraus: sie gewinnt, Zähler 0', () => {
    expect(receiveHlc({ wall: T, counter: 4, node: 'a' }, { wall: T - 9, counter: 9, node: 'b' }, T + 100)).toEqual({ wall: T + 100, counter: 0, node: 'a' });
  });
});
