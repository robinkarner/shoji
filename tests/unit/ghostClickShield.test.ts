// Geisterklick-Schild (Entscheidung D1, Prüfung 11): Entscheidung shouldSwallow – Kompatibilitäts-Mausereignisse nach einem
// Tipp werden nur verschluckt, wenn sie binnen der Frist ein Ziel treffen, das mit dem berührten Element nichts zu tun hat
// (oder das berührte Element aus dem DOM verschwand). Echte Tipps auf dasselbe Element, Vorfahren und Nachfahren gehen durch.

import { describe, expect, it } from 'vitest';

import { endsTapAtPointerUp, GHOST_WINDOW_MS, type ShieldNode, shouldSwallow } from '../../src/ui/common/ghostClickShield.web';

/** Baum-Attrappe: Knoten mit Elternzeiger; contains wie im DOM (auch für sich selbst wahr). */
class FakeNode implements ShieldNode {
  isConnected = true;
  constructor(readonly parent: FakeNode | null = null) {}
  contains(other: ShieldNode | null): boolean {
    for (let n = other as FakeNode | null; n; n = n.parent) if (n === this) return true;
    return false;
  }
}

describe('shouldSwallow', () => {
  const root = new FakeNode();
  const board = new FakeNode(root);
  const card = new FakeNode(board);
  const cardText = new FakeNode(card);
  const route = new FakeNode(root);
  const chip = new FakeNode(route);

  const touched = (target: ShieldNode | null, endedAt: number) => ({ target, endedAt });

  it('ohne vorigen Tipp (Maus, Stift) nie', () => {
    expect(shouldSwallow(null, chip, 100)).toBe(false);
  });

  it('Klick auf ein Element des neuen Schirms kurz nach dem Tipp: verschluckt', () => {
    expect(shouldSwallow(touched(cardText, 1000), chip, 1003)).toBe(true);
  });

  it('Klick auf dasselbe Element, einen Vorfahren oder Nachfahren: geht durch (echter Tipp, Pressable onPress)', () => {
    expect(shouldSwallow(touched(card, 1000), card, 1003)).toBe(false);
    expect(shouldSwallow(touched(cardText, 1000), card, 1003)).toBe(false);
    expect(shouldSwallow(touched(card, 1000), cardText, 1003)).toBe(false);
  });

  it('berührtes Element verschwand aus dem DOM: alles in der Frist verschluckt', () => {
    const gone = new FakeNode(board);
    gone.isConnected = false;
    expect(shouldSwallow(touched(gone, 1000), board, 1010)).toBe(true);
  });

  it('nach Ablauf der Frist und solange der Finger liegt: nie', () => {
    expect(shouldSwallow(touched(cardText, 1000), chip, 1000 + GHOST_WINDOW_MS + 1)).toBe(false);
    expect(shouldSwallow(touched(cardText, Infinity), chip, 5000)).toBe(false);
  });

  it('Frist ist einstellbar; ohne Ereignisziel wird in der Frist verschluckt', () => {
    expect(shouldSwallow(touched(cardText, 1000), chip, 1200, 100)).toBe(false);
    expect(shouldSwallow(touched(cardText, 1000), null, 1010)).toBe(true);
    expect(shouldSwallow(touched(null, 1000), chip, 1010)).toBe(false);
  });
});

// R14-KA1-B8: the touch's pointerup ends the tap only while the touched node still hangs in the DOM
describe('endsTapAtPointerUp', () => {
  it('node replaced IN the pointerup (after the capture listener of the shield): the tap ends there, the click to the new node is swallowed', () => {
    const node = new FakeNode();
    const memory = { target: node as ShieldNode, endedAt: Infinity };
    // at the shield's pointerup the node is still connected – the app replaces it later in the same event
    expect(endsTapAtPointerUp(memory, 'touch')).toBe(true);
    memory.endedAt = 1000;
    node.isConnected = false;
    expect(shouldSwallow(memory, new FakeNode(), 1003)).toBe(true);
  });

  it('node replaced while the finger held (before the pointerup): the tap does not end there, the click goes through as before', () => {
    const node = new FakeNode();
    node.isConnected = false; // e.g. the checkbox's symbol path, swapped during a 400-ms hold
    const memory = { target: node as ShieldNode, endedAt: Infinity };
    expect(endsTapAtPointerUp(memory, 'touch')).toBe(false);
    // its touchend goes to the detached node and never reaches the window: endedAt stays open, nothing is swallowed
    expect(shouldSwallow(memory, new FakeNode(), 1003)).toBe(false);
  });

  it('mouse and pen never end a tap; without a touch nothing to end', () => {
    const memory = { target: new FakeNode() as ShieldNode, endedAt: Infinity };
    expect(endsTapAtPointerUp(memory, 'mouse')).toBe(false);
    expect(endsTapAtPointerUp(memory, 'pen')).toBe(false);
    expect(endsTapAtPointerUp(null, 'touch')).toBe(false);
    expect(endsTapAtPointerUp({ target: null, endedAt: Infinity }, 'touch')).toBe(false);
  });
});
