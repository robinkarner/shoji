// Einstellungen › Daten › „Sicherungen“ (r13-k3, Auftrag runde13-kleinpaket Paket K3 on runde12-los-e Paket 23b requirement 4):
// the rows – reason, time, items, size „ohne Bilder“ (K3 requirement 1), the three newest and „Alle n zeigen“, the chips with
// names that say which backup –, the sentence on the sync key only with sync, restoring without sync (asked once more, an event
// backup first, „Ohne Sicherung …“ when that fails), with sync like the import („Zusammenführen“ / „Ersetzen …“ asked twice, Esc
// one step back), removing after a question, „Jetzt sichern“, the hold of the backup a restore question is about (R13-K3-B4). The
// backups are a stand-in – their flows are tested in
// tests/unit/backups.test.ts and syncStore.test.ts („r13-k3“).

import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import type { BackupMeta } from '@/core/store/backup';
import { BackupRows } from '@/ui/settings/BackupRows';
import { backupHint, backupNowToast, backupReason, backupSizeText, restoreQuestion, SYNC_KEY_NOTE } from '@/ui/settings/backupText';
import { closeTopEscapeLayer } from '@/ui/settings/escapeLayers';

import { makeTheme } from './helpers';

const mockTheme = makeTheme('lite');
const T = new Date(2026, 9, 9, 10, 0).getTime();
const DAY = 86_400_000;

function meta(over: Partial<BackupMeta>): BackupMeta {
  return { id: 'b', kind: 'taeglich', name: 'taeglich', at: T, fromVersion: 6, toVersion: 6, counts: { items: 312, columns: 8 }, size: 1_234_000, ...over };
}

const LIST: BackupMeta[] = [
  meta({ id: 'd1' }),
  meta({ id: 'e1', kind: 'ereignis', name: 'vor-import', at: T - 60_000 }),
  meta({ id: 'd2', at: T - DAY, size: 840_000 }),
  meta({ id: 'h1', kind: 'vor-hebung', name: 'vor-hebung-v1-v6', at: T - 3 * DAY, fromVersion: 1, toVersion: 6, counts: { items: 3 }, size: 2_400 }),
];

type Before = { ok: true; head: BackupMeta; written: boolean } | { ok: false; reason: string };

const mockBackups = {
  list: jest.fn(async () => LIST),
  subscribe: jest.fn((_l: () => void) => () => {}),
  takeEventBackup: jest.fn(async (_e: string) => ({ head: LIST[0], written: true })),
  prepareRestore: jest.fn(async (id: string) => ({ meta: LIST.find((b) => b.id === id)!, json: '{}', bundle: { items: [{}, {}, {}], columns: [{}, {}] }, bound: mockState.bound })),
  restore: jest.fn(async (_p: unknown, _m: string, _o: unknown) => (mockState.bound ? { kind: 'imported', changes: 2, undoable: true } : { kind: 'replaced' })),
  readJson: jest.fn(async () => '{}'),
  remove: jest.fn(async (_id: string) => {}),
  hold: jest.fn((_id: string) => mockRelease),
};
const mockRelease = jest.fn();
const mockState = { bound: false, folderName: undefined as string | undefined, before: { ok: true, head: LIST[0], written: true } as Before };
const mockToast = jest.fn();
const mockBackupBefore = jest.fn(async (_e: string) => mockState.before);

jest.mock('@/ui/state/backupService', () => ({ backupService: () => mockBackups, backupBefore: (e: string) => mockBackupBefore(e) }));
jest.mock('@/ui/state/syncStore', () => {
  const use = (sel: (x: unknown) => unknown) => sel({ folderName: mockState.folderName });
  return { useSyncStore: use };
});
jest.mock('@/ui/state/appStore', () => {
  const state = { settings: { density: 'comfortable', theme: 'lite' }, showToast: (...a: unknown[]) => mockToast(...a), exportJson: async () => '{}' };
  const use = (sel: (x: unknown) => unknown) => sel(state);
  use.getState = () => state;
  return { useAppStore: use };
});
jest.mock('@/ui/app/StoreBoot', () => ({ exportNote: () => 'Download gestartet', exportOutcomeOf: () => 'unknown', saveExportJson: async () => 'unknown' }));
jest.mock('@/platform/files', () => ({ fileSaveMode: 'download', SAVE_ACTION_LABEL: { download: 'Herunterladen', 'share-file': 'Teilen' }, MIME: { json: 'application/json' }, saveTextFile: jest.fn(async () => 'downloaded') }));
jest.mock('@/ui/theme/useTheme', () => ({ useTheme: () => mockTheme }));
// R14-WN2-B3: the notes before „Zusammenführen“ come from the import's plan (importWarning) – a stand-in here
const mockFit: { lines: string[] } = { lines: [] };
jest.mock('@/ui/settings/dataPackage', () => ({ importWarning: async () => ({ fit: mockFit.lines }) }));

