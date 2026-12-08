// r13-wk1 (Auftrag runde13-werkzeug „Paket W1 · Messung nach N149“, Anf. 5 to 9 and 11): the pure functions of
// scripts/messung/los.cjs on invented records – collected rounds and the words „als unnötig verworfen“, the close per package,
// product and tool packages, the bound of the method (D-1, W-E4) with the register markings (W-E5), the weekly quota (D-5) and
// the models per price family. No files.

// TypeScript 6 no longer includes @types/node by itself (types: []); this test needs node:module.
/// <reference types="node" />

import { createRequire } from 'node:module';

import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const L = require('../../scripts/messung/los.cjs');

describe('collected rounds (Anf. 5)', () => {
  it.each([
    ['überholt', 'R13-X-B1: überholt durch G5'],
    ['unnötig', 'R13-X-B1: Unnötig, die Zeile steht schon im README'],
    ['falsch', 'R13-X-B1: Befund falsch, der Wert ist 44 px'],
    ['kein Befund', 'R13-X-B1: kein Befund, so gewollt (V412)'],
    ['nicht nötig', 'R13-X-B1: nicht nötig nach G7'],
    ['entfällt', 'R13-X-B1: entfällt mit dem Umbau von G9'],
    // the English counterparts (R13-WK1-B2)
    ['obsolete', 'R13-X-B1: obsolete since G5'],
    ['superseded', 'R13-X-B1: Superseded by the rebuild in G9'],
    ['unnecessary', 'R13-X-B1: unnecessary, the line is already in the README'],
    ['wrong', 'R13-X-B1: the finding is wrong, the value is 44 px'],
    ['no finding', 'R13-X-B1: no finding, intended (V412)'],
    ['not a … defect', 'R13-G30-B1: not a code or doc defect. The quick choice counts from today'],
    ['not needed', 'R13-X-B1: not needed after G7'],
    ['not necessary', 'R13-X-B1: Not necessary after G7'],
    ['no longer applies', 'R13-X-B1: no longer applies after the rebuild in G9'],
  ])('discards a finding as unnecessary when the reason says „%s“', (wort, grund) => {
    expect(L.VERWORFEN).toContain(wort);
    expect(L.istVerworfen(grund)).toBe(true);
  });

  it('keeps every other reason (a decision, a question to Robin, already done)', () => {
    expect(L.istVerworfen('R13-G6-B1: Richtungsfrage, steht in H-61')).toBe(false);
    expect(L.istVerworfen('Schon erledigt, ohne Änderung: R13-G11-B1')).toBe(false);
    expect(L.istVerworfen('R13-X-B1: dringend nötig, behoben')).toBe(false);
    expect(L.istVerworfen('R13-G19-B2: already done in G20 (access only with ?hud=1)')).toBe(false);
    expect(L.istVerworfen('R13-G30-B4: this is the Leitung’s decision on whether 360-px phones count')).toBe(false);
    // „not a … defect“ stays within one sentence
    expect(L.istVerworfen('R13-X-B1: not a quick fix. The defect needs a measurement run')).toBe(false);
    expect(L.istVerworfen('R13-X-B1: not a defect')).toBe(true);
  });

  // the prompt as the workflow tool writes it into the transcript: every line indented by two spaces
  const prompt = [
    'ROLLE: Nachbesserer',
    'BEFUNDE:',
    'R13-K5-D7 (r13-k5) [minor] Anf. 1: Dauer-Knöpfe – Beleg: x – Vorschlag: y',
    'R13-KF1-B1 (r13-kf1) [minor] Anf. 2: Bild fehlt',
    'R13-KF1-B2 (r13-kf1) [major] Anf. 2: zweites Bild',
    'R13-G26-B5 (r13-g26) [minor] Anf. 3: Tab-Halt',
    '  und eine zweite Zeile desselben Befunds',
    'R13-G30-B1 (r13-g30) [minor] Anf. 4: Schnellwahl',
    'R13-G30-B4 (r13-g30) [minor] Anf. 4: KW-Zelle',
    'R13-G1-B10 (r13-g1) [minor] Anf. 5: noch einer',
  ].map((l) => `  ${l}`).join('\n');

  it('counts the finding lines under „BEFUNDE:“ without the two-space indent', () => {
    expect(L.befundeImPrompt(prompt)).toEqual(['R13-K5-D7', 'R13-KF1-B1', 'R13-KF1-B2', 'R13-G26-B5', 'R13-G30-B1', 'R13-G30-B4', 'R13-G1-B10']);
    expect(L.befundeImPrompt('keine Liste')).toEqual([]);
  });

  it('finds full ids and short forms after a full id, never an id inside a longer one', () => {
    const ids = ['R13-KF1-B1', 'R13-KF1-B2', 'R13-G30-B1', 'R13-G30-B4', 'R13-G1-B1'];
    expect([...L.kuerzelIn('R13-KF1-B1, B2: Bilder neu', ids)]).toEqual(['R13-KF1-B1', 'R13-KF1-B2']);
    expect([...L.kuerzelIn('R13-G30-B1, -B4: kein Code-Fehler', ids)].sort()).toEqual(['R13-G30-B1', 'R13-G30-B4']);
    expect([...L.kuerzelIn('R13-G1-B10 behoben', ids)]).toEqual([]);
  });

  it('counts fixed, skipped with reason (also already done) and discarded per collected build', () => {
    const r = L.sammelBau({
      prompt,
      done: ['R13-K5-D7: eigene Zeile unter den Zeiten.', 'R13-KF1-B1, B2: zehn Grundbilder neu.', 'R13-G26-B5 war schon mit G27 erledigt (tabIndex 0/-1).'],
      skipped: ['R13-G30-B1: überholt durch G31.', 'R13-G30-B4: Entscheidung der Leitung, Richtungsfrage an Robin.'],
    });
    expect(r).toEqual({ befunde: 7, behoben: 3, uebersprungen: 3, verworfen: 1, ohneEintrag: ['R13-G1-B10'] });
  });

  it('sums the rounds of a selection with the share discarded of all collected findings', () => {
    const rec = (pkey: string, sammel: Record<string, unknown>, over: Record<string, unknown> = {}) => ({ kind: 'sammel-bau', pkey, run: 'wf_g', lauf: 'g', finished: true, tStart: '2026-11-05T10:00:00.000Z', sammel, ...over });
    const s = L.sammelrunden([
      rec('sammel-a', { befunde: 10, behoben: 8, uebersprungen: 2, verworfen: 1, ohneEintrag: [] }),
      // an unfinished earlier attempt of the same round gives way to the finished one
      rec('sammel-b', { befunde: 10, behoben: 0, uebersprungen: 0, verworfen: 0, ohneEintrag: [] }, { finished: false, tStart: '2026-11-05T11:00:00.000Z' }),
      rec('sammel-b', { befunde: 10, behoben: 9, uebersprungen: 1, verworfen: 1, ohneEintrag: [] }, { tStart: '2026-11-05T12:00:00.000Z' }),
      { kind: 'sammel-pruefung', pkey: 'sammel-a', sammel: null },
    ]);
    expect(s).toMatchObject({ runden: 2, gesammelt: 20, behoben: 17, uebersprungen: 3, verworfen: 2, quote: 0.1 });
  });
});

