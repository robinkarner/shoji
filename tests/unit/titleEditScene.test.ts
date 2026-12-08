// Runde 11 (Titel bei montierten Reitern): die Bearbeitung hält die Szene fest, deren Titelfeld sie zuerst zeigt
// (useTitleEdit.claimScene). Ein Feld für dasselbe Element in einem anderen Reiter öffnet nicht (titleFieldHere) – auch nicht
// im erst mitten in der Bearbeitung montierten Reiter (lazy, erster Besuch), dessen Kasterl bzw. Block beim ersten Rendern
// die eigene Szene sonst für die Start-Szene hielt.

import { beforeEach, describe, expect, it } from 'vitest';

import { titleFieldHere, useTitleEdit } from '../../src/ui/state/itemUi';

const edit = () => useTitleEdit.getState();

beforeEach(() => {
  useTitleEdit.setState({ editingId: undefined, freshId: undefined, scene: undefined });
});

describe('useTitleEdit: Szene der Bearbeitung', () => {
  it('nach start() hält noch keine Szene fest – das erste Feld darf überall öffnen', () => {
    edit().start('a', true);
    expect(edit().scene).toBeUndefined();
    expect(titleFieldHere(edit(), 'a', 'calendar')).toBe(true);
    expect(titleFieldHere(edit(), 'a', 'board')).toBe(true);
    // anderes Element: nie
    expect(titleFieldHere(edit(), 'b', 'calendar')).toBe(false);
  });

  it('das erste Feld hält seine Szene fest; ein Feld in einem anderen Reiter öffnet nicht (lazy montiertes Board)', () => {
    edit().start('a', true);
    edit().claimScene('a', 'calendar');
    expect(edit().scene).toBe('calendar');
    expect(titleFieldHere(edit(), 'a', 'calendar')).toBe(true);
    expect(titleFieldHere(edit(), 'a', 'board')).toBe(false);
    // ein zweites Feld überschreibt die Szene nicht
    edit().claimScene('a', 'board');
    expect(edit().scene).toBe('calendar');
    expect(titleFieldHere(edit(), 'a', 'board')).toBe(false);
  });

  it('außerhalb einer Reiter-Szene (null) gilt null als eigene Szene', () => {
    edit().start('a');
    edit().claimScene('a', null);
    expect(edit().scene).toBeNull();
    expect(titleFieldHere(edit(), 'a', null)).toBe(true);
    expect(titleFieldHere(edit(), 'a', 'board')).toBe(false);
  });

  it('claimScene für ein anderes oder kein bearbeitetes Element ändert nichts', () => {
    edit().claimScene('a', 'board');
    expect(edit().scene).toBeUndefined();
    edit().start('a');
    edit().claimScene('b', 'board');
    expect(edit().scene).toBeUndefined();
  });

  it('stop() und markFresh() geben die Szene frei; start() eines anderen Elements ebenso', () => {
    edit().start('a');
    edit().claimScene('a', 'board');
    edit().stop();
    expect(edit()).toMatchObject({ editingId: undefined, freshId: undefined, scene: undefined });
    expect(titleFieldHere(edit(), 'a', 'board')).toBe(false);

    edit().start('a');
    edit().claimScene('a', 'board');
    edit().start('b');
    expect(edit().scene).toBeUndefined();
    expect(titleFieldHere(edit(), 'b', 'calendar')).toBe(true);

    edit().claimScene('b', 'calendar');
    edit().markFresh('c');
    expect(edit()).toMatchObject({ editingId: undefined, freshId: 'c', scene: undefined });
  });

  it('start() desselben Elements gibt die Szene ebenfalls frei: das Feld der Szene, in der neu gestartet wurde, hält sie fest', () => {
    edit().start('a', true);
    edit().claimScene('a', 'calendar');
    edit().start('a');
    expect(edit()).toMatchObject({ editingId: 'a', freshId: undefined, scene: undefined });
    expect(titleFieldHere(edit(), 'a', 'board')).toBe(true);
    edit().claimScene('a', 'board');
    expect(titleFieldHere(edit(), 'a', 'calendar')).toBe(false);
  });

  it('clearFresh() lässt die Szene stehen', () => {
    edit().start('a', true);
    edit().claimScene('a', 'board');
    edit().clearFresh('a');
    expect(edit()).toMatchObject({ editingId: 'a', freshId: undefined, scene: 'board' });
  });
});