async function show() {
  await render(<BackupRows stacked={false} />);
  await act(async () => {});
}

describe('backup texts (r13-k3)', () => {
  it('reason, line with items and size „ohne Bilder“; a lift names its versions; sizes like the media row', () => {
    expect(backupReason(LIST[0])).toBe('Täglich');
    expect(backupReason(LIST[1])).toBe('Vor Import');
    expect(backupReason(LIST[3])).toBe('Sicherung vor Hebung');
    expect(backupReason(meta({ kind: 'ereignis', name: 'von-hand' }))).toBe('Von Hand');
    expect(backupHint(LIST[0])).toBe('9.10.2026, 10:00 · 312 Elemente · 1,2 MB ohne Bilder');
    expect(backupHint(LIST[3])).toBe('6.10.2026, 10:00 · Version 1 → 6 · 3 Elemente · 2 kB ohne Bilder');
    expect([backupSizeText(400), backupSizeText(84_000), backupSizeText(840_000), backupSizeText(14_400_000)]).toEqual(['1 kB', '84 kB', '0,8 MB', '14 MB']);
    expect(restoreQuestion(T, 3, 2, false)).toBe('Sicherung vom 9.10.2026, 10:00 (3 Elemente, 2 Spalten) ersetzt den Bestand?');
    expect(backupNowToast(LIST[0], false)).toBe('Nichts geändert seit der Sicherung vom 9.10.2026, 10:00');
    expect(backupNowToast(LIST[0], true)).toBe('Gesichert: 312 Elemente, 1,2 MB');
  });
});