describe('close per package, product and tool (Anf. 6 and 7)', () => {
  const t1 = (outs: number[], pruef = 0) => ({ aufrufe: outs.map((o) => [1000, o, 0, 'claude-sonnet-5-5', 'low', 'standard', 0, 1]), pruefTexte: pruef });
  const E = [
    { pkey: 'r13-g17', kind: 'abschluss', t1: t1([10000, 4300], 17000) },
    { pkey: 'r13-g17', kind: 'bau', t1: t1([99999]) },
    { pkey: 'r13-g18', kind: 'abschluss', t1: t1([6700], 7100) },
    { pkey: 'r13-g19', kind: 'abschluss', t1: t1([3000], 0) },
    { pkey: 'r13-g19', kind: 'abschluss2', t1: t1([5600], 9400) },
  ];
  const P = [
    { key: 'r13-g17', min: 50, cost: 20, src: true },
    { key: 'r13-g18', min: 40, cost: 10, src: false },
    { key: 'r13-g19', min: 70, cost: 30, src: false },
    { key: 'r13-g20', min: 30, cost: 5 },
  ];

  it('sums the output and the review texts of the close steps per package', () => {
    const a = L.abschlussJePaket(E, P.slice(0, 3));
    expect(a.liste).toEqual([
      { key: 'r13-g17', out: 14300, pruefTexte: 17000 },
      { key: 'r13-g18', out: 6700, pruefTexte: 7100 },
      { key: 'r13-g19', out: 8600, pruefTexte: 9400 },
    ]);
    expect(a.outMittel).toBeCloseTo((14300 + 6700 + 8600) / 3);
    expect(a.out).toEqual({ median: 8600, min: 6700, max: 14300, n: 3 });
    expect(a.pruefMittel).toBeCloseTo((17000 + 7100 + 9400) / 3);
  });

  it('splits product (a commit under src/) from tool packages; without a commit undetermined', () => {
    const p = L.produktWerkzeug(P);
    expect(p.produkt).toMatchObject({ n: 1, min: { median: 50 }, kosten: { median: 20 } });
    expect(p.werkzeug).toMatchObject({ n: 2, min: { median: 55, min: 40, max: 70 }, kosten: { median: 20, min: 10, max: 30 } });
    expect(p.unbestimmt).toEqual(['r13-g20']);
  });
});

