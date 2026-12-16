// „Sync-Bericht kopieren“ (r13-sic2 requirement 5) and the iCloud states of a listing (requirement 2): the report names the kind of
// storage, the workspace shortened, the number of items, per device platform, versions and lines read, the iCloud states – and
// no title, no text, no key, no device name, no folder or account name, never the whole workspace id. A guard with a
// counter-check: it finds each marker when it is there. summarizeStore counts waiting and uploading files, files without upload
// values, conflict versions and copies – sync files only.

import { describe, expect, it } from 'vitest';

import { summarizeStore, syncReportFor, type SyncReportFacts, UPLOAD_ERROR_TEXT, UPLOAD_ERRORS_VERIFIED } from '../../src/core/sync/syncReport';
import type { InventoryEntry } from '../../src/core/sync/transport';

const WS = '7f3a9c21-5b6d-4e8f-9a0b-1c2d3e4f5a6b';
const leaks = (report: string, markers: readonly string[]) => markers.filter((m) => m && report.includes(m));

const facts = (over: Partial<SyncReportFacts> = {}): SyncReportFacts => ({
  app: 'Shoji 1.0.0 (2) · Stand d48d314',
  at: Date.UTC(2026, 10, 14, 9, 30),
  target: { provider: 'folder', providerLabel: 'Ordner', location: 'Robins Geheimordner', account: 'robin@example.org' },
  folderSwitch: true,
  state: 'Upload-Stand unbekannt',
  workspaceId: WS,
  items: 1074,
  ownId: 'ipad-1a2b3c4d5e',
  devices: [
    { deviceId: 'ipad-1a2b3c4d5e', name: 'Robins iPad', platform: 'ios', appVersion: '1.0.0', schemaVersion: 6, lastSyncAt: '2026-11-14T09:00:00.000Z' },
    { deviceId: 'pc-9f8e7d6c5b', name: 'Arbeits-PC Wien', platform: 'web', appVersion: '1.0.0', schemaVersion: 6, lastSyncAt: '2026-11-14T08:00:00.000Z' },
  ],
  summary: { waiting: 2, uploading: 1, uploadUnknown: 3, conflictVersions: 1, copies: 2, manifestCopies: 1 },
  waits: [{ deviceId: 'pc-9f8e7d6c5b', kind: 'waiting', files: 2, read: 10, target: 12, fingerprint: 'log/pc-9f8e7d6c5b.jsonl@cloud:' }],
  issues: 3,
  lastRunAt: Date.UTC(2026, 10, 14, 9, 0),
  ...over,
});

describe('Sync-Bericht (Anforderung 5)', () => {
  it('nennt Speicherart, Arbeitsbereich gekürzt, Elementzahl, Schema-Versionen der Geräte und die iCloud-Zustände', () => {
    const report = syncReportFor(facts());
    expect(report).toContain('Speicherart: iCloud Drive (iOS)');
    expect(report).toContain('Arbeitsbereich: 7f3a9c21…');
    expect(report).toContain('Elemente: 1074');
    expect(report).toContain('- ipad-1a2 (dieses Gerät) · ios · App 1.0.0 · Schema 6');
    expect(report).toContain('- pc-9f8e7 · web · App 1.0.0 · Schema 6 · zuletzt 2026-11-14 08:00 UTC · gelesen 10 von 12');
    expect(report).toContain('- wartet auf Gerät pc-9f8e7 (2 Dateien, gelesen 10 von 12)');
    for (const line of ['- wartend: 2 Dateien', '- nicht hochgeladen: 1', '- Upload-Stand: unbekannt (3 Dateien)', '- Konfliktversionen: 1', '- Kopien: 2 (Manifest: 1)']) expect(report).toContain(line);
    expect(syncReportFor(facts({ summary: { waiting: 0, uploading: 0, uploadUnknown: 0, uploadError: 'quota', conflictVersions: 0, copies: 0, manifestCopies: 0 } }))).toContain('- Upload-Stand: Fehler (quota)');
    expect(syncReportFor(facts({ folderNotice: 'Dieser Ordner liegt nur auf diesem Gerät.' }))).toContain('Speicherart: Ordner auf diesem Gerät (iOS)');
    expect(syncReportFor(facts({ folderSwitch: false }))).toContain('Speicherart: Ordner im Browser');
    expect(syncReportFor(facts({ target: { provider: 'github', providerLabel: 'GitHub', account: 'anna', location: 'anna/geheim › shoji' } }))).toContain('Speicherart: GitHub');
  });

  it('Wächter: kein Titel, kein Text, kein Schlüssel, kein Gerätename, kein Ordner- oder Kontoname, nie die ganze Arbeitsbereich-ID – Gegenprobe: der Wächter findet jedes davon', () => {
    const markers = ['Robins iPad', 'Arbeits-PC Wien', 'Robins Geheimordner', 'robin@example.org', WS, 'anna/geheim', 'Arzttermin Knie', 'Notiz über Knie', 'ABCD-EFGH-JKMN'];
    for (const over of [{}, { target: { provider: 'github', providerLabel: 'GitHub', account: 'anna', location: 'anna/geheim › shoji' } }]) {
      const report = syncReportFor(facts(over));
      expect(leaks(report, markers)).toEqual([]);
      // counter-check: the guard is not blind
      for (const m of markers) expect(leaks(`${report}\n${m}`, markers)).toEqual([m]);
    }
  });

  it('r13-st1 (P-ST1-1): a device whose device file does not open is named by its short id; none – no line', () => {
    const report = syncReportFor(facts({ unreadableDevices: ['mac-77aa88bb99', 'alt-0011223344'] }));
    expect(report).toContain('- Gerätedatei nicht lesbar: alt-0011');
    expect(report).toContain('- Gerätedatei nicht lesbar: mac-77aa');
    expect(report.indexOf('alt-0011')).toBeLessThan(report.indexOf('mac-77aa'));
    expect(report).not.toContain('mac-77aa88bb99');
    expect(syncReportFor(facts())).not.toContain('Gerätedatei nicht lesbar');
    expect(syncReportFor(facts({ unreadableDevices: [] }))).not.toContain('Gerätedatei nicht lesbar');
  });
});

