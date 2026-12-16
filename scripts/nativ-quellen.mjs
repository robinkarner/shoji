// The source files of a native bundle (moved out of scripts/worklet-wache.mjs in Paket r14-gf11, so the static guards
// (scripts/statische-wachen.mjs) and the worklet guard share one definition without loading Babel). Pure, no side effects.

import { readdirSync } from 'node:fs';
import { join } from 'node:path';

const CODE_EXT_RE = /\.(tsx?|jsx?)$/;

/**
 * The files of `files` (repo-relative, '/') that go into a native bundle: no .web, no .d.ts, a plain file only where no .native
 * (or .ios and .android) sibling replaces it, a .native file only where not both .ios and .android replace it.
 */
export function nativeSources(files) {
  const set = new Set(files);
  const has = (base, plat) => ['ts', 'tsx', 'js', 'jsx'].some((e) => set.has(`${base}.${plat}.${e}`));
  const out = [];
  for (const f of files) {
    if (!CODE_EXT_RE.test(f) || f.endsWith('.d.ts') || /\.web\.[jt]sx?$/.test(f)) continue;
    const m = /^(.*?)(?:\.(ios|android|native))?\.[jt]sx?$/.exec(f);
    const [, base, plat] = m;
    if (!plat && (has(base, 'native') || (has(base, 'ios') && has(base, 'android')))) continue;
    if (plat === 'native' && has(base, 'ios') && has(base, 'android')) continue;
    out.push(f);
  }
  return out;
}

/** Every file below `dir`, relative to it with '/'. */
export function listFiles(dir, rel = '') {
  const out = [];
  for (const e of readdirSync(join(dir, rel), { withFileTypes: true })) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...listFiles(dir, r));
    else out.push(r);
  }
  return out;
}
