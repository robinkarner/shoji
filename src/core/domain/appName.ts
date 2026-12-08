// The product name (r13-sn1, Robin N177): what people read says „Shoji“, file names and ids say „shoji“. One source – every
// visible mention uses these two constants (guard: tests/unit/appName.test.ts). Never the stored names: since r13-rb1 (Robin N191)
// they are neutral fixed literals of their own (R6-E4), so a new product name renames nothing stored; the browser databases and
// keys keep the names they were stored under (R6-E3), old spellings stand in legacyNames.ts (DMG-12, tests/unit/storedNames.test.ts).

/** The name people read: top bar, account menu, texts, exports, web shell. */
export const APP_NAME = 'Shoji';

/** The name in file names and ids (lower case): `shoji-2026-11-13.zip`, `shoji-export-….json`, `shoji.txt`. */
export const APP_FILE = 'shoji';
