// The day the day plan shows (r14-tp2, Auftrag runde14-1.1-tagesplan Paket TP2, TP-E9): it opens on today; a chosen day stays over
// a switch of the view until the app starts again (a small store, memory only – never saved, TP-E3); over midnight it follows when
// today was shown (core/dayplan/dayHead chosenDay: null = today). The shared week of board and calendar (E5) does not touch it. A jump
// with a date (TP8) names the day in the address as ?tag=JJJJ-MM-TT – a new value shows that day, an invalid one counts as nothing;
// stepping to another day afterwards drops the parameter, so the address never claims a day that is not shown.
// Taken from the prototype's DayBody (Zweig varianten/tagesplan, 5399ce25): the reading of ?tag= – corrected: a real date only, set
// before the paint (layout effect, no frame of today first), the day kept for the session instead of the component's state (a
// remount after an error page lost it).

import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useLayoutEffect, useRef } from 'react';
import { create } from 'zustand';

import { chosenDay, dayFromAddress, shownDay } from '@/core/dayplan/dayHead';
import type { IsoDate } from '@/core/domain/types';
import { useAppStore } from '@/ui/state/appStore';

interface DayPlanDayState {
  /** The chosen day; null = today (it follows the day clock). */
  chosen: IsoDate | null;
}

/** The session's day of the day plan. */
export const useDayPlanDay = create<DayPlanDayState>(() => ({ chosen: null }));

/** Hook: the day shown – one date string, so a component renders only when the day changes. */
export function useShownDay(): IsoDate {
  const today = useAppStore((s) => s.today);
  const chosen = useDayPlanDay((s) => s.chosen);
  return shownDay(chosen, today);
}

/** The day shown now (readers at an event, the menu's count). */
export function shownDayNow(): IsoDate {
  return shownDay(useDayPlanDay.getState().chosen, useAppStore.getState().today);
}

/** Shows `day` (today: the day plan follows the day clock again). */
export function showDay(day: IsoDate): void {
  const next = chosenDay(day, useAppStore.getState().today);
  if (useDayPlanDay.getState().chosen !== next) useDayPlanDay.setState({ chosen: next });
}

/**
 * The day plan's route: a new ?tag= shows its day (before the paint); `pick` – a step, „Heute“, a day of the strip, the date picker –
 * shows a day and drops a ?tag= the address still carries. Only the route's own parameters are read (useLocalSearchParams).
 */
export function useDayFromAddress(): (day: IsoDate) => void {
  const { tag } = useLocalSearchParams<{ tag?: string | string[] }>();
  const raw = Array.isArray(tag) ? tag[0] : tag;
  // the value last acted on – undefined at the first render, so a ?tag= the route opens with counts
  const seen = useRef<string | undefined>(undefined);
  const latest = useRef(raw);
  useLayoutEffect(() => {
    latest.current = raw;
    if (raw === seen.current) return;
    seen.current = raw;
    const day = dayFromAddress(raw);
    if (day) showDay(day);
  }, [raw]);
  return useCallback((day: IsoDate) => {
    showDay(day);
    if (latest.current !== undefined) router.setParams({ tag: undefined });
  }, []);
}

/** Tests only: back to today. */
export function resetDayPlanDayForTests(): void {
  useDayPlanDay.setState({ chosen: null });
}
