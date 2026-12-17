// Metro's transform cache (os.tmpdir()/metro-cache, shared by every export and the dev server) is keyed by the sources and the
// Babel config, not by app.json – but babel-preset-expo inlines app.json (the web manifest, Constants.expoConfig.version) while
// transforming expo-constants. After a change to app.json a cached transform keeps the old manifest: the test build and the
// measuring build still said „Shoji 1.0.9“ after the bump to 1.0.10 (r13-k4 red in the acceptance of Los 1.1-GL, 2026-12-12).
// The web export scripts (export-test, serve-dist, build-stable) therefore add --clear once whenever app.json differs from the
// one the last export of this tree bundled; the mark is .werkstatt/metro-app-json.txt. A running dev server keeps its own
// memory: after a change to app.json it needs a restart with --clear (Expo's own advice).

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** Hash of app.json as Metro reads it (line endings aside: git may check out CRLF). */
export function appJsonMark(repo) {
  return createHash('sha256').update(readFileSync(join(repo, 'app.json'), 'utf8').replace(/\r\n/g, '\n')).digest('hex');
}

const markFile = (repo) => join(repo, '.werkstatt', 'metro-app-json.txt');

/**
 * Before an export: `flag` is ' --clear' when app.json changed since the last export of this tree (or none left a mark yet),
 * else ''; `remember()` after a successful export records the app.json the cache now holds.
 */
export function metroCacheFor(repo) {
  const file = markFile(repo);
  const mark = appJsonMark(repo);
  const last = existsSync(file) ? readFileSync(file, 'utf8').trim() : '';
  return {
    flag: last === mark ? '' : ' --clear',
    remember() {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, `${mark}\n`);
    },
  };
}
