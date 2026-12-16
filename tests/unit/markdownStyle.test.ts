// r13-u14 (requirement 2, U-E16): the rules of styled writing – which stretches of the app's Markdown are marks, bold, italic,
// struck, code, link text, a ticked task, and which lines are headings, quote, code block or table; and the round trip: the
// styled pieces joined are the typed text, byte for byte (nothing is converted).

import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { markdownSegments, markdownStyleParser, markdownStyles, type SpanStyle, type StyledSegment } from '../../src/core/domain/markdownStyle';

/** The stretches of `md` with style `style`, as their text. */
function spansOf(md: string, style: SpanStyle): string[] {
  const tree = markdownStyleParser.parse(md);
  return markdownStyles(tree, (a, b) => md.slice(a, b))
    .spans.filter((s) => s.style === style)
    .map((s) => md.slice(s.from, s.to));
}

/** Each line of `md` with its line styles („h1“, „quote+h2“ …; „-“ = none). */
function lineStylesOf(md: string): string[] {
  const segs = markdownSegments(md);
  const lines = md.split('\n');
  let offset = 0;
  return lines.map((line) => {
    // an empty last line (after a closing line break) holds no piece
    const seg = segs.find((s) => s.from <= offset && s.to > offset);
    offset += line.length + 1;
    return seg && seg.line.length ? seg.line.join('+') : '-';
  });
}

const joined = (md: string, segs: StyledSegment[]) => segs.map((s) => md.slice(s.from, s.to)).join('');

describe('markdownStyles: marks stay visible, quiet', () => {
  it('heading hashes, emphasis stars, list dashes, task boxes, backticks, quote marks and tildes are marks', () => {
    const md = '## Titel\n\n**fett** und *kursiv* und ~~weg~~ und `code`\n\n- Punkt\n- [ ] offen\n\n> Zitat';
    expect(spansOf(md, 'mark')).toEqual(['##', '**', '**', '*', '*', '~~', '~~', '`', '`', '-', '-', '[ ]', '>']);
  });

  it('a link: its text is the link, brackets, address and title are marks; an image keeps its text plain', () => {
    const md = 'Siehe [die Seite](https://example.org "Titel") und ![Bild](media://a1).';
    expect(spansOf(md, 'link')).toEqual(['die Seite']);
    expect(spansOf(md, 'mark')).toEqual(['[', ']', '(', 'https://example.org', '"Titel"', ')', '![', ']', '(', 'media://a1', ')']);
  });

  it('an autolink shows its address as the link; an escape marks only its backslash', () => {
    expect(spansOf('<https://example.org>', 'link')).toEqual(['https://example.org']);
    expect(spansOf('\\*kein Stern\\*', 'mark')).toEqual(['\\', '\\']);
    expect(spansOf('\\*kein Stern\\*', 'em')).toEqual([]);
  });

  it('a thematic break is a mark', () => {
    expect(spansOf('oben\n\n---\n\nunten', 'mark')).toEqual(['---']);
  });

  it('a link without text has no link stretch, only its marks', () => {
    expect(spansOf('[](https://example.org)', 'link')).toEqual([]);
    expect(spansOf('[](https://example.org)', 'mark')).toEqual(['[', ']', '(', 'https://example.org', ')']);
  });

  it('an HTML block and a link definition stay plain: no line style, nothing styled inside', () => {
    const md = '<div>\n**nicht fett**\n</div>\n\n[ref]: https://example.org';
    const tree = markdownStyleParser.parse(md);
    expect(markdownStyles(tree, (a, b) => md.slice(a, b))).toEqual({ lines: [], spans: [] });
  });
});

