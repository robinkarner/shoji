// The jump to a section of a scrolled page (r14-gf17, Navigation N9: `/settings?abschnitt=spalten` opens the settings at
// „Spalten“; the hook useSectionJump in src/app/settings.tsx). The page scrolls to the section once its place is known and again
// while it still settles (a section above grows, the content grows) – until a scroll leaves the jump's place: the person's own.
// Nacharbeit Abnahme Los 1.0.1 (menue-wege-texte, iPad, red under load): a jump that the content's end held short (scroll 1172)
// was followed by its own scroll event only after the content had grown by 28 px – read with the new size the offset was no
// longer at the end, counted as the person's scroll, and the page stayed 28 px short of „Spalten“. So the offset a jump itself
// reached (jumpEnd, with the sizes known when it scrolled) counts as the jump's, not only the target and the current end.
// Pure TypeScript, deterministic.

/** Tolerance of an offset in px (fractional pixels of the scroll position). */
const NEAR_PX = 1;

/**
 * Where a jump to `target` ends: the content's end holds it short (`contentHeight − viewHeight`), never below 0. Unknown sizes
 * (no layout yet): null.
 */
export function jumpEnd(target: number, contentHeight: number | null, viewHeight: number | null): number | null {
  if (contentHeight === null || viewHeight === null) return null;
  return Math.max(0, Math.min(target, contentHeight - viewHeight));
}

export interface JumpScrollInput {
  /** The scroll offset the event reports. */
  offset: number;
  /** The jump's target (the section's place in the content). */
  target: number;
  /** Where the last jump itself ended (jumpEnd when it scrolled; null: not known). */
  reached: number | null;
  /** The content's and the view's height as the event reports them. */
  contentHeight: number;
  viewHeight: number;
}

/**
 * True when a scroll leaves the jump's place – the person's own scroll, after which the page no longer jumps. Not when the offset
 * is the target, the place the jump reached, or short of the target at the content's current end (the end holds it short).
 */
export function leavesJump({ offset, target, reached, contentHeight, viewHeight }: JumpScrollInput): boolean {
  if (Math.abs(offset - target) <= NEAR_PX) return false;
  if (reached !== null && Math.abs(offset - reached) <= NEAR_PX) return false;
  const atEnd = offset < target && offset >= contentHeight - viewHeight - NEAR_PX;
  return !atEnd;
}
