// Hit-test guard for the component tests (r14-gf1, Auftrag runde14-1.0.1 Paket GF1 requirement 4; for GF5 and every later
// package): can a control be hit at rest on iOS? UIKit takes a view whose alpha is below 0.01 out of the hit test, and with it
// its whole subtree (UIView hitTest(_:with:)); React Native takes a subtree out with pointerEvents 'none', the children with
// 'box-only' and the view itself with 'box-none'; display 'none' draws nothing. Diagnosis N214-2 (.werkstatt/r16/diagnose/
// SYNTHESE.md): the board's „+ Aufgabe / + Termin“ rested natively at opacity 0 – the lower 43 of 72 px of an empty cell were
// dead on the iPad while Chrome hit them. Jest renders the native tree (jest-expo, iOS) with the mocked Reanimated computing each
// animated style once, so opacity and pointerEvents at rest are in the props.
//
//   expectHitTestable(screen.getByRole('button', { name: '+ Aufgabe' }));
//   expectHitTestable(node, { allow: [{ where: (i) => i.props.testID === 'scrim', grund: '…' }] });  // only with a reason

import { expect } from '@jest/globals';
import { StyleSheet } from 'react-native';

/** The part of a rendered instance (RNTL / react-test-renderer) the guard reads. */
export interface HitNode {
  type: unknown;
  props: Record<string, unknown>;
  parent: HitNode | null;
}

/** An exception for one ancestor (or the control itself), always with its reason. */
export interface HitAllow {
  where: (node: HitNode) => boolean;
  grund: string;
}

export interface HitBlocker {
  /** 0 = the control itself, 1 = its parent host view, … */
  depth: number;
  type: string;
  why: string;
}

const isHost = (n: HitNode) => typeof n.type === 'string';

function describe(n: HitNode): string {
  const id = n.props.testID ?? n.props.accessibilityLabel ?? n.props['aria-label'] ?? n.props.nativeID;
  return `${String(n.type)}${id ? ` „${String(id)}“` : ''}`;
}

/**
 * What keeps the control `node` out of the native hit test at rest: the control and each host ancestor with alpha below 0.01,
 * display 'none', or pointerEvents that take it out ('none' anywhere; 'box-none' on the control; 'box-only' on an ancestor).
 * pointerEvents is read from the prop and from the style (React Native 0.86 accepts both).
 */
export function hitTestBlockers(node: HitNode, allow: readonly HitAllow[] = []): HitBlocker[] {
  const out: HitBlocker[] = [];
  let depth = 0;
  for (let n: HitNode | null = node; n; n = n.parent) {
    if (!isHost(n)) continue;
    const style = (StyleSheet.flatten(n.props.style as never) ?? {}) as { opacity?: unknown; display?: unknown; pointerEvents?: unknown };
    const pe = n.props.pointerEvents ?? style.pointerEvents;
    const reasons: string[] = [];
    if (typeof style.opacity === 'number' && style.opacity < 0.01) reasons.push(`opacity ${style.opacity} (iOS: alpha < 0,01 fällt aus dem Hit-Test)`);
    if (style.display === 'none') reasons.push('display none');
    if (pe === 'none') reasons.push('pointerEvents none');
    if (depth === 0 && pe === 'box-none') reasons.push('pointerEvents box-none am Knopf selbst');
    if (depth > 0 && pe === 'box-only') reasons.push('pointerEvents box-only an einem Vorfahren');
    if (reasons.length && !allow.some((a) => a.where(n))) for (const why of reasons) out.push({ depth, type: describe(n), why });
    depth += 1;
  }
  return out;
}

/** Fails with the list of blockers when the control cannot be hit at rest (exceptions only through `allow`, each with a reason). */
export function expectHitTestable(node: HitNode, opts: { allow?: readonly HitAllow[] } = {}): void {
  for (const a of opts.allow ?? []) expect(a.grund.trim().length).toBeGreaterThan(0);
  const blockers = hitTestBlockers(node, opts.allow);
  expect(blockers.map((b) => `${b.depth === 0 ? 'Knopf' : `Vorfahr ${b.depth}`} ${b.type}: ${b.why}`)).toEqual([]);
}
