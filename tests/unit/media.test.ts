// Media in the core (r13-s6, ADR 0016): the id is the content hash of the stored bytes, links in Markdown, references of a
// document, `data:` images, where image links go into a text, and the rules for making an image smaller (sizes, encodings).

import { describe, expect, it } from 'vitest';

import {
  IMAGE_INPUT_MAX_BYTES,
  IMAGE_JPEG_QUALITY,
  IMAGE_MAX_BYTES,
  IMAGE_MAX_EDGE_PX,
  IMAGE_PREVIEW_EDGE_PX,
} from '../../src/core/domain/limits';
import {
  altFromFileName,
  assetErrors,
  assetIdOf,
  assetIdOfPath,
  assetIdsIn,
  assetLink,
  assetLinksIn,
  assetPath,
  dataImagesIn,
  documentAssetRefs,
  escapeAlt,
  extensionOf,
  insertImageLinks,
  isAssetId,
  mimeOfExtension,
  replaceDataImages,
  resolveAssetLinks,
} from '../../src/core/media/assets';
import {
  checkImageInput,
  type Encoded,
  fitWithin,
  JPEG_FALLBACK_QUALITIES,
  mayHaveAlpha,
  nextEncoding,
  pickEncoding,
  previewEncoding,
  previewSize,
  storedSize,
  unreadableImage,
} from '../../src/core/media/imageRules';
import { utf8Encode } from '../../src/core/sync/sha256';

// SHA-256 of „abc“ (NIST) – the id of a medium whose stored bytes are „abc“
const ABC = 'sha256-ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
const B = `sha256-${'b'.repeat(64)}`;

describe('asset id and paths', () => {
  it('the id is sha256- and the hex of the stored bytes; the same bytes give the same id', () => {
    expect(assetIdOf(utf8Encode('abc'))).toBe(ABC);
    expect(assetIdOf(new Uint8Array([97, 98, 99]))).toBe(ABC);
    expect(isAssetId(ABC)).toBe(true);
    for (const bad of ['sha256-ABC', `sha256-${'g'.repeat(64)}`, ABC.slice(0, -1), `md5-${'a'.repeat(64)}`, 42, undefined]) expect(isAssetId(bad)).toBe(false);
  });

  it('path assets/<id>.<ending> and back; endings per stored type', () => {
    expect(assetPath(ABC, 'image/jpeg')).toBe(`assets/${ABC}.jpg`);
    expect(assetPath(ABC, 'image/png')).toBe(`assets/${ABC}.png`);
    expect(assetIdOfPath(`assets/${ABC}.jpg`)).toBe(ABC);
    expect(assetIdOfPath(`./assets/${ABC}.png`)).toBe(ABC);
    for (const other of ['bild.png', `assets/x.jpg`, `other/${ABC}.jpg`, `https://example.org/assets/${ABC}.jpg`]) expect(assetIdOfPath(other)).toBeUndefined();
    expect([extensionOf('image/jpeg'), extensionOf('IMAGE/PNG'), extensionOf('image/heic')]).toEqual(['jpg', 'png', 'bin']);
    expect([mimeOfExtension('.jpeg'), mimeOfExtension('png'), mimeOfExtension('txt')]).toEqual(['image/jpeg', 'image/png', undefined]);
  });

  it('the link escapes brackets in its text alternative and puts line breaks as spaces', () => {
    expect(assetLink(ABC, 'image/jpeg', 'Tafel [Mathe]\nSeite 2')).toBe(`![Tafel \\[Mathe\\] Seite 2](assets/${ABC}.jpg)`);
    expect(escapeAlt('a\\b')).toBe('a\\\\b');
    // and the parser reads the text back as it was
    expect(assetLinksIn(assetLink(ABC, 'image/png', 'Tafel [Mathe]'))[0].alt).toBe('Tafel [Mathe]');
  });
});

