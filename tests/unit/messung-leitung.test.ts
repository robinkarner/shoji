// r13-wk1 (Auftrag runde13-werkzeug „Paket W1 · Messung nach N149“, Anf. 3 and 4, W-E6): the Leitung's cost and Robin's
// waiting time of scripts/messung/leitung.cjs on a small invented main session – calls with their triggers, each call once,
// the active sections of a run, questions in a selection window, halts until Robin's next message – and the streamed reading
// of a main session (one temp file, removed again).

// TypeScript 6 no longer includes @types/node by itself (types: []); this test needs node:module, node:fs, node:os.
/// <reference types="node" />

import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const LT = require('../../scripts/messung/leitung.cjs');

const MIN = 60000;
const T0 = Date.parse('2026-11-08T10:00:00.000Z');
const at = (m: number) => new Date(T0 + m * MIN).toISOString();
const ms = (m: number) => T0 + m * MIN;

type Usage = Record<string, number>;
/** One call of the Leitung: an assistant line with usage (end_turn and text when it ends the turn). */
const call = (m: number, id: string, usage: Usage, { model = 'claude-opus-5-5', req = `req-${id}`, endTurn = false, tools = [] as Record<string, unknown>[] } = {}) => ({
  type: 'assistant',
  timestamp: at(m),
  requestId: req,
  message: { id, model, usage, stop_reason: endTurn ? 'end_turn' : 'tool_use', content: endTurn ? [{ type: 'text', text: 'Bericht' }] : tools.map((t) => ({ type: 'tool_use', ...t })) },
});
const user = (m: number, content: unknown, extra: Record<string, unknown> = {}) => ({ type: 'user', timestamp: at(m), message: { content }, ...extra });
const toolResult = (m: number, id: string) => user(m, [{ type: 'tool_result', tool_use_id: id, content: 'ok' }]);
const OUT1K = { output_tokens: 1000 }; // 0.02 $ on Opus

/** A small main session: Robin starts, a Monitor event, a workflow finishes, a question, a halt with other lines in between. */
function sitzung() {
  return [
    user(0, 'starte Los M'),
    call(1, 'm1', OUT1K),
    // the same call streamed in a second line (same message.id and requestId): counts once
    call(1, 'm1', OUT1K),
    toolResult(2, 't1'),
    call(3, 'm2', OUT1K, { endTurn: true }),
    // (b) halt from here: a tool result, a Monitor event, a reminder are no answer
    user(10, '<task-notification><task-id>x</task-id> Monitor event: abschluss</task-notification>'),
    call(11, 'm3', OUT1K),
    toolResult(12, 't2'),
    user(13, '<system-reminder>Erinnerung</system-reminder>'),
    user(20, '<task-notification>Workflow wf_x completed</task-notification>'),
    call(21, 'm4', OUT1K, { tools: [{ id: 'q1', name: 'AskUserQuestion', input: { questions: [{}, {}] } }] }),
    toolResult(26, 'q1'),
    call(27, 'm5', { output_tokens: 1000, cache_read_input_tokens: 1e6 }, { model: 'claude-sonnet-5-5', endTurn: true }),
    user(60, 'weiter'),
    call(61, 'm6', OUT1K, { tools: [{ id: 'q2', name: 'AskUserQuestion', input: { questions: [{}] } }] }),
  ];
}

