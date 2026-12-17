// Wächtertest für gespeicherte Namen (S-E4, DMG-12, r13-s1 Anforderung 11). Was auf Geräten, in Sicherungen oder in Sync-Zielen
// schon gespeichert ist, bleibt lesbar – sonst fände die App die Datenbank, die Schlüssel, die Flags oder die Umschläge nicht
// wieder. Wer hier etwas ändern will, braucht einen Weg für die vorhandenen Daten, kein Suchen und Ersetzen.
// r13-rb1 (N191, 2026-11-14): Kennungen, unter denen die App speichert, austauscht oder
// zwischenlegt, heißen ab 1.0 markenneutral und fest (R6-E4) – nie aus APP_NAME/APP_FILE abgeleitet. Formate: beide lesen, den
// neuen schreiben (R6-E5); native Namen frisch (R6-E6). Die alten Schreibungen stehen nur in src/core/domain/legacyNames.ts.
// Bleiben (R6-E3, R6-E7): die fünf Browser-Datenbanken, die Schlüssel im Browser-Speicher, die ICS-UID …@boardy und die
// Krypto-Kennungen bsync2-…/bchunk1: (sonst ist jeder Sync-Ordner unlesbar).

import { readFileSync } from 'node:fs';

import { describe, expect, it, vi } from 'vitest';

import { ICS_UID_DOMAIN } from '../../src/core/calendar/ics';
import { APP_FILE } from '../../src/core/domain/appName';
import { LEGACY_KEY_ITEM_PREFIX, LEGACY_KEY_REGISTRY_ITEM, LEGACY_PACKAGE_FORMAT, LEGACY_SYNC_FORMAT } from '../../src/core/domain/legacyNames';
import { PANEL_SIDE_VIEWS } from '../../src/core/layout/breakpoints';
import { panelSideFlag } from '../../src/core/layout/panelSide';
import { PANEL_CLASSES, PANEL_WIDTH_VIEWS, panelWidthFlag, panelWidthFlagValue } from '../../src/core/layout/panelWidth';
import { ASSET_DIR, ASSET_ID_PREFIX } from '../../src/core/media/assets';
import { DB_NAME } from '../../src/core/store/db';
import { ASSET_DB_NAME } from '../../src/platform/assets/types';
import { META_FORMAT_FLAG, SEEDED_FLAG, SETTINGS_KEY } from '../../src/core/store/repository';
import { ASSET_NAME_INFO } from '../../src/core/sync/assetFiles';
import { AAD_PREFIX, ENVELOPE_VERSION } from '../../src/core/sync/cipher';
import { PROBE_REPORT_FLAG } from '../../src/core/sync/probeReport';
import { ASSETS_DIR, DEVICES_DIR, LOG_DIR, MANIFEST_FILE, SNAPSHOT_DIR } from '../../src/core/sync/transport';
import { RECOVERY_INFO, SYNC_FORMAT } from '../../src/core/sync/workspace';
import { PACKAGE_FORMAT } from '../../src/core/exchange/exportPackage';
import { BACKUP_DB_NAME } from '../../src/platform/backups/types';
import { KEY_DB_NAME, SECRET_KEY_PREFIX } from '../../src/platform/sync/keyStore.web';
import { CHUNK_HEAD_PREFIX, chunkPartName } from '../../src/core/sync/chunkedSecret';
import { OAUTH_EARLY_GLOBAL, OAUTH_PENDING_KEY } from '../../src/platform/sync/oauth.web';
import { OAUTH_TEST_CLIENTS_GLOBAL } from '../../src/platform/sync/oauthClients';
import { OAUTH_TEST_CLIENTS_GLOBAL as SPEC_TEST_CLIENTS_GLOBAL } from '../web/oauthDoubles';
import { RECOVERY_SECRET_PREFIX, SECRET_CONNECTION } from '../../src/platform/sync/types';
import { SYNC_HANDLE_DB_NAME, SYNC_PICKER_ID } from '../../src/platform/sync/transport.web';
import { TAB_CHANNEL_NAME, TAB_ID_KEY, TAB_LOCK_PREFIX } from '../../src/platform/tabChannel.web';
import { ACTIVE_CANVAS_FLAG, viewportFlag } from '../../src/ui/canvas/canvasViewStore';
import { DEVICE_SYNC_FLAGS } from '../../src/ui/state/appStore';
import { MEDIA_ORPHAN_FLAG } from '../../src/ui/state/mediaActions';
import { SYNC_FLAGS } from '../../src/ui/state/syncStore';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0 }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '0.1.0' } } }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));

