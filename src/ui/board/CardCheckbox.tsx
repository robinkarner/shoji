// Interactive checkbox over a board card, a phone card or the pinboard's item card (r12s/p04, N038 Punkt 1): always there,
// at the right in the vertical middle of the card at every height (r12fs/fs7, N056 Punkt 1) – centred by flex layout:
// the clip box spans the card's height, the hit area is its centred child and the circle the hit area's centred child, so it
// follows the card's height (SharedValues on the board, the pinboard's own) without a measurement and without a React render.
// It is a sibling of the card's gesture area, not part of it – a press on it never reaches the card's pan or tap: no
// drag, no selection, no double-tap count (req. 2, by construction instead of a hit test in the worklet). It is not inside the
// card's button either (invalid HTML, hidden from screen readers). Hit area 26 px with a mouse, 44 px at touch (controlSize),
// inside the right 45 % of the card (core/layout/cardCheckbox.ts): the middle stays the card's own target (select, open, the hold
// that lifts it). Narrow cards get a narrower area there; clipped by layout, no measurement, no work per frame – but the clip box is
// never narrower than the ring and the air beside it (checkboxClipMinWidth, P11-B3: at a 150-px column it cut the ring). r14-ks
// (E22): the same place in every input mode – the mobile web's grip beside it is gone. A compact card at touch is
// 32 px tall: the area reaches out by half the card gap (4 px) above and below it (`overhang`, P04-B2, B7), like hitSlop,
// which RN-Web ignores.
// Web touch: a swipe that starts on the checkbox behaves like one on the card body (touch-action pan-y: the board scrolls
// vertically, a sideways swipe is no browser gesture – with `manipulation` Chrome went back in history, P04-B1). While the board
// scrolls sideways (r12s/p11, P11-B11; since r14-gl1 by the board's rule, `grip`) both axes, like the body: the swipe scrolls the board, the browser cancels the press – no
// toggle –, and the edge guard in Board.tsx keeps the swipe from the browser's back gesture (at an end the scroll area allows only
// the direction that scrolls; `overscroll-behavior-x: contain` alone did not, P11-B15).
// r13-u6 (U-E10): an appointment shows the quiet calendar sign (EventMark) at the circle's place instead – the same clip box and
// the same box, so it stands exactly where the circle stood; it takes no press (pointerEvents none down the whole branch): a press
// there reaches the card beneath (select, drag, menu), as on the card's body.
// r13-u8 (U8 requirement 2): an open task of a project column shows the arrow down in the ring (Checkbox `advance`): the press moves
// it into the next stage; in the last stage the check (its press opens it again, back into its stage). Same box, same title width.

import { memo, useCallback } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import type { Id } from '@/core/domain/types';
import { CARD_CHECKBOX_HIT_MOUSE, cardCheckboxGeometry, checkboxClipMinWidth } from '@/core/layout/cardCheckbox';
import type { Density } from '@/core/layout/density';
import { Checkbox } from '@/ui/common/Checkbox';
import { useRoutineCircle } from '@/ui/state/routineView';
import { EventMark } from '@/ui/common/EventMark';
import { controlSize } from '@/ui/common/IconButton';
import type { Theme } from '@/ui/theme/useTheme';

import { SIDEWAYS_TOUCH_DATA } from './boardTouch';
import { toggleDoneFromView } from './cardTap';
import { useStageAdvance } from './stageArrow';

export interface CardCheckboxProps {
  itemId: Id;
  /** The item's title: the checkbox's accessible description (its name stays „Erledigt“, P04-B3). */
  title: string;
  done: boolean;
  theme: Theme;
  density: Density;
  /** Touch input (native, mobile web): 44-px hit area. */
  touch: boolean;
  /**
   * Mobile web on the board (r12s/p11, P11-B11): while the board scrolls sideways a swipe here scrolls in both axes, as on the card
   * body – since r14-gl1 by the mark SIDEWAYS_TOUCH_DATA and the board's rule (boardTouch.ts), not by a prop that changes.
   */
  grip?: boolean;
  /** The card keeps its hover while the pointer is on its checkbox. */
  onHoverChange?: (hovered: boolean) => void;
  /** An appointment (r13-u6): the quiet calendar sign instead of the circle, never a target. */
  event?: boolean;
}

