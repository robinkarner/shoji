// Guard of the one place of the phone's operation (r14-fo, Auftrag runde14-1.0.2-teil-b Paket FO requirement 2 and 7 (b); E11):
// every place under src that decided the operation at 768 px asks isPhoneLayout now (core/layout/breakpoints, through
// usePhoneLayout/phoneLayoutNow in src/ui/common/usePhoneLayout.ts). A comparison with BREAKPOINT_TABLET or DETAILS_ROUTE_BELOW
// outside breakpoints.ts stands only where it really is about the room across („nur Breite“, the table of the Nachweis r14-fo) –
// each with its reason below; a new one is red. No source compares the window with 768 or 500 as numbers either.

/// <reference types="node" />

import { readdirSync, readFileSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('../../src/', import.meta.url));
const RULE_FILE = 'core/layout/breakpoints.ts';

/** The places „nur Breite“ (file and the line's comparison) with their reason – the Nachweis r14-fo names the same. */
const ONLY_WIDTH: { file: string; compare: string; grund: string }[] = [
  {
    file: 'core/canvas/camera.ts',
    compare: 'size.width < BREAKPOINT_TABLET',
    grund: 'start zoom of the pinboard from the surface`s own width: how much of the board fits across, not the operation; the margins follow the operation (`phone`, R14-FO-B2), the width is only its default',
  },
  {
    file: 'core/layout/topbarFit.ts',
    compare: 'w = BREAKPOINT_TABLET',
    grund: 'stageThreshold searches the stages` thresholds from 768 px up (tests, Nachweis) – a search start, no decision',
  },
  {
    file: 'ui/common/LabelEditor.tsx',
    compare: 'width < BREAKPOINT_TABLET',
    grund: 'the label row wraps after the name because the window is narrow; 844 × 390 has the room for one row',
  },
];

const NAMES = /\b(BREAKPOINT_TABLET|DETAILS_ROUTE_BELOW)\b/;

/** One use of the two names in a source: the line, trimmed (imports and comments left out). */
function breakpointUses(text: string): string[] {
  const out: string[] = [];
  let inBlock = false;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (inBlock) {
      if (line.includes('*/')) inBlock = false;
      continue;
    }
    if (line.startsWith('/*')) {
      inBlock = !line.includes('*/');
      continue;
    }
    if (line.startsWith('//') || line.startsWith('*') || line.startsWith('import ')) continue;
    if (NAMES.test(line)) out.push(line);
  }
  return out;
}

/** A window compared with 768 or 500 as a number (`width < 768`, `height >= 500`, `768 > w`). */
function numericBoundaries(text: string): string[] {
  const re = /\b(?:width|height|w|h|windowWidth|windowHeight)\s*(?:<=?|>=?)\s*(?:768|500)\b|\b(?:768|500)\s*(?:<=?|>=?)\s*(?:width|height|w|h|windowWidth|windowHeight)\b/;
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => !l.startsWith('//') && !l.startsWith('*') && re.test(l));
}

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
}

const FILES = walk(SRC)
  .filter((p) => ['.ts', '.tsx'].includes(extname(p)))
  .map((p) => ({ rel: relative(SRC, p).split(sep).join('/'), text: readFileSync(p, 'utf8') }));

describe('one place of the phone`s operation (E11)', () => {
  it('outside breakpoints.ts BREAKPOINT_TABLET and DETAILS_ROUTE_BELOW stand only at the places „nur Breite“', () => {
    const found: string[] = [];
    for (const f of FILES) {
      if (f.rel === RULE_FILE) continue;
      for (const use of breakpointUses(f.text)) {
        if (!ONLY_WIDTH.some((o) => o.file === f.rel && use.includes(o.compare))) found.push(`${f.rel}: ${use}`);
      }
    }
    expect(found).toEqual([]);
  });

  it('every place „nur Breite“ still exists (the list does not keep a stale exception)', () => {
    for (const o of ONLY_WIDTH) {
      const f = FILES.find((x) => x.rel === o.file);
      expect(f, o.file).toBeDefined();
      expect(breakpointUses(f!.text).some((u) => u.includes(o.compare)), `${o.file}: ${o.compare}`).toBe(true);
    }
  });

  it('no source compares the window with 768 or 500 as a number', () => {
    const found = FILES.flatMap((f) => numericBoundaries(f.text).map((l) => `${f.rel}: ${l}`));
    expect(found).toEqual([]);
  });

  // the counter-check (7 b): a new comparison under src/ui is found – the guard is no guard without it
  it('counter-check: a new comparison in a view is red', () => {
    const view = [
      "import { BREAKPOINT_TABLET } from '@/core/layout/breakpoints';",
      '// below BREAKPOINT_TABLET the phone',
      'export function View() {',
      '  const phone = useWindowDimensions().width < BREAKPOINT_TABLET;',
      '  const route = width < DETAILS_ROUTE_BELOW;',
      '  const low = height < 500;',
      '}',
    ].join('\n');
    expect(breakpointUses(view)).toEqual(['const phone = useWindowDimensions().width < BREAKPOINT_TABLET;', 'const route = width < DETAILS_ROUTE_BELOW;']);
    expect(ONLY_WIDTH.some((o) => o.file === 'ui/board/View.tsx')).toBe(false);
    expect(numericBoundaries(view)).toEqual(['const low = height < 500;']);
  });
});
