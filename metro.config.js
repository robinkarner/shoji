// Metro: .sql-Dateien (Drizzle-Migrationen) als Quelltext auflösen.
const fs = require('fs');
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
config.resolver.sourceExts.push('sql');

// Expo Router web history fix (Befund FS5-ANSICHTSWECHSEL-B1, Nachweis docs/nachweise/runde12/fs5-ansichtswechsel/): the router's
// memory history (expo-router/build/fork/createMemoryHistory.js) does not resync its private index on a browser back/forward, so a
// later forward into the newest entry, or a back into an entry changed meanwhile, mounted every scene anew. Web bundles get a copy
// with that one line added (scripts/patches/expo-router/, header there); native bundles never load the file (useLinking.native.js).
// The copy is used only while it fits the installed router (version and original unchanged). Otherwise the web bundle fails at
// once with what to do: a silent fallback would bring the bug back unnoticed, a stale copy could break a newer router.
// Remove the block, the copy and 'scripts/patches' in scripts/export-test.mjs when expo-router fixes the popstate index.
const ROUTER_PATCH_VERSION = '57.0.25';
const ROUTER_DIR = path.dirname(require.resolve('expo-router/package.json', { paths: [__dirname] }));
const ROUTER_HISTORY = path.join(ROUTER_DIR, 'build', 'fork', 'createMemoryHistory.js');
const ROUTER_HISTORY_PATCH = path.join(__dirname, 'scripts', 'patches', 'expo-router', 'createMemoryHistory.js');
const ROUTER_PATCH_MARK = '// app patch';
const samePath = (a, b) => !!a && !!b && path.relative(a, b) === '';

let routerPatchFits = false;
/** Throws unless the copy is the installed original plus the marked line (line endings aside: git may check out CRLF). */
function assertRouterPatchFits() {
  if (routerPatchFits) return;
  const read = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const version = JSON.parse(read(path.join(ROUTER_DIR, 'package.json'))).version;
  const copy = read(ROUTER_HISTORY_PATCH);
  const unpatched = copy
    .slice(copy.indexOf('*/\n') + 3)
    .split('\n')
    .filter((line) => !line.includes(ROUTER_PATCH_MARK))
    .join('\n');
  const problem =
    version !== ROUTER_PATCH_VERSION
      ? `expo-router ${version} is installed, the patch was made for ${ROUTER_PATCH_VERSION}`
      : unpatched !== read(ROUTER_HISTORY)
        ? `${path.relative(__dirname, ROUTER_HISTORY_PATCH)} without its header and the marked line differs from ${path.relative(__dirname, ROUTER_HISTORY)}`
        : null;
  if (problem) {
    throw new Error(
      `metro.config.js (Befund FS5-ANSICHTSWECHSEL-B1): ${problem}. Check whether the installed createMemoryHistory.js resyncs ` +
        '`index` in the popstate listener of `listen`. If it does, remove the patch (resolver block in metro.config.js, ' +
        "scripts/patches/expo-router/, 'scripts/patches' in scripts/export-test.mjs). If not, re-create the copy from the new " +
        'original (header plus the one marked line) and set ROUTER_PATCH_VERSION; then run tests/web/r12-fs-zustand.spec.ts.',
    );
  }
  routerPatchFits = true;
}

const previousResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  const resolve = previousResolveRequest ?? context.resolveRequest;
  // the copy's own imports (nanoid) resolve as from the original's place in node_modules
  const fromPatch = context.originModulePath?.endsWith('createMemoryHistory.js') && samePath(context.originModulePath, ROUTER_HISTORY_PATCH);
  const from = fromPatch ? { ...context, originModulePath: ROUTER_HISTORY } : context;
  const result = resolve(from, moduleName, platform);
  if (platform === 'web' && result?.type === 'sourceFile' && result.filePath.endsWith('createMemoryHistory.js') && samePath(result.filePath, ROUTER_HISTORY)) {
    assertRouterPatchFits();
    return { type: 'sourceFile', filePath: ROUTER_HISTORY_PATCH };
  }
  return result;
};

// Working folders live inside the repo (Robin N048: workshop .werkstatt/, git worktrees .worktrees/) next to the checked
// builds (.stable/, dist-native/). They are no app source; crawling their thousands of files made the dev server slower by
// the hour (2026-10-21). Keep Metro's file map out of them. The patterns are anchored at this project's root: a git worktree
// under .worktrees/<name>/ is a project root of its own, and an unanchored /.worktrees/ would block every one of its files.
const underRoot = (dir) =>
  new RegExp(
    `^${path
      .join(__dirname, dir)
      .split(/[/\\]/)
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('[/\\\\]')}[/\\\\].*`,
  ); // no flags: Metro combines all blockList patterns into one and refuses patterns with different flags
const previousBlockList = config.resolver.blockList;
config.resolver.blockList = [
  ...(Array.isArray(previousBlockList) ? previousBlockList : previousBlockList ? [previousBlockList] : []),
  underRoot('.werkstatt'),
  underRoot('.worktrees'),
  underRoot('.stable'),
  underRoot('dist-native'),
];

// Dev-Server: Die Expo-CLI komprimiert .bundle- und .map-Antworten (gzip/br) bei jedem Abruf neu. Beim ≈ 13 MB großen
// Dev-Bundle dauert das hier ≈ 65 s, unkomprimiert kommt es über localhost in ≈ 1 s – jeder Seitenaufruf im Browser
// wartete also eine Minute. Die Komprimierung entscheidet erst beim Schreiben der Antwort anhand von Accept-Encoding;
// für Bundles und Source-Maps wird der Header deshalb vor Metro entfernt. Der Produktions-Export (expo export) ist
// davon nicht betroffen.
const previousEnhance = config.server.enhanceMiddleware;
config.server.enhanceMiddleware = (middleware, server) => {
  const inner = previousEnhance ? previousEnhance(middleware, server) : middleware;
  return (req, res, next) => {
    const path = (req.url || '').split('?')[0];
    if (path.endsWith('.bundle') || path.endsWith('.map')) delete req.headers['accept-encoding'];
    return inner(req, res, next);
  };
};

module.exports = config;
