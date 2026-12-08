// Wait for a line in a log (Paket r13-t6, Auftrag runde13-harness2; Analyse2 §6): an agent that started a long command in
// the background (test run, export, measurement) waits for its log with this script instead of `sleep` or `until` loops,
// which the harness blocks or which hold a call open without a sign of life. No dependencies, runs the same in Git-Bash and
// PowerShell.
//
//   node scripts/warte.mjs <protokoll> [--bis <muster>] [--max <s>] [--hilfe]
//
// Waits until a line of the log matches the pattern or --max seconds are over (default 110, at most 200: never wait longer
// than 200 s at a stretch, CLAUDE.md „Grenzen und Zeitbudgets“ and the engine's WARTEN). The log is read every 2 s, not
// watched: fs.watch is unreliable on Windows. Prints the waiting time, the hit line and the last 15 lines.
// Exit code: 0 = hit, 2 = time over (call again), 1 = error (arguments, pattern, folder or log unreadable).
//
// The pattern is a RegExp source (`passed|failed`); `/muster/i` sets the flags i, m, s and u. Without --bis the end of a test
// run counts: the closing line „Abschluss: …“ of a closing run (it shows „── Teil n von m“), else a summary line of
// Playwright, Vitest or Jest (`5 passed`, `2 failed`) or a line `exit <code>`. Paths with backslash or slash; /c/Users/…
// from Git-Bash is turned into C:\Users\… (write a path with backslashes in quotes in Git-Bash, bash eats them otherwise).
// A relative path counts from the working directory, if nothing is there from the repo root. UTF-8 and UTF-16 (PowerShell
// redirect) logs are read, colour codes are cut.

import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const REPO = resolve(fileURLToPath(new URL('..', import.meta.url)));
export const STANDARD_MAX_S = 110;
export const HOECHST_MAX_S = 200;
export const POLL_MS = 2000;
export const LETZTE_ZEILEN = 15;
const ZEILE_MAX = 300;

export const HILFE = `Aufruf: node scripts/warte.mjs <protokoll> [--bis <muster>] [--max <s>]
  <protokoll>   Protokolldatei eines Hintergrund-Laufs (Pfad mit \\ oder /; in Git-Bash in Anführungszeichen)
  --bis         Muster als RegExp (\`passed|failed\`, mit Flags \`/muster/i\`); ohne: Ende eines Testlaufs
  --max         höchstens so viele Sekunden warten (Standard ${STANDARD_MAX_S}, größter Wert ${HOECHST_MAX_S})
Ausgang: 0 = Treffer, 2 = Zeit abgelaufen (denselben Aufruf wiederholen), 1 = Fehler.`;

/**
 * Reads the arguments. Returns { pfad, muster, maxS, hilfe, hinweise }; `muster` is the text after --bis (null without),
 * `hinweise` lines for the output. Throws an Error with a German message on a wrong call.
 */
export function parseArgs(argv) {
  const o = { pfad: null, muster: null, maxS: STANDARD_MAX_S, hilfe: false, hinweise: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const eq = a.startsWith('--') ? a.indexOf('=') : -1;
    const name = eq > 0 ? a.slice(0, eq) : a;
    const wert = () => {
      if (eq > 0) return a.slice(eq + 1);
      if (i + 1 >= argv.length) throw new Error(`${name} braucht einen Wert`);
      return argv[++i];
    };
    if (name === '--hilfe' || name === '-h' || name === '--help') o.hilfe = true;
    else if (name === '--bis') o.muster = wert();
    else if (name === '--max') {
      const raw = wert();
      if (!/^\d+(\.\d+)?$/.test(raw)) throw new Error(`--max erwartet Sekunden (Zahl ab 0), nicht „${raw}“`);
      const s = Number(raw);
      if (s > HOECHST_MAX_S) {
        o.hinweise.push(`Hinweis: --max ${raw} auf ${HOECHST_MAX_S} s begrenzt (nie länger als ${HOECHST_MAX_S} s am Stück warten).`);
        o.maxS = HOECHST_MAX_S;
      } else o.maxS = s;
    } else if (a.startsWith('--')) throw new Error(`unbekannte Option ${name}`);
    else if (o.pfad === null) o.pfad = a;
    else throw new Error(`mehr als ein Protokoll genannt (${o.pfad} und ${a})`);
  }
  if (o.muster !== null && o.muster === '') throw new Error('--bis braucht ein Muster, es ist leer');
  if (!o.hilfe && o.pfad === null) throw new Error('Protokoll fehlt');
  return o;
}

