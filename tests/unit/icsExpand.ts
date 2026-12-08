// Test helper (r13-w6): an expander for the subset of RFC 5545 that the app writes, written independently of the core
// (src/core/recurrence/pattern.ts) with JavaScript's Date in UTC – so the tests check the .ics against the standard's rules,
// not the writer against itself. Covers: line unfolding (§3.1), DTSTART/DTEND as DATE or local DATE-TIME, RRULE with FREQ
// DAILY/WEEKLY/MONTHLY/YEARLY, INTERVAL, WKST=MO, BYDAY (weekly list; monthly one day with position ±n), BYMONTHDAY (one day),
// COUNT and UNTIL (§3.3.10: invalid dates are left out and not counted, UNTIL is inclusive), EXDATE (§3.8.5.1), and overrides
// by UID + RECURRENCE-ID (§3.8.4.4). Throws where the file is not what a calendar could read unambiguously: an override without
// its instance, two overrides of one instance, two masters of one UID.

const DAY_MS = 86_400_000;
const WEEKDAYS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];

export interface IcsProp {
  name: string;
  params: Record<string, string>;
  value: string;
}

export type IcsEvent = IcsProp[];

/** One instance of the expanded calendar: its UID, the original start (RECURRENCE-ID) and where it lies. */
export interface IcsInstance {
  uid: string;
  recurrenceId: string;
  start: string;
  end: string;
  summary: string;
}

/** The physical lines joined again (a line starting with a space continues the one before). */
export function unfoldIcs(ics: string): string[] {
  const out: string[] = [];
  for (const line of ics.split('\r\n')) {
    if (line.startsWith(' ')) out[out.length - 1] += line.slice(1);
    else if (line !== '') out.push(line);
  }
  return out;
}

function parseProp(line: string): IcsProp {
  const colon = line.indexOf(':');
  const head = line.slice(0, colon).split(';');
  const params: Record<string, string> = {};
  for (const p of head.slice(1)) {
    const [k, v] = p.split('=');
    params[k] = v;
  }
  return { name: head[0], params, value: line.slice(colon + 1) };
}

/** The VEVENTs of a file, each as its list of properties. */
export function parseIcsEvents(ics: string): IcsEvent[] {
  const events: IcsEvent[] = [];
  let current: IcsEvent | undefined;
  for (const line of unfoldIcs(ics)) {
    if (line === 'BEGIN:VEVENT') current = [];
    else if (line === 'END:VEVENT') {
      if (current) events.push(current);
      current = undefined;
    } else if (current) current.push(parseProp(line));
  }
  return events;
}

export function prop(e: IcsEvent, name: string): IcsProp | undefined {
  return e.find((p) => p.name === name);
}

function dayOfValue(v: string): number {
  return Date.UTC(Number(v.slice(0, 4)), Number(v.slice(4, 6)) - 1, Number(v.slice(6, 8))) / DAY_MS;
}

function valueOfDay(day: number): string {
  const d = new Date(day * DAY_MS);
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
}

/** Monday-based weekday index (0 = Monday). */
function weekdayIndex(day: number): number {
  return (new Date(day * DAY_MS).getUTCDay() + 6) % 7;
}

/** Day number of y-m-d, or undefined when the month has no such day (31 April, 29 February). */
function validDay(y: number, m: number, d: number): number | undefined {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.getTime() / DAY_MS : undefined;
}

function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Day of the BYDAY entry `pos`+`wd` in month y-m (pos > 0: n-th, pos < 0: n-th from the end). */
function positionedDay(y: number, m: number, pos: number, wd: number): number | undefined {
  const days: number[] = [];
  for (let d = 1; d <= daysInMonth(y, m); d++) {
    const day = validDay(y, m, d) as number;
    if (weekdayIndex(day) === wd) days.push(day);
  }
  return pos > 0 ? days[pos - 1] : days[days.length + pos];
}

