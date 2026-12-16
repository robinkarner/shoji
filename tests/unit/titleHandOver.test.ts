// A title begun in the card goes on in the item's page at a turn of the window (r14-fo, R14-FO-G4; Auftrag runde14-1.0.2-teil-b
// Paket FO requirement 4 „Kein Entwurf geht verloren“): the edit moves to the details' title (caret at the end, as the iPad's details
// title goes on), and the card's field that leaves with the wide form saves without a toast – once, and only right after the turn.

import { beforeEach, describe, expect, it } from 'vitest';

import { handTitleToPage, takeTitleHandOver, useTitleEdit } from '../../src/ui/state/itemUi';

describe('handTitleToPage / takeTitleHandOver (R14-FO-G4)', () => {
  beforeEach(() => {
    useTitleEdit.getState().stop();
    useTitleEdit.getState().endPanelEdit('a');
    takeTitleHandOver('a');
  });

  it('the card`s edit of the item goes to the page`s title; the card`s field saves quietly once', () => {
    useTitleEdit.getState().start('a');
    handTitleToPage('a');
    const s = useTitleEdit.getState();
    expect(s.editingId).toBeUndefined();
    expect(s.panelId).toBe('a');
    expect(takeTitleHandOver('a')).toBe(true);
    // a second save of the same field (or a later unmount) is no hand-over any more
    expect(takeTitleHandOver('a')).toBe(false);
  });

  it('without a running edit of that item nothing moves and nothing saves quietly', () => {
    handTitleToPage('a');
    expect(useTitleEdit.getState().panelId).toBeUndefined();
    expect(takeTitleHandOver('a')).toBe(false);
    useTitleEdit.getState().start('b');
    handTitleToPage('a');
    expect(useTitleEdit.getState().editingId).toBe('b');
    expect(takeTitleHandOver('a')).toBe(false);
  });

  it('a hand-over the card`s field did not take within two seconds expires', () => {
    useTitleEdit.getState().start('a');
    handTitleToPage('a');
    expect(takeTitleHandOver('a', Date.now() + 2001)).toBe(false);
  });
});
