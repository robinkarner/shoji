// Limits as a single source (r13-s1 requirement 10, DMG conclusions 1.8 and 2): the existing limits of the data set and the
// image limits for the media package. The former places (DOCUMENT_SIZE, TITLE_MAX, SLOT_LABEL_MAX, MAX_SLOTS,
// IMPORT_MAX_FILES/BYTES, CARD_MAX_HEIGHT) refer to this file and keep their names; no behaviour changes.
// Bytes in decimal units (kB = 1000, MB = 1,000,000), as the UI shows them.

/** Text of a document in UTF-8 bytes (Konzept §15: 200 kB; the whole text per change in the sync and in the undo log). */
export const DOCUMENT_MAX_BYTES = 200_000;
/** Title of an item or a pinboard in characters (fits on the card; the import shortens). */
export const TITLE_MAX_CHARS = 120;
/**
 * Short note of an item in characters (code points, like the title; r13-u1 requirement 6, SPEZ-DIALOG round 5): the field takes
 * no more – validateItem does not check it, so older longer notes, imports and devices with an older version lose nothing.
 */
export const NOTE_MAX_CHARS = 1000;
/** Label of a compartment in characters and number of compartments per column (ADR 0011). */
export const SLOT_LABEL_MAX_CHARS = 24;
export const SLOTS_MAX = 12;
/** Stages of a project column (r13-u5w1, U-E12: „Stufen umbenennbar, 2 bis 6, die letzte heißt erledigt“). */
export const STAGES_MIN = 2;
export const STAGES_MAX = 6;
/** Name of a label in characters (r13-u5w1, U5 requirement 1). */
export const LABEL_NAME_MAX_CHARS = 24;
/** Shade of a label, whole numbers (r13-g17, G17-E1; Robin N096 V413 „Regler Stufe 1–10“). */
export const LABEL_SHADE = { min: 1, max: 10 } as const;
/** Estimated duration of an item without a clock time in whole minutes (r13-g17, G17-E4): 5 min to one minute short of a day. */
export const ITEM_DURATION = { min: 5, max: 1439 } as const;
/** Label of a connection between pinboard cards in characters, one line (r13-u5w1, Z0 data part 1). */
export const CANVAS_EDGE_LABEL_MAX_CHARS = 80;
/** Markdown import at once: files and bytes (one undo step, C-E12). */
export const MARKDOWN_IMPORT_MAX_FILES = 100;
export const MARKDOWN_IMPORT_MAX_BYTES = 5_000_000;
/** Largest fixed height of a card on the pinboard in px (the content scrolls inside). */
export const CANVAS_CARD_MAX_HEIGHT_PX = 4000;
/**
 * r14-pw (E28 (1), Robin N214 „die maximale [Breite], wieso?“, N237): the largest width of a card of every kind this version READS
 * (validateCanvasCard: sync, import, merge, actions). What it WRITES is the write limit (core/canvas/cardWidth.ts): the kind's
 * CARD_SIZES maxWidth until every active device reads this limit – 1.0.0 and 1.0.1 refuse a wider card on import.
 */
export const CANVAS_CARD_READ_MAX_WIDTH_PX = 4000;

// --- Images (DMG conclusions 2; proposal, unconfirmed) – used by the media package r13-s6 ------------------------------

/** Original when inserted: larger ones are refused (memory while decoding). */
export const IMAGE_INPUT_MAX_BYTES = 30_000_000;
/** Stored: long edge, JPEG quality, target and maximum size. */
export const IMAGE_MAX_EDGE_PX = 2048;
export const IMAGE_JPEG_QUALITY = 0.8;
export const IMAGE_TARGET_BYTES = 1_000_000;
export const IMAGE_MAX_BYTES = 2_000_000;
/** Preview (the pinboard shows previews only). */
export const IMAGE_PREVIEW_EDGE_PX = 512;
/** Images per document (soft: a hint, no hard block). */
export const IMAGES_PER_DOCUMENT_SOFT = 50;
/** A medium nothing points at any more keeps its bytes on the device at least this long (r13-s6 requirement 8). */
export const ASSET_ORPHAN_DAYS = 30;
/**
 * Largest sealed media file the sync writes (r13-s6 requirement 6): half of GitHub's hard 100 MB per file – a stored image is at
 * most a few MB, so only a broken record could reach it.
 */
export const ASSET_SYNC_FILE_MAX_CHARS = 50_000_000;
/** Web: from this much media on this device Einstellungen › Daten suggests an export (DMG conclusions 2: „Hinweis ab 500 MB“). */
export const ASSET_LOCAL_HINT_BYTES = 500_000_000;

// --- Export and import as a package (r13-s5) ---------------------------------------------------------------------------

/** Entries of one ZIP read at most (a package has a few per document; a vault of notes more). */
export const ARCHIVE_MAX_ENTRIES = 20_000;
/** Unpacked bytes of one ZIP read at most (memory while reading; a ZIP bomb stops here, by the sizes it declares). */
export const ARCHIVE_MAX_BYTES = 200_000_000;
/** Characters of one file or folder name in an exported package (Windows allows 260 per path without a registry change). */
export const ARCHIVE_NAME_MAX_CHARS = 80;
/**
 * UTF-8 bytes of one name in an exported package (R13-S5-B3): APFS and ext4 allow 255 bytes per name – an emoji is 4; 200 leave
 * room for „ (2)“ of a second equal name.
 */
export const ARCHIVE_NAME_MAX_BYTES = 200;
/** A Markdown folder (a vault as ZIP or several files) at once: files and bytes. */
export const MARKDOWN_FOLDER_MAX_FILES = 2_000;
export const MARKDOWN_FOLDER_MAX_BYTES = 50_000_000;
/**
 * An import keeps its rows in ONE undo entry up to this size (its JSON in characters): the undo log lies in the database and in
 * memory, like the 5 MB of the Markdown import. A larger import runs without one: the summary warns before (previewImport), the
 * toast says it after, and undo and redo are emptied – their entries would act on the replaced data set (R13-S5-B2).
 */
export const IMPORT_UNDO_MAX_CHARS = 5_000_000;

// --- Recurrences (r13-u5w1, W1 G1 and W-E5) ----------------------------------------------------------------------------

/** Largest interval („alle n …“) per unit of a recurrence pattern. */
export const RECURRENCE_EVERY_MAX = { day: 30, week: 12, month: 12, year: 10 } as const;
/** End after n occurrences (weeks for patterns without a day and x times a week): 1 to this. */
export const RECURRENCE_COUNT_MAX = 999;
/** Goal of a routine: 1 to this many done occurrences. */
export const RECURRENCE_GOAL_MAX = 999;
