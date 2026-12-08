// Worklet guard (Paket r14-gf1, Auftrag runde14-1.0.1 Paket GF1 requirement 3; Robin N214 „Pinwand stürzt einfach die App
// ab.“, N215 „dann musst du das in Zukunft zumindest erkennen“). Part of npm run check (blocking): npm run check:worklets.
//
// Natively every worklet runs on the UI runtime. A function of its closure that is no worklet arrives there as Worklets' remote
// function guard and throws when called („Tried to synchronously call a Remote Function“); a release build closes the app
// (diagnosis .werkstatt/r16/diagnose/pinnwand-absturz/BERICHT.md: deleteZoneRect in the pinboard's delete zone). The web and
// Jest run worklets on the JS thread and never notice. This check transforms the native sources of src (no .web files; a plain
// file only where no .native/.ios+.android sibling replaces it) with the project's Babel config as Metro does for an iOS
// release build, and checks every worklet the Worklets plugin emits, by its code as the UI runtime gets it (`__initData.code`):
//
//   1. Calls of closure names (`f()`, `obj.m()`): allowed are worklets (own code, resolved across modules, through hook return
//      objects, useCallback, useMemo, destructuring and factory parameters), library worklets of LIBRARY_WORKLETS, the
//      SharedValue methods get, set and modify, built-in methods of captured data (BUILTIN_METHODS: strings, arrays) and a
//      function handed to scheduleOnRN/runOnJS. A name the analysis cannot resolve (a prop, a parameter, a context value)
//      counts as a worklet only when every definition of that name in src (binding or object property, so also JSX props) is
//      one. Everything else is a finding: a plain function, a function of a library not listed, a member of a plain function
//      (a store hook's getState), an unresolvable name with a plain definition or none.
//   2. A plain function handed to the UI thread as a callback (withTiming/withSpring/withDecay/withRepeat callback,
//      scheduleOnUI/runOnUI inside a worklet) – it would be called there as well.
//   3. A free name in the worklet's code that is no global of the UI runtime (UI_GLOBALS): natively a ReferenceError. L-01: the
//      plugin destructures the closure in the body (`const {X} = this.__closure`), which a parameter default cannot see – a
//      module value as a default (`tolerance = TEXT_HIT_TOLERANCE`) throws on the UI thread whenever the argument is left out.
//   A gesture callback of a chain with `.runOnJS(true)` runs on the JS thread and is not checked; worklets nested in it are.
//
// Fast enough for npm run check: only files that can contain a worklet are transformed first (WORKLET_TRIGGER_RE, the names the
// plugin workletizes by), others only when a name must be resolved there; transformed code is cached by content in
// node_modules/.cache/worklet-wache (key: file, source, Babel config and plugin version). The rules are pure functions over a
// source map, exported for tests/unit/workletWache.test.ts.
//
//   npm run check:worklets                         all of src; exit code 1 on a finding
//   node scripts/worklet-wache.mjs --alle          also list every checked call (resolution and reason), to clear a candidate
//   node scripts/worklet-wache.mjs --stand <rev>   the sources of src at a git revision (e.g. ipa-1.0.0), not the working tree

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { listFiles, nativeSources } from './nativ-quellen.mjs';

const require = createRequire(import.meta.url);
const babel = require('@babel/core');
const parser = require('@babel/parser');
const traverse = require('@babel/traverse').default;

export const REPO = resolve(fileURLToPath(new URL('..', import.meta.url)));

/** Metro's caller for an iOS release build (what the IPA's bundle is made from). */
const CALLER = { name: 'metro', bundler: 'metro', platform: 'ios', isDev: false, isServer: false, supportsStaticESM: true };

/**
 * The names the Worklets plugin (react-native-worklets/plugin, `reanimatedFunctionHooks`, gesture builder chains, layout
 * animation callbacks, worklet classes and context objects) makes worklets by, and the directive itself: a file without any of
 * them has no worklet.
 */
export const WORKLET_TRIGGER_RE =
  /worklet|useAnimatedStyle|useAnimatedProps|createAnimatedPropAdapter|useDerivedValue|useAnimatedReaction|useAnimatedScrollHandler|useFrameCallback|withTiming|withSpring|withDecay|withRepeat|runOnUI|scheduleOnUI|executeOnUIRuntimeSync|runOnRuntime|scheduleOnRuntime|withCallback|Gesture\.|use[A-Z][a-zA-Z]*Gesture/;

/** Gesture builder callbacks the plugin workletizes (react-native-worklets/plugin `gestureHandlerBuilderMethods`). */
const GESTURE_CALLBACKS = new Set(['onBegin', 'onStart', 'onEnd', 'onFinalize', 'onUpdate', 'onChange', 'onTouchesDown', 'onTouchesMove', 'onTouchesUp', 'onTouchesCancelled']);

/**
 * Library functions that are worklets natively (checked in the package sources: a `'worklet'` directive in the function, or a
 * worklet-safe built-in of the UI runtime). A library function called in a worklet that is not listed is a finding: check its
 * source in node_modules and add it here with the place.
 */
export const LIBRARY_WORKLETS = new Map([
  // react-native-worklets/src/threads.ts (scheduleOnRN, runOnJS: 'worklet'), src/runtimes.ts
  ['react-native-worklets:scheduleOnRN', 'src/threads.ts'],
  ['react-native-worklets:runOnJS', 'src/threads.ts'],
  ['react-native-reanimated:runOnJS', 're-export of react-native-worklets'],
  // react-native-reanimated/src/animation/*.ts: each animation function starts with 'worklet'
  ['react-native-reanimated:withTiming', 'src/animation/timing.ts'],
  ['react-native-reanimated:withSpring', 'src/animation/spring/spring.ts'],
  ['react-native-reanimated:withDecay', 'src/animation/decay/decay.ts'],
  ['react-native-reanimated:withDelay', 'src/animation/delay.ts'],
  ['react-native-reanimated:withRepeat', 'src/animation/repeat.ts'],
  ['react-native-reanimated:withSequence', 'src/animation/sequence.ts'],
  ['react-native-reanimated:withClamp', 'src/animation/clamp.ts'],
  ['react-native-reanimated:cancelAnimation', 'src/animation/util.ts'],
  // react-native-reanimated/src/platformFunctions/*.ts and src/interpolation.ts, src/interpolateColor.ts
  ['react-native-reanimated:measure', 'src/platformFunctions/measure.ts'],
  ['react-native-reanimated:scrollTo', 'src/platformFunctions/scrollTo.ts'],
  ['react-native-reanimated:interpolate', 'src/interpolation.ts'],
  ['react-native-reanimated:clamp', 'src/interpolation.ts'],
  ['react-native-reanimated:interpolateColor', 'src/interpolateColor.ts'],
]);