/** The starts of a master (DTSTART value + RRULE), up to `horizon` (a DATE value), without EXDATE. */
export function expandRule(dtstart: string, rrule: string, horizon: string): string[] {
  const rule: Record<string, string> = {};
  for (const part of rrule.split(';')) {
    const [k, v] = part.split('=');
    rule[k] = v;
  }
  const time = dtstart.length > 8 ? dtstart.slice(8) : '';
  const startDay = dayOfValue(dtstart);
  const horizonDay = dayOfValue(horizon);
  const interval = Number(rule.INTERVAL ?? '1');
  const count = rule.COUNT !== undefined ? Number(rule.COUNT) : Infinity;
  if (rule.WKST !== undefined && rule.WKST !== 'MO') throw new Error(`WKST ${rule.WKST} not covered`);
  if (rule.UNTIL !== undefined && rule.UNTIL.length !== dtstart.length) throw new Error(`UNTIL ${rule.UNTIL} not in the form of DTSTART ${dtstart}`);
  const out: string[] = [];
  /** false = stop (UNTIL passed, COUNT reached, beyond the horizon). */
  const emit = (day: number): boolean => {
    if (day < startDay) return true;
    const value = valueOfDay(day) + time;
    if (rule.UNTIL !== undefined && value > rule.UNTIL) return false;
    if (out.length >= count || day > horizonDay) return false;
    out.push(value);
    return true;
  };
  const start = new Date(startDay * DAY_MS);
  const sy = start.getUTCFullYear();
  const sm = start.getUTCMonth() + 1;
  const sd = start.getUTCDate();
  switch (rule.FREQ) {
    case 'DAILY':
      for (let d = startDay; emit(d); d += interval);
      return out;
    case 'WEEKLY': {
      const days = (rule.BYDAY ? rule.BYDAY.split(',').map((w) => WEEKDAYS.indexOf(w)) : [weekdayIndex(startDay)]).sort((a, b) => a - b);
      for (let monday = startDay - weekdayIndex(startDay); ; monday += 7 * interval) for (const wd of days) if (!emit(monday + wd)) return out;
    }
    case 'MONTHLY':
    case 'YEARLY':
      for (let k = 0; ; k++) {
        const months = rule.FREQ === 'MONTHLY' ? k * interval : 12 * k * interval;
        const y = sy + Math.floor((sm - 1 + months) / 12);
        const m = ((sm - 1 + months) % 12) + 1;
        if ((validDay(y, m, 1) as number) > horizonDay) return out;
        let day: number | undefined;
        if (rule.BYMONTHDAY !== undefined) day = validDay(y, m, Number(rule.BYMONTHDAY));
        else if (rule.BYDAY !== undefined) {
          const match = /^([+-]?\d)([A-Z]{2})$/.exec(rule.BYDAY);
          if (!match) throw new Error(`BYDAY ${rule.BYDAY} not covered`);
          day = positionedDay(y, m, Number(match[1]), WEEKDAYS.indexOf(match[2]));
        } else day = validDay(y, m, sd);
        if (day !== undefined && !emit(day)) return out;
      }
    default:
      throw new Error(`FREQ ${rule.FREQ} not covered`);
  }
}

function endOf(start: string, master: IcsEvent): string {
  const dtend = prop(master, 'DTEND')?.value ?? '';
  if (start.length === 8) return valueOfDay(dayOfValue(start) + 1);
  return `${start.slice(0, 9)}${dtend.slice(9)}`;
}

/** All instances of the file up to `horizon` (a DATE value), sorted by UID and original start. */
export function expandIcs(ics: string, horizon: string): IcsInstance[] {
  const byUid = new Map<string, IcsEvent[]>();
  for (const e of parseIcsEvents(ics)) {
    const uid = prop(e, 'UID')?.value ?? '';
    byUid.set(uid, [...(byUid.get(uid) ?? []), e]);
  }
  const out: IcsInstance[] = [];
  for (const [uid, events] of byUid) {
    const masters = events.filter((e) => !prop(e, 'RECURRENCE-ID'));
    if (masters.length !== 1) throw new Error(`${uid}: ${masters.length} masters`);
    const master = masters[0];
    const dtstart = prop(master, 'DTSTART')?.value ?? '';
    const rrule = prop(master, 'RRULE')?.value;
    const ex = new Set(master.filter((p) => p.name === 'EXDATE').flatMap((p) => p.value.split(',')));
    const starts = (rrule ? expandRule(dtstart, rrule, horizon) : [dtstart]).filter((s) => !ex.has(s));
    const summary = prop(master, 'SUMMARY')?.value ?? '';
    const instances = new Map(starts.map((s) => [s, { uid, recurrenceId: s, start: s, end: endOf(s, master), summary }] as const));
    const seen = new Set<string>();
    for (const o of events.filter((e) => prop(e, 'RECURRENCE-ID'))) {
      const rid = prop(o, 'RECURRENCE-ID')!.value;
      if (seen.has(rid)) throw new Error(`${uid}: two overrides of ${rid}`);
      seen.add(rid);
      const inst = instances.get(rid);
      if (!inst) throw new Error(`${uid}: override of ${rid} without its instance`);
      instances.set(rid, { ...inst, start: prop(o, 'DTSTART')?.value ?? '', end: prop(o, 'DTEND')?.value ?? '', summary: prop(o, 'SUMMARY')?.value ?? '' });
    }
    out.push(...instances.values());
  }
  return out.sort((a, b) => (a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : a.recurrenceId < b.recurrenceId ? -1 : a.recurrenceId > b.recurrenceId ? 1 : 0));
}

/** „19970902“ … as ISO dates for comparing with lists like those of RFC 5545 §3.8.5.3. */
export function isoDatesOf(instances: readonly Pick<IcsInstance, 'start'>[]): string[] {
  return instances.map((i) => `${i.start.slice(0, 4)}-${i.start.slice(4, 6)}-${i.start.slice(6, 8)}`);
}
