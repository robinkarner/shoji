// The standing hint of the store (r14-wn3, Paket WN3 requirement 2, LW-1, R14-WSCH-B1; appStore showStandingHint/endStandingHint):
// „Neue Version da · Jetzt laden“ stands until it is used or closed – toasts, also „Nicht gespeichert“, come and go without touching
// it (the toast host draws it whenever no toast stands, tests/components/Toast.test.tsx); closed, the same version is not offered
// again in this tab, a later one is; used („Jetzt laden“ held back by refused writes), it may be offered again.

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import { setRepositoryForTests, UNSAVED_TEXT, useAppStore } from '../../src/ui/state/appStore';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));

const state = () => useAppStore.getState();
const run = vi.fn();
const hint = (commit: string) => ({ id: `neue-version:${commit}`, text: 'Neue Version da', action: { label: 'Jetzt laden', run } });
let n = 0;

beforeEach(() => {
  setRepositoryForTests(createRepository(createDb(`standing-hint-${n++}`)));
  useAppStore.setState({ toast: undefined, standingHint: undefined });
});

describe('stehender Hinweis', () => {
  it('steht, bis er endet – Toasts kommen und gehen, ohne ihn zu berühren', () => {
    state().showStandingHint(hint('b2'));
    expect(state().standingHint).toMatchObject({ id: 'neue-version:b2', text: 'Neue Version da' });
    state().showToast('Titel geändert', false);
    expect(state().toast?.text).toBe('Titel geändert');
    state().dismissToast();
    expect(state().toast).toBeUndefined();
    expect(state().standingHint?.id).toBe('neue-version:b2');
    state().showToast(UNSAVED_TEXT, false, { label: 'Erneut versuchen', run: () => undefined }, { sticky: true });
    expect(state().standingHint?.id).toBe('neue-version:b2');
  });

  it('dasselbe Angebot noch einmal ändert nichts (kein neues Erscheinen bei jeder Prüfung)', () => {
    state().showStandingHint(hint('b2'));
    const seq = state().standingHint?.seq;
    state().showStandingHint(hint('b2'));
    expect(state().standingHint?.seq).toBe(seq);
  });

  it('geschlossen: dieselbe Version kommt in diesem Tab nicht wieder, eine spätere schon', () => {
    state().showStandingHint(hint('b2'));
    state().endStandingHint(true);
    expect(state().standingHint).toBeUndefined();
    state().showStandingHint(hint('b2'));
    expect(state().standingHint).toBeUndefined();
    state().showStandingHint(hint('c3'));
    expect(state().standingHint?.id).toBe('neue-version:c3');
  });

  it('genutzt („Jetzt laden“): er geht, darf aber wieder angeboten werden (Laden hielt an, weil etwas nicht gespeichert war)', () => {
    state().showStandingHint(hint('b2'));
    state().endStandingHint(false);
    expect(state().standingHint).toBeUndefined();
    state().showStandingHint(hint('b2'));
    expect(state().standingHint?.id).toBe('neue-version:b2');
  });
});