/** Methods of captured data that exist on the UI runtime (a captured string or array is copied with its prototype). */
export const BUILTIN_METHODS = new Set([
  'indexOf', 'lastIndexOf', 'includes', 'startsWith', 'endsWith', 'slice', 'substring', 'split', 'trim', 'toLowerCase', 'toUpperCase', 'charAt', 'charCodeAt', 'padStart', 'padEnd', 'repeat', 'replace', 'concat', 'at',
  'map', 'filter', 'find', 'findIndex', 'findLast', 'findLastIndex', 'some', 'every', 'forEach', 'reduce', 'join', 'push', 'pop', 'shift', 'unshift', 'splice', 'sort', 'reverse', 'fill', 'keys', 'values', 'entries',
  'toFixed', 'toString', 'hasOwnProperty', 'has', 'get',
]);

/** SharedValue methods (Reanimated 4: value, get, set, modify). */
const SHARED_METHODS = new Set(['get', 'set', 'modify']);

/** Library calls whose result is a SharedValue or an animated ref (methods get/set/modify, value). */
const SHARED_FACTORIES = new Set(['useSharedValue', 'makeMutable', 'useDerivedValue', 'useAnimatedRef', 'useScrollViewOffset', 'useScrollOffset', 'useAnimatedKeyboard', 'useAnimatedSensor']);

/** Globals of the UI runtime a worklet may name without capturing them (Hermes built-ins and what Worklets installs). */
export const UI_GLOBALS = new Set([
  'Math', 'Object', 'Array', 'Number', 'String', 'Boolean', 'JSON', 'Date', 'Infinity', 'NaN', 'undefined', 'Symbol', 'Map', 'Set', 'WeakMap', 'WeakSet', 'Promise', 'Error', 'TypeError', 'RangeError', 'RegExp',
  'isNaN', 'isFinite', 'parseInt', 'parseFloat', 'console', 'global', 'globalThis', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval',
  'queueMicrotask', 'Float32Array', 'Float64Array', 'Int32Array', 'Uint8Array', 'ArrayBuffer', 'arguments', '_WORKLET', '_log', '__DEV__',
]);

/** Callback positions of library worklets that call a function on the UI thread (react-native-worklets/plugin arg indices). */
const UI_CALLBACK_ARGS = new Map([
  ['withTiming', 2], ['withSpring', 2], ['withDecay', 1], ['withRepeat', 3], ['scheduleOnUI', 0], ['runOnUI', 0],
]);

/** Plugin-made names in the worklet code that are no free names (`_e`, the init data). */
const GENERATED_RE = /^(_e|_worklet_\d+_init_data)$/;

// ---------------------------------------------------------------------------------------------------------------------------
// Sources and resolution

// nativeSources: which files go into a native bundle (shared with scripts/statische-wachen.mjs since r14-gf11)
export { nativeSources };

const RESOLVE_EXTS = ['.ios.tsx', '.ios.ts', '.native.tsx', '.native.ts', '.tsx', '.ts', '.ios.js', '.native.js', '.js', '.jsx'];

/** posix-style join and normalisation of a repo-relative path */
function normalize(p) {
  const out = [];
  for (const part of p.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') out.pop();
    else out.push(part);
  }
  return out.join('/');
}

/** The repo-relative file an import of `spec` from `from` loads natively (iOS order), or null for a package. */
export function resolveImport(from, spec, has) {
  let base;
  if (spec.startsWith('@/')) base = `src/${spec.slice(2)}`;
  else if (spec.startsWith('.')) base = normalize(`${from.split('/').slice(0, -1).join('/')}/${spec}`);
  else return null;
  for (const e of RESOLVE_EXTS) if (has(base + e)) return base + e;
  for (const e of RESOLVE_EXTS) if (has(`${base}/index${e}`)) return `${base}/index${e}`;
  if (has(base)) return base;
  return { missing: base };
}

// ---------------------------------------------------------------------------------------------------------------------------
// Transform (with cache) and module records

const BABEL_CONFIG = join(REPO, 'babel.config.js');

function versionOf(pkg) {
  try {
    return JSON.parse(readFileSync(join(REPO, 'node_modules', pkg, 'package.json'), 'utf8')).version;
  } catch {
    return '?';
  }
}

/**
 * Babel output of one source as Metro builds it for an iOS release bundle, and the original lines of each worklet's references
 * (`lines`: worklet name → { first, refs: name → [line, …] in source order }). The release form keeps no source map in the init
 * data; the nodes the plugin moves into a worklet's factory keep their position in the source, so the table comes from the
 * transformed AST before it is printed.
 * @returns {{ code: string, lines: Record<string, { first: number | null, refs: Record<string, number[]> }> }}
 */
export function transformSource(rel, source) {
  const res = babel.transformSync(source, {
    filename: join(REPO, rel),
    cwd: REPO,
    caller: CALLER,
    babelrc: false,
    configFile: BABEL_CONFIG,
    sourceType: 'module',
    // a release build: Metro sets NODE_ENV/BABEL_ENV production, the Worklets plugin then emits its release form (isRelease)
    envName: 'production',
    ast: true,
    sourceMaps: false,
    compact: false,
    comments: false,
  });
  return { code: res.code, lines: lineTable(res.ast) };
}