const source = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

describe('gespeicherte Namen bleiben lesbar (S-E4, r13-rb1)', () => {
  it('die fünf Browser-Datenbanken heißen weiter so (R6-E3)', () => {
    // R6-E3: Robin's real data on 8082 live in them – a rename would start the PC empty; a move is a package of its own
    expect([DB_NAME, BACKUP_DB_NAME, SYNC_HANDLE_DB_NAME, KEY_DB_NAME, ASSET_DB_NAME]).toEqual(['boardy', 'boardy-backups', 'boardy-sync', 'boardy-keys', 'boardy-assets']);
  });

  it('die Schlüssel im Browser-Speicher heißen weiter so (R6-E3)', () => {
    // R6-E3 names every key in browser storage: localStorage (K2-09, K2-10) and the sign-in under way in sessionStorage (K2-11)
    expect(source('src/ui/markdown/styledField.web.ts')).toContain("STYLED_FIELD_KEY = 'boardy.schreiben'");
    expect(source('src/ui/markdown/styledField.ts')).toContain("STYLED_FIELD_KEY = 'boardy.schreiben'");
    expect(source('src/ui/settings/SyncSection.tsx')).toContain("SAFARI_HINT_KEY = 'boardy.safariHintAt'");
    expect(OAUTH_PENDING_KEY).toBe('boardy-oauth');
    expect(source('src/platform/sync/oauth.ts')).toContain("OAUTH_PENDING_KEY = 'boardy-oauth'");
  });

  it('die ICS-UID und die Krypto-Kennungen bleiben (R6-E7)', () => {
    // R6-E7: calendar apps know every exported event by its UID <id>@boardy – a new domain would double each one
    expect(ICS_UID_DOMAIN).toBe('boardy');
    // never change: every sealed file of every sync folder carries them
    expect(ENVELOPE_VERSION).toBe(2);
    expect(AAD_PREFIX).toEqual({ log: 'bsync2-log', snapshot: 'bsync2-snapshot', wrap: 'bsync2-wrap', asset: 'bsync2-asset' });
    expect(RECOVERY_INFO).toBe('bsync2 recovery');
    expect(ASSET_NAME_INFO).toBe('bsync2 asset name');
    expect(CHUNK_HEAD_PREFIX).toBe('bchunk1:');
  });

  it('r13-s6: Medien – eigene Datenbank der Bytes (nie die Haupt-Datenbank), Ordner und Id-Präfix', () => {
    expect([DB_NAME, BACKUP_DB_NAME, KEY_DB_NAME]).not.toContain(ASSET_DB_NAME);
    expect([ASSET_DIR, ASSET_ID_PREFIX]).toEqual(['assets', 'sha256-']);
    expect(source('src/platform/assets/assetStore.ts')).toContain("{ full: 'assets', preview: 'previews' }");
  });

  it('Schlüssel liegen nie in der Haupt-Datenbank: eigene Ablage, anderer Name', () => {
    expect(KEY_DB_NAME).not.toBe(DB_NAME);
    expect(KEY_DB_NAME).not.toBe(BACKUP_DB_NAME);
  });

  it('Flag-Schlüssel', () => {
    expect(SYNC_FLAGS).toEqual({
      deviceId: 'sync.deviceId',
      hlc: 'sync.hlc',
      base: 'sync.base',
      status: 'sync.status',
      folderName: 'sync.folderName',
      workspaceId: 'sync.workspaceId',
      keyId: 'sync.keyId',
      mediaUploaded: 'sync.mediaUploaded',
      icloudFolder: 'sync.icloudFolder',
      previousWorkspace: 'sync.previousWorkspace', // r13-sr1 (P-SR1-5): the workspace bound before another target replaced it
      waitMemory: 'sync.waitMemory', // r13-sic2 (P-SIC2-2): since when another device holds the runs, „ohne Gerät … weiter“
    });
    expect([...DEVICE_SYNC_FLAGS]).toEqual(['sync.deviceId', 'sync.hlc', 'sync.icloudFolder']);
    expect(PROBE_REPORT_FLAG).toBe('sync.probeReport'); // r13-sip R13-SIP-B1: the kept probe report (iOS)
    expect([SETTINGS_KEY, SEEDED_FLAG, META_FORMAT_FLAG, ACTIVE_CANVAS_FLAG, viewportFlag('x')]).toEqual(['settings', 'seeded', 'docs.metaFormat', 'canvas.active', 'canvas.viewport.x']);
    expect(MEDIA_ORPHAN_FLAG).toBe('media.orphanSince');
  });

  it('r13-kl1 und r14-sl1 (E20): Seite und Breite der Leisten je Gerät – Schlüssel und Werte', () => {
    // r14-tp2 (TP-E10): the day plan's side appended
    expect(PANEL_SIDE_VIEWS.map(panelSideFlag)).toEqual(['view.panelSide.board', 'view.panelSide.calendar', 'view.panelSide.canvas', 'view.panelSide.dayplan']);
    // E20: per view (the element panels and the calendar's tray) and class; the values `narrow`, `wide` or whole px as a string
    expect(PANEL_WIDTH_VIEWS.flatMap((view) => PANEL_CLASSES.map((cls) => panelWidthFlag(view, cls)))).toEqual([
      'view.panelWidth.board.compact',
      'view.panelWidth.board.medium',
      'view.panelWidth.board.large',
      'view.panelWidth.calendar.compact',
      'view.panelWidth.calendar.medium',
      'view.panelWidth.calendar.large',
      'view.panelWidth.canvas.compact',
      'view.panelWidth.canvas.medium',
      'view.panelWidth.canvas.large',
      'view.panelWidth.tray.compact',
      'view.panelWidth.tray.medium',
      'view.panelWidth.tray.large',
      // r14-tp2 (TP-E10): the day plan's widths appended
      'view.panelWidth.dayplan.compact',
      'view.panelWidth.dayplan.medium',
      'view.panelWidth.dayplan.large',
    ]);
    expect([panelWidthFlagValue('narrow'), panelWidthFlagValue('wide'), panelWidthFlagValue(544)]).toEqual(['narrow', 'wide', '544']);
  });

  it('r13-s2: weitere Geheimnisse im Schlüsselspeicher (Verbindung, Wiederherstellungsschlüssel)', () => {
    expect([SECRET_CONNECTION, RECOVERY_SECRET_PREFIX, SECRET_KEY_PREFIX]).toEqual(['connection', 'recovery.', 'secret:']);
    // N191 (r13-rb1): the secrets' items lie under the key prefix by default („keys.secret.<name>“, was „boardy-keys.secret.<name>“);
    // the parameter only lets the cleanup of the first start name the old ones (R13-RB1-B1)
    expect(source('src/platform/sync/keyStore.ts')).toContain('const secretItem = (name: string, prefix = KEY_ITEM_PREFIX) => `${prefix}secret.${name}`');
    // not a stored name, but app and specs must agree on it: the test switch of development builds
    expect(OAUTH_TEST_CLIENTS_GLOBAL).toBe(SPEC_TEST_CLIENTS_GLOBAL);
  });

  it('Sync-Ziel: Dateien und Ordner', () => {
    expect([MANIFEST_FILE, LOG_DIR, SNAPSHOT_DIR, DEVICES_DIR, ASSETS_DIR]).toEqual(['manifest.json', 'log', 'snapshot', 'devices', 'assets']);
  });
});

