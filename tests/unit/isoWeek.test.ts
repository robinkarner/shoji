import { describe, expect, it } from 'vitest';

import {
  addDays,
  addWeeks,
  civilFromDays,
  compareWeeks,
  dateRangeLabel,
  dateToDays,
  dayLabel,
  dayLongLabel,
  dayNumberLabel,
  dayParts,
  daysFromCivil,
  daysToDate,
  hhmmOf,
  isHHMM,
  isIsoDate,
  isIsoWeek,
  isoWeekOf,
  isoWeekday,
  isoWeeksInYear,
  minutesOf,
  MONTHS_LONG,
  MONTHS_SHORT,
  NBSP,
  nowMinutesLocal,
  snap,
  todayLocal,
  weekDays,
  weekdayLabel,
  WEEKDAYS_SHORT,
  weekHeaderLabel,
  weekLabel,
  weekParts,
  weekRange,
  weekRangeForms,
  weekRangeText,
  weeksBetween,
} from '../../src/core/domain/isoWeek';

describe('isoWeek', () => {
  it('2026 hat 53 Wochen, 2027-01-01 liegt in 2026-W53', () => {
    expect(isoWeeksInYear(2026)).toBe(53);
    expect(isoWeekOf('2027-01-01')).toBe('2026-W53');
    expect(weekRange('2026-W53')).toEqual({ monday: '2026-12-28', sunday: '2027-01-03' });
  });

  it('4.-Jänner-Regel 2020–2030: der 4. Jänner liegt immer in KW 1', () => {
    for (let y = 2020; y <= 2030; y++) {
      expect(isoWeekOf(`${y}-01-04`)).toBe(`${y}-W01`);
    }
  });

  it('Wochen mit 52/53 Wochen stimmen für bekannte Jahre', () => {
    expect(isoWeeksInYear(2020)).toBe(53);
    expect(isoWeeksInYear(2021)).toBe(52);
    expect(isoWeeksInYear(2024)).toBe(52);
    expect(isoWeeksInYear(2032)).toBe(53);
  });

  it('Sommerzeit verschiebt keinen Tag', () => {
    expect(addDays('2026-10-24', 1)).toBe('2026-10-25');
    expect(addDays('2026-10-25', 1)).toBe('2026-10-26');
    expect(addDays('2027-03-27', 1)).toBe('2027-03-28');
    expect(addDays('2027-03-28', 1)).toBe('2027-03-29');
    expect(addDays('2026-10-25', 7)).toBe('2026-11-01');
  });

  it('weekRange liefert Mo–So und weekDays 7 Tage', () => {
    expect(weekRange('2026-W41')).toEqual({ monday: '2026-10-05', sunday: '2026-10-11' });
    expect(isoWeekday('2026-10-05')).toBe(1);
    expect(isoWeekday('2026-10-11')).toBe(7);
    expect(weekDays('2026-W41')).toHaveLength(7);
    expect(isoWeekOf('2026-10-08')).toBe('2026-W41');
  });

  it('addWeeks und weeksBetween über den Jahreswechsel', () => {
    expect(addWeeks('2026-W52', 1)).toBe('2026-W53');
    expect(addWeeks('2026-W53', 1)).toBe('2027-W01');
    expect(addWeeks('2027-W01', -1)).toBe('2026-W53');
    expect(weeksBetween('2026-W41', '2027-W02')).toBe(14);
    expect(weeksBetween('2027-W02', '2026-W41')).toBe(-14);
  });

  it('Labels (r14-gf15: NBSP inside each date and before the dash)', () => {
    expect(weekLabel('2026-W41')).toBe('KW 41');
    expect(dateRangeLabel('2026-W41')).toBe(`5.–11.${NBSP}Okt`);
    expect(dateRangeLabel('2026-W40')).toBe(`28.${NBSP}Sep${NBSP}– 4.${NBSP}Okt`);
    expect(dateRangeLabel('2026-W53')).toBe(`28.${NBSP}Dez${NBSP}2026${NBSP}– 3.${NBSP}Jän${NBSP}2027`);
    // read with plain spaces, the forms are the ones Robin knows
    expect(dateRangeLabel('2026-W49').replaceAll(NBSP, ' ')).toBe('30. Nov – 6. Dez');
  });

  it('weekRangeForms (r14-gf15 requirement 1): names, numbers, the year only across the turn of a year', () => {
    const plain = (w: string) => weekRangeForms(w).map((f) => [f.text.replaceAll(NBSP, ' '), f.stacks]);
    expect(plain('2026-W49')).toEqual([
      ['30. Nov – 6. Dez', true],
      ['30.11.–6.12.', true],
    ]);
    expect(plain('2026-W41')).toEqual([
      ['5.–11. Okt', false],
      ['5.10.–11.10.', true],
      ['5.–11.10.', false],
    ]);
    expect(plain('2026-W53')).toEqual([
      ['28. Dez 2026 – 3. Jän 2027', true],
      ['28. Dez – 3. Jän 2027', true],
      ['28.12.–3.1.27', true],
      ['28.12.–3.1.', true],
    ]);
    // KW 1 of 2025 begins in 2024
    expect(plain('2025-W01')[0][0]).toBe('30. Dez 2024 – 5. Jän 2025');
    expect(weekRangeText('2026-W49', (t) => t.length <= 12)).toBe('30.11.–6.12.');
    expect(weekRangeText('2026-W53', () => false)).toBe('28.12.–3.1.');
  });

  it('every week 2020–2027 (with KW 53 of 2020 and 2026): a day never parts from its month, a month never from its year, the dash never begins a line', () => {
    let weeks = 0;
    let across = 0;
    for (let year = 2020; year <= 2027; year++) {
      for (let w = 1; w <= isoWeeksInYear(year); w++) {
        const week = `${year}-W${String(w).padStart(2, '0')}`;
        const { monday, sunday } = weekRange(week);
        const a = civilFromDays(dateToDays(monday));
        const b = civilFromDays(dateToDays(sunday));
        const forms = weekRangeForms(week);
        weeks += 1;
        for (const { text, stacks } of forms) {
          // no plain space before a month, a year or the dash; the only plain space follows the dash
          expect(text, week).not.toMatch(/\d\. [A-ZÄÖÜ]/);
          expect(text, week).not.toMatch(/[a-zä] \d{4}/);
          expect(text, week).not.toMatch(/ –/);
          expect(text.replace(/– /, '').includes(' '), `${week}: one plain space at most, after the dash: ${text}`).toBe(false);
          // both ends named by their day; the year appears only across the turn of a year
          expect(text.startsWith(`${a.d}.`), week).toBe(true);
          expect(text.includes(`–${b.d}.`) || text.includes(`– ${b.d}.`), week).toBe(true);
          if (a.y === b.y) expect(text, week).not.toMatch(/\d{4}|\.\d{2}$/);
          // a stacking form: the date before the dash names its month
          if (stacks) expect(text.slice(0, text.indexOf('–')), week).toMatch(new RegExp(`${a.d}\\.(${NBSP}[A-ZÄ]|${a.m}\\.)`));
        }
        if (a.y !== b.y) {
          across += 1;
          expect(forms[0].text, week).toContain(`${NBSP}${b.y}`);
          expect(forms[2].text.endsWith(`.${String(b.y).slice(-2)}`), week).toBe(true);
        }
        // the first form with names, a later one with numbers only
        expect(forms[0].text, week).toMatch(/[A-ZÄ]/);
        expect(forms.at(-1)!.text, week).toMatch(/^[\d.–]+$/);
      }
    }
    // 2020 and 2026 have 53 weeks
    expect(weeks).toBe(52 * 8 + 2);
    // the weeks across a turn of the year: 2020-W01, 2020-W53, 2021-W52, 2022-W52, 2025-W01, 2026-W01, 2026-W53, 2027-W52 (none
    // across 2023/24: 1 Jan 2024 is a Monday)
    expect(across).toBe(8);
  });

  it('Uhrzeiten und Raster', () => {
    expect(minutesOf('14:00')).toBe(840);
    expect(hhmmOf(840)).toBe('14:00');
    expect(hhmmOf(23 * 60 + 70)).toBe('23:59');
    expect(snap(847, 15)).toBe(840);
    expect(snap(848, 15)).toBe(855);
  });

  it('isIsoWeek lehnt ungültige Wochen ab', () => {
    expect(isIsoWeek('2026-W53')).toBe(true);
    expect(isIsoWeek('2025-W53')).toBe(false);
    expect(isIsoWeek('2026-W00')).toBe(false);
    expect(isIsoWeek('2026-41')).toBe(false);
  });

  it('Jahre unter 1000 sind vierstellig über die String-API erreichbar, ohne Ausnahme', () => {
    expect(isIsoWeek('0999-W01')).toBe(true);
    expect(isIsoWeek('0999-W53')).toBe(false);
    expect(isIsoWeek('0000-W10')).toBe(true);
    expect(isIsoWeek('0004-W53')).toBe(true); // Jahr 4 beginnt an einem Donnerstag
    expect([isoWeeksInYear(0), isoWeeksInYear(4), isoWeeksInYear(999), isoWeeksInYear(1000)]).toEqual([52, 53, 52, 52]);
    expect(daysToDate(daysFromCivil(0, 1, 1))).toBe('0000-01-01');
    expect(addDays('0999-12-30', 1)).toBe('0999-12-31');
    expect(addDays('0999-12-31', 1)).toBe('1000-01-01');
    expect(addDays('0000-02-28', 1)).toBe('0000-02-29'); // Jahr 0 ist ein Schaltjahr
    expect(isIsoDate(addDays('0999-12-30', 1))).toBe(true);
    expect(isoWeekOf('0999-12-31')).toBe('1000-W01');
    expect(weekRange('0999-W01')).toEqual({ monday: '0998-12-31', sunday: '0999-01-06' });
    expect(addWeeks('0999-W52', 1)).toBe('1000-W01');
  });

  it('Jahre außerhalb 0000–9999 erscheinen mit Vorzeichen bzw. fünfstellig und gelten nicht als Datum/Woche', () => {
    expect(addDays('0000-01-01', -1)).toBe('-0001-12-31');
    expect(addDays('9999-12-31', 1)).toBe('10000-01-01');
    expect(isoWeekOf('0000-01-01')).toBe('-0001-W52'); // Donnerstag dieser Woche liegt im Jahr −1
    expect(isIsoDate(addDays('0000-01-01', -1))).toBe(false);
    expect(isIsoDate(addDays('9999-12-31', 1))).toBe(false);
    expect(isIsoWeek(isoWeekOf('0000-01-01'))).toBe(false);
    expect(() => dateToDays('-0001-12-31')).toThrow('Ungültiges Datum');
  });

  it('weekHeaderLabel trägt Monat und Jahr des Donnerstags (= ISO-Jahr, auch über den Jahreswechsel)', () => {
    expect(weekHeaderLabel('2026-W41')).toBe('KW 41 · Oktober 2026');
    expect(weekHeaderLabel('2026-W53')).toBe('KW 53 · Dezember 2026'); // 28. Dez 2026 – 3. Jän 2027
    expect(weekHeaderLabel('2027-W01')).toBe('KW 1 · Jänner 2027');
    expect(weekHeaderLabel('2024-W01')).toBe('KW 1 · Jänner 2024'); // 1.–7. Jän 2024
  });

  it('Tageszahlen: Fixpunkte und Hin-und-Zurück 1900–2100 sowie proleptisch um das Jahr 0', () => {
    expect(daysFromCivil(1970, 1, 1)).toBe(0);
    expect(daysFromCivil(2000, 3, 1)).toBe(11017);
    expect(daysFromCivil(1969, 12, 31)).toBe(-1);
    expect(civilFromDays(-1)).toEqual({ y: 1969, m: 12, d: 31 });
    expect(dateToDays('2026-10-09')).toBe(daysFromCivil(2026, 10, 9));
    expect(daysToDate(0)).toBe('1970-01-01');
    for (let z = daysFromCivil(1900, 1, 1); z <= daysFromCivil(2100, 12, 31); z++) {
      const { y, m, d } = civilFromDays(z);
      if (daysFromCivil(y, m, d) !== z) throw new Error(`Tageszahl ${z} kommt nicht zurück`);
    }
    // proleptisch vor dem Jahr 1 (negative Ären): Jahr 0 und −400 sind Schaltjahre
    for (let z = daysFromCivil(-401, 1, 1); z <= daysFromCivil(1, 1, 1); z++) {
      const { y, m, d } = civilFromDays(z);
      if (daysFromCivil(y, m, d) !== z) throw new Error(`Tageszahl ${z} kommt nicht zurück`);
    }
    expect(civilFromDays(daysFromCivil(0, 2, 29))).toEqual({ y: 0, m: 2, d: 29 });
    expect(civilFromDays(daysFromCivil(0, 3, 1) - 1)).toEqual({ y: 0, m: 2, d: 29 });
    expect(daysFromCivil(0, 3, 1) - daysFromCivil(-400, 3, 1)).toBe(146097); // 400 Jahre
    expect(daysFromCivil(-400, 1, 1) - daysFromCivil(-800, 1, 1)).toBe(146097);
    expect(daysFromCivil(0, 3, 1) - daysFromCivil(0, 2, 28)).toBe(2);
    expect(daysFromCivil(-1, 3, 1) - daysFromCivil(-1, 2, 28)).toBe(1);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-10-09', -281)).toBe('2026-01-01');
  });

  it('Validierer für Datum, Woche und Uhrzeit', () => {
    expect(isIsoDate('2028-02-29')).toBe(true);
    expect(isIsoDate('2000-02-29')).toBe(true);
    expect(isIsoDate('2026-02-29')).toBe(false);
    expect(isIsoDate('2100-02-29')).toBe(false);
    expect(isIsoDate('2026-04-31')).toBe(false);
    expect(isIsoDate('2026-13-01')).toBe(false);
    expect(isIsoDate('2026-00-10')).toBe(false);
    expect(isIsoDate('2026-10-00')).toBe(false);
    expect(isIsoDate('2026-1-01')).toBe(false);
    expect(isIsoDate('')).toBe(false);
    expect(isHHMM('00:00')).toBe(true);
    expect(isHHMM('23:59')).toBe(true);
    expect(isHHMM('24:00')).toBe(false);
    expect(isHHMM('12:60')).toBe(false);
    expect(isHHMM('9:00')).toBe(false);
    expect(isHHMM('09:5')).toBe(false);
  });

  it('Parser werfen bei ungültiger Eingabe statt still zu rechnen', () => {
    expect(() => dateToDays('kein-datum')).toThrow(/Ungültiges Datum/);
    expect(() => weekParts('2026-41')).toThrow(/Ungültige Woche/);
    expect(() => minutesOf('9:00')).toThrow(/Ungültige Uhrzeit/);
    expect(weekParts('2026-W05')).toEqual({ year: 2026, week: 5 });
  });

  it('compareWeeks ordnet über den Jahreswechsel', () => {
    expect(compareWeeks('2026-W53', '2027-W01')).toBeLessThan(0);
    expect(compareWeeks('2027-W01', '2026-W53')).toBeGreaterThan(0);
    expect(compareWeeks('2026-W41', '2026-W41')).toBe(0);
    expect(compareWeeks('2026-W42', '2026-W41')).toBe(7);
  });

  it('Wochentag- und Tagesbeschriftung', () => {
    expect(WEEKDAYS_SHORT).toHaveLength(7);
    expect(MONTHS_SHORT).toHaveLength(12);
    expect(MONTHS_LONG).toHaveLength(12);
    expect(weekdayLabel('2026-10-05')).toBe('Mo');
    expect(weekdayLabel('2026-10-09')).toBe('Fr');
    expect(weekdayLabel('2026-10-11')).toBe('So');
    expect(dayLabel('2026-10-05')).toBe('5. Okt');
    expect(dayLabel('2027-01-03')).toBe('3. Jän');
    expect(dayLabel('2026-12-31')).toBe('31. Dez');
  });

  it('dayParts: weekday over number for a two-line day field; the first of a month names its month (r12c/p18)', () => {
    expect(dayParts('2026-10-05')).toEqual({ weekdayShort: 'Mo', day: 5, month: 10, monthShort: 'Okt', monthChanged: false });
    expect(dayParts('2026-10-11')).toMatchObject({ weekdayShort: 'So', day: 11, monthChanged: false });
    expect(dayParts('2026-11-01')).toEqual({ weekdayShort: 'So', day: 1, month: 11, monthShort: 'Nov', monthChanged: true });
    expect(dayParts('2027-01-01')).toMatchObject({ weekdayShort: 'Fr', day: 1, month: 1, monthShort: 'Jän', monthChanged: true });
    // dayLabel stays as it is („5. Okt“)
    expect(dayLabel('2026-10-05')).toBe('5. Okt');
  });

  it('dayNumberLabel: „5“, but „1.11.“ where the week changes its month; every day of the week 2026-W44 (26 Oct – 1 Nov)', () => {
    expect(dayNumberLabel(dayParts('2026-10-05'))).toBe('5');
    expect(dayNumberLabel(dayParts('2026-11-01'))).toBe('1.11.');
    expect(dayNumberLabel(dayParts('2026-12-01'))).toBe('1.12.');
    expect(weekDays('2026-W44').map((d) => dayNumberLabel(dayParts(d)))).toEqual(['26', '27', '28', '29', '30', '31', '1.11.']);
  });

  it('dayLongLabel: the spoken name of the field', () => {
    expect(dayLongLabel('2026-10-05')).toBe('Montag, 5. Oktober');
    expect(dayLongLabel('2026-11-01')).toBe('Sonntag, 1. November');
    expect(dayLongLabel('2027-01-03')).toBe('Sonntag, 3. Jänner');
  });

  it('snap rastet zum nächsten Schritt', () => {
    expect(snap(852, 5)).toBe(850);
    expect(snap(853, 5)).toBe(855);
    expect(snap(870, 30)).toBe(870);
  });

  it('todayLocal und nowMinutesLocal lesen nur den übergebenen Zeitpunkt (lokale Zeit)', () => {
    expect(todayLocal(new Date(2026, 9, 9, 23, 59))).toBe('2026-10-09');
    expect(todayLocal(new Date(2026, 9, 10, 0, 0))).toBe('2026-10-10');
    expect(todayLocal(new Date(2027, 0, 1, 12, 0))).toBe('2027-01-01');
    expect(nowMinutesLocal(new Date(2026, 9, 9, 14, 30))).toBe(870);
    expect(nowMinutesLocal(new Date(2026, 9, 9, 0, 0))).toBe(0);
    expect(nowMinutesLocal(new Date(2026, 9, 9, 23, 59, 59))).toBe(1439);
  });
});