describe('links to media in a text', () => {
  const text = [
    '# Notiz',
    `Vorher ![Tafel](assets/${ABC}.jpg) danach`,
    `![](<assets/${B}.png> "Titel")`,
    '```',
    `![im Code](assets/${B}.jpg)`,
    '```',
    `\`![inline code](assets/${B}.jpg)\``,
    '![fremd](https://example.org/bild.png) und [Link](assets/x.md)',
    `![wieder](assets/${ABC}.jpg)`,
  ].join('\n');

  it('finds the links to media in order with alt, id and target place; code and other targets do not count', () => {
    const hits = assetLinksIn(text);
    expect(hits.map((h) => [h.alt, h.assetId])).toEqual([
      ['Tafel', ABC],
      ['', B],
      ['wieder', ABC],
    ]);
    for (const h of hits) expect(text.slice(h.targetStart, h.targetEnd)).toBe(h.path);
    expect(text.slice(hits[0].start, hits[0].end)).toBe(`![Tafel](assets/${ABC}.jpg)`);
    expect(assetIdsIn(text)).toEqual([ABC, B]);
    expect(assetIdsIn('kein Bild')).toEqual([]);
  });

  it('resolving replaces only the targets (the saved text keeps the paths); unknown ids stay', () => {
    const shown = resolveAssetLinks(text, (id) => (id === ABC ? 'blob:x/1' : undefined));
    expect(shown).toContain('![Tafel](blob:x/1) danach');
    expect(shown).toContain('![wieder](blob:x/1)');
    expect(shown).toContain(`<assets/${B}.png>`);
    expect(shown).toContain(`![im Code](assets/${B}.jpg)`);
    expect(resolveAssetLinks('ohne', () => 'x')).toBe('ohne');
  });

  it('the references of a document: one per medium it points at', () => {
    expect(documentAssetRefs({ id: 'd1', markdown: text })).toEqual([
      { ownerKind: 'document', ownerId: 'd1', assetId: ABC },
      { ownerKind: 'document', ownerId: 'd1', assetId: B },
    ]);
    expect(documentAssetRefs({ id: 'd2', markdown: '' })).toEqual([]);
  });
});

describe('data: images (they never stay in a saved text)', () => {
  it('finds image links with inline data and replaces them', () => {
    const md = 'A ![Logo](data:image/png;base64,iVBORw0KGgo=) B ![x](data:IMAGE/JPEG;base64,/9j/4AAQ\nSkZJRg==) C ![web](https://e.org/a.png)';
    const hits = dataImagesIn(md);
    expect(hits.map((h) => [h.alt, h.mime, h.base64])).toEqual([
      ['Logo', 'image/png', 'iVBORw0KGgo='],
      ['x', 'image/jpeg', '/9j/4AAQSkZJRg=='],
    ]);
    expect(replaceDataImages(md, hits, (h, i) => (i === 0 ? `![${h.alt}](assets/${ABC}.png)` : ''))).toBe(`A ![Logo](assets/${ABC}.png) B  C ![web](https://e.org/a.png)`);
    expect(dataImagesIn('kein data')).toEqual([]);
  });
});

describe('putting image links into a text', () => {
  it('each link a paragraph of its own; blank lines only where needed; the caret after the last link', () => {
    expect(insertImageLinks('', 0, 0, ['L'])).toEqual({ text: 'L', start: 1, end: 1 });
    expect(insertImageLinks('Satz', 4, 4, ['L'])).toEqual({ text: 'Satz\n\nL', start: 7, end: 7 });
    expect(insertImageLinks('Satz eins', 4, 4, ['L1', 'L2'])).toEqual({ text: 'Satz\n\nL1\n\nL2\n\n eins', start: 12, end: 12 });
    expect(insertImageLinks('A\n\nB', 3, 3, ['L'])).toEqual({ text: 'A\n\nL\n\nB', start: 4, end: 4 });
    expect(insertImageLinks('A\nB', 2, 2, ['L'])).toEqual({ text: 'A\n\nL\n\nB', start: 4, end: 4 });
    // a selection is replaced; out-of-range offsets are clamped
    expect(insertImageLinks('A alt B', 2, 5, ['L']).text).toBe('A \n\nL\n\n B');
    expect(insertImageLinks('A', 9, 12, ['L']).text).toBe('A\n\nL');
    expect(insertImageLinks('A', 0, 0, [])).toEqual({ text: 'A', start: 0, end: 0 });
  });

  it('a text alternative from the file name; names a system gives say „Bild“', () => {
    expect(altFromFileName('Tafelbild_Mathe-2026.jpg')).toBe('Tafelbild Mathe 2026');
    for (const n of ['image.png', 'IMG_2041.HEIC', 'Screenshot 2.png', 'Bildschirmfoto.png', 'PXL_20261028.jpg', '', undefined]) expect(altFromFileName(n), String(n)).toBe('Bild');
    expect(altFromFileName(`${'x'.repeat(100)}.png`)).toHaveLength(80);
  });
});

describe('record of a medium', () => {
  it('invariants: content hash as id, a MIME type, whole sizes', () => {
    expect(assetErrors({ id: ABC, mime: 'image/jpeg', bytes: 12, width: 2, height: 3 })).toEqual([]);
    expect(assetErrors({ id: 'x', mime: 'jpeg', bytes: -1, width: 0 })).toEqual(['Id ist kein Inhalts-Hash', 'MIME-Typ fehlt', 'Größe fehlt', 'width ist keine positive ganze Zahl']);
  });
});

