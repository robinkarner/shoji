// Free-Grenzen (Konzept §17, Plan §8.5) und Prototyp-Standard „Pro“.

import { describe, expect, it } from 'vitest';

import { MAX_COLUMNS } from '../../src/core/domain/columns';
import { OFFERINGS, PROTOTYPE_TIER, purchases } from '../../src/platform/purchases/entitlement';
import {
  canAddColumn,
  canAddDocument,
  canAddTimeRange,
  canSync,
  FREE_CANVAS_LIMITS,
  FREE_LIMITS,
  LIMIT_HEADLINES,
  limitsFor,
  overLimit,
  PRO_LIMITS,
} from '../../src/platform/purchases/limits';

describe('Free-Grenzen laut Konzept §17', () => {
  it('4 Spalten, 2 Zeitbereiche, 1 Dokument je Aufgabe, kein Sync', () => {
    expect(FREE_LIMITS).toMatchObject({ columns: 4, timeRanges: 2, documentsPerItem: 1, sync: false });
    expect(limitsFor('free')).toBe(FREE_LIMITS);
    expect(limitsFor('pro')).toBe(PRO_LIMITS);
  });

  it('Pinnwand (C-E5 d, r12c/p17a): 1 Pinnwand, 50 Karten – nur Konstanten, Vorschlag, unbestätigt', () => {
    expect(FREE_CANVAS_LIMITS).toEqual({ canvases: 1, canvasCards: 50 });
  });

  it('Spalten: Free bis 4, Pro bis zur Layout-Grenze (Entscheidung 5)', () => {
    expect(canAddColumn('free', 3)).toBe(true);
    expect(canAddColumn('free', 4)).toBe(false);
    expect(canAddColumn('pro', MAX_COLUMNS - 1)).toBe(true);
    expect(canAddColumn('pro', MAX_COLUMNS)).toBe(false);
  });

  it('Zeitbereiche, Dokumente, Sync', () => {
    expect(canAddTimeRange('free', 1)).toBe(true);
    expect(canAddTimeRange('free', 2)).toBe(false);
    expect(canAddTimeRange('pro', 50)).toBe(true);
    expect(canAddDocument('free', 0)).toBe(true);
    expect(canAddDocument('free', 1)).toBe(false);
    expect(canAddDocument('pro', 7)).toBe(true);
    expect(canSync('free')).toBe(false);
    expect(canSync('pro')).toBe(true);
  });

  it('nach Pro-Ende: meldet überschrittene Grenzen, löscht nichts', () => {
    expect(overLimit('free', { columns: 6, timeRanges: 2, maxDocumentsPerItem: 3, syncEnabled: true })).toEqual(['columns', 'documentsPerItem', 'sync']);
    expect(overLimit('free', { columns: 4, timeRanges: 2, maxDocumentsPerItem: 1 })).toEqual([]);
    expect(overLimit('pro', { columns: 8, timeRanges: 9, maxDocumentsPerItem: 9, syncEnabled: true })).toEqual([]);
  });

  it('Paywall-Überschriften nennen genau die Grenze', () => {
    expect(LIMIT_HEADLINES.columns).toBe('Mehr als 4 Spalten – mit Pro');
    expect(LIMIT_HEADLINES.timeRanges).toBe('Mehr als 2 Zeitbereiche – mit Pro');
  });
});

describe('Prototyp: nur Interface, alles freigeschaltet', () => {
  it('liefert Pro ohne Kauf; Kaufen ist noch nicht verfügbar', async () => {
    expect(PROTOTYPE_TIER).toBe('pro');
    expect(await purchases.entitlement()).toEqual({ tier: 'pro', source: 'prototype' });
    expect(await purchases.restore()).toEqual({ tier: 'pro', source: 'prototype' });
    await expect(purchases.purchase('pro_lifetime')).rejects.toThrow('Dev-Build');
  });

  it('Angebote nach Konzept §17: 0,99 €/Monat, 4,99 €/Jahr mit 7 Tagen Test, 9,99 € einmalig', async () => {
    expect((await purchases.offerings()).map((o) => [o.id, o.priceCents, o.period, o.trialDays])).toEqual([
      ['pro_monthly', 99, 'month', undefined],
      ['pro_yearly', 499, 'year', 7],
      ['pro_lifetime', 999, 'lifetime', undefined],
    ]);
    expect(OFFERINGS.every((o) => o.currency === 'EUR')).toBe(true);
  });
});

describe('Grenzen als eine Quelle (r13-s1 Anforderung 10): src/core/domain/limits.ts', () => {
  it('die bisherigen Stellen verweisen darauf, die Werte sind unverändert', async () => {
    const limits = await import('../../src/core/domain/limits');
    const { DOCUMENT_SIZE } = await import('../../src/core/domain/documents');
    const { TITLE_MAX } = await import('../../src/core/domain/validate');
    const { SLOT_LABEL_MAX, MAX_SLOTS } = await import('../../src/core/domain/slots');
    const { IMPORT_MAX_FILES, IMPORT_MAX_BYTES } = await import('../../src/core/domain/markdownImport');
    const { CARD_MAX_HEIGHT } = await import('../../src/core/canvas/autoSize');
    expect([DOCUMENT_SIZE, TITLE_MAX, SLOT_LABEL_MAX, MAX_SLOTS, IMPORT_MAX_FILES, IMPORT_MAX_BYTES, CARD_MAX_HEIGHT]).toEqual([
      limits.DOCUMENT_MAX_BYTES,
      limits.TITLE_MAX_CHARS,
      limits.SLOT_LABEL_MAX_CHARS,
      limits.SLOTS_MAX,
      limits.MARKDOWN_IMPORT_MAX_FILES,
      limits.MARKDOWN_IMPORT_MAX_BYTES,
      limits.CANVAS_CARD_MAX_HEIGHT_PX,
    ]);
    expect([DOCUMENT_SIZE, TITLE_MAX, SLOT_LABEL_MAX, MAX_SLOTS, IMPORT_MAX_FILES, IMPORT_MAX_BYTES, CARD_MAX_HEIGHT]).toEqual([200_000, 120, 24, 12, 100, 5_000_000, 4000]);
  });

  it('Bild-Grenzen aus DMG Folgerungen 2 (noch ungenutzt)', async () => {
    const limits = await import('../../src/core/domain/limits');
    expect(limits).toMatchObject({
      IMAGE_INPUT_MAX_BYTES: 30_000_000,
      IMAGE_MAX_EDGE_PX: 2048,
      IMAGE_JPEG_QUALITY: 0.8,
      IMAGE_TARGET_BYTES: 1_000_000,
      IMAGE_MAX_BYTES: 2_000_000,
      IMAGE_PREVIEW_EDGE_PX: 512,
      IMAGES_PER_DOCUMENT_SOFT: 50,
    });
  });
});