describe('markdownStyles: the text between the marks', () => {
  it('bold, italic, struck and inline code style the text between their marks, not the marks', () => {
    const md = '**fett** *kursiv* ~~weg~~ `a**b`';
    expect(spansOf(md, 'strong')).toEqual(['fett']);
    expect(spansOf(md, 'em')).toEqual(['kursiv']);
    expect(spansOf(md, 'strike')).toEqual(['weg']);
    expect(spansOf(md, 'code')).toEqual(['a**b']);
    // inside inline code nothing else is Markdown
    expect(spansOf(md, 'mark')).toEqual(['**', '**', '*', '*', '~~', '~~', '`', '`']);
  });

  it('nested emphasis: the inner marks lie inside the outer text', () => {
    const md = '***beides***';
    expect(spansOf(md, 'em')).toEqual(['**beides**']);
    expect(spansOf(md, 'strong')).toEqual(['beides']);
  });

  it('a ticked task: its text after the box is done; an open one is not; `[X]` counts', () => {
    expect(spansOf('- [x] erledigt\n- [ ] offen\n- [X] auch', 'done')).toEqual(['erledigt', 'auch']);
  });

  it('a single star with a space is no emphasis (CommonMark like the reader)', () => {
    expect(spansOf('3 * 4 = 12', 'em')).toEqual([]);
    expect(spansOf('3 * 4 = 12', 'mark')).toEqual([]);
  });
});

describe('markdownStyles: lines', () => {
  it('H1 to H3 in their sizes, H4 to H6 like H3, setext headings too', () => {
    // (a paragraph line right above `===` belongs to the setext heading – CommonMark; hence the blank line)
    const md = '# Eins\n## Zwei\n### Drei\n#### Vier\n###### Sechs\nText\n\nUnter\n===\nAuch\n---';
    expect(lineStylesOf(md)).toEqual(['h1', 'h2', 'h3', 'h3', 'h3', '-', '-', 'h1', 'h1', 'h2', 'h2']);
  });

  it('a quote marks every line of it; a heading inside keeps both', () => {
    expect(lineStylesOf('> eins\n> ## zwei\n\nnach')).toEqual(['quote', 'h2+quote', '-', '-']);
  });

  it('code blocks and tables are monospace lines and nothing else inside', () => {
    const md = 'vor\n\n```js\nlet a = **1**\n```\n\n| A | **B** |\n| --- | --- |\n| 1 | 2 |\n\n    eingerückt *x*\n';
    expect(lineStylesOf(md)).toEqual(['-', '-', 'code', 'code', 'code', '-', 'table', 'table', 'table', '-', 'code', '-']);
    expect(spansOf(md, 'strong')).toEqual([]);
    expect(spansOf(md, 'em')).toEqual([]);
    expect(spansOf(md, 'mark')).toEqual([]);
  });

  it('only the nodes touching the asked range (the web field asks for the visible lines)', () => {
    const md = '# Oben\n\n' + 'Absatz\n\n'.repeat(50) + '## Unten **fett**';
    const tree = markdownStyleParser.parse(md);
    const from = md.indexOf('## Unten');
    const styles = markdownStyles(tree, (a, b) => md.slice(a, b), from, md.length);
    expect(styles.lines.map((l) => l.style)).toEqual(['h2']);
    expect(styles.spans.map((s) => md.slice(s.from, s.to))).toEqual(['##', '**', 'fett', '**']);
  });
});

describe('r13-ms1 (R13-K5-D16, MS1-E1): a bullet list as typed', () => {
  it('both „-“ are marks (quiet, never hidden), the items plain lines; the pieces join to the text byte for byte', () => {
    const md = '- Milch\n- Brot';
    expect(spansOf(md, 'mark')).toEqual(['-', '-']);
    expect(lineStylesOf(md)).toEqual(['-', '-']);
    expect(joined(md, markdownSegments(md))).toBe(md);
  });
});