describe('BackupRows (r13-k3)', () => {
  beforeEach(() => {
    Object.assign(mockState, { bound: false, folderName: undefined, before: { ok: true, head: LIST[0], written: true } });
    for (const fn of Object.values(mockBackups)) fn.mockClear();
    mockToast.mockClear();
    mockRelease.mockClear();
    mockBackupBefore.mockClear();
    mockBackups.list.mockImplementation(async () => LIST);
  });

  it('the three newest, „Alle 4 zeigen“ for the rest; the chips name their backup; the sync key sentence only with sync', async () => {
    await show();
    expect(screen.getAllByTestId('backup-row')).toHaveLength(3);
    expect(screen.getByText('9.10.2026, 10:00 · 312 Elemente · 1,2 MB ohne Bilder')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Tägliche Sicherung vom 9.10.2026, 10:00 wiederherstellen' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sicherung vor dem Import vom 9.10.2026, 09:59 als Datei speichern' })).toBeTruthy();
    expect(screen.queryByText(SYNC_KEY_NOTE)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Alle 4 zeigen' }));
    expect(screen.getAllByTestId('backup-row')).toHaveLength(4);
    expect(screen.getByRole('button', { name: 'Sicherung vor Hebung vom 6.10.2026, 10:00 löschen' })).toBeTruthy();
    expect(mockBackups.subscribe).toHaveBeenCalledTimes(1);
  });

  it('no backup yet: one line; with sync the sentence on the key', async () => {
    mockBackups.list.mockImplementation(async () => []);
    mockState.folderName = 'GitHub · anna/kalender-sync';
    await show();
    expect(screen.getByText('Noch keine Sicherung – die erste entsteht heute von selbst.')).toBeTruthy();
    expect(screen.getByText(SYNC_KEY_NOTE)).toBeTruthy();
  });

  it('without sync: „Wiederherstellen …“ asks once more; then an event backup first and the restore without a second one', async () => {
    await show();
    await fireEvent.press(screen.getByRole('button', { name: 'Tägliche Sicherung vom 9.10.2026, 10:00 wiederherstellen' }));
    await act(async () => {});
    expect(mockBackups.prepareRestore).toHaveBeenCalledWith('d1');
    expect(screen.getByText('Sicherung vom 9.10.2026, 10:00 (3 Elemente, 2 Spalten) ersetzt den Bestand?')).toBeTruthy();
    expect(screen.getByText('Vorher sichert Shoji den jetzigen Stand.')).toBeTruthy();
    expect(mockBackups.restore).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Ja, wiederherstellen' }));
    await act(async () => {});
    expect(mockBackupBefore).toHaveBeenCalledWith('vor-wiederherstellen');
    expect(mockBackups.restore).toHaveBeenCalledWith(expect.objectContaining({ bound: false }), 'replace', { withoutBackup: true });
    expect(mockToast).toHaveBeenCalledWith('Sicherung wiederhergestellt', false);
    expect(screen.queryByTestId('backup-question')).toBeNull();
  });

  it('R13-K3-B4: the backup asked about is held from the question until it closes – through a failed backup before and the restore', async () => {
    mockState.before = { ok: false, reason: 'Der Speicher des Browsers ist voll.' };
    await show();
    await fireEvent.press(screen.getByRole('button', { name: 'Sicherung vor dem Import vom 9.10.2026, 09:59 wiederherstellen' }));
    await act(async () => {});
    expect(mockBackups.hold).toHaveBeenCalledTimes(1);
    expect(mockBackups.hold).toHaveBeenCalledWith('e1');
    await fireEvent.press(screen.getByRole('button', { name: 'Ja, wiederherstellen' }));
    await act(async () => {});
    // the backup before failed: the question stays, and so does the hold (one hold, not released)
    expect(screen.getByRole('button', { name: 'Ohne Sicherung wiederherstellen' })).toBeTruthy();
    expect(mockBackups.hold).toHaveBeenCalledTimes(1);
    expect(mockRelease).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Ohne Sicherung wiederherstellen' }));
    await act(async () => {});
    expect(mockBackups.restore).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('backup-question')).toBeNull();
    expect(mockRelease).toHaveBeenCalledTimes(1);
    // „Abbrechen“ releases as well; „Löschen …“ holds nothing
    await fireEvent.press(screen.getByRole('button', { name: 'Tägliche Sicherung vom 9.10.2026, 10:00 wiederherstellen' }));
    await act(async () => {});
    expect(mockBackups.hold).toHaveBeenLastCalledWith('d1');
    await fireEvent.press(screen.getByRole('button', { name: 'Abbrechen' }));
    expect(mockRelease).toHaveBeenCalledTimes(2);
    await fireEvent.press(screen.getByRole('button', { name: 'Tägliche Sicherung vom 9.10.2026, 10:00 löschen' }));
    expect(mockBackups.hold).toHaveBeenCalledTimes(2);
  });

  it('the restored row stays shown when the backup before pushes it beyond the three; „Alle n zeigen“ only while rows are hidden', async () => {
    const three = LIST.slice(0, 3);
    mockBackups.list.mockImplementation(async () => three);
    await show();
    expect(screen.queryByRole('button', { name: /^Alle \d+ zeigen$/ })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Tägliche Sicherung vom 8.10.2026, 10:00 wiederherstellen' }));
    await act(async () => {});
    // the backup before restoring comes first in the list now: the restored one is the fourth
    const before = meta({ id: 'w1', kind: 'ereignis', name: 'vor-wiederherstellen', at: T + 60_000 });
    mockBackups.list.mockImplementation(async () => [before, ...three]);
    await fireEvent.press(screen.getByRole('button', { name: 'Ja, wiederherstellen' }));
    await act(async () => {});
    const reload = mockBackups.subscribe.mock.calls[0][0];
    await act(async () => reload());
    expect(screen.getAllByTestId('backup-row')).toHaveLength(4);
    expect(screen.getByRole('button', { name: 'Tägliche Sicherung vom 8.10.2026, 10:00 wiederherstellen' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Alle 4 zeigen' })).toBeNull();
    // with one more, the rest is hidden behind „Alle 5 zeigen“ – the restored row still shown
    mockBackups.list.mockImplementation(async () => [meta({ id: 'w2', kind: 'ereignis', name: 'von-hand', at: T + 120_000 }), before, ...three]);
    await act(async () => reload());
    expect(screen.getAllByTestId('backup-row')).toHaveLength(4);
    expect(screen.getByRole('button', { name: 'Alle 5 zeigen' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Tägliche Sicherung vom 8.10.2026, 10:00 wiederherstellen' })).toBeTruthy();
  });

  it('the backup before fails: the question says why and offers to restore without it', async () => {
    mockState.before = { ok: false, reason: 'Der Speicher des Browsers ist voll.' };
    await show();
    await fireEvent.press(screen.getByRole('button', { name: 'Tägliche Sicherung vom 9.10.2026, 10:00 wiederherstellen' }));
    await act(async () => {});
    await fireEvent.press(screen.getByRole('button', { name: 'Ja, wiederherstellen' }));
    await act(async () => {});
    expect(mockBackups.restore).not.toHaveBeenCalled();
    expect(screen.getByText('Die Sicherung vorher ist nicht möglich: Der Speicher des Browsers ist voll. Ohne Sicherung fortfahren?')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Ohne Sicherung wiederherstellen' }));
    await act(async () => {});
    expect(mockBackupBefore).toHaveBeenCalledTimes(1);
    expect(mockBackups.restore).toHaveBeenCalledTimes(1);
  });

  it('with sync: like the import – „Zusammenführen“ by default; „Ersetzen (auf allen Geräten) …“ asks a second time, Esc goes one step back', async () => {
    mockState.bound = true;
    mockState.folderName = 'GitHub · anna/kalender-sync';
    await show();
    await fireEvent.press(screen.getByRole('button', { name: 'Tägliche Sicherung vom 9.10.2026, 10:00 wiederherstellen' }));
    await act(async () => {});
    expect(screen.getByText('Sicherung vom 9.10.2026, 10:00 (3 Elemente, 2 Spalten) – wie wiederherstellen?')).toBeTruthy();
    expect(screen.getByText('Vorher sichert Shoji den jetzigen Stand. Verbindung, Schlüssel und Geräte bleiben.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Wiederherstellen: Ersetzen' }));
    // r13-sr1 requirement 4: the way says where it replaces – before the second question
    expect(screen.getByText('Der Bestand wird auf allen verbundenen Geräten durch die Sicherung ersetzt – was nicht in ihr steht, wird überall gelöscht.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Ersetzen (auf allen Geräten) …' }));
    expect(screen.getByText('Ersetzen löscht auf allen verbundenen Geräten, was nicht in der Sicherung steht. Wirklich ersetzen?')).toBeTruthy();
    expect(mockBackups.restore).not.toHaveBeenCalled();
    // Esc: one step back to the kinds, then closed
    await act(async () => void closeTopEscapeLayer());
    expect(screen.getByRole('button', { name: 'Ersetzen (auf allen Geräten) …' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Ersetzen (auf allen Geräten) …' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Ja, ersetzen' }));
    await act(async () => {});
    expect(mockBackups.restore).toHaveBeenCalledWith(expect.objectContaining({ bound: true }), 'replace', { withoutBackup: true });
    expect(mockToast).toHaveBeenCalledWith('Sicherung wiederhergestellt', true);
  });

  it('with sync, „Zusammenführen“: one press after the question, nothing asked twice', async () => {
    mockState.bound = true;
    await show();
    await fireEvent.press(screen.getByRole('button', { name: 'Tägliche Sicherung vom 9.10.2026, 10:00 wiederherstellen' }));
    await act(async () => {});
    await fireEvent.press(screen.getByRole('button', { name: 'Zusammenführen' }));
    await act(async () => {});
    expect(mockBackups.restore).toHaveBeenCalledWith(expect.anything(), 'merge', { withoutBackup: true });
    expect(mockToast).toHaveBeenCalledWith('Sicherung zusammengeführt', true);
  });

  it('R14-WN2-B3: with sync, „Zusammenführen“ names before what does not fit and where it goes; the toast counts them', async () => {
    mockState.bound = true;
    const line = 'Zeitbereich „Abend“ 18:00–21:00 überschneidet sich mit „Abendaktivität“ 18:00–22:00: 6 Elemente kommen in „Abendaktivität“';
    mockFit.lines = [line];
    mockBackups.restore.mockImplementationOnce(async () => ({ kind: 'imported', changes: 8, undoable: true, stats: { added: 2, updated: 0, copies: 0, skipped: 1, removed: 0, moved: 6 } }) as never);
    try {
      await show();
      await fireEvent.press(screen.getByRole('button', { name: 'Tägliche Sicherung vom 9.10.2026, 10:00 wiederherstellen' }));
      await act(async () => {});
      expect(screen.getByText(line)).toBeTruthy();
      // „Ersetzen“ takes the backup as it is – nothing to name; back to „Zusammenführen“ at once (worked out once per question)
      await fireEvent.press(screen.getByRole('button', { name: 'Wiederherstellen: Ersetzen' }));
      expect(screen.queryByText(line)).toBeNull();
      await fireEvent.press(screen.getByRole('button', { name: 'Wiederherstellen: Zusammenführen' }));
      expect(screen.getByText(line)).toBeTruthy();
      await fireEvent.press(screen.getByRole('button', { name: 'Zusammenführen' }));
      await act(async () => {});
      expect(mockToast).toHaveBeenCalledWith('Sicherung zusammengeführt · 6 in anderem Zeitbereich · 1 ausgelassen', true);
    } finally {
      mockFit.lines = [];
    }
  });

  it('„Löschen …“ asks; „Ja, löschen“ removes; „Jetzt sichern“ says when nothing changed', async () => {
    await show();
    await fireEvent.press(screen.getByRole('button', { name: 'Sicherung vor dem Import vom 9.10.2026, 09:59 löschen' }));
    expect(screen.getByText('Sicherung vom 9.10.2026, 09:59 löschen? Sie lässt sich nicht zurückholen.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Ja, löschen' }));
    await act(async () => {});
    expect(mockBackups.remove).toHaveBeenCalledWith('e1');
    mockBackups.takeEventBackup.mockImplementationOnce(async () => ({ head: LIST[0], written: false }));
    await fireEvent.press(screen.getByRole('button', { name: 'Jetzt sichern' }));
    await act(async () => {});
    expect(mockBackups.takeEventBackup).toHaveBeenCalledWith('von-hand');
    expect(mockToast).toHaveBeenLastCalledWith('Nichts geändert seit der Sicherung vom 9.10.2026, 10:00');
  });
});
