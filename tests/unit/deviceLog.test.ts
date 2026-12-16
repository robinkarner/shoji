// r14-gl5 (Auftrag runde14-1.1-grundlagen Paket GL5 requirement 5; G-E13): the device log's ring (upper bound, order) and its text,
// with the entries of time and counts (core/devlog/deviceLog.ts).

import { describe, expect, it } from 'vitest';

import { createLogRing, DEVICE_LOG_CAP, flowFields, formatDeviceLog, formatLogEntry, formatLogValue, type LogEntry, timerLag } from '@/core/devlog/deviceLog';

const entry = (t: number, kind = 'scrollTo', fields?: LogEntry['fields']): LogEntry => ({ t, view: 'board', kind, fields });

describe('device log ring', () => {
  it('keeps the entries oldest first while it has room', () => {
    const ring = createLogRing(4);
    [1, 2, 3].forEach((t) => ring.push(entry(t)));
    expect(ring.entries().map((e) => e.t)).toEqual([1, 2, 3]);
    expect(ring.size()).toBe(3);
    expect(ring.dropped()).toBe(0);
  });

  it('holds its upper bound: the oldest go first, the order stays', () => {
    const ring = createLogRing(4);
    for (let t = 1; t <= 11; t++) ring.push(entry(t));
    expect(ring.entries().map((e) => e.t)).toEqual([8, 9, 10, 11]);
    expect(ring.size()).toBe(4);
    expect(ring.dropped()).toBe(7);
  });

  it('is bound to about 2000 entries by default', () => {
    expect(DEVICE_LOG_CAP).toBe(2000);
    const ring = createLogRing();
    for (let t = 0; t < 2500; t++) ring.push(entry(t));
    const all = ring.entries();
    expect(all).toHaveLength(2000);
    expect(all[0].t).toBe(500);
    expect(all.at(-1)!.t).toBe(2499);
    expect(ring.dropped()).toBe(500);
  });

  it('a ring of one keeps the newest entry', () => {
    const ring = createLogRing(0);
    ring.push(entry(1));
    ring.push(entry(2));
    expect(ring.entries().map((e) => e.t)).toEqual([2]);
  });
});

describe('device log text', () => {
  it('a value: numbers to one decimal, text with spaces in quotes', () => {
    expect(formatLogValue(1214.0499)).toBe('1214');
    expect(formatLogValue(16.66)).toBe('16.7');
    expect(formatLogValue('2025-W41')).toBe('2025-W41');
    expect(formatLogValue('nach oben')).toBe('"nach oben"');
    expect(formatLogValue('')).toBe('""');
    expect(formatLogValue(true)).toBe('true');
    expect(formatLogValue(null)).toBe('null');
  });

  it('a line: the time in ms, the view, the kind, then key=value without undefined', () => {
    const line = formatLogEntry(entry(1234.56, 'scrollTo', { cause: 'keptRow', y: 3846, x: undefined, animated: false }));
    expect(line).toBe('    1234.6  board     scrollTo      cause=keptRow y=3846 animated=false');
  });

  it('a flow: time from the tap to the first movement, the timer lag and the counts of onMeasured and computeBoardLayout', () => {
    const fields = flowFields({ name: 'leiste', start: 100, moved: 183.44, lagMs: 41.26, before: { measured: 2, layouts: 5 }, after: { measured: 3, layouts: 7 } });
    expect(fields).toEqual({ flow: 'leiste', firstMoveMs: 83.4, jsLagMs: 41.3, measured: 1, layouts: 2 });
    expect(formatLogEntry({ t: 1100, view: 'board', kind: 'flow', fields })).toBe('    1100.0  board     flow          flow=leiste firstMoveMs=83.4 jsLagMs=41.3 measured=1 layouts=2');
    // no movement inside the flow's window
    expect(flowFields({ name: 'ansicht', start: 0, lagMs: 0, before: { measured: 0, layouts: 0 }, after: { measured: 0, layouts: 0 } }).firstMoveMs).toBe('keine');
  });

  it('a timer late by 30 ms lags 30, an early one 0', () => {
    expect(timerLag(100, 130)).toBe(30);
    expect(timerLag(100, 95)).toBe(0);
  });

  it('the whole text: a head without titles, the count, the dropped ones, then one line per entry', () => {
    const text = formatDeviceLog([entry(0, 'mount', { y: 0 }), entry(16.5, 'grow', { from: '2025-W41', to: '2024-W41' })], { startedAt: '2026-12-10T02:00:00.000Z', platform: 'ios 18.2', dropped: 3 });
    const lines = text.trimEnd().split('\n');
    expect(lines[0]).toBe('Shoji · Protokoll für die Fehlersuche (nur bis zum Neustart, ohne Titel)');
    expect(lines[1]).toBe('an seit 2026-12-10T02:00:00.000Z · ios 18.2 · 2 Einträge · 3 ältere verworfen');
    expect(lines[2]).toContain('Ansicht');
    expect(lines.slice(3)).toEqual(['       0.0  board     mount         y=0', '      16.5  board     grow          from=2025-W41 to=2024-W41']);
    expect(formatDeviceLog([], { startedAt: 'x', platform: 'web', dropped: 0 })).not.toContain('verworfen');
  });
});
