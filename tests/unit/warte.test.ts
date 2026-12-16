// r13-t6 (Auftrag runde13-harness2 Paket T6 requirement 2): scripts/warte.mjs waits for a line in a log instead of `sleep` or
// `until` loops. The pure parts – arguments, pattern, path, decoding, lines, the wait loop with an injected clock and the
// output – run here without a real wait; the real CLI runs in the probe of the package (exit codes 0, 2 and 1).

// TypeScript 6 no longer includes @types/node by itself (types: []); the CLI cases use node:child_process and node:fs.
/// <reference types="node" />

import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import {
  bericht,
  dekodiere,
  findePfad,
  findeTreffer,
  HOECHST_MAX_S,
  kuerze,
  letzteZeilen,
  leser,
  musterAus,
  normalisierePfad,
  parseArgs,
  REPO,
  STANDARD_MAX_S,
  standardMuster,
  warte,
  zeilenVon,
} from '../../scripts/warte.mjs';

/** A fake clock: `schlafe` moves the time, `lies` is called once per poll; the log text may change with the time. */
function uhr(logVon: (ms: number) => string | null) {
  let t = 0;
  const stand = { polls: 0, schlaefe: [] as number[] };
  return {
    stand,
    jetzt: () => t,
    schlafe: async (ms: number) => {
      stand.schlaefe.push(ms);
      t += ms;
    },
    lies: () => {
      stand.polls++;
      return logVon(t);
    },
  };
}

describe('warte.mjs arguments', () => {
  it('takes the log, --bis and --max in both spellings; the defaults are 110 s and no pattern', () => {
    expect(parseArgs(['a.log'])).toMatchObject({ pfad: 'a.log', muster: null, maxS: STANDARD_MAX_S, hilfe: false, hinweise: [] });
    expect(parseArgs(['a.log', '--bis', 'passed|failed', '--max', '5'])).toMatchObject({ pfad: 'a.log', muster: 'passed|failed', maxS: 5 });
    expect(parseArgs(['--max=7.5', '--bis=x', 'C:\\w\\a.log'])).toMatchObject({ pfad: 'C:\\w\\a.log', muster: 'x', maxS: 7.5 });
    expect(parseArgs(['--hilfe']).hilfe).toBe(true);
  });

  it('cuts --max to 200 s with a note, never waits longer at a stretch', () => {
    const o = parseArgs(['a.log', '--max', '600']);
    expect(o.maxS).toBe(HOECHST_MAX_S);
    expect(o.hinweise).toHaveLength(1);
    expect(o.hinweise[0]).toContain('auf 200 s begrenzt');
    expect(parseArgs(['a.log', '--max', '200']).hinweise).toEqual([]);
  });

  it('refuses a wrong call with a German message', () => {
    expect(() => parseArgs([])).toThrow('Protokoll fehlt');
    expect(() => parseArgs(['a.log', 'b.log'])).toThrow('mehr als ein Protokoll');
    expect(() => parseArgs(['a.log', '--max'])).toThrow('--max braucht einen Wert');
    expect(() => parseArgs(['a.log', '--max', 'bald'])).toThrow('--max erwartet Sekunden');
    expect(() => parseArgs(['a.log', '--max', '-5'])).toThrow('--max erwartet Sekunden');
    expect(() => parseArgs(['a.log', '--bis', ''])).toThrow('Muster');
    expect(() => parseArgs(['a.log', '--schnell'])).toThrow('unbekannte Option --schnell');
  });
});

