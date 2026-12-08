// Old spellings of stored names the app still reads or cleans up (r13-rb1, Robin N191 „boardy clearen (vorsicht)“; R6-E4,
// R6-E5, R6-E6). Each stands here exactly once – nowhere else in src/ (guard: tests/unit/appName.test.ts, group 5) – and never
// gets written again. The new names are neutral literals in their own files (never derived from APP_NAME or APP_FILE), so the
// next change of the product name renames nothing stored. What keeps its old name for good (the five browser databases, the
// keys in browser storage, the ICS UID) is no old spelling and stays in its own file (R6-E3, R6-E7; storedNames.test.ts).

/** Format of the sync folder's manifest.json before 1.0: every workspace made until then says it, so it is read forever and never written. */
export const LEGACY_SYNC_FORMAT = 'boardi-sync';

/** Format of an export package's manifest.json before 1.0: Robin's earlier ZIP packages say it, so the import reads it forever. */
export const LEGACY_PACKAGE_FORMAT = 'boardi-export';

/** Keychain prefix of the native key store before 1.0: a probe app under the same bundle id left items there, cleaned at the first start. */
export const LEGACY_KEY_ITEM_PREFIX = 'boardy-keys.';

/** The registry of those items (r13-sic1) under the old prefix: read once at the first start to delete what it names, then deleted itself. */
export const LEGACY_KEY_REGISTRY_ITEM = `${LEGACY_KEY_ITEM_PREFIX}registry`;
