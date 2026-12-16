// A conflict copy over the size limit (r13-sr2 requirement 3, P-SR2-3, R13-S-REST c): two concurrent versions of one document
// that together exceed DOCUMENT_MAX_BYTES – never cut, never appended: the shown text keeps the limit, the other version becomes
// one document of its own (fixed id, „<Titel> (Konfliktkopie …)“, linked like the original), on every device alike, in both
// orders, also when two devices see the limit at the same time; a later edit of the original by a third device keeps the second
// text exactly once. The SA0 case (kern „A2 (c)“, red in SA0 alle-2.log) and the whole flow at the real size here; the property
// over 2000 cases with a smaller limit in syncCopyDocumentsProperty.test.ts (the same code, the limit a parameter).
import { describe, expect, it, vi } from 'vitest';

import { DOCUMENT_MAX_BYTES } from '../../src/core/domain/limits';
import type { Document } from '../../src/core/domain/types';
import { copyDocumentTitle } from '../../src/core/sync/copyDocuments';
import { packHlc } from '../../src/core/sync/hlc';
import { materialize } from '../../src/core/sync/materialize';
import { mergeLines } from '../../src/core/sync/merge';
import { LOG_VERSION, type LogLine } from '../../src/core/sync/types';
import { runCopyCase } from './syncCopyDocumentsCase';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0 }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '0.1.0' } } }));
vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));

const T = Date.UTC(2026, 10, 2, 8, 0, 0);
const at = (k: number) => T + k * 60_000;

// SA0 kern „A2 (c)“ (only the import paths adapted; the expectation that the shown text is one version whole added, V-2)
describe('A2 (c) Text mit Konfliktkopie über 200 kB (R13-S-REST c)', () => {
  it('zwei gleichzeitige Fassungen von je 150 kB: der gezeigte Text hält die Grenze', () => {
    const doc = (deviceId: string, seq: number, wall: number, kind: 'put' | 'patch', text: string): LogLine =>
      ({
        v: LOG_VERSION,
        seq,
        hlc: packHlc({ wall, counter: 0, node: deviceId }),
        deviceId,
        entity: 'document',
        id: 'd1',
        kind,
        fields: kind === 'put' ? ({ title: '', markdown: text, kind: 'document', createdAt: at(1), updatedAt: wall } satisfies Omit<Document, 'id'>) : { markdown: text, updatedAt: wall },
        base: [],
        author: deviceId,
        sha256: '',
      }) as LogLine;
    const m = materialize(mergeLines(undefined, [doc('dev-a', 1, at(1), 'put', 'a'.repeat(150_000)), doc('dev-b', 1, at(2), 'patch', 'b'.repeat(150_000))]));
    const shown = m.data.documents.find((d) => d.id === 'd1')!.markdown;
    expect(new TextEncoder().encode(shown).length).toBeLessThanOrEqual(DOCUMENT_MAX_BYTES);
    // never cut: the shown text is one version whole
    expect(shown).toBe('b'.repeat(150_000));
  });

  it('the title of a copy keeps 120 characters and the label whole', () => {
    expect(copyDocumentTitle('Plan', 'PC, 2026-11-02 08:00 UTC')).toBe('Plan (Konfliktkopie PC, 2026-11-02 08:00 UTC)');
    const long = copyDocumentTitle('x'.repeat(200), 'PC, 2026-11-02 08:00 UTC');
    expect([...long].length).toBeLessThanOrEqual(120);
    expect(long.endsWith(' (Konfliktkopie PC, 2026-11-02 08:00 UTC)')).toBe(true);
  });
});

describe('P-SR2-3 at the real size (versions of up to 150 kB, three devices on the store path)', () => {
  const noSnapshot = Array.from({ length: 16 }, (_, i) => i % 3 === 1);
  const cases = [
    ['B first, A and C see the limit at once, C edits afterwards, linked', { sizeA: 150, sizeB: 150, bFirst: true, together: true, thirdEdits: true, linked: true, delayed: false }],
    ['A first, over the iCloud double', { sizeA: 150, sizeB: 120, bFirst: false, together: false, thirdEdits: false, linked: true, delayed: true }],
    ['under the limit: one document with the copy in it', { sizeA: 90, sizeB: 100, bFirst: false, together: true, thirdEdits: true, linked: false, delayed: false }],
  ] as const;
  for (const [name, c] of cases) {
    it(name, async () => {
      await runCopyCase({ ...c, noSnapshot });
    }, 60_000);
  }
});
