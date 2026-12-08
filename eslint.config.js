// ESLint (Flat Config): Basis eslint-config-expo, dazu die Grenzregeln aus Plan §4.2 („vom Linter gehalten“).
// Der Grep-Teil von §4.2 (Farbwerte nur in tokens.ts, keine „Amber“/„Orange“) steht in tests/unit/boundaries.test.ts.
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

// ---------------------------------------------------------------------------------------------
// Bausteine für no-restricted-imports (Regex auf die Import-Quelle, wie sie im Code steht)
// ---------------------------------------------------------------------------------------------

const CORE_REASON = 'Plan §4.2: src/core ist reines TypeScript';

/** Verbotene Quellen im Kern. Die allow*-Schalter nehmen einzelne Pakete für die Store-Adapter wieder heraus. */
function corePatterns({ allowExpoSqlite = false, allowDrizzle = false, allowDexie = false } = {}) {
  return [
    { regex: '^react(-dom)?(/.*)?$', message: `${CORE_REASON} – kein React.` },
    // react-native, react-native-*, @react-native/*, lucide-react-native: alles mit RN-Laufzeit
    { regex: 'react-native', message: `${CORE_REASON} – kein React Native (auch kein Reanimated/Worklets/Gesture Handler).` },
    {
      regex: allowExpoSqlite ? '^(?!expo-sqlite(/|$))(@expo/|expo($|/|-))' : '^(@expo/|expo($|/|-))',
      message: `${CORE_REASON} – kein Expo (Ausnahme: expo-sqlite in den .native-Store-Adaptern).`,
    },
    { regex: '^zustand(/.*)?$', message: `${CORE_REASON} – UI-Zustand gehört nach src/ui/state.` },
    ...(allowDrizzle
      ? []
      : [{ regex: '^drizzle-orm(/|$)', message: 'Plan §4.2: Drizzle nur in store/schema.ts und den .native-Store-Adaptern.' }]),
    ...(allowDexie
      ? []
      : [{ regex: '^dexie(/|$)', message: 'Plan §4.2: Dexie nur in store/createRepository.ts und store/db.ts.' }]),
    { regex: '^@/(ui|platform|dev|app)(/|$)', message: `${CORE_REASON} – keine Importe aus src/ui, src/platform, src/dev, src/app.` },
    // Relativ aus src/core/<bereich>/ heraus: ../../ui/… usw.
    { regex: '^(\\.\\./)+(ui|platform|dev|app)(/|$)', message: `${CORE_REASON} – keine relativen Importe nach src/ui, src/platform, src/dev, src/app.` },
  ];
}

function restrict(patterns) {
  return ['error', { patterns }];
}

// r14-rb1 (E6, Überläufe Fund 10): Text and TextInput only through the text shell, which caps the system's text size natively.
// In the Flat Config a later entry replaces the rule for the same files – so this pattern joins the existing list of the routes
// and is the only list for src/ui; the shell's own files are let off at the end.
const TEXT_SHELL = {
  regex: '^react-native$',
  importNames: ['Text', 'TextInput'],
  message: 'E6: Text und TextInput nur über die Text-Hülle @/ui/common/AppText (nativ höchstens 1,2-fache Schrift).',
};
const TEXT_SHELL_FILES = ['src/ui/common/AppText.tsx', 'src/ui/common/AppText.native.tsx', 'src/ui/common/AppText.web.tsx'];

module.exports = defineConfig([
  {
    ignores: [
      'node_modules/**',
      '.werkstatt/**',
      '.worktrees/**',
      '.stable/**',
      'dist-native/**',
      'android/**',
      'ios/**',
      '.expo/**',
      'dist/**',
      'web-build/**',
      'drizzle/**',
      'coverage/**',
      'playwright-report/**',
      'test-results/**',
      'expo-env.d.ts',
    ],
  },
  ...expoConfig,

  // React-Compiler-Diagnosen aus eslint-plugin-react-hooks 7: Der Compiler ist aus (app.json experiments.reactCompiler: false).
  // `immutability` meldet jede Reanimated-Zuweisung `sharedValue.value = …` (Plan §4.3 Regel 3, Drag-Physik in Worklets),
  // `refs` das „neueste Werte im Ref“-Muster der Gesten-Hooks und useAnimatedRef. Zur Laufzeit korrekt, daher Warnung statt Fehler;
  // vor einem Einschalten des Compilers wären die Stellen auf `.get()`/`.set()` umzustellen.
  {
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      'react-hooks/immutability': 'warn',
      'react-hooks/refs': 'warn',
    },
  },

  // Kern: reines TypeScript (Plan §4.2, §4.3 Regel 4)
  {
    files: ['src/core/**/*.{ts,tsx,js,jsx}'],
    rules: { 'no-restricted-imports': restrict(corePatterns()) },
  },
  // Ausnahmen nach Plan §4.2 – spätere Einträge überschreiben die Regel für genau diese Dateien.
  {
    files: ['src/core/store/createRepository.native.ts', 'src/core/store/db.native.ts'],
    rules: { 'no-restricted-imports': restrict(corePatterns({ allowExpoSqlite: true, allowDrizzle: true })) },
  },
  {
    files: ['src/core/store/createRepository.ts', 'src/core/store/db.ts'],
    rules: { 'no-restricted-imports': restrict(corePatterns({ allowDexie: true })) },
  },
  {
    // Plan §4.1 führt schema.ts (Drizzle) im Kern: drizzle-orm/sqlite-core ist reines JS ohne Treiber
    // und wird auch vom Vitest-Tabellenvergleich gelesen. Nur dieses Unterpaket ist hier erlaubt.
    files: ['src/core/store/schema.ts'],
    rules: {
      'no-restricted-imports': restrict([
        ...corePatterns({ allowDrizzle: true }),
        { regex: '^drizzle-orm(?!/sqlite-core$)(/|$)', message: 'Plan §4.1: schema.ts nutzt nur drizzle-orm/sqlite-core.' },
      ]),
    },
  },

  // Routen: keine Datenbanktreiber, nur DbGate und createRepository (Plan §4.2)
  {
    files: ['src/app/**/*.{ts,tsx,js,jsx}'],
    rules: {
      'no-restricted-imports': restrict([
        { regex: '^expo-sqlite(/|$)', message: 'Plan §4.2: app/** importiert nie expo-sqlite – nur DbGate und createRepository.' },
        { regex: '^drizzle-orm(/|$)', message: 'Plan §4.2: app/** importiert nie drizzle-orm – nur DbGate und createRepository.' },
        { regex: '^dexie(/|$)', message: 'Plan §4.2: app/** greift nie direkt auf die Datenbank zu – nur DbGate und createRepository.' },
        {
          regex: '^@/core/store/(db|schema)(\\.native)?$',
          message: 'Plan §4.2: app/** greift nie direkt auf die Datenbank zu – nur DbGate und createRepository.',
        },
        TEXT_SHELL,
      ]),
    },
  },

  // Bauteile: Text und TextInput nur über die Text-Hülle (r14-rb1, E6) – die einzige no-restricted-imports-Liste für src/ui
  {
    files: ['src/ui/**/*.{ts,tsx,js,jsx}'],
    rules: { 'no-restricted-imports': restrict([TEXT_SHELL]) },
  },
  // Ausnahme: die Hülle selbst (spätere Einträge überschreiben die Regel für genau diese Dateien)
  {
    files: TEXT_SHELL_FILES,
    rules: { 'no-restricted-imports': 'off' },
  },
]);
