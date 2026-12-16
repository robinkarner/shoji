// SI-E3 (r13-si1): soft hyphens (U+00AD) stand only in what is drawn – never in the store, export, search, a text field, a copy or
// an assistive name. They come from one place (core/layout/hyphenation prepareText via measureText shownText/shownTitle); this
// test holds the boundary: only the listed modules make or pass a hyphenated text, and none of them gives it to an assistive name.
// Together with the spec silbentrennung (store, aria-label and title field at the running app) this is the check of SI-E3.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

import { describe, expect, it } from 'vitest';

const ROOT = join(__dirname, '..', '..');
const SRC = join(ROOT, 'src');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(name) ? [p] : [];
  });
}

/** What makes or carries a hyphenated text (r14-kt: or one with break marks). */
const MAKERS = /\bprepareText\(|\bshownText\(|\bshownTitle\(|\buseShownTitle\(|\buseShownText\(|\bSOFT_HYPHEN\b|\\u00AD|­|\bBREAK_MARK\b|\bmarkDashes\(|\bmarkSlashes\(/;

/** The modules that may: the core, the measuring, the loaders and the views that draw titles (Auftrag SI1 Anf. 4). */
const ALLOWED = new Set([
  'core/layout/hyphenation.ts',
  'core/layout/textWrap.ts',
  // r14-kt: the text shell draws the break marks (in the browser as <wbr>); the drawn title over its unchanged field, and the field
  // that gives it what its element draws (the field's value is the plain title: tests/components/InlineTitle.test.tsx, spec
  // titelfeld-umbruch)
  'ui/common/AppText.web.tsx',
  'ui/common/AppText.native.tsx',
  'ui/common/titleLayer.tsx',
  'ui/common/titleLayer.web.tsx',
  'ui/board/InlineTitle.tsx',
  // R14-KT-B2: the titles that break after the dots of an address (details, pinboard), at rest and over their unchanged field
  'ui/inspector/TitleField.tsx',
  'ui/canvas/CanvasItemTitle.tsx',
  'ui/common/measureText.ts',
  'ui/common/measureText.web.ts',
  'ui/common/syllables.ts',
  'ui/common/syllables.web.ts',
  'ui/common/useShownText.ts',
  'ui/board/shownTitles.ts',
  'ui/board/Card.tsx',
  'ui/board/CardView.tsx',
  'ui/calendar/DayColumn.tsx',
  'ui/calendar/RangeAxis.tsx',
  'ui/calendar/CreateSpotPreview.tsx',
  'ui/calendar/TrayChip.tsx',
]);

describe('SI-E3: soft hyphens only in the drawn text', () => {
  const all = files(SRC).map((f) => ({ rel: relative(SRC, f).replace(/\\/g, '/'), text: readFileSync(f, 'utf8') }));

  it('only the listed modules make or pass a hyphenated text (not the store, export, search, fields or sync)', () => {
    const makers = all.filter((f) => MAKERS.test(f.text)).map((f) => f.rel);
    expect(makers.filter((rel) => !ALLOWED.has(rel))).toEqual([]);
    expect(makers.length).toBeGreaterThanOrEqual(10);
  });

  it('no assistive name in those views is built from the shown text', () => {
    const offenders: string[] = [];
    for (const f of all.filter((x) => ALLOWED.has(x.rel) && x.rel.endsWith('.tsx'))) {
      f.text.split('\n').forEach((line, i) => {
        if (/accessibilityLabel|aria-label|description=/.test(line) && /\bshown(Title|Name|Text)?\b|shown\.shown/.test(line)) offenders.push(`${f.rel}:${i + 1}`);
      });
    }
    expect(offenders).toEqual([]);
  });

  // r14-kt (KE2): the value of a title field is never the drawn title, and a pieced field's pieces (they are its value) get no marks
  it('no field takes the drawn text as its value', () => {
    const offenders: string[] = [];
    for (const f of all.filter((x) => x.rel.endsWith('.tsx'))) {
      f.text.split('\n').forEach((line, i) => {
        if (/\b(value|defaultValue)=\{[^}]*\b(shownTitle|shownText|layer\.shown|drawn|shown\.shown)\b/.test(line)) offenders.push(`${f.rel}:${i + 1}`);
      });
    }
    expect(offenders).toEqual([]);
    const pieces = all.find((f) => f.rel === 'ui/markdown/StyledMarkdownText.tsx')!.text;
    expect(pieces).toContain('PlainText as Text');
  });
});
