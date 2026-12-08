import { describe, expect, it } from 'vitest';

import {
  HOLD_ACTIVATING,
  HOLD_DONE,
  HOLD_END_RAN,
  HOLD_FINAL_RAN,
  HOLD_GONE,
  HOLD_HELD,
  HOLD_HOLD_DOWN,
  HOLD_LOOK_GONE,
  HOLD_LOOK_SILENT,
  HOLD_PAN_DONE,
  HOLD_PAN_DOWN,
  HOLD_REFUSED,
  HOLD_SLOP,
  HOLD_TAKEN,
  beyondHoldSlop,
  failsBeforeHold,
  holdLiftOpen,
  holdLookDelay,
  holdMayLift,
  holdNetLook,
  holdReleases,
  panFailsAfterNet,
  panFinalizeWaits,
  panMayActivate,
  partnerHadDown,
} from '@/core/physics/holdPress';
import { afterGone, afterSilence, LIFT_NET, NET_CANCEL, NET_KEEP, NET_REARM, staleOnPress } from '@/core/physics/liftNet';

describe('lift net (r14-gf2, GF2 requirement 1)', () => {
  it('a press ends an active lift whose finger has gone, never one whose finger is down', () => {
    expect(staleOnPress(true, 3, 3)).toBe(true);
    expect(staleOnPress(true, 3, 0)).toBe(false);
    // the finger of an earlier lift left – not this one's
    expect(staleOnPress(true, 3, 2)).toBe(false);
    // no own lift active (ended, or another controller's drag)
    expect(staleOnPress(false, 3, 3)).toBe(false);
    expect(staleOnPress(true, 0, 0)).toBe(false);
  });

  it('after the grace a lift whose finger left without an end is cancelled; an ended or newer lift is left alone', () => {
    expect(afterGone(true, 5, 5, 5)).toBe(NET_CANCEL);
    // the end came (the drag drops or springs home)
    expect(afterGone(false, 5, 5, 5)).toBe(NET_KEEP);
    // a newer lift began meanwhile
    expect(afterGone(true, 6, 0, 5)).toBe(NET_KEEP);
    expect(afterGone(true, 6, 6, 5)).toBe(NET_KEEP);
    expect(afterGone(true, 0, 0, 0)).toBe(NET_KEEP);
  });

  it('a silent lift is cancelled, a lift with events is looked at again, a moved or newer one is left alone', () => {
    expect(afterSilence(true, 2, 2, 7, 7)).toBe(NET_CANCEL);
    expect(afterSilence(true, 2, 2, 9, 7)).toBe(NET_REARM);
    expect(afterSilence(false, 2, 2, 7, 7)).toBe(NET_KEEP);
    expect(afterSilence(true, 3, 2, 7, 7)).toBe(NET_KEEP);
  });

  it('keeps its times with their reasons: the grace well under a second, the silence far beyond a pause in a drag', () => {
    expect(LIFT_NET.goneGraceMs).toBeGreaterThanOrEqual(200);
    expect(LIFT_NET.goneGraceMs).toBeLessThan(1000);
    expect(LIFT_NET.silentMs).toBeGreaterThanOrEqual(5000);
  });
});