describe('iCloud-Zustände einer Liste (Anforderung 2)', () => {
  const e = (path: string, over: Partial<InventoryEntry> = {}): InventoryEntry => ({ path, version: '1', waiting: false, upload: 'uploaded', ...over });

  it('zählt wartende, hochladende, ohne Upload-Werte, Konfliktversionen und Kopien – nur Sync-Dateien', () => {
    const s = summarizeStore([
      e('manifest.json'),
      e('manifest 2.json'),
      e('log/dev-a.jsonl', { upload: 'uploading', conflicts: 1 }),
      e('log/dev-a~17.jsonl', { conflictVersion: true, upload: undefined }),
      e('log/dev-a.000002.jsonl'),
      e('log/dev-b 2.jsonl', { waiting: true }),
      e('log/dev-c (1).jsonl'),
      e('snapshot/dev-b.json', { waiting: true, upload: 'unknown' }),
      e('snapshot/dev-b - Kopie.json'),
      e('devices/dev-b.json', { upload: 'error', uploadError: 'quota' }),
      e('assets/ab/abcdef.json', { waiting: true, upload: 'uploading' }),
      e('fremd.txt', { upload: 'unknown' }),
    ]);
    // R13-SIC2-B5: the upload error is not verified yet (P1) – counted as unknown, named only as reported
    expect(s).toEqual({ waiting: 2, uploading: 1, uploadUnknown: 2, unverifiedUploadError: 'quota', conflictVersions: 1, copies: 3, manifestCopies: 1 });
    // once P1 verified the values, the summary names it (the page shows its message)
    expect(summarizeStore([e('devices/dev-b.json', { upload: 'error', uploadError: 'quota' })], true)).toEqual({ waiting: 0, uploading: 0, uploadUnknown: 0, uploadError: 'quota', conflictVersions: 0, copies: 0, manifestCopies: 0 });
    // counter-check: all uploaded, nothing waiting – nothing to say
    expect(summarizeStore([e('manifest.json'), e('log/dev-a.jsonl'), e('snapshot/dev-a.json'), e('devices/dev-a.json')])).toEqual({ waiting: 0, uploading: 0, uploadUnknown: 0, conflictVersions: 0, copies: 0, manifestCopies: 0 });
  });

  it('Meldungen aus Upload-Fehlern nennen je eine Handlung (nur wenn iOS den Fehler liefert)', () => {
    expect(UPLOAD_ERROR_TEXT.quota).toMatch(/iCloud ist voll.*Platz schaffen/);
    expect(UPLOAD_ERROR_TEXT.unavailable).toMatch(/iCloud Drive ist aus oder die Apple-ID abgemeldet.*einschalten/);
    for (const text of Object.values(UPLOAD_ERROR_TEXT)) expect(text).toMatch(/auf diesem Gerät/i);
  });

  it('R13-SIC2-B5: bis P1 die Upload-Werte bestätigt, ist der Schalter aus – ein gemeldeter Fehler heißt „Upload-Stand unbekannt“, der Bericht nennt ihn', () => {
    expect(UPLOAD_ERRORS_VERIFIED).toBe(false);
    const s = summarizeStore([e('log/dev-a.jsonl', { upload: 'error', uploadError: 'unavailable' }), e('devices/dev-a.json')]);
    expect(s.uploadError).toBeUndefined();
    expect(syncReportFor(facts({ summary: s }))).toContain('- Upload-Stand: unbekannt (1 Datei, gemeldet: Fehler (unavailable), nicht bestätigt)');
  });

  it('R13-SIC2-B4: der Ordner im Browser gibt keine Upload-Werte – wartende Dateien und Windows-Kopien zählen, der Bericht sagt „vom Speicher nicht gemeldet“', () => {
    const web = (path: string, waiting = false): InventoryEntry => ({ path, version: '', waiting });
    const s = summarizeStore([web('manifest.json'), web('log/dev-a.jsonl'), web('log/dev-b.jsonl', true), web('log/dev-a (1).jsonl'), web('devices/dev-b - Kopie.json')]);
    expect(s).toEqual({ waiting: 1, uploading: 0, uploadUnknown: 0, conflictVersions: 0, copies: 2, manifestCopies: 0, noUploadValues: true });
    const report = syncReportFor(facts({ folderSwitch: false, summary: s }));
    for (const line of ['Ordner:', '- wartend: 1 Datei', '- Upload-Stand: vom Speicher nicht gemeldet', '- Kopien: 2 (Manifest: 0)']) expect(report).toContain(line);
    expect(report).not.toContain('iCloud:');
    expect(report).not.toContain('nicht hochgeladen');
  });
});
