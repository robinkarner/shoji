// r14-gl4 (G-E9, N372, N024): the title session – one draft per item, the place with the caret writes, a move saves nothing,
// Esc gives the start back, a change from elsewhere follows the rule of followDrafts.

import { describe, expect, it } from 'vitest';

import { TITLE_MAX_CHARS } from '../../src/core/domain/limits';
import {
  beginTitleSession,
  followStoredInSession,
  moveSession,
  savedInSession,
  sessionToast,
  titleToCommit,
  titleToRestore,
  typeInSession,
} from '../../src/core/layout/titleSession';

describe('titleSession: begin, type, move', () => {
  it('begins with the stored title at its place, nothing typed', () => {
    const s = beginTitleSession('a', 'Zahnarzt', 'item');
    expect(s).toEqual({ itemId: 'a', start: 'Zahnarzt', base: 'Zahnarzt', text: 'Zahnarzt', place: 'item', typed: false, onlyPanel: false });
    expect(beginTitleSession('a', 'Zahnarzt', 'panel').onlyPanel).toBe(true);
  });

  it('typing sets the draft and the writing place', () => {
    const s = typeInSession(beginTitleSession('a', 'Zahnarzt', 'item'), 'Zahnarzt AB', 'card');
    expect(s.text).toBe('Zahnarzt AB');
    expect(s.place).toBe('card');
    expect(s.typed).toBe(true);
  });

  it('a move keeps the draft and changes only the place; the same place is the same object', () => {
    const s = typeInSession(beginTitleSession('a', 'Zahnarzt', 'item'), 'Zahnarzt AB', 'item');
    const moved = moveSession(s, 'panel');
    expect(moved).toEqual({ ...s, place: 'panel' });
    expect(moveSession(moved, 'panel')).toBe(moved);
    expect(typeInSession(moved, 'Zahnarzt AB', 'panel')).toBe(moved);
  });

  it('a session that lived only in the details has no toast; once another place wrote it has one', () => {
    const panel = beginTitleSession('a', 'Zahnarzt', 'panel');
    expect(sessionToast(typeInSession(panel, 'Zahnarzt AB', 'panel'))).toBe(false);
    expect(sessionToast(moveSession(panel, 'item'))).toBe(true);
    expect(sessionToast(moveSession(moveSession(panel, 'item'), 'panel'))).toBe(true);
    expect(sessionToast(beginTitleSession('a', 'Zahnarzt', 'card'))).toBe(true);
  });
});

describe('titleSession: take (commit)', () => {
  it('the draft collapsed, when it differs from the store', () => {
    const s = typeInSession(beginTitleSession('a', 'Zahnarzt', 'item'), '  Zahnarzt   AB ', 'item');
    expect(titleToCommit(s, 'Zahnarzt')).toBe('Zahnarzt AB');
  });

  it('nothing when empty, unchanged or never changed', () => {
    const s = beginTitleSession('a', 'Zahnarzt', 'item');
    expect(titleToCommit(typeInSession(s, '   ', 'item'), 'Zahnarzt')).toBeUndefined();
    expect(titleToCommit(typeInSession(s, 'Zahnarzt ', 'item'), 'Zahnarzt')).toBeUndefined();
    expect(titleToCommit(s, 'Zahnarzt')).toBeUndefined();
    // an untouched draft never writes its stale title over a newer one (follow did not reach it)
    expect(titleToCommit(s, 'Zahnarzt neu')).toBeUndefined();
  });

  it('at most TITLE_MAX_CHARS characters (code points)', () => {
    const long = '😀'.repeat(TITLE_MAX_CHARS + 5);
    const t = titleToCommit(typeInSession(beginTitleSession('a', 'x', 'item'), long, 'item'), 'x');
    expect(Array.from(t ?? '')).toHaveLength(TITLE_MAX_CHARS);
  });
});

