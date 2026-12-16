// The signs of a chosen element (r14-ma1, E52; rules and reasons in core/layout/choiceSign.ts): its ring and, chosen together with
// others, the strong left edge. One source for the board's card, the phone's card, the calendar's block and the tray's chip.
// - selectionRing: a style – one outline of 2 px on the element's edge (react-native-web and React Native's new architecture draw
//   `outline*` around the rounded border box, outside the element's own `overflow: hidden`, without any layout).
// - ChoiceEdge: a layer over the whole element, as round as it, that shows only the 4 px at its left – no target, no name for
//   assistive tech (the element says „ausgewählt“), no room. Over the element and not inside its border: there a thin line of the
//   element's own colours showed between border and layer at 125 and 150 % (measured, docs/nachweise/runde14/r14-ma1).
// - ringedMark: web only – the element that takes the focus says that it is ringed; its focus ring then joins the ring to one
//   (src/app/_layout.tsx) instead of standing around it as a second one (Enter or Esc in an open title gives the focus back to it).

import { Platform, StyleSheet, View, type ViewStyle } from 'react-native';

import { CHOICE_EDGE, CHOICE_EDGE_GAP, SELECT_RING } from '@/core/layout/choiceSign';
import type { Theme } from '@/ui/theme/useTheme';

/** The ring of a chosen element in `color` (`theme.c.accent`). */
export function selectionRing(color: string): ViewStyle {
  return { outlineStyle: 'solid', outlineWidth: SELECT_RING.width, outlineOffset: SELECT_RING.offset, outlineColor: color };
}

/**
 * Web: `data-ringed` on the focusable element of a chosen card, block or chip (see the head). `emptyPlace`: the element is pulled and
 * this is the place it left – no ring there at all, neither the choice's nor the focus's (Sammelrunde Los 1.0.2-D, R14-MA1-B1).
 */
export function ringedMark(ringed: boolean, emptyPlace = false): { ringed?: string; emptyplace?: string } {
  if (emptyPlace) return { emptyplace: '1' };
  return ringed ? { ringed: '1' } : {};
}

export interface ChoiceEdgeProps {
  theme: Theme;
  /** The element's outer radius. */
  radius: number;
}

/** The strong left edge – a child of the view that is exactly as large as the element, after the element. */
export function ChoiceEdge({ theme, radius }: ChoiceEdgeProps) {
  const gap = CHOICE_EDGE_GAP[theme.name];
  return (
    <View
      testID="choice-edge"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.layer, { borderRadius: radius }]}
      {...(Platform.OS === 'web' ? ({ 'aria-hidden': true, dataSet: { choiceedge: '1' } } as object) : null)}
    >
      <View style={[styles.bar, { width: CHOICE_EDGE + gap, backgroundColor: theme.c.accent, borderRightWidth: gap, borderRightColor: theme.c.surface }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  // pointerEvents as a style (RN-Web deprecates the prop, Plan §6.7 Nr. 9): no press ever stops here
  layer: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, overflow: 'hidden', pointerEvents: 'none' },
  bar: { position: 'absolute', left: 0, top: 0, bottom: 0, pointerEvents: 'none' },
});