/** The original lines of the references in each worklet's inner function (see transformSource). */
function lineTable(ast) {
  const table = {};
  traverse(ast, {
    AssignmentExpression(p) {
      const l = p.node.left;
      if (l.type !== 'MemberExpression' || l.property?.name !== '__closure' || l.object.type !== 'Identifier') return;
      const inner = innerFunction(p.getFunctionParent(), l.object.name);
      const refs = {};
      const add = (r) => {
        const line = r.node.loc?.start.line;
        if (line === undefined) return;
        (refs[r.node.name] ??= []).push(line);
      };
      if (inner) {
        for (const param of inner.get('params')) {
          if (param.isIdentifier()) continue;
          param.traverse({ ReferencedIdentifier: add });
        }
        inner.get('body').traverse({ ReferencedIdentifier: add });
      }
      table[l.object.name] = { first: inner?.node.loc?.start.line ?? null, refs };
    },
  });
  return table;
}

/** The worklet's inner function in its factory: `var X = function (…) {…}`. */
function innerFunction(factoryFn, name) {
  const decl = factoryFn?.get('body').get('body').find((s) => s.isVariableDeclaration() && s.node.declarations[0]?.id.name === name);
  const init = decl?.get('declarations.0.init');
  return init?.isFunction() ? init : null;
}

/** A transform cache in node_modules/.cache/worklet-wache: key = file, source, Babel config, preset and plugin versions. */
function makeCache(dir) {
  if (!dir) return null;
  const salt = [readFileSync(BABEL_CONFIG, 'utf8'), versionOf('react-native-worklets'), versionOf('babel-preset-expo'), versionOf('@babel/core'), 'v3'].join('|');
  try {
    mkdirSync(dir, { recursive: true });
  } catch {
    return null;
  }
  const used = new Set();
  return {
    get(rel, source) {
      const key = createHash('sha1').update(salt).update('\0').update(rel).update('\0').update(source).digest('hex');
      const file = join(dir, `${key}.json`);
      used.add(`${key}.json`);
      if (existsSync(file)) {
        try {
          return JSON.parse(readFileSync(file, 'utf8'));
        } catch {
          // a broken entry is made again
        }
      }
      const out = transformSource(rel, source);
      try {
        writeFileSync(file, JSON.stringify(out));
      } catch {
        // a cache that cannot be written only costs time
      }
      return out;
    },
    /** Removes the entries this run did not use (older versions of the sources), so the cache does not grow. */
    prune() {
      try {
        for (const f of readdirSync(dir)) if (!used.has(f)) rmSync(join(dir, f), { force: true });
      } catch {
        // only tidiness
      }
    },
  };
}

function parseModule(code) {
  return parser.parse(code, { sourceType: 'module', plugins: ['jsx'] });
}

/** Is `node` the release form of a worklet: `function XFactory(_ref) { …; X.__workletHash = n; …; return X; }({ … })`? */
function isWorkletFactoryCall(node) {
  if (node?.type !== 'CallExpression' || node.callee.type !== 'FunctionExpression') return false;
  return node.callee.body.body.some(
    (s) => s.type === 'ExpressionStatement' && s.expression.type === 'AssignmentExpression' && s.expression.left.type === 'MemberExpression' && s.expression.left.property?.name === '__workletHash',
  );
}

class Mod {
  constructor(rel, { code, lines }) {
    this.rel = rel;
    this.lines = lines ?? {};
    this.ast = parseModule(code);
    this.imports = new Map();
    this.reexports = [];
    this.localExports = new Map();
    this.initData = new Map();
    this.program = null;
    this.worklets = [];
    const mod = this;
    traverse(this.ast, {
      Program(p) {
        mod.program = p;
      },
      ImportDeclaration(p) {
        for (const s of p.node.specifiers) {
          const imported = s.type === 'ImportSpecifier' ? (s.imported.name ?? s.imported.value) : s.type === 'ImportDefaultSpecifier' ? 'default' : '*';
          mod.imports.set(s.local.name, { spec: p.node.source.value, imported });
        }
      },
      ExportNamedDeclaration(p) {
        for (const s of p.node.specifiers) {
          const exported = s.exported.name ?? s.exported.value;
          if (p.node.source) mod.reexports.push({ name: exported, spec: p.node.source.value, imported: s.local?.name ?? exported });
          else mod.localExports.set(exported, s.local.name);
        }
      },
      ExportAllDeclaration(p) {
        mod.reexports.push({ name: '*', spec: p.node.source.value });
      },
      VariableDeclarator(p) {
        const { id, init } = p.node;
        if (id.type !== 'Identifier' || !/^_worklet_\d+_init_data$/.test(id.name) || init?.type !== 'ObjectExpression') return;
        const prop = (k) => init.properties.find((q) => q.key?.name === k)?.value;
        const code = prop('code');
        if (code?.type === 'StringLiteral') mod.initData.set(id.name, { code: code.value });
      },
      AssignmentExpression(p) {
        const l = p.node.left;
        if (l.type === 'MemberExpression' && l.property?.name === '__closure') mod.worklets.push(p);
      },
    });
  }
}

/**
 * The original line of the `index`-th reference of `name` in a worklet (its line table from transformSource; the n-th reference
 * in the worklet's code is the n-th in the source), else the worklet's first line.
 */
export function lineOf(table, name, index) {
  const list = table?.refs[name];
  return list?.[index] ?? list?.[0] ?? table?.first ?? null;
}

// ---------------------------------------------------------------------------------------------------------------------------
// The project: modules on demand, classification of values

/**
 * @param {{ files: string[], read: (rel: string) => string, transform?: (rel: string, source: string) => { code: string, lines: object } }} options
 *   `files`: every repo-relative file (resolution); `read`: its source; `transform`: as transformSource (default: it, uncached).
 */
