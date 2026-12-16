// Native: no DOM to listen at. The second tap of a double tap after the view glided (r12s/p08) is caught per target instead:
// a tap on free space of the board (WeekRow.freeTap → cardTap.freeTapCompletesDoubleTap) and the shield of the details
// (Inspector, first DOUBLE_TAP_MS after the mount). The web variant stands in secondTapGuard.web.ts.

export function useSecondTapGuard(): void {}
