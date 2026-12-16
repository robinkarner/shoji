// Concurrent notes of one item („Robins Woche“, SA0 A3; r13-sr2 P-SR2-5): the older note stays visible as a conflict copy.
// Taken over from .werkstatt/release-1.0/sa0/kern.test.ts (only the import paths adapted). Red before r13-sr2 (rot-vorher.log),
// green with the rule of concurrent texts (concurrentTexts.ts).
import { describe, expect, it } from 'vitest';

import { MemoryTransport } from '../../src/core/sync/transport';
import { at, column, DAY, Dev, item } from './syncSa0Device';

describe('A3 lange offline', () => {
  it('„Robins Woche“: gleichzeitige Notizen am selben Element – die ältere bleibt als Konfliktkopie sichtbar', async () => {
    const folder = new MemoryTransport();
    const [a, b] = [new Dev('dev-a', folder), new Dev('dev-b', folder)];
    a.edit((d) => ({ ...d, columns: [column], items: [item('x1')] }));
    await a.sync(at(1));
    await b.sync(at(2));
    // both offline: the iPad (A) writes its note on day 1, the PC (B) its own on day 2
    a.edit((d) => ({ ...d, items: d.items.map((i) => ({ ...i, note: 'Text vom iPad', updatedAt: at(1) + DAY })) }));
    b.edit((d) => ({ ...d, items: d.items.map((i) => ({ ...i, note: 'Text vom PC', updatedAt: at(2) + 2 * DAY })) }));
    await b.sync(at(3) + 2 * DAY);
    await a.sync(at(3) + 7 * DAY);
    const rb = await b.sync(at(4) + 7 * DAY);
    // AZ-2: „jeder Text im Ergebnis oder als Konfliktkopie“ – today the iPad's note is gone without a trace
    expect(JSON.stringify(rb.data.items)).toContain('Text vom iPad');
  });
});

// The reviewer's case „P-SR2-5 drei Geräte“ (.werkstatt/release-1.0/sa0/pruefung/sync-korrektheit/regeln.test.ts, V-2), with its
// expectation against the product code: three devices write a note offline, then each runs – every text stands in the note, once.
describe('P-SR2-5 drei Geräte (Prüfer-Fall)', () => {
  it('jeder gleichzeitige Text steht am Ende genau einmal in der Notiz, auf allen Geräten gleich', async () => {
    const folder = new MemoryTransport();
    const [a, b, c] = [new Dev('dev-a', folder), new Dev('dev-b', folder), new Dev('dev-c', folder)];
    c.edit((d) => ({ ...d, columns: [column], items: [item('x1')] }));
    await c.sync(at(1));
    await a.sync(at(2));
    await b.sync(at(2));
    a.edit((d) => ({ ...d, items: d.items.map((i) => ({ ...i, note: 'iPad', updatedAt: at(10) })) }));
    b.edit((d) => ({ ...d, items: d.items.map((i) => ({ ...i, note: 'PC', updatedAt: at(11) })) }));
    c.edit((d) => ({ ...d, items: d.items.map((i) => ({ ...i, note: 'Mac', updatedAt: at(12) })) }));
    for (const [d, k] of [[a, 13], [b, 14], [c, 15]] as const) await d.sync(at(k));
    for (let round = 0; round < 3; round++) for (const d of [a, b, c]) await d.sync(at(20 + round));
    const notes = [a, b, c].map((d) => d.data.items[0]?.note ?? '');
    expect(notes[1]).toBe(notes[0]);
    expect(notes[2]).toBe(notes[0]);
    for (const text of ['iPad', 'PC', 'Mac']) expect(notes[0].split(text).length - 1, `„${text}“ einmal`).toBe(1);
  });
});