export function createProject({ files, read, transform = transformSource }) {
  const fileSet = new Set(files);
  const has = (rel) => fileSet.has(rel);
  const mods = new Map();
  const sources = new Map();
  const source = (rel) => {
    if (!sources.has(rel)) sources.set(rel, read(rel));
    return sources.get(rel);
  };
  const load = (rel) => {
    if (!mods.has(rel)) mods.set(rel, new Mod(rel, transform(rel, source(rel))));
    return mods.get(rel);
  };
  return { has, load, source, mods, files: [...fileSet] };
}

const W = (why) => ({ kind: 'worklet', why });
const F = (why) => ({ kind: 'function', why });
const V = (why) => ({ kind: 'value', why });
const U = (why, hint) => ({ kind: 'unknown', why, hint });

/** Classification of an expression node in `scope` of `mod`. Kinds: worklet, function, shared, lib, object, value, unknown. */
function classifyExpr(project, mod, node, scope, seen) {
  if (!node) return U('kein Wert');
  if (isWorkletFactoryCall(node)) return W('Worklet');
  switch (node.type) {
    case 'Identifier':
      return classifyName(project, mod, scope, node.name, seen);
    case 'ArrowFunctionExpression':
    case 'FunctionExpression':
    case 'ObjectMethod':
      return F('Funktion ohne „worklet“');
    case 'ObjectExpression':
      return { kind: 'object', node, mod, scope };
    case 'StringLiteral':
    case 'NumericLiteral':
    case 'BooleanLiteral':
    case 'NullLiteral':
    case 'TemplateLiteral':
    case 'ArrayExpression':
    case 'BinaryExpression':
    case 'UnaryExpression':
    case 'UpdateExpression':
    case 'RegExpLiteral':
    case 'NewExpression':
      return V(node.type);
    case 'ConditionalExpression':
      return merge([classifyExpr(project, mod, node.consequent, scope, seen), classifyExpr(project, mod, node.alternate, scope, seen)]);
    case 'LogicalExpression':
      return merge([classifyExpr(project, mod, node.left, scope, seen), classifyExpr(project, mod, node.right, scope, seen)]);
    case 'SequenceExpression':
      return classifyExpr(project, mod, node.expressions[node.expressions.length - 1], scope, seen);
    case 'MemberExpression': {
      const key = memberKey(node);
      if (key === null) return U('berechneter Zugriff');
      return property(project, classifyExpr(project, mod, node.object, scope, seen), key, seen);
    }
    case 'CallExpression':
      return classifyCall(project, mod, node, scope, seen);
    default:
      return U(node.type);
  }
}

function memberKey(node) {
  if (!node.computed && node.property.type === 'Identifier') return node.property.name;
  if (node.computed && node.property.type === 'StringLiteral') return node.property.value;
  return null;
}

/** Several possible values: one kind when they agree, worklet only when all are worklets. */
function merge(list) {
  const kinds = new Set(list.map((c) => c.kind));
  if (kinds.size === 1) return list[0];
  if (list.some((c) => c.kind === 'function')) return list.find((c) => c.kind === 'function');
  return U('mehrere Werte');
}

/** The value of property `key` of a classified value. */
function property(project, cls, key, seen) {
  if (cls.kind === 'object') {
    let spread = false;
    for (let i = cls.node.properties.length - 1; i >= 0; i--) {
      const p = cls.node.properties[i];
      if (p.type === 'SpreadElement') {
        spread = true;
        continue;
      }
      const k = p.computed ? (p.key.type === 'StringLiteral' ? p.key.value : null) : (p.key.name ?? p.key.value);
      if (k !== key) continue;
      if (p.type === 'ObjectMethod') return F('Methode ohne „worklet“');
      return classifyExpr(project, cls.mod, p.value, cls.scope, seen);
    }
    return spread ? U(`Eigenschaft ${key} aus einem Spread`, key) : V(`kein ${key}`);
  }
  if (cls.kind === 'lib') return { kind: 'lib', pkg: cls.pkg, name: `${cls.name}.${key}` };
  if (cls.kind === 'namespace') return classifyExport(project, cls.target, key, seen);
  if (cls.kind === 'shared') return SHARED_METHODS.has(key) ? W('SharedValue') : key === 'value' ? V('SharedValue.value') : U(`SharedValue.${key}`, key);
  if (cls.kind === 'function') return F(`Eigenschaft ${key} einer Funktion`);
  return U(`${cls.why ?? cls.kind} → ${key}`, key);
}

/** A call's result: shared value factories, useCallback/useMemo, hooks and functions of src by their return value. */
function classifyCall(project, mod, node, scope, seen) {
  const callee = node.callee;
  const calleeCls = classifyExpr(project, mod, callee, scope, seen);
  const name = callee.type === 'Identifier' ? callee.name : callee.type === 'MemberExpression' ? memberKey(callee) : null;
  if (calleeCls.kind === 'lib' && SHARED_FACTORIES.has(calleeCls.name)) return { kind: 'shared', why: calleeCls.name };
  if (calleeCls.kind === 'lib' && calleeCls.pkg === 'react') {
    if (calleeCls.name === 'useCallback') return classifyExpr(project, mod, node.arguments[0], scope, seen);
    if (calleeCls.name === 'useMemo') return returned(project, mod, node.arguments[0], scope, seen);
    if (calleeCls.name === 'useRef') return V('useRef');
    if (calleeCls.name === 'useState') return V('useState');
    return U(`react.${calleeCls.name}`, name);
  }
  if (calleeCls.kind === 'fn-def') return returned(project, calleeCls.mod, calleeCls.node, calleeCls.scope, seen);
  // a zustand store is a hook – a plain function with getState/setState (src/ui/state)
  if (calleeCls.kind === 'lib' && calleeCls.pkg === 'zustand' && calleeCls.name === 'create') return F('Store-Hook (zustand create)');
  if (calleeCls.kind === 'lib') return U(`Ergebnis von ${calleeCls.pkg}.${calleeCls.name}`, name);
  return U(`Ergebnis von ${name ?? 'Aufruf'}`, name);
}

