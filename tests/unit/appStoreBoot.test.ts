// Export-Beleg der Start-Fehleranzeige (Plan §15 Datenverlust, R22 „sicher machen“; §5.7 Export): nur ein belegter Export
// nimmt den Hinweis „noch kein Export gesichert“ weg. Derzeit belegt kein Weg das Sichern: Der Web-Download meldet sich schon
// beim Anstoßen (ein Speichern-Dialog des Browsers lässt sich danach abbrechen), expo-sharing löst auf iOS und Android bei
// jedem Schließen des Teilen-Blatts auf, auch nach Abbruch – beide Ausgänge bleiben offen.
// React Native, die Text-Hülle und platform/files sind durch Attrappen ersetzt; geprüft wird nur die Zuordnung, nicht die Oberfläche.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { SaveOutcome } from '../../src/platform/files/types';
import { exportNote, exportOutcomeOf, saveExportJson } from '../../src/ui/app/StoreBoot';

// vi.hoisted und vi.mock hebt Vitest vor die Importe; die Attrappen stehen also schon beim Laden von StoreBoot bereit
const rn = vi.hoisted(() => {
  const Platform = {
    OS: 'android' as string,
    select: <T>(spec: Record<string, T>): T | undefined => spec[Platform.OS] ?? spec.default,
  };
  return { Platform };
});
const files = vi.hoisted(() => ({ saveTextFile: vi.fn<(name: string, text: string, mime: string) => Promise<SaveOutcome>>() }));

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
vi.mock('react-native', () => ({
  Platform: rn.Platform,
  Pressable: () => null,
  Text: () => null,
  View: () => null,
  AppState: { addEventListener: () => ({ remove: () => undefined }) },
  useColorScheme: () => 'light',
}));
// r14-rb1: Text comes through the text shell (its web variant also hands out Reanimated's Animated.Text)
vi.mock('@/ui/common/AppText', () => ({ Text: () => null }));
vi.mock('@/platform/files', () => ({ MIME: { json: 'application/json' }, saveTextFile: files.saveTextFile }));

describe('StoreBoot: Export-Beleg (saveExportJson)', () => {
  beforeEach(() => {
    files.saveTextFile.mockReset();
    vi.setSystemTime(new Date(2026, 9, 9, 12, 0, 0)); // fester Stichtag für den Dateinamen
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('Zuordnung: Download und natives Teilen sind offen (kein Beleg), Abbruch ist Abbruch', () => {
    expect(exportOutcomeOf('downloaded')).toBe('unknown');
    expect(exportOutcomeOf('shared')).toBe('unknown');
    expect(exportOutcomeOf('dismissed')).toBe('cancelled');
  });

  it('Android: Teilen-Blatt mit Zurück geschlossen (expo-sharing löst trotzdem auf) gilt nicht als gesichert', async () => {
    rn.Platform.OS = 'android';
    files.saveTextFile.mockResolvedValue('shared');
    expect(await saveExportJson('{"version":1}')).toBe('unknown');
    expect(files.saveTextFile).toHaveBeenCalledWith('shoji-export-2026-10-09.json', '{"version":1}', 'application/json');
  });

  it('iOS: Teilen-Blatt weggewischt oder „Schließen“ (expo-sharing meldet keinen Abbruch) gilt nicht als gesichert', async () => {
    rn.Platform.OS = 'ios';
    files.saveTextFile.mockResolvedValue('shared');
    expect(await saveExportJson('{"version":1}')).toBe('unknown');
    expect(files.saveTextFile).toHaveBeenCalledWith('shoji-export-2026-10-09.json', '{"version":1}', 'application/json');
  });

  it('Web: der Download ist nur angestoßen (Speichern-Dialog abbrechbar) – offen, mit Download-Hinweis; Abbruch bleibt Abbruch', async () => {
    rn.Platform.OS = 'web';
    files.saveTextFile.mockResolvedValue('downloaded');
    expect(await saveExportJson('{}')).toBe('unknown');
    expect(exportNote('unknown')).toMatch(/^Download gestartet – bitte prüfen/);
    rn.Platform.OS = 'android';
    expect(exportNote('unknown')).toMatch(/^Teilen geöffnet – bitte prüfen/);
    expect(exportNote('saved')).toBe('Export gesichert.');
    rn.Platform.OS = 'ios';
    files.saveTextFile.mockResolvedValue('dismissed');
    expect(await saveExportJson('{}')).toBe('cancelled');
  });

  it('ein Fehler beim Öffnen des Teilen-Blatts (z. B. zu groß fürs Intent) kommt beim Aufrufer an', async () => {
    rn.Platform.OS = 'android';
    files.saveTextFile.mockRejectedValue(new Error('Failed to open share dialog'));
    await expect(saveExportJson('x')).rejects.toThrow('Failed to open share dialog');
  });
});
