// The day plan's way back (r14-tp2, Auftrag runde14-1.1-tagesplan TP-E2; Robin N291 „dann direkt die implementierte Editor- und
// Tagesplan einfügen in das Gesamtkonzept“, N300 „direkt Version 1.1 anstreben“): the day plan is a fixed part of 1.1 – no second
// version, no switch for Robin, nowhere the word „Beta“. One constant is the way back: `false` brings back the page of 1.0 with its
// disabled menu „Ansicht“ (DayPlanPage), hides the row „Details im Tagesplan“ in Einstellungen › Darstellung and (TP8) the ways from
// the other views. Nothing is stored for the day plan beyond the four device flags of its details (TP-E3), so switching back loses
// nothing. The constant and the old page go in 1.1.1. Every reader asks it at render time (tests/components/dayplanLive.test.tsx
// flips it). Pure TypeScript.

/** The day plan of 1.1 is live (true) – false: the page „kommt später“ of 1.0. */
// release/1.0.9 only (Robin N360): the day plan is not finished yet, this version shows the page of 1.0.
export const DAYPLAN_LIVE: boolean = false;