/** Pattern text → RegExp: plain source, or `/source/flags` with the flags i, m, s, u. Throws an Error if it is no RegExp. */
export function musterAus(text) {
  const slash = /^\/(.+)\/([imsu]*)$/s.exec(text);
  const [quelle, flags] = slash ? [slash[1], slash[2]] : [text, ''];
  try {
    return new RegExp(quelle, flags);
  } catch (e) {
    throw new Error(`Muster „${text}“ ist keine gültige RegExp: ${e instanceof Error ? e.message : e}`);
  }
}

/** Git-Bash path /c/Users/x → C:\Users\x on Windows; every other path stays as it is. */
export function normalisierePfad(pfad, platform = process.platform) {
  const m = platform === 'win32' ? /^\/([a-zA-Z])(?:\/(.*))?$/s.exec(pfad) : null;
  return m ? `${m[1].toUpperCase()}:\\${(m[2] ?? '').replace(/\//g, '\\')}` : pfad;
}

/** Log bytes → text: UTF-16 little endian with BOM (PowerShell redirect) and UTF-8 with or without BOM. */
export function dekodiere(buf) {
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return buf.subarray(2).toString('utf16le');
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return buf.subarray(3).toString('utf8');
  return buf.toString('utf8');
}

const FARBCODE = new RegExp(`${String.fromCharCode(27)}\\[[0-9;?]*[ -/]*[@-~]`, 'g');

/** Lines of a text without colour codes; \r\n, \n and a lone \r (progress lines) end a line, a last empty one does not count. */
export function zeilenVon(text) {
  const z = String(text).replace(FARBCODE, '').split(/\r\n|\r|\n/);
  if (z.length && z[z.length - 1] === '') z.pop();
  return z;
}

/** Index of the first line the pattern matches, -1 if none. */
export function findeTreffer(zeilen, re) {
  return zeilen.findIndex((z) => re.test(z));
}

const ENDE_ABSCHLUSS = /^Abschluss: /;
const ENDE_LAUF = /\b\d+ (passed|failed|flaky|did not run)\b|^exit[ :=]+\d+/i;

/** The pattern without --bis: the closing line for a closing-run log (it shows „── Teil n von m“), else summary or `exit`. */
export function standardMuster(text) {
  return /── Teil \d+ von \d+/.test(text) ? ENDE_ABSCHLUSS : ENDE_LAUF;
}

/** The last n lines with their numbers (1-based), each cut to 300 characters. */
export function letzteZeilen(zeilen, n = LETZTE_ZEILEN) {
  const von = Math.max(0, zeilen.length - n);
  return zeilen.slice(von).map((z, i) => ({ nr: von + i + 1, text: kuerze(z) }));
}

export function kuerze(zeile, max = ZEILE_MAX) {
  return zeile.length > max ? `${zeile.slice(0, max - 1)}…` : zeile;
}

/**
 * Waits for a hit. `lies()` returns the log text or null (no log yet), `schlafe(ms)` waits, `jetzt()` the time in ms;
 * `muster` is a RegExp or null (then standardMuster of the current text). Reads at once, then every `intervallMs`, a last
 * time when `maxS` is over. Returns { ausgang: 0|2, wartezeitMs, zeilen, anfang, treffer, muster, gelesen }.
 */
export async function warte({ lies, schlafe, jetzt, muster, maxS, intervallMs = POLL_MS }) {
  const start = jetzt();
  const grenze = maxS * 1000;
  let zeilen = [];
  let anfang = null;
  let gelesen = false;
  let verwendet = muster ?? ENDE_LAUF;
  for (;;) {
    const text = lies();
    if (text !== null) {
      gelesen = true;
      zeilen = zeilenVon(text);
      if (anfang === null) anfang = zeilen.length;
      verwendet = muster ?? standardMuster(text);
      const i = findeTreffer(zeilen, verwendet);
      if (i >= 0) return { ausgang: 0, wartezeitMs: jetzt() - start, zeilen, anfang, treffer: i, muster: verwendet, gelesen };
    }
    const vergangen = jetzt() - start;
    if (vergangen >= grenze) return { ausgang: 2, wartezeitMs: vergangen, zeilen, anfang: anfang ?? 0, treffer: -1, muster: verwendet, gelesen };
    await schlafe(Math.min(intervallMs, grenze - vergangen));
  }
}