describe('calls of the Leitung and their triggers (leitung.cjs, ausloeser.cjs)', () => {
  const h = LT.hauptsitzung(sitzung(), { fenster: [[ms(0), ms(30)]], session: 's1' });

  it('counts each call once, only in the window, priced by its model from the one price table', () => {
    expect(h.aufrufe.map((c: { key: string }) => c.key)).toEqual(['m1:req-m1', 'm2:req-m2', 'm3:req-m3', 'm4:req-m4', 'm5:req-m5']);
    expect(h.aufrufe[0].usd).toBeCloseTo(0.02, 10);
    // Sonnet: output 10 $, cache read 0.10 $ per million tokens (D-7)
    expect(h.aufrufe[4]).toMatchObject({ fam: 'sonnet', cr: 1e6 });
    expect(h.aufrufe[4].usd).toBeCloseTo(0.01 + 0.1, 10);
  });

  it('takes the trigger from the last user line before the call: Robin, Monitor, finished, tool results continue', () => {
    expect(h.aufrufe.map((c: { ausloeser: string }) => c.ausloeser)).toEqual(['robin', 'robin', 'monitor', 'fertig', 'fertig']);
    const k = LT.leitungKennzahl({ aufrufe: h.aufrufe, halte: [{ a: ms(30), b: ms(150), ms: 120 * MIN, run: 'wf_x' }], pakete: 2 });
    expect(k).toMatchObject({ aufrufe: 5, pakete: 2, sitzungen: { s1: 5 }, halte: { n: 1, h: 2 } });
    expect(k.usd).toBeCloseTo(0.08 + 0.11, 10);
    expect(k.jePaket).toBeCloseTo(0.095, 10);
    // the triggers add up to the Leitung's cost
    const sum = Object.values(k.ausloeser as Record<string, { usd: number }>).reduce((s, x) => s + x.usd, 0);
    expect(sum).toBeCloseTo(k.usd, 10);
    expect(k.ausloeser.sonst).toEqual({ aufrufe: 0, usd: 0 });
  });

  it('knows which user lines are Robin', () => {
    expect(LT.nutzerArt(user(0, 'mach weiter'))).toBe('robin');
    expect(LT.nutzerArt(user(0, [{ type: 'text', text: 'ok passt' }]))).toBe('robin');
    expect(LT.nutzerArt(toolResult(0, 'x'))).toBe('werkzeug');
    expect(LT.nutzerArt({ type: 'user', _tr: ['x'] })).toBe('werkzeug');
    expect(LT.nutzerArt(user(0, '<task-notification>Monitor event</task-notification>'))).toBe('monitor');
    expect(LT.nutzerArt(user(0, '<task-notification>Workflow done</task-notification>'))).toBe('ablauf');
    expect(LT.nutzerArt(user(0, '<task-notification>Background command completed</task-notification>'))).toBe('hintergrund');
    expect(LT.nutzerArt(user(0, '<system-reminder>x</system-reminder>'))).toBe('erinnerung');
    expect(LT.nutzerArt(user(0, 'This session is being continued from a previous conversation that ran out of context.'))).toBe('fortsetzung');
    expect(LT.nutzerArt(user(0, '<command-name>/model</command-name>'))).toBe('befehl');
    expect(LT.nutzerArt(user(0, '<local-command-caveat>x</local-command-caveat>', { isMeta: true }))).toBe('befehl');
  });

  it('throws on an unknown model with session and call, and lets a synthetic line without tokens pass', () => {
    expect(() => LT.hauptsitzung([call(1, 'mx', OUT1K, { model: 'claude-haiku-4-5' })], { fenster: [[ms(0), ms(5)]], session: 's9' })).toThrow(/s9.*mx.*claude-haiku-4-5/);
    const syn = LT.hauptsitzung([call(1, 'my', { output_tokens: 0 }, { model: '<synthetic>' })], { fenster: [[ms(0), ms(5)]] });
    expect(syn.aufrufe).toEqual([]);
    expect(() => LT.hauptsitzung([call(1, 'mz', OUT1K, { model: '<synthetic>' })], { fenster: [[ms(0), ms(5)]] })).toThrow(/Token ohne Preisfamilie/);
  });
});

