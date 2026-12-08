// Sync tempo (Paket r13-su2, Auftrag runde13-release-1.0 „Paket SU2 · Live und schnell“, Anf. 6; Robin N181 „live syncing …
// möglichst schnell“): measures AZ-3 (first sync, join, 50 images), AZ-4 (one change: write and read) and AZ-5 (bytes per small
// run while another device is 7 days offline) against the folder double, the iCloud double and the GitHub double (250 ms per
// request), encrypted as in the app.
//
//   node scripts/messung/sync-tempo.mjs [--nur=first,images,live,quiet] [--aus <datei.json>]
//
// - Runs scripts/messung/sync-tempo-lauf.ts with tsx (the core is TypeScript), upper limit MAX_MIN minutes; prints the JSON and
//   writes it to --aus (default .werkstatt/r10/r13-su2/sync-tempo-<date>.json – raw data stay out of the repository).
// - Times are this computer's wall time: the app's share at the doubles, not a device's (AZ-3 and AZ-4 say „am Gerät nur gemessen“).
// Exit: 0, 1 (the measuring failed), 124 (upper limit).

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
/** Upper limit of one measuring (the GitHub double sleeps 250 ms per request; measured about 3 minutes in all). */
const MAX_MIN = 15;

const args = process.argv.slice(2);
const outAt = args.indexOf('--aus');
const out = outAt >= 0 ? path.resolve(args[outAt + 1]) : path.join(REPO, '.werkstatt', 'r10', 'r13-su2', `sync-tempo-${new Date().toISOString().slice(0, 10)}.json`);
const pass = args.filter((a, i) => a.startsWith('--nur=') && i !== outAt + 1);

const child = spawn(process.execPath, [path.join(REPO, 'node_modules', 'tsx', 'dist', 'cli.mjs'), path.join(REPO, 'scripts', 'messung', 'sync-tempo-lauf.ts'), ...pass], { cwd: REPO, stdio: ['ignore', 'pipe', 'inherit'] });
let text = '';
child.stdout.on('data', (d) => (text += d));
const limit = setTimeout(() => {
  child.kill();
  process.stderr.write(`sync-tempo: Obergrenze ${MAX_MIN} min erreicht\n`);
  process.exit(124);
}, MAX_MIN * 60_000);
child.on('exit', (code) => {
  clearTimeout(limit);
  if (code !== 0) process.exit(1);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, text);
  process.stdout.write(text);
  process.stdout.write(`\nRohdaten: ${path.relative(REPO, out)}\n`);
});