/** What a function (node in mod) returns: its expression body or the agreeing top-level return statements. */
function returned(project, mod, fn, scope, seen) {
  if (!fn || !/Function|ObjectMethod/.test(fn.type)) return U('kein Funktionswert');
  const key = `${mod.rel}#ret@${fn.start}`;
  if (seen.has(key)) return U('Zyklus');
  seen.add(key);
  const fnPath = pathOf(mod, fn);
  const inner = fnPath ? fnPath.scope : scope;
  if (fn.body.type !== 'BlockStatement') return classifyExpr(project, mod, fn.body, inner, seen);
  const results = [];
  fnPath?.traverse({
    Function(p) {
      p.skip();
    },
    ReturnStatement(p) {
      results.push(classifyExpr(project, mod, p.node.argument, p.scope, seen));
    },
  });
  return results.length ? merge(results) : V('kein Rückgabewert');
}

/** The NodePath of a node of a module (for its scope). */
function pathOf(mod, node) {
  let found = null;
  mod.program.traverse({
    enter(p) {
      if (found) return p.stop();
      if (p.node === node) {
        found = p;
        p.stop();
      } else if (p.node.start !== undefined && (p.node.end < node.start || p.node.start > node.end)) p.skip();
    },
  });
  return found;
}

function classifyName(project, mod, scope, name, seen) {
  const b = scope.getBinding(name);
  if (!b) return { kind: 'global', why: `global ${name}` };
  return classifyBinding(project, mod, b, seen);
}

function classifyBinding(project, mod, b, seen) {
  const key = `${mod.rel}#${b.identifier.name}@${b.identifier.start}`;
  if (seen.has(key)) return U('Zyklus');
  seen.add(key);
  if (b.kind === 'module') {
    const imp = mod.imports.get(b.identifier.name);
    if (!imp) return U('Import?');
    const target = resolveImport(mod.rel, imp.spec, project.has);
    if (target === null) return { kind: 'lib', pkg: packageName(imp.spec), name: imp.imported };
    if (typeof target === 'object') return U(`Import ${imp.spec} nicht gefunden`);
    if (imp.imported === '*') return { kind: 'namespace', target };
    return classifyExport(project, target, imp.imported, seen);
  }
  const p = b.path;
  if (b.kind === 'param') return U(`Parameter ${b.identifier.name}`, b.identifier.name);
  if (p.isFunctionDeclaration()) return { ...F('Funktion ohne „worklet“'), kind: 'fn-def', node: p.node, mod, scope: p.scope };
  if (p.isVariableDeclarator()) {
    const { id, init } = p.node;
    if (id.type === 'ObjectPattern') {
      const prop = id.properties.find((q) => q.type === 'ObjectProperty' && patternName(q.value) === b.identifier.name);
      if (!prop) return U('Rest-Muster', b.identifier.name);
      const k = prop.computed ? null : (prop.key.name ?? prop.key.value);
      if (k === null) return U('berechnetes Muster');
      return property(project, classifyExpr(project, mod, init, p.scope, seen), k, seen);
    }
    if (id.type !== 'Identifier') return U('Muster', b.identifier.name);
    if (!init) return U('ohne Anfangswert', b.identifier.name);
    // inside a worklet factory (release form): `name = _refN.name` – the value outside the factory
    if (init.type === 'MemberExpression' && init.object.type === 'Identifier') {
      const ref = p.scope.getBinding(init.object.name);
      const factory = ref?.kind === 'param' ? factoryCallOf(ref.path) : null;
      if (factory) {
        const arg = factory.node.arguments[0];
        const value = arg?.type === 'ObjectExpression' ? arg.properties.find((q) => (q.key?.name ?? q.key?.value) === memberKey(init))?.value : null;
        return value ? classifyExpr(project, mod, value, factory.scope, seen) : U('Fabrik-Argument fehlt');
      }
    }
    const cls = classifyExpr(project, mod, init, p.scope, seen);
    if (cls.kind === 'function' && /Function/.test(init.type)) return { ...cls, kind: 'fn-def', node: init, mod, scope: p.scope };
    return cls;
  }
  return U(`${b.kind} ${p.type}`, b.identifier.name);
}

function patternName(n) {
  if (n.type === 'Identifier') return n.name;
  if (n.type === 'AssignmentPattern' && n.left.type === 'Identifier') return n.left.name;
  return null;
}

/** For a parameter of a worklet factory function: the factory call `function XFactory(_ref) {…}({…})`. */
function factoryCallOf(paramPath) {
  const fn = paramPath.parentPath;
  const call = fn?.parentPath;
  return fn?.isFunctionExpression() && call?.isCallExpression() && call.node.callee === fn.node ? call : null;
}

function packageName(spec) {
  const parts = spec.split('/');
  return spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
}

function classifyExport(project, rel, name, seen) {
  const mod = project.load(rel);
  const localName = mod.localExports.get(name) ?? name;
  if (name === 'default') {
    const d = mod.ast.program.body.find((s) => s.type === 'ExportDefaultDeclaration');
    if (d) {
      if (d.declaration.type === 'Identifier') return classifyName(project, mod, mod.program.scope, d.declaration.name, seen);
      return classifyExpr(project, mod, d.declaration, mod.program.scope, seen);
    }
  }
  const b = mod.program.scope.getBinding(localName);
  if (b) return classifyBinding(project, mod, b, seen);
  for (const r of mod.reexports) {
    if (r.name !== name && r.name !== '*') continue;
    const target = resolveImport(rel, r.spec, project.has);
    if (target === null) return { kind: 'lib', pkg: packageName(r.spec), name: r.name === '*' ? name : r.imported };
    if (typeof target === 'object') continue;
    const res = classifyExport(project, target, r.name === '*' ? name : r.imported, seen);
    if (res.kind !== 'missing') return res;
  }
  return { kind: 'missing', why: `${name} fehlt in ${rel}` };
}

