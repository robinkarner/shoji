// A delivered web version notices a new one (Los 1.1-W Paket W3, W3-2; src/core/domain/delivery.ts): the stand from the page's
// marker or /stand.json, and the verdict – the same commit, another version of the same or a later data stage (offered), an earlier
// data stage (never offered: the way back, W3-3 protects) and no usable answer (nothing offered).

import { describe, expect, it } from 'vitest';

import { deliveryStandOf, UPDATE_ACTION, UPDATE_CHECK_MS, UPDATE_TEXT, updateVerdict } from '../../src/core/domain/delivery';

const OWN = { commit: 'aaaaaaa1111', datenstufe: 6 };

describe('deliveryStandOf', () => {
  it('nimmt Commit und Datenstufe, ignoriert den Rest', () => {
    expect(deliveryStandOf({ commit: ' abc ', datenstufe: 6, titel: 'x', sauber: true })).toEqual({ commit: 'abc', datenstufe: 6 });
  });

  it('ohne Commit oder ohne ganzzahlige Datenstufe ≥ 1: null (ein Bau vor W3 hat keine)', () => {
    for (const v of [null, undefined, 'abc', [], {}, { commit: 'abc' }, { commit: '', datenstufe: 6 }, { commit: 'abc', datenstufe: '6' }, { commit: 'abc', datenstufe: 6.5 }, { commit: 'abc', datenstufe: 0 }, { commit: 7, datenstufe: 6 }]) {
      expect(deliveryStandOf(v), JSON.stringify(v)).toBeNull();
    }
  });
});

describe('updateVerdict', () => {
  it('derselbe Commit: gleich', () => {
    expect(updateVerdict(OWN, { commit: OWN.commit, datenstufe: 6 })).toEqual({ kind: 'gleich' });
  });

  it('anderer Commit, gleiche oder spätere Datenstufe: neu (mit dem Commit des Servers)', () => {
    expect(updateVerdict(OWN, { commit: 'bbbbbbb', datenstufe: 6 })).toEqual({ kind: 'neu', commit: 'bbbbbbb' });
    expect(updateVerdict(OWN, { commit: 'ccccccc', datenstufe: 7 })).toEqual({ kind: 'neu', commit: 'ccccccc' });
  });

  it('frühere Datenstufe auf dem Server (Zurück-Fall): älter – kein Hinweis zum Laden', () => {
    expect(updateVerdict(OWN, { commit: 'ddddddd', datenstufe: 5 })).toEqual({ kind: 'aelter' });
  });

  it('keine oder unbrauchbare Antwort, stand.json ohne Datenstufe: unbekannt', () => {
    expect(updateVerdict(OWN, null)).toEqual({ kind: 'unbekannt' });
    expect(updateVerdict(OWN, { commit: 'eeeeeee' })).toEqual({ kind: 'unbekannt' });
    expect(updateVerdict(OWN, '<html>')).toEqual({ kind: 'unbekannt' });
  });

  it('Abstand und Wortlaut', () => {
    expect(UPDATE_CHECK_MS).toBe(30 * 60_000);
    expect(UPDATE_TEXT).toBe('Neue Version da');
    expect(UPDATE_ACTION).toBe('Jetzt laden');
  });
});
