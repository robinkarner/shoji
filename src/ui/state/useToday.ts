// „Heute“ und die aktuelle ISO-Woche über Mitternacht und nach der Rückkehr in den Vordergrund nachziehen (Plan §6.1
// „Heute“ springt zurück, §6.2 Punkt für heute und aktuelle Woche). Die Uhr läuft einmal (StoreBoot → useDayClock);
// Board, Handy-Board und Kalender lesen today/currentWeek aus dem Store und reagieren über useDayChange auf den Wechsel.

import { useEffect, useMemo, useRef } from 'react';
import { AppState } from 'react-native';

import { nearDay } from '@/core/domain/nearDay';
import type { IsoDate, IsoWeek } from '@/core/domain/types';

import { startDayClock, useAppStore } from './appStore';

interface DayStamp {
  today: IsoDate;
  currentWeek: IsoWeek;
}

/** Rückkehr in den Vordergrund (nativ AppState, im Web visibilitychange über react-native-web; Plan §8.1). */
function onResume(cb: () => void): () => void {
  const sub = AppState.addEventListener('change', (state) => {
    if (state === 'active') cb();
  });
  return () => sub.remove();
}

/** Startet die Tagesuhr für die ganze App; genau einmal montieren (StoreBoot). */
export function useDayClock(): void {
  useEffect(() => startDayClock(onResume), []);
}

/** Heute und aktuelle ISO-Woche; rendert neu, wenn der Tag wechselt. */
export function useToday(): DayStamp {
  const today = useAppStore((s) => s.today);
  const currentWeek = useAppStore((s) => s.currentWeek);
  return useMemo(() => ({ today, currentWeek }), [today, currentWeek]);
}

/**
 * r14-gf9 (N220): today's date while `date` is today or tomorrow, else undefined – what the board's card names „heute“/„morgen“ by
 * (core/domain/nearDay). A primitive from the store's day, so the day change of the day clock (the same as the compartment
 * „Heute“, H-88) renders only the cards whose word comes, changes or goes – never every dated card.
 */
export function useNearToday(date: IsoDate | undefined): IsoDate | undefined {
  return useAppStore((s) => (date !== undefined && nearDay(date, s.today) !== undefined ? s.today : undefined));
}

/**
 * Meldet jeden Tageswechsel mit altem und neuem Stand — zum Nachziehen lokaler Anker, die auf „heute“ standen
 * (z. B. `setWeek((w) => (w === prev.currentWeek ? next.currentWeek : w))`).
 */
export function useDayChange(fn: (prev: DayStamp, next: DayStamp) => void): void {
  const latest = useRef(fn);
  useEffect(() => {
    latest.current = fn;
  });
  useEffect(
    () =>
      useAppStore.subscribe((s, prev) => {
        if (s.today !== prev.today) latest.current({ today: prev.today, currentWeek: prev.currentWeek }, { today: s.today, currentWeek: s.currentWeek });
      }),
    [],
  );
}