describe('Robin\'s waiting time (Anf. 4)', () => {
  const h = LT.hauptsitzung(sitzung(), { fenster: [], session: 's1' });

  it('times a selection window from AskUserQuestion to its tool result, open without one (fragen.cjs)', () => {
    expect(h.fragen).toEqual([
      { t: ms(21), antwort: ms(26), n: 2, session: 's1' },
      { t: ms(61), antwort: null, n: 1, session: 's1' },
    ]);
  });

  it('times a halt from the first turn-ending reply to Robin\'s next message; other user lines are no answer', () => {
    // m2 ends the turn at 3; the Monitor event, tool results, the reminder and the workflow are no answer; m5 ends the next
    // turn inside the same halt; Robin answers at 60
    expect(h.halte).toEqual([{ a: ms(3), b: ms(60), session: 's1' }]);
    expect(h.letzte).toBe(ms(61));
  });

  it('counts questions and halts that start in the intervals, with their whole duration', () => {
    const w = LT.wartezeit({ fragen: h.fragen, halte: [...h.halte, { a: ms(100), b: null, session: 's1' }], intervalle: [[ms(0), ms(70)]] });
    expect(w.fenster).toMatchObject({ n: 2, fragen: 3, medianMin: 5, summeH: 5 / 60, offen: 1 });
    expect(w.halte).toMatchObject({ n: 1, medianMin: 57, summeH: 57 / 60, offen: 0 });
    const w2 = LT.wartezeit({ fragen: [], halte: [{ a: ms(100), b: null, session: 's1' }], intervalle: [[ms(90), ms(120)]] });
    expect(w2.halte).toMatchObject({ n: 1, offen: 1, medianMin: null });
  });

  it('reaches from the end of the run before to the end of this run, several runs merged', () => {
    const laeufe = [
      { run: 'wf_a', start: ms(100), end: ms(200) },
      { run: 'wf_b', start: ms(500), end: ms(600) },
    ];
    const andere = [{ run: 'wf_plan', end: ms(50) }, { run: 'wf_x', end: ms(300) }, { run: 'wf_spaet', end: ms(900) }, ...laeufe];
    expect(LT.wartIntervalle(laeufe, andere)).toEqual([
      [ms(50), ms(200)],
      [ms(300), ms(600)],
    ]);
    // without a run before: from its own start
    expect(LT.wartIntervalle([{ run: 'wf_a', start: ms(100), end: ms(200) }], [])).toEqual([[ms(100), ms(200)]]);
  });
});

describe('active sections of a run (W-E6)', () => {
  it('joins the agents\' active blocks; a gap up to 45 min belongs to the section, a longer one is a halt', () => {
    const r = LT.aktiveAbschnitte([
      [ms(0), ms(10)],
      [ms(5), ms(20)],
      [ms(60), ms(70)], // 40 min gap: same section
      [ms(200), ms(210)], // 130 min gap: halt
    ]);
    expect(r.abschnitte).toEqual([
      [ms(0), ms(70)],
      [ms(200), ms(210)],
    ]);
    expect(r.halte).toEqual([{ a: ms(70), b: ms(200), ms: 130 * MIN }]);
  });

  it('takes the sections per run and their union over several runs, without planning', () => {
    const rec = (run: string, lauf: string, blocks: number[][]) => ({ run, lauf, blocks, tStart: new Date(blocks[0][0]).toISOString(), tEnd: new Date(blocks[blocks.length - 1][1]).toISOString() });
    const x = LT.laufAbschnitte([rec('wf_a', 'g', [[ms(0), ms(10)]]), rec('wf_a', 'g', [[ms(100), ms(110)]]), rec('wf_b', 'k', [[ms(5), ms(15)]]), rec('wf_p', 'planung', [[ms(300), ms(400)]])]);
    expect(x.laeufe.map((l: { run: string; start: number; end: number }) => [l.run, l.start, l.end])).toEqual([
      ['wf_a', ms(0), ms(110)],
      ['wf_b', ms(5), ms(15)],
    ]);
    expect(x.abschnitte).toEqual([
      [ms(0), ms(15)],
      [ms(100), ms(110)],
    ]);
    // wf_a halts from 10 to 100, but wf_b is active until 15: the halt of the selection starts at 15
    expect(x.halte).toEqual([{ a: ms(15), b: ms(100), ms: 85 * MIN, run: 'wf_a' }]);
  });

  it('counts a gap two runs share once and leaves out the times another selected run is active (R13-WK1-B1)', () => {
    const rec = (run: string, blocks: number[][]) => ({ run, lauf: 'g', blocks: blocks.map(([a, b]) => [ms(a), ms(b)]), tStart: at(blocks[0][0]), tEnd: at(blocks[blocks.length - 1][1]) });
    const x = LT.laufAbschnitte([
      // the same night for both runs: one halt from 12 to 200
      rec('wf_a', [[0, 10], [200, 210]]),
      rec('wf_b', [[5, 12], [200, 205]]),
      // wf_d works through the halt of wf_c; what is left (10 and 20 min) is a pause, no halt; 510 to 600 lies between runs
      rec('wf_c', [[300, 310], [500, 510]]),
      rec('wf_d', [[320, 480]]),
      // wf_f works in the middle of the halt of wf_e: two halts are left
      rec('wf_e', [[600, 610], [800, 810]]),
      rec('wf_f', [[700, 720]]),
    ]);
    expect(x.laeufe.map((l: { halte: unknown[] }) => l.halte.length)).toEqual([1, 1, 1, 0, 1, 0]);
    expect(x.halte).toEqual([
      { a: ms(12), b: ms(200), ms: 188 * MIN, run: 'wf_a, wf_b' },
      { a: ms(610), b: ms(700), ms: 90 * MIN, run: 'wf_e' },
      { a: ms(720), b: ms(800), ms: 80 * MIN, run: 'wf_e' },
    ]);
    expect(LT.leitungKennzahl({ aufrufe: [], halte: x.halte }).halte).toMatchObject({ n: 3, h: (188 + 90 + 80) / 60 });
  });
});