describe('bound of the method (D-1, W-E4)', () => {
  const basis = { majors: 0.17, rote: 0.18, fehlt: 0 };
  const zehn = (werte: Record<number, number>) => Array.from({ length: 10 }, (_, i) => werte[i + 1] || 0);

  it('tears on majors 2 in packages 3, 5 and 7 of 10: (6 − 2) / 9 = 0.44 > 0.255', () => {
    const s = L.schranke({ pakete: 10, majors: zehn({ 3: 2, 5: 2, 7: 2 }), direktN: 10, rote: null, fehlt: 0, wuensche: 0 }, basis);
    expect(s.majors).toMatchObject({ gesamt: 6, rest: 4, N: 10, urteil: 'gerissen' });
    expect(s.majors.wert).toBeCloseTo(4 / 9);
    expect(s.gerissen).toEqual(['majors']);
    expect(s.text).toBe('Schranke gerissen (Majors) → voller Weg für Schnellweg, Bündeln und eine Prüfrunde');
  });

  it('holds with 5 majors in one package, and with 6 real reds of which 5 in one spec', () => {
    const s = L.schranke({ pakete: 10, majors: zehn({ 4: 5 }), direktN: 10, rote: [5, 1], roteN: 10, fehlt: 0, wuensche: 0 }, basis);
    expect(s.majors).toMatchObject({ rest: 0, urteil: 'gehalten' });
    expect(s.rote).toMatchObject({ gesamt: 6, rest: 1, urteil: 'gehalten' });
    expect(s.gerissen).toEqual([]);
  });

  it('switches the known red path off when real reds tear the bound', () => {
    const s = L.schranke({ pakete: 10, majors: [], direktN: 10, rote: [3, 3, 2], roteN: 10, fehlt: 0, wuensche: 0 }, basis);
    expect(s.rote).toMatchObject({ rest: 5, urteil: 'gerissen' });
    expect(s.text).toBe('Schranke gerissen (echte Rote) → voller Weg für Schnellweg, Bündeln und eine Prüfrunde und pruefwegBekannt aus');
  });

  it('„fehlt/anders“ at base 0: one case holds, two tear', () => {
    expect(L.schranke({ pakete: 10, majors: [], direktN: 0, rote: null, fehlt: 1, wuensche: 12 }, basis).fehlt).toMatchObject({ rest: 0, urteil: 'gehalten' });
    expect(L.schranke({ pakete: 10, majors: [], direktN: 0, rote: null, fehlt: 2, wuensche: 12 }, basis).fehlt).toMatchObject({ rest: 1, N: 12, urteil: 'gerissen' });
  });

  it('holds with 9 packages and says from when it is confirmed', () => {
    const s = L.schranke({ pakete: 9, majors: zehn({ 1: 1 }).slice(0, 9), direktN: 9, rote: null, fehlt: 0, wuensche: 0 }, basis);
    expect(s.text).toBe('Schranke gehalten (9 Pakete, bestätigt ab 10)');
    expect(s.bestaetigt).toBe(false);
    expect(L.schranke({ pakete: 12, majors: [], direktN: 12, rote: null, fehlt: 0, wuensche: 0 }, basis).text).toBe('Schranke gehalten (12 Pakete, bestätigt)');
  });

  it('equal to 1.5 × base is not torn', () => {
    // (4 − 1) / 9 = 1/3 = 1.5 × 2/9
    expect(L.schrankeKennzahl([1, 1, 1, 1], 10, 2 / 9).urteil).toBe('gehalten');
  });

  it('takes the counters from Prüfung 1 of the direkt packages and the real reds of the Los acceptance', () => {
    const E = [
      { kind: 'suite', run: 'wf_g', lauf: 'g', res: { rot: [{ spec: 'tests/web/a.spec.ts:12', wackelig: false }, { spec: 'tests/web/a.spec.ts:40', wackelig: false }, { spec: 'b', wackelig: true }, { spec: 'c', wackelig: false }] } },
      { kind: 'bau', run: 'wf_g', pkey: 'r13-g1' },
      { kind: 'bau', run: 'wf_g', pkey: 'r13-g2' },
      { kind: 'bau', run: 'wf_k', pkey: 'r13-k1' },
    ];
    const P = [{ key: 'r13-g1', lauf: 'g' }, { key: 'r13-g2', lauf: 'g' }, { key: 'r13-k1', lauf: 'k' }];
    const z = L.schrankeZaehler(E, P, [{ key: 'r13-g1', mode: 'direkt', majors: 2 }, { key: 'r13-g2', mode: 'anlauf', majors: 1 }, { key: 'r13-k1', mode: 'direkt', majors: 0 }]);
    // two reds of one spec file (two cases) count for that spec; only the packages of the run with an acceptance
    expect(z).toMatchObject({ pakete: 3, majors: [2, 0], direktN: 2, rote: [2, 1], roteN: 2, jeSpec: { 'tests/web/a.spec.ts': 2, c: 1 } });
  });

  it('reads the register markings: delivered by a package commit, a taken-back report does not count (W-E5)', () => {
    const reg = [
      '| Id | Vorgabe | Wortlaut | Quelle · Datum | Status | Beleg | Offen |',
      '| --- | --- | --- | --- | --- | --- | --- |',
      '| V477 | Termine hell | „…“ | N130 | erledigt | KF1 `32f0158`, auf 8085 seit `web-1cd84bc` | RM fehlt (N147, 32f0158) · RM zurückgenommen (N151) |',
      '| V480 | Kopfzeile | „…“ | N125 | umgesetzt | G22 `aaaaaaa1` | RM anders (N160, aaaaaaa1) |',
      '| V481 | X | „…“ | N125 | fehlt | – | Rückstand |',
      '| V482 | Y | „a \\| b“ | N125 | umgesetzt | `bbbbbbb2` | RM fehlt (N161, bbbbbbb2) · RM fehlt (N162, bbbbbbb2) |',
      '',
      '| Id | Vorgabe | Beleg | Offen |',
      '| --- | --- | --- | --- |',
      '| V490 | Z | `ccccccc3` | – |',
    ].join('\n');
    const rows = L.registerZeilen(reg);
    expect(rows.map((r: { v: string }) => r.v)).toEqual(['V477', 'V480', 'V481', 'V482', 'V490']);
    expect(rows[3].offen).toMatch(/^RM fehlt/);
    const commits = ['32f0158aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'aaaaaaa1ffffffffffffffffffffffffffffffff', 'bbbbbbb2ffffffffffffffffffffffffffffffff'];
    const fa = L.fehltAnders(rows, commits);
    expect(fa.wuensche).toBe(3);
    expect(fa.faelle.map((f: { v: string; art: string }) => `${f.v} ${f.art}`)).toEqual(['V480 anders', 'V482 fehlt', 'V482 fehlt']);
  });
});

describe('weekly quota and models (Anf. 9 and 11)', () => {
  it('sums end − start per week in points', () => {
    expect(L.kontingent(L.kontingentWerte('20,45'), 5)).toEqual({ punkte: 25, wochen: 1, jePaket: 5 });
    expect(L.kontingent(L.kontingentWerte('80,100,0,30'), 10)).toMatchObject({ punkte: 50, wochen: 2 });
    expect(L.kontingent(null, 10)).toBeNull();
    expect(() => L.kontingentWerte('20')).toThrow(/Paare/);
    expect(() => L.kontingentWerte('50,40')).toThrow(/Ende 40 vor Anfang 50/);
  });

  it('counts agents, calls, output and dollars per price family', () => {
    const m = L.modelle([
      { fam: 'opus', calls: 10, tok: { out: 1000 }, cost: 2 },
      { fam: 'sonnet', calls: 5, tok: { out: 500 }, cost: 0.5 },
      { fam: 'opus', calls: 1, tok: { out: 10 }, cost: 0.1 },
      { fam: null, calls: 0, tok: { out: 0 }, cost: 0 },
    ]);
    expect(m.opus).toEqual({ agenten: 2, aufrufe: 11, out: 1010, kosten: 2.1 });
    expect(m.sonnet).toEqual({ agenten: 1, aufrufe: 5, out: 500, kosten: 0.5 });
    expect(m.fable).toEqual({ agenten: 0, aufrufe: 0, out: 0, kosten: 0 });
  });
});
