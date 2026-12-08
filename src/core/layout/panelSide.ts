// The side of the element panel per view as a choice of the device (r13-kl1, Auftrag runde13-los-m Paket KL1, KL1-E1 to E4; Robin
// N125 V481: „standard positionierung detailansicht wochenboard bitte schon noch links. bzw finde ich die einstellung garnicht.“).
// The defaults and the rule are core/layout/breakpoints (PANEL_SIDE_DEFAULTS, sideEdge); here the flag store's keys and values (one
// key per view, `view.panelSide.<view>`, value 'left' or 'right'; absent or anything else = the default), the start value from
// the flag and the test switch (src/dev/panelSideSwitch.ts), and the names the menu „Ansicht“ and Einstellungen › Darstellung
// show. Never exported, never synced, no field in Settings (that would lift the sync schema): src/ui/state/panelSidePref.ts reads
// it once at the start. Below 768 px the details are a route – the choice has no effect there (KL1-E4).
// Pure TypeScript, deterministic.

import { PANEL_SIDE_DEFAULTS, PANEL_SIDE_VIEWS, type PanelSides, type PanelSideView, type SideEdge } from './breakpoints';

/** The flag store's key of `view`'s choice. */
export function panelSideFlag(view: PanelSideView): string {
  return `view.panelSide.${view}`;
}

/** A stored or switched value → the side, or undefined when it names none (then the default holds). */
export function sideOf(raw: unknown): SideEdge | undefined {
  if (raw === 'left' || raw === 'links') return 'left';
  if (raw === 'right' || raw === 'rechts') return 'right';
  return undefined;
}

/** The stored flag of `view` → its side (absent or invalid: the default, PANEL_SIDE_DEFAULTS). */
export function panelSideFromFlag(raw: string | undefined, view: PanelSideView): SideEdge {
  return (raw === 'left' || raw === 'right' ? raw : undefined) ?? PANEL_SIDE_DEFAULTS[view];
}

/** The value to store for a side. */
export function panelSideFlagValue(edge: SideEdge): string {
  return edge;
}

/** The start value of `view`: `own` = the device chose it (its flag is valid – it is written again after a rebuild). */
export interface PanelSideStart {
  edge: SideEdge;
  own: boolean;
}

/**
 * Start value of `view`: the device's own choice (a valid flag) first, then the test switch's value for the view, then the default
 * – a choice made in the app wins over the switch, also after a reload.
 */
export function panelSideStart(raw: string | undefined, forced: PanelSides | null, view: PanelSideView): PanelSideStart {
  if (raw === 'left' || raw === 'right') return { edge: raw, own: true };
  return { edge: forced?.[view] ?? PANEL_SIDE_DEFAULTS[view], own: false };
}

const VIEW_NAMES: Readonly<Record<string, PanelSideView>> = { board: 'board', calendar: 'calendar', kalender: 'calendar', canvas: 'canvas', pinnwand: 'canvas', dayplan: 'dayplan', tagesplan: 'dayplan' };

/**
 * The test switch's value (`__APP_PANEL_SIDE__`, an object per view – `{ board: 'right' }`, German names allowed: `{ kalender:
 * 'links' }`) → the sides it names, or null when it names none. Unknown views and values are left out.
 */
export function panelSidesFrom(value: unknown): PanelSides | null {
  if (!value || typeof value !== 'object') return null;
  const out: Partial<Record<PanelSideView, SideEdge>> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    const view = VIEW_NAMES[key.toLowerCase()];
    const edge = sideOf(typeof raw === 'string' ? raw.toLowerCase() : raw);
    if (view && edge) out[view] = edge;
  }
  return Object.keys(out).length ? out : null;
}

/** The head of the group in the menu „Ansicht“ and the words of its two rows and of the settings' segments. */
export const PANEL_SIDE_TITLE = 'Details';
export const SIDE_LABEL: Readonly<Record<SideEdge, string>> = { left: 'Links', right: 'Rechts' };

/** The rows in Einstellungen › Darstellung (KL1-E2); r14-tp2 (TP-E10) the day plan's, shown only while it is live (TP-E2). */
export const PANEL_SIDE_SETTING: Readonly<Record<PanelSideView, string>> = {
  board: 'Details im Wochenboard',
  calendar: 'Details im Kalender',
  canvas: 'Details auf der Pinnwand',
  dayplan: 'Details im Tagesplan',
};

/**
 * r14-tp2 (TP-E2): the views whose side Einstellungen › Darstellung offers – the day plan's only while it is live (`DAYPLAN_LIVE`);
 * with the page of 1.0 it has no details.
 */
export function panelSideSettingViews(live: boolean): readonly PanelSideView[] {
  return PANEL_SIDE_VIEWS.filter((view) => live || view !== 'dayplan');
}

/** The hint of those rows below 768 px, where the details are a page of their own (KL1-E4). */
export const PANEL_SIDE_PHONE_HINT = 'Wirkt ab 768 px Breite';

/**
 * R14-FO-B3/G5 (r14-fo, E11): the limit a setting of the wide window waits for, named after the one the window falls under
 * (phoneLayoutLimits) – narrower than 768 px `narrowWords` (the phone upright: as before), only lower than 500 px (the iPhone
 * across, a low desktop window) „500 px Höhe“, both „<narrowWords> und 500 px Höhe“. At 844 × 390 „Wirkt ab 768 px Breite“ was
 * wrong: the window is wider, its height holds the phone's operation.
 */
export function phoneLimitWords(limits: { narrow: boolean; low: boolean }, narrowWords = '768 px Breite'): string {
  if (limits.narrow && limits.low) return `${narrowWords} und 500 px Höhe`;
  return limits.low ? '500 px Höhe' : narrowWords;
}

/** The hint of the details' side rows in the phone's operation: PANEL_SIDE_PHONE_HINT where the width alone holds it. */
export function panelSidePhoneHint(limits: { narrow: boolean; low: boolean }): string {
  return limits.low ? `Wirkt ab ${phoneLimitWords(limits)}` : PANEL_SIDE_PHONE_HINT;
}
