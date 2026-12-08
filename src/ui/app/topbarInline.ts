// A view's own part in the phone's bar (r14-ka1, requirement 7; Robin N224 „Das Problem heute sieht man quer vom Kalender nichts.“,
// N235 Ansatz A, Attrappe 844 × 390): lower than 500 px the phone's bar and the calendar's head stand in ONE row – the view switcher,
// the calendar's KW title, „Heute“ and Tag | 3 Tage | Woche, then the bar's tools. The calendar hands its part here (a small store
// per view, no context: the bar is the view shell's sibling of the calendar), the bar draws it between switcher and tools
// (Topbar). A part changes only with what it shows (week, view, title width), never per frame or while dragging.
// r14-ka2 (requirement 2, E15; Attrappe A 390 × 844 and 844 × 390): a view's LEAD stands left of the switcher – the calendar's tray
// handle in the phone's operation („▥ 22“, TrayToggle), with its width so the bar can reckon the switcher's name beside it.

import type { ReactNode } from 'react';
import { create } from 'zustand';

import type { ViewKey } from '@/core/domain/types';

/** A view's lead in the phone's bar and the width it takes (with its gap to the switcher). */
export interface TopbarLead {
  node: ReactNode;
  /** The most it takes with its gap – the bar reckons the switcher's name with it. */
  width: number;
  /** Nachbesserung r14-ka2 (R14-KA2-G3): the gap after the lead's own face – the switcher follows it, whatever the face's width. */
  gap: number;
}

interface TopbarInlineState {
  parts: Partial<Record<ViewKey, ReactNode>>;
  leads: Partial<Record<ViewKey, TopbarLead>>;
}

/** The parts the views hand to the phone's bar (absent: the bar shows only its own). */
export const useTopbarInline = create<TopbarInlineState>(() => ({ parts: {}, leads: {} }));

/** Set (or with null take back) `view`'s part of the phone's bar. */
export function setTopbarInline(view: ViewKey, node: ReactNode | null): void {
  const { parts } = useTopbarInline.getState();
  if ((parts[view] ?? null) === node) return;
  const next = { ...parts };
  if (node === null) delete next[view];
  else next[view] = node;
  useTopbarInline.setState({ parts: next });
}

/** Set (or with null take back) `view`'s lead left of the phone's switcher. */
export function setTopbarLead(view: ViewKey, lead: TopbarLead | null): void {
  const { leads } = useTopbarInline.getState();
  const cur = leads[view];
  if (cur === lead || (cur && lead && cur.node === lead.node && cur.width === lead.width && cur.gap === lead.gap) || (!cur && !lead)) return;
  const next = { ...leads };
  if (lead === null) delete next[view];
  else next[view] = lead;
  useTopbarInline.setState({ leads: next });
}