/** The output lines for a result of warte(). */
export function bericht(erg, pfad) {
  const s = Math.round(erg.wartezeitMs / 1000);
  const kopf =
    erg.ausgang === 0
      ? [`Treffer nach ${s} s (Muster ${erg.muster}) in ${pfad}, Zeile ${erg.treffer + 1} von ${erg.zeilen.length}:`, `> ${kuerze(erg.zeilen[erg.treffer])}`]
      : [
          `Zeit abgelaufen nach ${s} s ohne Treffer (Muster ${erg.muster}) in ${pfad}.`,
          erg.gelesen
            ? `Protokoll: ${erg.zeilen.length} Zeilen, ${erg.zeilen.length > erg.anfang ? `+${erg.zeilen.length - erg.anfang} während des Wartens (der Lauf lebt)` : 'keine neue Zeile während des Wartens'}.`
            : 'Das Protokoll gibt es noch nicht.',
        ];
  const letzte = letzteZeilen(erg.zeilen);
  const ende = letzte.length ? [`Letzte ${letzte.length} Zeilen (${letzte[0].nr}–${letzte[letzte.length - 1].nr}):`, ...letzte.map((z) => z.text)] : ['Das Protokoll ist leer.'];
  return [...kopf, ...ende, ...(erg.ausgang === 2 ? ['Noch nicht fertig: derselbe Aufruf wartet weiter (Ausgang 2 = Zeit abgelaufen).'] : [])];
}

/** The log path the call means: normalised, absolute from the working directory, else from the repo root; null if none exists. */
export function findePfad(pfad, existiert = existsSync, cwd = process.cwd()) {
  const p = normalisierePfad(pfad);
  const kandidaten = isAbsolute(p) ? [p] : [resolve(cwd, p), resolve(REPO, p)];
  return { kandidaten, gefunden: kandidaten.find((k) => existiert(k)) ?? null };
}

/**
 * Real reader: text of the log, null if it is missing or not readable at the moment (the writer may hold it for a moment on
 * Windows; the last good text stays); reads again only when size or time changed. `.letzterFehler` keeps the last error.
 */
export function leser(kandidaten) {
  let letzte = null;
  let schluessel = '';
  const lies = () => {
    const datei = kandidaten.find((k) => existsSync(k));
    if (!datei) return letzte;
    try {
      const st = statSync(datei);
      const neu = `${datei}|${st.size}|${st.mtimeMs}`;
      if (neu !== schluessel) {
        letzte = dekodiere(readFileSync(datei));
        schluessel = neu;
      }
      lies.letzterFehler = null;
    } catch (e) {
      lies.letzterFehler = e instanceof Error ? e.message : String(e);
    }
    return letzte;
  };
  lies.letzterFehler = null;
  return lies;
}

export async function main(argv) {
  let a;
  try {
    a = parseArgs(argv);
  } catch (e) {
    console.error(`Fehler: ${e.message}\n${HILFE}`);
    return 1;
  }
  if (a.hilfe) {
    console.log(HILFE);
    return 0;
  }
  let re = null;
  try {
    if (a.muster !== null) re = musterAus(a.muster);
  } catch (e) {
    console.error(`Fehler: ${e.message}`);
    return 1;
  }
  const { kandidaten, gefunden } = findePfad(a.pfad);
  if (!gefunden && !kandidaten.some((k) => existsSync(dirname(k)))) {
    console.error(`Fehler: Der Ordner des Protokolls gibt es nicht: ${dirname(kandidaten[0])} (Tippfehler im Pfad?)`);
    return 1;
  }
  for (const h of a.hinweise) console.log(h);
  const lies = leser(kandidaten);
  const erg = await warte({
    lies,
    schlafe: (ms) => new Promise((ok) => setTimeout(ok, ms)),
    jetzt: () => performance.now(),
    muster: re,
    maxS: a.maxS,
  });
  if (!erg.gelesen && lies.letzterFehler) {
    console.error(`Fehler: Das Protokoll ${gefunden ?? kandidaten[0]} ist nicht lesbar: ${lies.letzterFehler}`);
    return 1;
  }
  console.log(bericht(erg, gefunden ?? kandidaten[0]).join('\n'));
  return erg.ausgang;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (e) => {
      console.error(`Fehler: ${e && e.message ? e.message : e}`);
      process.exitCode = 1;
    },
  );
}
