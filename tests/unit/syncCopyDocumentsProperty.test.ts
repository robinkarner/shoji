// P-SR2-3 as a property (r13-sr2 requirement 3): a conflict copy over the limit becomes one document of its own – 2000 cases over
// three devices on the store path (syncCopyDocumentsCase.ts). The limit is mocked down to 2 000 bytes so 2000 cases stay fast:
// materialize and copyDocuments read DOCUMENT_MAX_BYTES from the same module, the code is the same (the real size runs in
// syncCopyDocuments.test.ts).
import * as fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';

import { copyStats, runCopyCase } from './syncCopyDocumentsCase';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0 }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '0.1.0' } } }));
vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));
vi.mock('../../src/core/domain/limits', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../src/core/domain/limits')>()), DOCUMENT_MAX_BYTES: 2_000 }));

const RUNS = Number(process.env.SR2_RUNS ?? 2000);
const SEED = Number(process.env.SR2_SEED ?? 13_2203);

const arbCase = fc.record({
  sizeA: fc.integer({ min: 40, max: 150 }),
  sizeB: fc.integer({ min: 40, max: 150 }),
  bFirst: fc.boolean(),
  together: fc.boolean(),
  thirdEdits: fc.boolean(),
  linked: fc.boolean(),
  delayed: fc.boolean(),
  noSnapshot: fc.array(fc.boolean(), { minLength: 16, maxLength: 16 }),
});

describe('P-SR2-3 a copy over the limit as a document of its own: property over three devices (store path, 2000 cases)', () => {
  it(
    'never cut, never over the limit; both texts complete and exactly once; one copy document (also when two devices see the limit at once), linked like the original; a later edit keeps it',
    async () => {
      await fc.assert(fc.asyncProperty(arbCase, runCopyCase), { numRuns: RUNS, seed: SEED });
      console.info(`P-SR2-3 Statistik: ${JSON.stringify(copyStats)}`);
      expect(copyStats.over).toBeGreaterThan(RUNS / 10);
      expect(copyStats.under).toBeGreaterThan(RUNS / 10);
      expect(copyStats.together).toBeGreaterThan(RUNS / 4);
      expect(copyStats.thirdEdits).toBeGreaterThan(RUNS / 4);
      expect(copyStats.delayed).toBeGreaterThan(RUNS / 4);
    },
    600_000,
  );
});