describe('hold press rules (r14-gf2, GF2 requirement 2)', () => {
  it('fails beyond 10 pt before the hold, as activateAfterLongPress did on iOS', () => {
    expect(HOLD_SLOP).toBe(10);
    expect(beyondHoldSlop(6, 8)).toBe(false);
    expect(beyondHoldSlop(6, 8.1)).toBe(true);
    expect(failsBeforeHold(HOLD_PAN_DOWN, 0, 11)).toBe(true);
    // after the hold movement is the drag
    expect(failsBeforeHold(HOLD_PAN_DOWN | HOLD_HELD, 0, 40)).toBe(false);
  });

  it('never lifts once the pan failed or was cancelled', () => {
    expect(holdMayLift(0)).toBe(true);
    expect(holdMayLift(HOLD_PAN_DONE)).toBe(false);
  });

  it('asks the pan to activate once after the hold, never before it or after the pan finished', () => {
    expect(panMayActivate(HOLD_HELD)).toBe(true);
    expect(panMayActivate(0)).toBe(false);
    expect(panMayActivate(HOLD_HELD | HOLD_ACTIVATING)).toBe(false);
    expect(panMayActivate(HOLD_HELD | HOLD_TAKEN)).toBe(false);
    expect(panMayActivate(HOLD_HELD | HOLD_PAN_DONE)).toBe(false);
  });

  it('the hold releases a lift the pan never took over; the pan finalizes after it', () => {
    expect(holdReleases(HOLD_HELD)).toBe(true);
    expect(holdReleases(HOLD_HELD | HOLD_TAKEN)).toBe(false);
    expect(holdReleases(0)).toBe(false);
    // the net ended it already
    expect(holdReleases(HOLD_HELD | HOLD_END_RAN)).toBe(false);
    expect(panFinalizeWaits(HOLD_HELD)).toBe(true);
    expect(panFinalizeWaits(HOLD_HELD | HOLD_DONE)).toBe(false);
    expect(panFinalizeWaits(HOLD_HELD | HOLD_TAKEN)).toBe(false);
  });

  it('the press’s first finger: the partner that had it already keeps the press; the own first finger again is a new press', () => {
    expect(partnerHadDown(HOLD_PAN_DOWN, HOLD_HOLD_DOWN, HOLD_PAN_DOWN)).toBe(true);
    expect(partnerHadDown(HOLD_HOLD_DOWN | HOLD_PAN_DONE | HOLD_REFUSED, HOLD_PAN_DOWN, HOLD_HOLD_DOWN)).toBe(true);
    // both had the previous press's first finger: a new press
    expect(partnerHadDown(HOLD_PAN_DOWN | HOLD_HOLD_DOWN | HOLD_HELD, HOLD_PAN_DOWN, HOLD_HOLD_DOWN)).toBe(false);
    expect(partnerHadDown(HOLD_PAN_DOWN, HOLD_PAN_DOWN, HOLD_HOLD_DOWN)).toBe(false);
    expect(partnerHadDown(0, HOLD_PAN_DOWN, HOLD_HOLD_DOWN)).toBe(false);
  });

  it('a refused press never lifts; before a seen first finger nothing fails on movement; after the net the pan fails', () => {
    expect(holdMayLift(HOLD_REFUSED)).toBe(false);
    expect(failsBeforeHold(0, 0, 40)).toBe(false);
    expect(failsBeforeHold(HOLD_HOLD_DOWN, 0, 40)).toBe(true);
    expect(panFailsAfterNet(HOLD_HELD | HOLD_END_RAN | HOLD_FINAL_RAN)).toBe(true);
    expect(panFailsAfterNet(HOLD_HELD | HOLD_TAKEN | HOLD_FINAL_RAN)).toBe(false);
    expect(panFailsAfterNet(HOLD_HELD)).toBe(false);
    expect(panMayActivate(HOLD_HELD | HOLD_END_RAN)).toBe(false);
  });

  it('the gesture’s net: gone and no end → cancel; silent and never taken over → cancel; events → look again; ended or another press → keep', () => {
    const lifted = HOLD_PAN_DOWN | HOLD_HOLD_DOWN | HOLD_HELD;
    expect(holdLiftOpen(lifted)).toBe(true);
    expect(holdLiftOpen(lifted | HOLD_END_RAN)).toBe(true);
    expect(holdLiftOpen(lifted | HOLD_FINAL_RAN)).toBe(false);
    expect(holdNetLook(lifted | HOLD_GONE, 3, 3, HOLD_LOOK_GONE, 9, 0)).toBe(NET_CANCEL);
    expect(holdNetLook(lifted, 3, 3, HOLD_LOOK_GONE, 9, 0)).toBe(NET_KEEP);
    expect(holdNetLook(lifted | HOLD_GONE | HOLD_FINAL_RAN, 3, 3, HOLD_LOOK_GONE, 9, 0)).toBe(NET_KEEP);
    expect(holdNetLook(lifted | HOLD_GONE, 4, 3, HOLD_LOOK_GONE, 9, 0)).toBe(NET_KEEP);
    expect(holdNetLook(lifted, 3, 3, HOLD_LOOK_SILENT, 7, 7)).toBe(NET_CANCEL);
    expect(holdNetLook(lifted, 3, 3, HOLD_LOOK_SILENT, 8, 7)).toBe(NET_REARM);
    expect(holdNetLook(lifted | HOLD_TAKEN, 3, 3, HOLD_LOOK_SILENT, 7, 7)).toBe(NET_KEEP);
    expect(holdLookDelay(HOLD_LOOK_GONE)).toBe(LIFT_NET.goneGraceMs);
    expect(holdLookDelay(HOLD_LOOK_SILENT)).toBe(LIFT_NET.silentMs);
  });
});