describe('titleSession: a change from elsewhere (followDrafts)', () => {
  it('an untouched draft follows the store', () => {
    const s = followStoredInSession(beginTitleSession('a', 'Konzept AB', 'item'), 'Konzept AB CD');
    expect(s.text).toBe('Konzept AB CD');
    expect(s.base).toBe('Konzept AB CD');
    expect(titleToCommit(s, 'Konzept AB CD')).toBeUndefined();
  });

  it('a typed draft stays while it is typed; the base moves', () => {
    const typed = typeInSession(beginTitleSession('a', 'Konzept AB', 'item'), 'Konzept AB EF', 'item');
    const s = followStoredInSession(typed, 'Konzept AB CD');
    expect(s.text).toBe('Konzept AB EF');
    expect(s.base).toBe('Konzept AB CD');
    expect(titleToCommit(s, 'Konzept AB CD')).toBe('Konzept AB EF');
  });

  // r14-gl2 (requirement 4): the card's field opened with the old title while the details still saved theirs – the cases of its
  // followStoredTitle, which this rule replaces (requirement 8)
  it('nothing typed, also only a space the save collapses: the stored title; typed: kept', () => {
    const at = (text: string) => typeInSession(beginTitleSession('a', 'Konzept AB', 'item'), text, 'item');
    expect(followStoredInSession(beginTitleSession('a', 'Konzept AB', 'item'), 'Konzept AB CD').text).toBe('Konzept AB CD');
    expect(followStoredInSession(at('Konzept AB '), 'Konzept AB CD').text).toBe('Konzept AB CD');
    expect(followStoredInSession(at('Konzept AB EF'), 'Konzept AB CD').text).toBe('Konzept AB EF');
    // its own save (leaving the app) stored the title without the space typed at its end: the space stays
    const saved = savedInSession(typeInSession(beginTitleSession('a', 'Zahn', 'item'), 'Zahnarzt ', 'item'), 'Zahnarzt');
    expect(followStoredInSession(saved, 'Zahnarzt').text).toBe('Zahnarzt ');
  });

  it('only the white space differs: the draft keeps its space at the end; the same store is the same object', () => {
    const typed = typeInSession(beginTitleSession('a', 'Zahnarzt', 'item'), 'Zahnarzt AB ', 'item');
    const s = followStoredInSession(typed, 'Zahnarzt AB');
    expect(s.text).toBe('Zahnarzt AB ');
    expect(followStoredInSession(s, 'Zahnarzt AB')).toBe(s);
  });
});

describe('titleSession: Esc and leaving the app', () => {
  it('Esc writes nothing back when nothing of the session is stored', () => {
    const s = typeInSession(beginTitleSession('a', 'Zahnarzt', 'item'), 'Zahnarzt AB', 'item');
    expect(titleToRestore(s, 'Zahnarzt')).toBeUndefined();
  });

  it('leaving the app saves on the way; Esc afterwards gives the start back, a later take stores nothing twice', () => {
    const typed = typeInSession(beginTitleSession('a', 'Zahnarzt', 'item'), 'Zahnarzt AB', 'item');
    const saved = savedInSession(typed, 'Zahnarzt AB');
    expect(saved.text).toBe('Zahnarzt AB');
    expect(titleToCommit(saved, 'Zahnarzt AB')).toBeUndefined();
    expect(titleToRestore(saved, 'Zahnarzt AB')).toBe('Zahnarzt');
    // the store changed elsewhere since: that stays
    expect(titleToRestore(saved, 'Zahnarzt woanders')).toBeUndefined();
  });

  it('Esc after three moves: the start, and none of the moves stored anything', () => {
    let s = beginTitleSession('a', 'Friseur', 'item');
    s = typeInSession(s, 'Friseur A', 'item');
    s = moveSession(s, 'card');
    s = typeInSession(s, 'Friseur AB', 'card');
    s = moveSession(s, 'panel');
    s = typeInSession(s, 'Friseur ABC', 'panel');
    s = moveSession(s, 'item');
    expect(s.start).toBe('Friseur');
    expect(s.text).toBe('Friseur ABC');
    // the store still holds the start: Esc has nothing to write back, the field shows the start again
    expect(titleToRestore(s, 'Friseur')).toBeUndefined();
    expect(titleToCommit(s, 'Friseur')).toBe('Friseur ABC');
  });
});

describe('titleSession: two items one after the other', () => {
  it('each session has its own start and draft', () => {
    const a = typeInSession(beginTitleSession('a', 'Einkauf', 'item'), 'Einkauf Milch', 'item');
    const b = typeInSession(beginTitleSession('b', 'Post', 'card'), 'Post holen', 'card');
    expect(titleToCommit(a, 'Einkauf')).toBe('Einkauf Milch');
    expect(titleToCommit(b, 'Post')).toBe('Post holen');
    expect([a.itemId, b.itemId, a.start, b.start]).toEqual(['a', 'b', 'Einkauf', 'Post']);
  });
});