/** Normalised kind: a function definition is a plain function. */
const kindOf = (cls) => (cls.kind === 'fn-def' ? 'function' : cls.kind);

// ---------------------------------------------------------------------------------------------------------------------------
// Definitions by name (fallback for names the analysis cannot resolve)

const WORD_RE_CACHE = new Map();

/**
 * Every definition of `name` in the native sources (a binding or an object property, so also a JSX prop at a call site),
 * classified. Only files whose source contains the word are transformed.
 */
function definitionsOf(project, sourcesList, name, seen) {
  const re = WORD_RE_CACHE.get(name) ?? new RegExp(`(^|[^\\w$])${name.replace(/\$/g, '\\$')}([^\\w$]|$)`);
  WORD_RE_CACHE.set(name, re);
  const defs = [];
  for (const rel of sourcesList) {
    if (!re.test(project.source(rel))) continue;
    const mod = project.load(rel);
    mod.program.traverse({
      ObjectProperty(p) {
        const k = p.node.computed ? null : (p.node.key.name ?? p.node.key.value);
        if (k !== name || p.parentPath.isObjectPattern()) return;
        // the plugin's closure objects and factory arguments only repeat a name
        if (p.parentPath.parentPath.isAssignmentExpression() || (p.parentPath.parentPath.isCallExpression() && isWorkletFactoryCall(p.parentPath.parentPath.node))) return;
        if (p.node.shorthand) return;
        defs.push({ where: `${rel}`, cls: classifyExpr(project, mod, p.node.value, p.scope, new Set(seen)) });
      },
      ObjectMethod(p) {
        const k = p.node.computed ? null : p.node.key.name;
        if (k === name && p.node.kind === 'method') defs.push({ where: rel, cls: F('Methode') });
      },
      VariableDeclarator(p) {
        if (p.node.id.type !== 'Identifier' || p.node.id.name !== name) return;
        const init = p.node.init;
        // a factory local (`name = _ref.name`) is no definition of its own
        if (init?.type === 'MemberExpression' && init.object.type === 'Identifier' && /^_ref\d*$/.test(init.object.name)) return;
        const b = p.scope.getBinding(name);
        if (b) defs.push({ where: rel, cls: classifyBinding(project, mod, b, new Set(seen)) });
      },
      FunctionDeclaration(p) {
        if (p.node.id?.name === name) defs.push({ where: rel, cls: F('Funktion') });
      },
    });
  }
  return defs;
}

// ---------------------------------------------------------------------------------------------------------------------------
// The check

/** Is the worklet value (factory call) a callback of a gesture chain that contains `.runOnJS(true)`? */
function gestureOnJS(valuePath) {
  const call = valuePath.parentPath;
  if (!call?.isCallExpression() || !call.node.arguments.includes(valuePath.node)) return false;
  const callee = call.node.callee;
  if (callee.type !== 'MemberExpression' || !GESTURE_CALLBACKS.has(callee.property?.name)) return false;
  const chainCalls = [];
  // down: the builder calls before this one
  let n = callee.object;
  while (n?.type === 'CallExpression' && n.callee.type === 'MemberExpression') {
    chainCalls.push(n);
    n = n.callee.object;
  }
  // up: the builder calls after this one
  let p = call;
  while (p.parentPath?.isMemberExpression() && p.parentPath.node.object === p.node && p.parentPath.parentPath?.isCallExpression()) {
    p = p.parentPath.parentPath;
    chainCalls.push(p.node);
  }
  return chainCalls.some((c) => c.callee.type === 'MemberExpression' && c.callee.property?.name === 'runOnJS' && c.arguments[0]?.type === 'BooleanLiteral' && c.arguments[0].value === true);
}

/**
 * Checks every worklet of the native sources.
 * @param {ReturnType<typeof createProject>} project
 * @param {{ all?: boolean }} [opts] all: also return every checked use (for clearing candidates)
 */