describe('end of a run in the transcripts (R13-WK1-B3)', () => {
  it('takes the newest timestamp over the ends of all agent transcripts, not the newest modification time', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leitung-ende-'));
    try {
      const line = (m: number, extra = '') => JSON.stringify({ type: 'assistant', timestamp: at(m), message: { content: extra } });
      // copied last: the newest modification time, but its agent ended early
      fs.writeFileSync(path.join(dir, 'agent-a.jsonl'), [line(0), line(10)].join('\n') + '\n');
      // ended last; its last line is longer than the 64 KB tail, the timestamp stands before the content
      fs.writeFileSync(path.join(dir, 'agent-b.jsonl'), [line(20), JSON.stringify({ type: 'user', timestamp: at(80), message: { content: 'x'.repeat(70000) } })].join('\n') + '\n');
      fs.writeFileSync(path.join(dir, 'journal.jsonl'), line(500) + '\n');
      const s = (m: number) => new Date(T0 + m * MIN);
      fs.utimesSync(path.join(dir, 'agent-a.jsonl'), s(1000), s(1000));
      fs.utimesSync(path.join(dir, 'agent-b.jsonl'), s(900), s(900));
      expect(LT.laufEnde(dir)).toBe(ms(80));
      fs.rmSync(path.join(dir, 'agent-b.jsonl'));
      expect(LT.laufEnde(dir)).toBe(ms(10));
      fs.rmSync(path.join(dir, 'agent-a.jsonl'));
      expect(LT.laufEnde(dir)).toBeNull();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('reading a main session line by line', () => {
  it('parses assistant and user lines, keeps a tool result as its ids only, and skips other lines', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leitung-'));
    const file = path.join(dir, 'sitzung.jsonl');
    try {
      const lines = [
        JSON.stringify(user(0, 'starte')),
        JSON.stringify({ type: 'attachment', timestamp: at(0), attachment: { type: 'x' } }),
        JSON.stringify(call(1, 'm1', OUT1K, { tools: [{ id: 'q1', name: 'AskUserQuestion', input: { questions: [{}] } }] })),
        JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'q1', content: 'x'.repeat(5000) }] }, uuid: 'u', timestamp: at(4) }),
        '{broken',
      ];
      fs.writeFileSync(file, lines.join('\n') + '\n');
      const z = [...LT.zeilenAus(file)];
      expect(z.map((o: { type: string }) => o.type)).toEqual(['user', 'assistant', 'user']);
      expect(z[2]).toEqual({ type: 'user', timestamp: at(4), _tr: ['q1'] });
      const r = LT.hauptsitzungenLesen(dir, { fenster: [[ms(0), ms(10)]] });
      expect(r.aufrufe).toHaveLength(1);
      expect(r.fragen).toEqual([{ t: ms(1), antwort: ms(4), n: 1, session: 'sitzung' }]);
      expect(r.sitzungen).toEqual([{ id: 'sitzung', letzte: ms(4) }]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