describe('neue Kennungen ab 1.0, markenneutral und fest (r13-rb1, N191)', () => {
  it('Formate: neue Arbeitsbereiche und Pakete schreiben den neuen Namen (K2-13, K2-14)', () => {
    expect(SYNC_FORMAT).toBe('kalender-kanban-sync'); // N191: was „boardi-sync“; read both, write the new (R6-E5)
    expect(PACKAGE_FORMAT).toBe('kalender-kanban-export'); // N191: was „boardi-export“; the import reads both forever (R6-E5)
  });

  it('native Namen frisch (R6-E6): SQLite-Datei, Schlüsselbund-Präfix und Registry, Teile geteilter Geheimnisse (K2-07, K2-08)', () => {
    expect(source('src/core/store/db.native.ts')).toContain("openDatabaseSync('daten.db'"); // N191: was
    // native (expo-secure-store): ESLint resolves „keyStore“ like Metro for the web (keyStore.web.ts), so here through the source
    const keyStore = source('src/platform/sync/keyStore.ts');
    expect(keyStore).toContain("KEY_ITEM_PREFIX = 'keys.'"); // N191: was „boardy-keys.“; the old items go at the first start (discardEarlier)
    expect(keyStore).toContain('KEY_REGISTRY_ITEM = `${KEY_ITEM_PREFIX}registry`'); // N191: „keys.registry“, was „boardy-keys.registry“
    expect(chunkPartName('keys.secret.connection', 2)).toBe('keys.secret.connection.part2');
  });

  it('flüchtige Namen (K2-06, K2-12): Id der Ordnerwahl und die Rückkehr der Anmeldung – public/index.html und oauth.web.ts gleich', () => {
    expect(SYNC_PICKER_ID).toBe('sync-folder'); // N191: was „boardy-sync“ (the database of the same name stays, R6-E3)
    expect(SYNC_PICKER_ID).not.toBe(SYNC_HANDLE_DB_NAME);
    expect(OAUTH_EARLY_GLOBAL).toBe('__APP_OAUTH_RETURN__'); // N191: was
    // public/index.html takes the return out of the address before the app starts; oauth.web.ts reads the same global
    const html = source('public/index.html');
    expect(html).toContain(`window.${OAUTH_EARLY_GLOBAL} = l.search + l.hash;`);
    expect(html.match(/window\.__\w+__ = l\.search/g)).toEqual([`window.${OAUTH_EARLY_GLOBAL} = l.search`]);
  });

  it('r14-w1: zwei Tabs – Kanal, Kennung des Tabs im sessionStorage, Präfix seiner Sperre', () => {
    // the tab's id stays over a reload (its undo entries with it): a rename would hand them to the next tab that reads the log
    expect([TAB_CHANNEL_NAME, TAB_ID_KEY, TAB_LOCK_PREFIX]).toEqual(['tab-changes', 'tab-id', 'tab-']);
  });

  it('kein neuer Name nennt eine Marke oder kommt aus APP_FILE (R6-E4)', () => {
    const names = [SYNC_FORMAT, PACKAGE_FORMAT, 'keys.', 'keys.registry', SYNC_PICKER_ID, OAUTH_EARLY_GLOBAL, 'daten.db', TAB_CHANNEL_NAME, TAB_ID_KEY, TAB_LOCK_PREFIX];
    for (const name of names) expect(name, name).not.toMatch(new RegExp(`board[yi]|shoji|${APP_FILE}`, 'i'));
  });

  it('die alten Schreibungen stehen in legacyNames.ts und unterscheiden sich von den neuen (R6-E4)', () => {
    expect([LEGACY_SYNC_FORMAT, LEGACY_PACKAGE_FORMAT, LEGACY_KEY_ITEM_PREFIX, LEGACY_KEY_REGISTRY_ITEM]).toEqual(['boardi-sync', 'boardi-export', 'boardy-keys.', 'boardy-keys.registry']);
    expect(LEGACY_SYNC_FORMAT).not.toBe(SYNC_FORMAT);
    expect(LEGACY_PACKAGE_FORMAT).not.toBe(PACKAGE_FORMAT);
    // the old registry can never be read as an item of the new prefix, nor the other way round
    expect(LEGACY_KEY_REGISTRY_ITEM.startsWith('keys.')).toBe(false);
    expect('keys.registry'.startsWith(LEGACY_KEY_ITEM_PREFIX)).toBe(false);
  });
});