describe('warte.mjs pattern, path, text', () => {
  it('reads the pattern as a RegExp source, or as /source/flags with i, m, s, u', () => {
    expect(musterAus('passed|failed').test('2 failed')).toBe(true);
    expect(musterAus('/PASSED/i').test('3 passed')).toBe(true);
    expect(musterAus('PASSED').test('3 passed')).toBe(false);
    expect(musterAus('/tmp/x').source).toBe('\\/tmp\\/x');
    expect(() => musterAus('(offen')).toThrow('keine gültige RegExp');
  });

  it('turns a Git-Bash path into a Windows path on Windows only', () => {
    expect(normalisierePfad('/c/Users/nutzer/a.log', 'win32')).toBe('C:\\Users\\nutzer\\a.log');
    expect(normalisierePfad('/d', 'win32')).toBe('D:\\');
    expect(normalisierePfad('C:\\Users\\nutzer\\a.log', 'win32')).toBe('C:\\Users\\nutzer\\a.log');
    expect(normalisierePfad('C:/Users/nutzer/a.log', 'win32')).toBe('C:/Users/nutzer/a.log');
    expect(normalisierePfad('/tmp/a.log', 'win32')).toBe('/tmp/a.log');
    expect(normalisierePfad('/c/Users/nutzer/a.log', 'linux')).toBe('/c/Users/nutzer/a.log');
  });

  it('looks for a relative path in the working directory, then in the repo root', () => {
    const imCwd = resolve('arbeit', 'x.log');
    const imRepo = resolve(REPO, '.werkstatt/x.log');
    expect(findePfad('x.log', (p: unknown) => p === imCwd, resolve('arbeit')).gefunden).toBe(imCwd);
    expect(findePfad('.werkstatt/x.log', (p: unknown) => p === imRepo, resolve('anderswo')).gefunden).toBe(imRepo);
    expect(findePfad('x.log', () => false, resolve('arbeit')).gefunden).toBeNull();
    expect(findePfad(imCwd, () => true, resolve('anderswo'))).toEqual({ kandidaten: [imCwd], gefunden: imCwd });
  });

  it('decodes UTF-8 with and without BOM and UTF-16 with BOM (PowerShell redirect)', () => {
    expect(dekodiere(Buffer.from('grün ✓', 'utf8'))).toBe('grün ✓');
    expect(dekodiere(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('grün', 'utf8')]))).toBe('grün');
    expect(dekodiere(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('2 passed grün', 'utf16le')]))).toBe('2 passed grün');
  });

  it('splits lines at \\r\\n, \\n and a lone \\r, cuts colour codes and drops the empty last line', () => {
    expect(zeilenVon('a\r\nb\nc\rd\n')).toEqual(['a', 'b', 'c', 'd']);
    expect(zeilenVon('\u001b[32m5 passed\u001b[39m (1m)\n')).toEqual(['5 passed (1m)']);
    expect(zeilenVon('')).toEqual([]);
    expect(findeTreffer(['a', 'b passed', 'c passed'], /passed/)).toBe(1);
    expect(findeTreffer(['a'], /passed/)).toBe(-1);
  });

  it('takes the end of a test run without --bis: the closing line of a closing run, else a summary line or exit', () => {
    const lauf = 'Abschlusslauf (E8-A) gegen HEAD;\n── Teil 1 von 3: Specs ──\n  5 passed (1.2m)\n── Teil 2 von 3: Querschnitt ──\n';
    expect(findeTreffer(zeilenVon(lauf), standardMuster(lauf))).toBe(-1);
    const fertig = `${lauf}  2 passed (30s)\n\nAbschluss: 1 Specs: grün · 2 Querschnitt: grün\n`;
    expect(findeTreffer(zeilenVon(fertig), standardMuster(fertig))).toBe(6);
    const einfach = 'Läufe: 4\n Running 12 tests\n  1 failed\n  11 passed (40s)\n';
    expect(findeTreffer(zeilenVon(einfach), standardMuster(einfach))).toBe(2);
    expect(standardMuster('Tests  29 passed (29)').test('Tests  29 passed (29)')).toBe(true);
    expect(standardMuster('x').test('exit 0')).toBe(true);
    expect(standardMuster('x').test('Exitcode steht noch aus')).toBe(false);
  });

  it('shows the last 15 lines with their numbers, long lines cut', () => {
    const z = Array.from({ length: 40 }, (_, i) => `Zeile ${i + 1}`);
    const l = letzteZeilen(z);
    expect(l).toHaveLength(15);
    expect(l[0]).toEqual({ nr: 26, text: 'Zeile 26' });
    expect(l[14]).toEqual({ nr: 40, text: 'Zeile 40' });
    expect(letzteZeilen(['nur eine'])).toEqual([{ nr: 1, text: 'nur eine' }]);
    expect(kuerze('x'.repeat(400))).toHaveLength(300);
    expect(kuerze('kurz')).toBe('kurz');
  });
});

describe('warte.mjs wait loop', () => {
  it('returns at once when the line is already there (wait 0 s, one read)', async () => {
    const u = uhr(() => 'Start\n3 passed (5s)\n');
    const erg = await warte({ ...u, muster: /passed/, maxS: 110 });
    expect(erg).toMatchObject({ ausgang: 0, wartezeitMs: 0, treffer: 1, gelesen: true });
    expect(u.stand.polls).toBe(1);
    expect(u.stand.schlaefe).toEqual([]);
  });

  it('reads every 2 s and finds a line that appears while waiting', async () => {
    const u = uhr((t) => (t >= 6000 ? 'a\nb\n4 passed\n' : 'a\nb\n'));
    const erg = await warte({ ...u, muster: /passed/, maxS: 110 });
    expect(erg).toMatchObject({ ausgang: 0, wartezeitMs: 6000, treffer: 2, anfang: 2 });
    expect(u.stand.schlaefe).toEqual([2000, 2000, 2000]);
  });

  it('waits for a log that does not exist yet and returns exit 2 when time is over', async () => {
    const u = uhr(() => null);
    const erg = await warte({ ...u, muster: /passed/, maxS: 5 });
    expect(erg).toMatchObject({ ausgang: 2, wartezeitMs: 5000, gelesen: false, treffer: -1 });
    expect(u.stand.schlaefe).toEqual([2000, 2000, 1000]); // 5 s ±0: the last pause shortens to the limit
    expect(u.stand.polls).toBe(4); // a last read when the time is over
  });

  it('finds a hit that arrives in the last pause (last read at the limit)', async () => {
    const u = uhr((t) => (t >= 5000 ? 'fertig passed' : 'läuft'));
    const erg = await warte({ ...u, muster: /passed/, maxS: 5 });
    expect(erg.ausgang).toBe(0);
    expect(erg.wartezeitMs).toBe(5000);
  });

  it('with --max 0 reads once and answers at once', async () => {
    const u = uhr(() => 'läuft');
    const erg = await warte({ ...u, muster: /passed/, maxS: 0 });
    expect(erg).toMatchObject({ ausgang: 2, wartezeitMs: 0 });
    expect(u.stand.schlaefe).toEqual([]);
  });

  it('switches the default pattern with the text: the closing line only after „── Teil“ shows', async () => {
    const u = uhr((t) => (t < 4000 ? 'Plan\n' : t < 8000 ? 'Plan\n── Teil 1 von 2: Specs ──\n9 passed\n' : 'Plan\n── Teil 1 von 2: Specs ──\n9 passed\nAbschluss: 1 Specs: grün\n'));
    const erg = await warte({ ...u, muster: null, maxS: 110 });
    expect(erg).toMatchObject({ ausgang: 0, wartezeitMs: 8000, treffer: 3 });
  });
});