export function checkWorklets(project, { all = false } = {}) {
  const sourcesList = nativeSources(project.files).filter((f) => f.startsWith('src/'));
  const candidates = sourcesList.filter((rel) => WORKLET_TRIGGER_RE.test(project.source(rel)));
  const findings = [];
  const checked = [];
  const stats = { files: sourcesList.length, transformed: 0, worklets: 0, onJS: 0, uses: 0 };
  const defsCache = new Map();
  const byName = (name) => {
    if (!defsCache.has(name)) defsCache.set(name, definitionsOf(project, sourcesList, name, new Set()));
    return defsCache.get(name);
  };

  /** Verdict for calling a classified value on the UI runtime: null = fine, else the reason. */
  const callVerdict = (cls, label) => {
    const k = kindOf(cls);
    if (k === 'worklet') return { ok: true, why: cls.why ?? 'Worklet' };
    if (k === 'lib') {
      const key = `${cls.pkg}:${cls.name}`;
      return LIBRARY_WORKLETS.has(key) ? { ok: true, why: `Bibliothek ${key}` } : { ok: false, why: `Funktion der Bibliothek ${key} ist nicht als Worklet bekannt (LIBRARY_WORKLETS)` };
    }
    if (k === 'function') return { ok: false, why: `${label} ist keine Worklet-Funktion (${cls.why})` };
    // a name the analysis cannot resolve: every definition of it in src that is known (an unresolvable one only passes a
    // value on) must be a worklet, and there must be one
    const hint = cls.hint ?? label;
    const defs = (hint ? byName(hint) : []).filter((d) => kindOf(d.cls) !== 'unknown');
    if (defs.length && defs.every((d) => kindOf(d.cls) === 'worklet')) return { ok: true, why: `${cls.why}; jede Definition von „${hint}“ in src ist ein Worklet (${defs.length})` };
    const plain = defs.filter((d) => kindOf(d.cls) !== 'worklet');
    return {
      ok: false,
      why: `${label} nicht klärbar (${cls.why})${defs.length ? `; nicht jede Definition von „${hint}“ ist ein Worklet: ${[...new Set(plain.map((d) => `${d.where} (${d.cls.why ?? kindOf(d.cls)})`))].slice(0, 3).join(', ')}` : `; keine klärbare Definition von „${hint}“ in src`}`,
    };
  };

  for (const rel of candidates) {
    const mod = project.load(rel);
    stats.transformed += 1;
    for (const assign of mod.worklets) {
      const fnName = assign.node.left.object.name;
      const factoryFn = assign.getFunctionParent();
      const factoryCall = factoryFn?.parentPath?.isCallExpression() && factoryFn.parentPath.node.callee === factoryFn.node ? factoryFn.parentPath : null;
      stats.worklets += 1;
      if (factoryCall && gestureOnJS(factoryCall)) {
        stats.onJS += 1;
        if (all) checked.push({ file: rel, line: null, worklet: fnName, name: '', use: 'Gesten-Rückruf', ok: true, why: 'Kette mit .runOnJS(true): läuft auf dem JS-Thread, nicht geprüft' });
        continue;
      }
      // the worklet's code on the UI runtime
      const initAssign = factoryFn?.node.body.body.find((s) => s.type === 'ExpressionStatement' && s.expression.left?.property?.name === '__initData');
      const initName = initAssign?.expression.right.name;
      const init = initName ? mod.initData.get(initName) : null;
      if (!init) {
        findings.push({ file: rel, line: null, worklet: fnName, name: '', why: 'Worklet ohne __initData.code (Form des Plugins geändert?) – Wache prüfen' });
        continue;
      }
      // closure name → outer expression (factory argument) and scope
      const outer = new Map();
      const arg = factoryCall?.node.arguments[0];
      if (arg?.type === 'ObjectExpression') for (const q of arg.properties) if (q.type === 'ObjectProperty') outer.set(q.key.name ?? q.key.value, q.value);
      const scope = factoryCall ? factoryCall.scope : assign.scope;
      const clsCache = new Map();
      const cls = (name) => {
        if (!clsCache.has(name)) {
          const node = outer.get(name);
          clsCache.set(name, node ? classifyExpr(project, mod, node, scope, new Set()) : classifyName(project, mod, scope, name, new Set()));
        }
        return clsCache.get(name);
      };
      const table = mod.lines[fnName];
      const firstLine = table?.first ?? null;
      const report = (name, why, line) => findings.push({ file: rel, line, worklet: fnName, name, why });
      const note = (name, use, verdict, line) => {
        stats.uses += 1;
        if (all) checked.push({ file: rel, line, worklet: fnName, name, use, ok: verdict.ok, why: verdict.why });
        if (!verdict.ok) report(name, verdict.why, line);
      };

      let codeAst;
      try {
        codeAst = parser.parse(init.code, { sourceType: 'script' });
      } catch (e) {
        report('', `Code des Worklets nicht lesbar: ${e.message}`, firstLine);
        continue;
      }
      const seenRefs = new Map();
      traverse(codeAst, {
        Program(prog) {
          const fnPath = prog.get('body').find((s) => s.isFunctionDeclaration());
          if (!fnPath) return;
          const closureNames = new Set();
          for (const s of fnPath.node.body.body) {
            const d = s.type === 'VariableDeclaration' ? s.declarations[0] : null;
            if (d?.init?.type === 'MemberExpression' && d.init.object.type === 'ThisExpression' && d.init.property.name === '__closure' && d.id.type === 'ObjectPattern') {
              for (const q of d.id.properties) if (q.value?.type === 'Identifier') closureNames.add(q.value.name);
            }
          }
          const closureOf = (idPath) => {
            const b = idPath.scope.getBinding(idPath.node.name);
            return b && closureNames.has(idPath.node.name) && b.path.isVariableDeclarator() && b.path.node.init?.type === 'MemberExpression' && b.path.node.init.object.type === 'ThisExpression' ? idPath.node.name : null;
          };
          const isRN = (calleeNode, calleePath) => {
            if (calleeNode.type !== 'Identifier') return false;
            const n = calleePath ? closureOf(calleePath) : null;
            if (!n) return false;
            const c = cls(n);
            return c.kind === 'lib' && (c.name === 'scheduleOnRN' || c.name === 'runOnJS');
          };
          fnPath.traverse({
            ReferencedIdentifier(id) {
              const name = id.node.name;
              // the n-th reference of the name here is the n-th in the source (lineOf)
              const nth = seenRefs.get(name) ?? 0;
              seenRefs.set(name, nth + 1);
              const line = lineOf(table, name, nth);
              const own = closureOf(id);
              if (!own) {
                // rule 3: a free name must be a global of the UI runtime
                if (!id.scope.getBinding(name) && !UI_GLOBALS.has(name) && !GENERATED_RE.test(name) && !id.parentPath.isMemberExpression({ property: id.node, computed: false })) {
                  stats.uses += 1;
                  report(name, `„${name}“ ist im Worklet nicht gebunden (die Closure gilt erst im Rumpf, etwa bei einem Modulwert als Parameter-Default, L-01): nativ ein ReferenceError`, line);
                }
                return;
              }
              const parent = id.parentPath;
              // rule 1a: f()
              if (parent.isCallExpression() && parent.node.callee === id.node) {
                note(name, 'Aufruf', callVerdict(cls(name), name), line);
                return;
              }
              // rule 1b: obj.m()
              if (parent.isMemberExpression() && parent.node.object === id.node && parent.parentPath.isCallExpression() && parent.parentPath.node.callee === parent.node) {
                const m = memberKey(parent.node);
                const c = cls(name);
                const k = kindOf(c);
                if (m === null) {
                  note(name, 'Aufruf [?]', { ok: false, why: `berechneter Methodenaufruf an ${name}` }, line);
                } else if (k === 'shared') {
                  note(`${name}.${m}`, 'Methode', SHARED_METHODS.has(m) ? { ok: true, why: 'SharedValue' } : { ok: false, why: `${name}.${m}: keine Methode einer SharedValue` }, line);
                } else if (k === 'object' || k === 'namespace' || k === 'lib') {
                  note(`${name}.${m}`, 'Methode', callVerdict(property(project, c, m, new Set()), `${name}.${m}`), line);
                } else if (k === 'function') {
                  note(`${name}.${m}`, 'Methode', { ok: false, why: `${name} ist eine Funktion (${c.why}); ihr ${m} ist auf dem UI-Thread nicht da` }, line);
                } else if (SHARED_METHODS.has(m)) {
                  // get/set/modify of a value the analysis cannot resolve (a SharedValue in a parameter or prop): the
                  // SharedValue API, or a Map's built-in method
                  note(`${name}.${m}`, 'Methode', { ok: true, why: `SharedValue-Methode an einem nicht klärbaren Wert (${c.why})` }, line);
                } else if (BUILTIN_METHODS.has(m)) {
                  note(`${name}.${m}`, 'Methode', { ok: true, why: `eingebaute Methode der Daten (${c.why})` }, line);
                } else {
                  note(`${name}.${m}`, 'Methode', callVerdict(U(`${c.why} → ${m}`, m), `${name}.${m}`), line);
                }
                return;
              }
              // rule 2: a plain function handed to the UI thread as a callback
              if (parent.isCallExpression() && parent.node.arguments.includes(id.node)) {
                const calleeNode = parent.node.callee;
                if (isRN(calleeNode, parent.get('callee')) && parent.node.arguments[0] === id.node) {
                  if (all) checked.push({ file: rel, line, worklet: fnName, name, use: 'an scheduleOnRN', ok: true, why: 'läuft auf dem JS-Thread' });
                  return;
                }
                const calleeName = calleeNode.type === 'Identifier' ? closureOf(parent.get('callee')) : null;
                const lib = calleeName ? cls(calleeName) : null;
                const index = parent.node.arguments.indexOf(id.node);
                if (lib?.kind === 'lib' && UI_CALLBACK_ARGS.get(lib.name) === index) {
                  const c = cls(name);
                  note(name, `Rückruf von ${lib.name}`, kindOf(c) === 'function' ? { ok: false, why: `${name} läuft als Rückruf von ${lib.name} auf dem UI-Thread, ist aber keine Worklet-Funktion (${c.why})` } : { ok: true, why: c.why ?? kindOf(c) }, line);
                }
              }
            },
          });
          prog.stop();
        },
      });
    }
  }
  findings.sort((a, b) => a.file.localeCompare(b.file) || (a.line ?? 0) - (b.line ?? 0));
  return { findings, checked, stats };
}