describe('markdownSegments: round trip byte-equal', () => {
  it('the pieces cover the text without gap or overlap and join to it exactly', () => {
    const samples = [
      '',
      '\n',
      '\n\n\n',
      'nur Text',
      '# Titel\r\n\r\nText mit **fett**\r\n- [x] erledigt\r\n',
      'Grüße äöü ÄÖÜ ß € – „Zitat“ 👍🏽 und 🇦🇹 **fett 👍**',
      '```\nunclosed fence **x**\n',
      '| a |\n| - |\n| **b** |',
      '> ## Zitat-Titel\n> - [ ] im Zitat\n\n***x***\n',
      'Ende ohne Zeilenumbruch *offen',
    ];
    for (const md of samples) {
      const segs = markdownSegments(md);
      expect(joined(md, segs)).toBe(md);
      for (let i = 1; i < segs.length; i++) expect(segs[i].from).toBe(segs[i - 1].to);
      if (md.length) expect([segs[0].from, segs[segs.length - 1].to]).toEqual([0, md.length]);
    }
  });

  it('neighbours with the same styles are one piece', () => {
    const segs = markdownSegments('eins\nzwei\ndrei');
    expect(segs).toHaveLength(1);
    expect(segs[0]).toEqual({ from: 0, to: 14, line: [], spans: [] });
  });

  it('a heading line: the hashes are a mark on the heading line, the text the heading', () => {
    const md = '## Titel\nText';
    expect(markdownSegments(md).map((s) => [md.slice(s.from, s.to), s.line.join('+'), s.spans.join('+')])).toEqual([
      ['##', 'h2', 'mark'],
      [' Titel\n', 'h2', ''],
      ['Text', '', ''],
    ]);
  });

  it('any text of Markdown characters: the pieces join to it byte for byte', () => {
    const chars = fc.constantFrom('#', '*', '_', '~', '`', '-', '+', '[', ']', '(', ')', '!', '>', '|', '\\', ' ', '\n', '\r', 'x', 'X', '1', '.', 'ä', '👍', '<', ':', '=');
    fc.assert(
      fc.property(fc.array(chars, { maxLength: 120 }), (list) => {
        const md = list.join('');
        const segs = markdownSegments(md);
        expect(joined(md, segs)).toBe(md);
        for (let i = 1; i < segs.length; i++) expect(segs[i].from).toBe(segs[i - 1].to);
      }),
      { numRuns: 400, seed: 14 },
    );
  });
});

describe('r13-g16 (G16-E5): the indentation of a sub-item is a stretch of its own, with the level', () => {
  /** The indentation stretches of `md`: their text length and level. */
  const indents = (md: string) =>
    markdownStyles(markdownStyleParser.parse(md), (a, b) => md.slice(a, b))
      .spans.filter((s) => s.style === 'indent')
      .map((s) => [s.to - s.from, s.level]);

  it('the spaces before a sub-item’s marker, level 1, 2, 3; a top-level item’s spaces are none', () => {
    expect(indents('- a\n    - b\n        - c\n            - d')).toEqual([
      [4, 1],
      [8, 2],
      [12, 3],
    ]);
    expect(indents('  - a\n- b')).toEqual([]);
    // older texts with 2 spaces a level, numbers, tasks, a sub-item in a quote
    expect(indents('- a\n  - b\n    - [ ] c')).toEqual([
      [2, 1],
      [4, 2],
    ]);
    expect(indents('1. a\n    1. b\n2. c')).toEqual([[4, 1]]);
    expect(indents('> - a\n>     - b')).toEqual([[5, 1]]);
  });

  it('what only looks like a sub-item (code, a lazy line) has no indentation stretch', () => {
    expect(indents('Text\n\n    - code')).toEqual([]);
    expect(indents('1. a\n  2. b\n    3. c')).toEqual([]);
  });

  it('natively the indentation is a piece of its own with the level; the pieces still join to the text', () => {
    const md = '- a\n    - b\n        - c';
    const segs = markdownSegments(md);
    expect(joined(md, segs)).toBe(md);
    expect(segs.filter((s) => s.indent).map((s) => [md.slice(s.from, s.to), s.indent, s.spans.join('+')])).toEqual([
      ['    ', 1, 'indent'],
      ['        ', 2, 'indent'],
    ]);
  });
});