function CardCheckboxImpl({ itemId, title, done, theme, density, touch, grip = false, onHoverChange, event = false }: CardCheckboxProps) {
  const g = cardCheckboxGeometry(density, controlSize(CARD_CHECKBOX_HIT_MOUSE, touch));
  const onToggle = useCallback(() => toggleDoneFromView(itemId), [itemId]);
  // r13-u8: the arrow while the card is an open task of a project column (a primitive underneath: only this card renders)
  const advance = useStageAdvance(itemId);
  // r13-w2 (W-E11): the week item of a routine with points (the pinboard's item card) – today due in its week: the circle
  // switches today and shows today's check; else it shows whether the week is done and takes no press (the card's tap)
  const circle = useRoutineCircle(itemId);
  if (circle?.mode === 'display') {
    return (
      <View style={[styles.half, styles.inert, { minWidth: checkboxClipMinWidth(g) }]}>
        <View style={[styles.hit, styles.inert, { marginRight: g.hit.right, width: g.hit.width, height: g.hit.height, paddingRight: g.visual.right - g.hit.right }]} {...(Platform.OS === 'web' ? { dataSet: { routinedisplay: itemId } } : {})}>
          <Checkbox checked={circle.done} theme={theme} size={g.visual.size} />
        </View>
      </View>
    );
  }
  const checked = circle ? circle.done : done;
  if (event) {
    return (
      // the circle's clip box and hit box, so the sign's middle is the circle's; nothing in it takes a press
      <View style={[styles.half, styles.inert, { minWidth: checkboxClipMinWidth(g) }]}>
        <View style={[styles.hit, styles.inert, { marginRight: g.hit.right, width: g.hit.width, height: g.hit.height, paddingRight: g.visual.right - g.hit.right }]}>
          <EventMark theme={theme} size={g.visual.size} dataSet={Platform.OS === 'web' ? { eventmark: itemId } : undefined} />
        </View>
      </View>
    );
  }
  // the clip box reaches out by the overhang on both sides, so its middle is the card's
  return (
    // never narrower than the ring and the air left of it (P11-B3: on a narrow touch card 45 % cut the ring)
    <View style={[styles.half, { minWidth: checkboxClipMinWidth(g) }, g.overhang > 0 ? { top: -g.overhang, bottom: -g.overhang } : null]}>
      <Checkbox
        checked={checked}
        theme={theme}
        size={g.visual.size}
        onToggle={onToggle}
        // the circle sits at the hit area's right end, `visual.right − hit.right` inside it, vertically in its middle
        hitStyle={[styles.hit, { marginRight: g.hit.right, width: g.hit.width, height: g.hit.height, paddingRight: g.visual.right - g.hit.right }]}
        onHoverChange={onHoverChange}
        touchAction="pan-y"
        description={title}
        dataSet={grip ? { checkfor: itemId, ...SIDEWAYS_TOUCH_DATA } : { checkfor: itemId }}
        advance={circle ? undefined : advance}
      />
    </View>
  );
}

export const CardCheckbox = memo(CardCheckboxImpl);

const styles = StyleSheet.create({
  // right of the card's middle: clips the hit area (a clipped part takes no touches) and lets everything else through; its one
  // child, the hit area, stands at the right end in the vertical middle (a wider area overflows to the left and is clipped)
  half: { position: 'absolute', top: 0, right: 0, bottom: 0, width: '45%', overflow: 'hidden', pointerEvents: 'box-none', justifyContent: 'center', alignItems: 'flex-end' },
  // never taller than the card plus its overhang; the circle at its right end, vertically centred
  hit: { maxHeight: '100%', flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center' },
  // the appointment's sign: no part of it takes a press (pointerEvents as a style, Plan §6.7 Nr. 9)
  inert: { pointerEvents: 'none' },
});
