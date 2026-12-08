// The time-range sections opened over the bands („+ n weitere“, Plan §6.4 R22) – per date the one open section and the height its
// card has (r13-kd6b, R13-KD6B-B4). One store for the day column, which draws the card, and for the lists' plan (sectionPacks.ts),
// which makes the open section a pack of all its blocks and publishes the card as the drag's hit area over the bands below it. A
// day column subscribes to its own date's id only: opening one renders that day, a new height renders nothing.

import { create } from 'zustand';

import type { Id, IsoDate } from '@/core/domain/types';

export interface OpenSection {
  id: Id;
  /** The card's height in px (its layout; 0 until it is laid out). */
  height: number;
}

export const useOpenSections = create<{ open: Readonly<Record<IsoDate, OpenSection>> }>(() => ({ open: {} }));

/** Open section `id` of `date` (null closes it). */
export function setOpenSection(date: IsoDate, id: Id | null): void {
  const cur = useOpenSections.getState().open;
  if (id === null) {
    if (!(date in cur)) return;
    const next = { ...cur };
    delete next[date];
    useOpenSections.setState({ open: next });
    return;
  }
  if (cur[date]?.id === id) return;
  useOpenSections.setState({ open: { ...cur, [date]: { id, height: 0 } } });
}

/** The open card of section `id` on `date` was laid out `height` px tall. */
export function setOpenSectionHeight(date: IsoDate, id: Id, height: number): void {
  const cur = useOpenSections.getState().open;
  const o = cur[date];
  if (!o || o.id !== id || o.height === height) return;
  useOpenSections.setState({ open: { ...cur, [date]: { id, height } } });
}
