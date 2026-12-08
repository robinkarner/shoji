// One height for the details' controls (r14-gf8 Nachbesserung, R14-GF8-G1 and G2; GEMEINSAM „Gestaltung“ G1: in a bar one height
// per rank, two switches on one screen alike): with a mouse every switch, chip, field and date button of the details' rows is
// DETAILS_ROW_H high – the field rows (Inspector FIELD_HEIGHT), the week stepper, „Zeit“ with its switch, clock fields and durations,
// „Wiederholen“ with its editor and goal. At the touch the time and repeat controls are 44 (D7) – the face as high as its target,
// so a chip beside a field or between switches is never smaller than they are (before: chips 28 or 32 beside fields of 44).

import { controlSize } from '@/ui/common/IconButton';
import { TOUCH_TARGET_MIN } from '@/ui/state/density';

/** Visible height of a details control with a mouse. */
export const DETAILS_ROW_H = 32;

/** Buttons of the details' head with a mouse (44 at the touch, controlSize), the content's side padding, the done circle's diameter. */
export const DETAILS_HEAD_BTN = 32;
export const DETAILS_PAD = 16;
export const DETAILS_DONE = 20;

/**
 * The right padding of the details' head (r13-g8, G8-E4): the X's centre over the done circle's below it. r14-bf (P17): one source for
 * the item's details and the image's on the pinboard.
 */
export function detailsHeadPadRight(touch: boolean): number {
  return DETAILS_PAD + DETAILS_DONE / 2 - controlSize(DETAILS_HEAD_BTN, touch) / 2;
}

/** Visible height of a time or repeat control of the details: 32 with a mouse, 44 at the touch. */
export function detailsRowHeight(touch: boolean): number {
  return touch ? TOUCH_TARGET_MIN : DETAILS_ROW_H;
}