describe('rules for making an image smaller', () => {
  it('sizes: long edge at most 2048, never enlarged; preview 512 only when larger', () => {
    expect(IMAGE_MAX_EDGE_PX).toBe(2048);
    expect(IMAGE_PREVIEW_EDGE_PX).toBe(512);
    expect(storedSize({ width: 4032, height: 3024 })).toEqual({ width: 2048, height: 1536 });
    expect(storedSize({ width: 3024, height: 4032 })).toEqual({ width: 1536, height: 2048 });
    expect(storedSize({ width: 800, height: 600 })).toEqual({ width: 800, height: 600 });
    expect(fitWithin({ width: 10000, height: 1 }, 2048)).toEqual({ width: 2048, height: 1 });
    expect(previewSize({ width: 2048, height: 1536 })).toEqual({ width: 512, height: 384 });
    expect(previewSize({ width: 512, height: 300 })).toBeUndefined();
  });

  it('inputs: up to 30 MB, image types only, SVG refused; an empty type is left to decoding', () => {
    expect(IMAGE_INPUT_MAX_BYTES).toBe(30_000_000);
    expect(checkImageInput(IMAGE_INPUT_MAX_BYTES, 'image/jpeg')).toBeUndefined();
    expect(checkImageInput(IMAGE_INPUT_MAX_BYTES + 1, 'image/jpeg')?.reason).toBe('too-large');
    expect(checkImageInput(10, 'application/pdf')?.reason).toBe('not-image');
    expect(checkImageInput(10, 'image/svg+xml')?.reason).toBe('svg');
    expect(checkImageInput(10, '')).toBeUndefined();
    expect(unreadableImage()).toEqual({ reason: 'unreadable', message: 'Bild konnte nicht gelesen werden' });
    expect([mayHaveAlpha('image/png'), mayHaveAlpha('image/webp'), mayHaveAlpha('image/jpeg')]).toEqual([true, true, false]);
  });

  /** Runs the encode loop with sizes from `sizeOf` (as the platform does) and returns what was made and what was picked. */
  function run(alpha: boolean, source: string, sizeOf: (mime: string, quality?: number) => number) {
    const made: Encoded[] = [];
    const steps: string[] = [];
    for (let s = nextEncoding(alpha, source, made); s; s = nextEncoding(alpha, source, made)) {
      steps.push(`${s.mime}${s.quality ? `@${s.quality}` : ''}${s.onWhite ? ' auf Weiß' : ''}`);
      made.push({ mime: s.mime, bytes: sizeOf(s.mime, s.quality), quality: s.quality });
      expect(steps.length).toBeLessThan(10);
    }
    return { steps, picked: made[pickEncoding(alpha, made)] };
  }

  it('a photo: JPEG 0.8, lower qualities only while over 2 MB', () => {
    expect(IMAGE_JPEG_QUALITY).toBe(0.8);
    expect(run(false, 'image/jpeg', () => 900_000)).toEqual({ steps: ['image/jpeg@0.8'], picked: { mime: 'image/jpeg', bytes: 900_000, quality: 0.8 } });
    const big = run(false, 'image/jpeg', (_m, q) => (q === 0.8 ? 2_500_000 : q === 0.7 ? 2_100_000 : 1_800_000));
    expect(big.steps).toEqual(['image/jpeg@0.8', 'image/jpeg@0.7', 'image/jpeg@0.6']);
    expect(big.picked.quality).toBe(0.6);
    expect(JPEG_FALLBACK_QUALITIES).toEqual([0.8, 0.7, 0.6]);
    // still over at the lowest quality: the last one is kept (the input limit bounds the rest)
    expect(run(false, 'image/heic', () => IMAGE_MAX_BYTES + 1).picked.quality).toBe(0.6);
  });

  it('an opaque PNG (screenshot) stays PNG when the PNG is smaller than the JPEG, else JPEG', () => {
    const screenshot = run(false, 'image/png', (m) => (m === 'image/png' ? 120_000 : 300_000));
    expect(screenshot.steps).toEqual(['image/jpeg@0.8', 'image/png']);
    expect(screenshot.picked.mime).toBe('image/png');
    expect(run(false, 'image/png', (m) => (m === 'image/png' ? 900_000 : 300_000)).picked.mime).toBe('image/jpeg');
  });

  it('transparency stays PNG within 2 MB; over it a JPEG on white', () => {
    expect(run(true, 'image/png', () => 400_000)).toEqual({ steps: ['image/png'], picked: { mime: 'image/png', bytes: 400_000, quality: undefined } });
    const heavy = run(true, 'image/png', (m) => (m === 'image/png' ? 3_000_000 : 700_000));
    expect(heavy.steps).toEqual(['image/png', 'image/jpeg@0.8 auf Weiß']);
    expect(heavy.picked.mime).toBe('image/jpeg');
  });

  it('the preview is encoded like the stored image', () => {
    expect(previewEncoding({ mime: 'image/png', bytes: 1 })).toEqual({ mime: 'image/png' });
    expect(previewEncoding({ mime: 'image/jpeg', bytes: 1, quality: 0.6 })).toEqual({ mime: 'image/jpeg', quality: 0.8 });
  });
});