// ---------------------------------------------------------------------------------------------------------------------------
// Command

/** Text of a result for the console. */
export function reportText({ findings, stats }, ms) {
  const lines = [];
  for (const f of findings) lines.push(`Fund: ${f.file}${f.line ? `:${f.line}` : ''} (${f.worklet}) ${f.name ? `${f.name}: ` : ''}${f.why}`);
  lines.push(
    `Worklet-Wache: ${stats.files} native Dateien, ${stats.transformed} mit Worklets, ${stats.worklets} Worklets (${stats.onJS} Gesten-Rückrufe mit runOnJS(true) ausgenommen), ${stats.uses} Bezüge geprüft, ${findings.length} Funde${ms === undefined ? '' : `, ${(ms / 1000).toFixed(1)} s`}.`,
  );
  return lines.join('\n');
}

/** The sources of src at a git revision (one `git cat-file --batch` for all blobs): Map path → text. */
function gitSources(rev) {
  const tree = execFileSync('git', ['ls-tree', '-r', rev, '--', 'src'], { cwd: REPO, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const entries = tree
    .split('\n')
    .filter(Boolean)
    .map((l) => {
      const [meta, path] = l.split('\t');
      return { path, sha: meta.split(' ')[2] };
    });
  const out = execFileSync('git', ['cat-file', '--batch'], { cwd: REPO, input: `${entries.map((e) => e.sha).join('\n')}\n`, maxBuffer: 512 * 1024 * 1024 });
  const sources = new Map();
  let at = 0;
  for (const e of entries) {
    const nl = out.indexOf(10, at);
    const size = Number(out.subarray(at, nl).toString('utf8').split(' ')[2]);
    sources.set(e.path, out.subarray(nl + 1, nl + 1 + size).toString('utf8'));
    at = nl + 1 + size + 1;
  }
  return sources;
}

function main(argv) {
  const all = argv.includes('--alle');
  const standAt = argv.indexOf('--stand');
  const rev = standAt >= 0 ? argv[standAt + 1] : null;
  const started = Date.now();
  const atRev = rev ? gitSources(rev) : null;
  const files = atRev ? [...atRev.keys()] : listFiles(join(REPO, 'src')).map((f) => `src/${f}`);
  const read = atRev ? (rel) => atRev.get(rel) : (rel) => readFileSync(join(REPO, rel), 'utf8');
  const cache = makeCache(join(REPO, 'node_modules', '.cache', 'worklet-wache'));
  const project = createProject({ files, read, transform: cache ? (rel, src) => cache.get(rel, src) : transformSource });
  const result = checkWorklets(project, { all });
  // a run at another revision keeps the cache of the working tree
  if (!rev) cache?.prune();
  if (rev) console.log(`Stand ${rev} (aus git, nicht der Arbeitsbaum)`);
  if (all) for (const c of result.checked) console.log(`${c.ok ? 'ok  ' : 'FUND'} ${c.file}${c.line ? `:${c.line}` : ''} (${c.worklet}) ${c.name} [${c.use}]: ${c.why}`);
  console.log(reportText(result, Date.now() - started));
  process.exit(result.findings.length ? 1 : 0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main(process.argv.slice(2));
