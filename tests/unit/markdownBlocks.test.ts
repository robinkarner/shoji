// r12fs/fs9 (V292a): the heading a document begins with – its top margin is subtracted from the read card's padding.
import { describe, expect, it } from 'vitest';

import { leadingHeadingLevel } from '../../src/core/domain/markdownBlocks';

describe('leadingHeadingLevel', () => {
  it('reads ATX headings of every level, with up to three spaces before and a closing sequence', () => {
    expect(leadingHeadingLevel('# Jahresziele\n\nText')).toBe(1);
    expect(leadingHeadingLevel('## A')).toBe(2);
    expect(leadingHeadingLevel('### A ###')).toBe(3);
    expect(leadingHeadingLevel('#### Vier')).toBe(4);
    expect(leadingHeadingLevel('##### A')).toBe(5);
    expect(leadingHeadingLevel('###### A')).toBe(6);
    expect(leadingHeadingLevel('   # A')).toBe(1);
    expect(leadingHeadingLevel('#\tA')).toBe(1);
    // an empty heading is still a heading block with its margin
    expect(leadingHeadingLevel('#')).toBe(1);
    expect(leadingHeadingLevel('## \nText')).toBe(2);
  });

  it('is 0 for a hashtag, seven hashes and indented code', () => {
    expect(leadingHeadingLevel('#A')).toBe(0);
    expect(leadingHeadingLevel('#hashtag und Text')).toBe(0);
    expect(leadingHeadingLevel('####### sieben')).toBe(0);
    expect(leadingHeadingLevel('    # A')).toBe(0);
    expect(leadingHeadingLevel('\t# A')).toBe(0);
  });

  it('reads Setext headings, also over several paragraph lines and with CRLF', () => {
    expect(leadingHeadingLevel('Titel\n===\n\nText')).toBe(1);
    expect(leadingHeadingLevel('Titel\n---')).toBe(2);
    expect(leadingHeadingLevel('Titel\n-')).toBe(2);
    expect(leadingHeadingLevel('Titel\n  ===  ')).toBe(1);
    expect(leadingHeadingLevel('Zwei\nZeilen\n=====')).toBe(1);
    expect(leadingHeadingLevel('Titel\r\n===\r\n')).toBe(1);
    // a spaced or starred rule ends the paragraph: no heading
    expect(leadingHeadingLevel('Titel\n- - -')).toBe(0);
    expect(leadingHeadingLevel('Titel\n***')).toBe(0);
    // an underline after an empty line underlines nothing
    expect(leadingHeadingLevel('Titel\n\n===')).toBe(0);
    // four spaces before the underline: a continuation line, not an underline
    expect(leadingHeadingLevel('Titel\n    ===')).toBe(0);
  });

  it('skips leading empty lines and a byte order mark', () => {
    expect(leadingHeadingLevel('\n\n   \n# A')).toBe(1);
    expect(leadingHeadingLevel('\r\n\r\n## A')).toBe(2);
    expect(leadingHeadingLevel('﻿# A')).toBe(1);
    expect(leadingHeadingLevel('\n\nTitel\n---')).toBe(2);
  });

  it('is 0 for a paragraph, a code fence, a list, a quote, a rule, a table and an empty text', () => {
    expect(leadingHeadingLevel('Gedanken zur Wochenplanung\n\n# Später')).toBe(0);
    expect(leadingHeadingLevel('```\n# kein Titel\n```')).toBe(0);
    expect(leadingHeadingLevel('~~~\n# kein Titel\n~~~')).toBe(0);
    expect(leadingHeadingLevel('- [ ] eins\n---')).toBe(0);
    expect(leadingHeadingLevel('1. eins')).toBe(0);
    expect(leadingHeadingLevel('> # Zitat')).toBe(0);
    expect(leadingHeadingLevel('---\n# A')).toBe(0);
    expect(leadingHeadingLevel('| A | B |\n| --- | --- |\n| 1 | 2 |')).toBe(0);
    expect(leadingHeadingLevel('')).toBe(0);
    expect(leadingHeadingLevel('  \n\t\n')).toBe(0);
  });

  it('a paragraph broken by another block before an underline stays a paragraph', () => {
    expect(leadingHeadingLevel('Titel\n> Zitat\n===')).toBe(0);
    expect(leadingHeadingLevel('Titel\n# Kopf')).toBe(0);
  });
});