describe('warte.mjs output', () => {
  it('names the waiting time, the hit line and the last lines', async () => {
    const z = Array.from({ length: 20 }, (_, i) => `Zeile ${i + 1}`);
    z[18] = '12 passed (3m)';
    const u = uhr((t) => (t >= 4000 ? z.join('\n') : 'Zeile 1'));
    const text = bericht(await warte({ ...u, muster: /passed/, maxS: 110 }), 'C:\\w\\a.log').join('\n');
    expect(text).toContain('Treffer nach 4 s (Muster /passed/) in C:\\w\\a.log, Zeile 19 von 20:');
    expect(text).toContain('> 12 passed (3m)');
    expect(text).toContain('Letzte 15 Zeilen (6–20):');
    expect(text.split('\n').filter((l) => /^Zeile \d+$/.test(l))).toHaveLength(14);
  });

  it('says „Zeit abgelaufen“ with the growth of the log: the run lives or stands still', async () => {
    const waechst = uhr((t) => `a\n${'b\n'.repeat(t / 1000)}`);
    const lebt = bericht(await warte({ ...waechst, muster: /nie/, maxS: 4 }), 'x.log').join('\n');
    expect(lebt).toContain('Zeit abgelaufen nach 4 s ohne Treffer (Muster /nie/) in x.log.');
    expect(lebt).toContain('+4 während des Wartens (der Lauf lebt)');
    expect(lebt).toContain('Noch nicht fertig: derselbe Aufruf wartet weiter');
    const steht = uhr(() => 'a\nb\n');
    expect(bericht(await warte({ ...steht, muster: /nie/, maxS: 2 }), 'x.log').join('\n')).toContain('keine neue Zeile während des Wartens');
    const fehlt = uhr(() => null);
    expect(bericht(await warte({ ...fehlt, muster: /nie/, maxS: 2 }), 'x.log').join('\n')).toContain('Das Protokoll gibt es noch nicht.');
  });
});

describe('warte.mjs real reader and command line', () => {
  const ordner = mkdtempSync(join(tmpdir(), 'warte-test-'));
  afterAll(() => rmSync(ordner, { recursive: true, force: true }));
  const cli = (...args: string[]) => spawnSync(process.execPath, ['scripts/warte.mjs', ...args], { encoding: 'utf8', timeout: 30_000 });

  it('reads a log again only when it changed, a missing log gives null', () => {
    const datei = join(ordner, 'a.log');
    const lies = leser([datei]);
    expect(lies()).toBeNull();
    writeFileSync(datei, 'eins\n');
    expect(lies()).toBe('eins\n');
    writeFileSync(datei, 'eins\nzwei\n');
    expect(lies()).toBe('eins\nzwei\n');
    expect(lies.letzterFehler).toBeNull();
  });

  it('ends with 0 on a hit, with 2 when time is over, with 1 on a wrong call', () => {
    const datei = join(ordner, 'b.log');
    writeFileSync(datei, 'Start\n3 passed (5s)\n');
    const treffer = cli(datei, '--bis', 'passed', '--max', '5');
    expect(treffer.status).toBe(0);
    expect(treffer.stdout).toContain('Treffer nach 0 s');
    expect(treffer.stdout).toContain('> 3 passed (5s)');
    const ohneMuster = cli(datei, '--max', '5'); // the default: a summary line
    expect(ohneMuster.status).toBe(0);
    const zeit = cli(datei, '--bis', 'nie-vorhanden', '--max', '0');
    expect(zeit.status).toBe(2);
    expect(zeit.stdout).toContain('Zeit abgelaufen');
    expect(cli().status).toBe(1);
    expect(cli().stderr).toContain('Protokoll fehlt');
    expect(cli(datei, '--bis', '(offen').status).toBe(1);
    expect(cli(join(ordner, 'gibtsnicht', 'x.log'), '--max', '5').status).toBe(1);
    expect(cli('--hilfe').status).toBe(0);
  });
});
