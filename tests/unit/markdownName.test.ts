// The document view's name „Markdown“ (r14-ze, ME19; Robin N314 „Dann benennst du Markdown Editor nur zu Markdown um.“, N315
// „markdown statz markdown-editor“; Auftrag runde14-1.1-marke-2, Paket ZE requirements 6 and 7): one test per text with exactly
// its wording. As a place the view is „unter „Markdown““ („bleibt im Markdown“ would be wrong German). The short name „Editor“
// is gone; the address /dateien and the key `library` stay.

import { readFileSync } from 'node:fs';

import { describe, expect, it, vi } from 'vitest';

import { IN_LIBRARY, LIBRARY_NAME, OPEN_IN_LIBRARY, VIEW_NAMES, documentsStay } from '../../src/core/domain/viewNames';
import { removedLabel } from '../../src/ui/state/canvasSlice';
import { deletedItemToast } from '../../src/ui/state/appStore';
import { VIEWS } from '../../src/ui/app/views';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));

const source = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
/** A template literal of a source with IN_LIBRARY filled in (the components cannot load in Node). */
const filled = (path: string, start: string) => {
  const line = source(path)
    .split('\n')
    .find((l) => l.includes(start));
  const literal = line?.match(new RegExp(`\`(${start}[^\`]*)\``))?.[1];
  return literal?.replace('${IN_LIBRARY}', IN_LIBRARY);
};

describe('„Markdown“ (r14-ze, ME19)', () => {
  it('the view is called „Markdown“; /dateien and the key library stay; no short name any more', () => {
    expect(LIBRARY_NAME).toBe('Markdown');
    expect(VIEW_NAMES.library).toBe('Markdown');
    expect(VIEWS.find((v) => v.key === 'library')).toMatchObject({ path: '/dateien', label: 'Markdown' });
    expect(source('src/core/domain/viewNames.ts')).not.toMatch(/SHORT_NAME/);
    expect(source('src/core/layout/topbarFit.ts')).not.toMatch(/PHONE_SHORT_BELOW|VIEW_SHORT_NAMES/);
  });

  it('„In Markdown öffnen“ (OPEN_IN_LIBRARY)', () => {
    expect(OPEN_IN_LIBRARY).toBe('In Markdown öffnen');
  });

  it('„1 Dokument bleibt unter „Markdown““ (documentsStay)', () => {
    expect(documentsStay(1)).toBe('1 Dokument bleibt unter „Markdown“');
  });

  it('„3 Dokumente bleiben unter „Markdown““ (documentsStay)', () => {
    expect(documentsStay(3)).toBe('3 Dokumente bleiben unter „Markdown“');
  });

  it('„Notiz bleibt unter „Markdown““ (canvasSlice, a note card taken off the pinboard)', () => {
    expect(removedLabel(1, new Set(['note']))).toBe('Karte entfernt · Notiz bleibt unter „Markdown“');
  });

  it('„Dokument bleibt unter „Markdown““ (canvasSlice, a document card taken off the pinboard)', () => {
    expect(removedLabel(1, new Set(['document']))).toBe('Karte entfernt · Dokument bleibt unter „Markdown“');
  });

  it('„Lösen – das Dokument bleibt unter „Markdown““ (DocumentDialogs, the chip menu row read aloud)', () => {
    expect(filled('src/ui/library/DocumentDialogs.tsx', 'Lösen – ')).toBe('Lösen – das Dokument bleibt unter „Markdown“');
  });

  it('„Von der Pinnwand entfernen (bleibt unter „Markdown“)“ (ShortcutsDialog)', () => {
    expect(filled('src/ui/app/ShortcutsDialog.tsx', 'Von der Pinnwand entfernen')).toBe('Von der Pinnwand entfernen (bleibt unter „Markdown“)');
  });

  it('the shortcuts dialog: the heading „Markdown“, the second group „Text schreiben“ instead of „Markdown schreiben“', () => {
    const dialog = source('src/ui/app/ShortcutsDialog.tsx');
    expect(dialog).toContain('title: LIBRARY_NAME,');
    expect(dialog).toContain("title: 'Text schreiben',");
    expect(dialog).not.toContain("title: 'Markdown schreiben'");
  });

  it('the toast after deleting an item calls documentsStay (no typed copy in appStore.ts)', () => {
    expect(deletedItemToast('Element gelöscht', 1)).toBe('Element gelöscht · 1 Dokument bleibt unter „Markdown“');
    expect(deletedItemToast('Element gelöscht', 3)).toBe(`Element gelöscht · ${documentsStay(3)}`);
    expect(source('src/ui/state/appStore.ts')).toContain('return `${label} · ${documentsStay(documents)}`;');
  });
});
