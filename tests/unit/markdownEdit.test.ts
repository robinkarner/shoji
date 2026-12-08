// r12c/p16a (Auftrag runde12-los-c, Paket 16a Anf. 4b): writing comfort in the core – bold, italic and link around the
// selection, lists continued and ended on Enter, list lines indented on Tab, HTML from the clipboard as Markdown, and the one
// replacement the editor applies natively. r13-u1 (U-E2): the current line as a heading H1/H2/H3 or text again.

import { describe, expect, it } from 'vitest';

import { continueList, cycleHeading, editorKeyCommand, headingLevelOf, htmlToMarkdown, indentLines, listEnterFromChange, replacementOf, setHeading, type TextState, toggleHeading, wrapLink, wrapSelection } from '../../src/core/domain/markdownEdit';

/** A text with the selection written into it: „[“ and „]“ mark start and end, „|“ the caret. */
function at(marked: string): TextState {
  const caret = marked.indexOf('|');
  if (caret >= 0) return { text: marked.replace('|', ''), start: caret, end: caret };
  const start = marked.indexOf('[');
  const end = marked.indexOf(']') - 1;
  return { text: marked.replace('[', '').replace(']', ''), start, end };
}
/** The state written back with its selection (inverse of `at`). */
function show(s: TextState | undefined): string | undefined {
  if (!s) return undefined;
  if (s.start === s.end) return `${s.text.slice(0, s.start)}|${s.text.slice(s.start)}`;
  return `${s.text.slice(0, s.start)}[${s.text.slice(s.start, s.end)}]${s.text.slice(s.end)}`;
}

describe('wrapSelection (Strg/Cmd+B, Strg/Cmd+I)', () => {
  it('wraps the selection and keeps it selected', () => {
    expect(show(wrapSelection(at('ein [Wort] hier'), '**'))).toBe('ein **[Wort]** hier');
    expect(show(wrapSelection(at('ein [Wort] hier'), '*'))).toBe('ein *[Wort]* hier');
  });

  it('whitespace at the edges stays outside the marks', () => {
    expect(show(wrapSelection(at('ein[ Wort ]hier'), '**'))).toBe('ein **[Wort]** hier');
  });

  it('takes the marks away again (toggle), also when they are selected along', () => {
    expect(show(wrapSelection(at('ein **[Wort]** hier'), '**'))).toBe('ein [Wort] hier');
    expect(show(wrapSelection(at('ein [**Wort**] hier'), '**'))).toBe('ein [Wort] hier');
    expect(show(wrapSelection(at('ein *[Wort]* hier'), '*'))).toBe('ein [Wort] hier');
  });

  it('italic inside bold and bold inside italic are added, not mistaken for the other', () => {
    expect(show(wrapSelection(at('**[Wort]**'), '*'))).toBe('***[Wort]***');
    expect(show(wrapSelection(at('***[Wort]***'), '*'))).toBe('**[Wort]**');
    expect(show(wrapSelection(at('***[Wort]***'), '**'))).toBe('*[Wort]*');
    expect(show(wrapSelection(at('*[Wort]*'), '**'))).toBe('***[Wort]***');
  });

  it('without a selection the pair goes in with the caret between', () => {
    expect(show(wrapSelection(at('Text |'), '**'))).toBe('Text **|**');
  });
});

describe('wrapLink (Strg/Cmd+K)', () => {
  it('the selection becomes the link text, the caret stands in the address', () => {
    expect(show(wrapLink(at('siehe [Handbuch] dort')))).toBe('siehe [Handbuch](|) dort');
  });
  it('a selected address becomes the address, the caret stands in the text', () => {
    expect(show(wrapLink(at('[https://example.org]')))).toBe('[|](https://example.org)');
  });
  it('without a selection „[Link]()“', () => {
    expect(show(wrapLink(at('|')))).toBe('[Link](|)');
  });
});

describe('continueList (Enter)', () => {
  it('continues bullets, tasks (unchecked) and numbers with the same indentation', () => {
    expect(show(continueList(at('- eins|')))).toBe('- eins\n- |');
    expect(show(continueList(at('* eins|')))).toBe('* eins\n* |');
    expect(show(continueList(at('- [x] erledigt|')))).toBe('- [x] erledigt\n- [ ] |');
    expect(show(continueList(at('  - [ ] offen|')))).toBe('  - [ ] offen\n  - [ ] |');
    expect(show(continueList(at('9. neun|')))).toBe('9. neun\n10. |');
    expect(show(continueList(at('1) eins|')))).toBe('1) eins\n2) |');
  });

  it('r13-ms1 (R13-K5-D16): „- Milch“, Enter, „Brot“ keeps the typed „- “ in both lines (nothing replaced by „•“)', () => {
    const next = continueList(at('- Milch|'))!;
    expect(show(next)).toBe('- Milch\n- |');
    expect(next.text + 'Brot').toBe('- Milch\n- Brot');
    // Enter in the empty item afterwards ends the list (G16-E4)
    expect(show(continueList(next))).toBe('- Milch\n\n|');
  });

  it('the text after the caret moves to the new item', () => {
    expect(show(continueList(at('- Brot| Milch')))).toBe('- Brot\n- |Milch');
  });

  it('Enter in an empty top-level item ends the list, a blank line before what follows', () => {
    expect(show(continueList(at('- eins\n- |')))).toBe('- eins\n\n|');
    expect(show(continueList(at('- eins\n- [ ] |\nweiter')))).toBe('- eins\n\n|\nweiter');
    expect(show(continueList(at('1. eins\n2. |')))).toBe('1. eins\n\n|');
    expect(show(continueList(at('- |')))).toBe('|');
    // a top-level item with spaces before its marker is still the top: it ends the list
    expect(show(continueList(at('  - eins\n  - |')))).toBe('  - eins\n\n|');
  });

  it('r13-g16 G16-E4: Enter in an empty sub-item lifts it one level (like Umschalt+Tab); only at the top it ends the list', () => {
    expect(show(continueList(at('- eins\n    - zwei\n    - |')))).toBe('- eins\n    - zwei\n- |');
    expect(show(continueList(at('- a\n    - b\n        - |')))).toBe('- a\n    - b\n    - |');
    // older texts with 2 spaces a level (Robin N098: they keep their levels)
    expect(show(continueList(at('- eins\n  - zwei\n  - |')))).toBe('- eins\n  - zwei\n- |');
    // numbers: lifted it counts on the level it joins (G16-E3); tasks keep the box
    expect(show(continueList(at('1. a\n    1. |')))).toBe('1. a\n2. |');
    expect(show(continueList(at('1) a\n    1) b\n    2) |')))).toBe('1) a\n    1) b\n2) |');
    expect(show(continueList(at('- [ ] a\n    - [ ] |')))).toBe('- [ ] a\n- [ ] |');
    // twice: the second Enter ends the list
    const once = continueList(at('- a\n    - |'))!;
    expect(show(continueList(once))).toBe('- a\n\n|');
  });

  it('outside a list and inside the marker: undefined (Enter as usual)', () => {
    expect(continueList(at('Absatz|'))).toBeUndefined();
    expect(continueList(at('|- eins'))).toBeUndefined();
    expect(continueList(at('-eins|'))).toBeUndefined();
  });
});

describe('indentLines (Tab, Umschalt+Tab; r13-g16, G16-E1 to E3)', () => {
  it('Tab makes the item a sub-item of the item above, 4 spaces past it; Umschalt+Tab lifts it; the caret moves along', () => {
    expect(show(indentLines(at('- eins\n- zw|ei'), false))).toBe('- eins\n    - zw|ei');
    expect(show(indentLines(at('- eins\n    - zw|ei'), true))).toBe('- eins\n- zw|ei');
    expect(show(indentLines(at('- eins\n- zw|ei'), true))).toBe('- eins\n- zw|ei'); // at the top: nothing
    // three levels, each one deeper than the item above, never more
    expect(show(indentLines(at('- a\n    - b\n    - |'), false))).toBe('- a\n    - b\n        - |');
    expect(show(indentLines(at('- a\n    - b\n        - |'), false))).toBe('- a\n    - b\n        - |');
    // the caret at the line's start or inside the marker stays with the text
    expect(show(indentLines(at('- a\n|- b'), false))).toBe('- a\n    |- b');
    expect(show(indentLines(at('- a\n    -| b'), true))).toBe('- a\n-| b');
  });

  it('the first item of a list does not move – Tab is taken all the same (G16-E1)', () => {
    expect(show(indentLines(at('- ei|ns'), false))).toBe('- ei|ns');
    expect(show(indentLines(at('- a\n    - |b'), false))).toBe('- a\n    - |b');
    expect(show(indentLines(at('Absatz\n\n- |b'), false))).toBe('Absatz\n\n- |b');
  });

  it('never 4 spaces without a parent item (that would be a code block)', () => {
    for (const t of ['- |a', '1. |a', '- [ ] |a', 'x\n\n- |a', '# T\n- |a']) expect(indentLines(at(t), false)!.text).not.toMatch(/^ {4}/m);
  });

  it('an item moves with its sub-items and continuation lines; lazy and blank lines stay', () => {
    expect(show(indentLines(at('- a\n- b|\n\n  weiter\n    - c\n- d'), false))).toBe('- a\n    - b|\n\n      weiter\n        - c\n- d');
    // „    weiter“ right after „    - c“ is a lazy line of c (CommonMark) – it stays
    expect(show(indentLines(at('- a\n- b|\n    - c\n    weiter'), false))).toBe('- a\n    - b|\n        - c\n    weiter');
    expect(show(indentLines(at('- a\n    - b|\n        - c'), true))).toBe('- a\n- b|\n    - c');
    expect(show(indentLines(at('- a\n- b|\nlazy\n\n    - c'), false))).toBe('- a\n    - b|\nlazy\n\n        - c');
    // a sibling below a lifted item becomes its sub-item (the reader nests it so: its spaces stay)
    expect(show(indentLines(at('- a\n    - b|\n    - c'), true))).toBe('- a\n- b|\n    - c');
  });

  it('several touched items move together and keep their structure; when the first can not move, none does', () => {
    expect(show(indentLines(at('- a\n- [b\n    - c\n- d]'), false))).toBe('- a\n    - [b\n        - c\n    - d]');
    expect(show(indentLines(at('- a\n    - [x\n    - y]'), true))).toBe('- a\n- [x\n- y]');
    expect(show(indentLines(at('- [eins\n- zwei]'), false))).toBe('- [eins\n- zwei]');
    expect(show(indentLines(at('- a\n    - [x\n- y]'), false))).toBe('- a\n    - [x\n- y]');
    // a selection ending at a line's start does not take that line
    expect(show(indentLines(at('- a\n[- b\n]- c'), false))).toBe('- a\n    [- b\n]- c');
  });

  it('older texts keep their levels: joining sub-items with 2 spaces takes their 2 (G16-E2)', () => {
    expect(show(indentLines(at('- a\n  - x\n- b|'), false))).toBe('- a\n  - x\n  - b|');
    expect(show(indentLines(at('- a\n  - x\n    - y\n- b|'), false))).toBe('- a\n  - x\n    - y\n  - b|');
    expect(show(indentLines(at('- a\n  - b|'), true))).toBe('- a\n- b|');
    // under „1. “ two spaces were a sibling in the reader (B1): Tab now nests with 4
    expect(show(indentLines(at('1. a\n  2. b|'), false))).toBe('1. a\n    1. b|');
  });

  it('numbers (G16-E3): a new sub-list starts at 1, one right above counts on; lifted it counts on the level; delimiter stays', () => {
    expect(show(indentLines(at('1. a\n2. |'), false))).toBe('1. a\n    1. |');
    expect(show(indentLines(at('1. a\n    1. |'), true))).toBe('1. a\n2. |');
    expect(show(indentLines(at('1) a\n    1) x\n2) |'), false))).toBe('1) a\n    1) x\n    2) |');
    expect(show(indentLines(at('1. a\n    1. x\n    2. y\n2. b|'), false))).toBe('1. a\n    1. x\n    2. y\n    3. b|');
    // after bullets, or the other delimiter, it starts at 1
    expect(show(indentLines(at('1. a\n    - x\n2. b|'), false))).toBe('1. a\n    - x\n    1. b|');
    expect(show(indentLines(at('- a\n    1) x\n- b\n2. c|'), false))).toBe('- a\n    1) x\n- b\n    1. c|');
    // items after it keep their numbers (the reader counts itself)
    expect(show(indentLines(at('1. a\n2. b|\n3. c'), false))).toBe('1. a\n    1. b|\n3. c');
    // a wider marker: 4 spaces would not reach its content – its content column
    expect(show(indentLines(at('100. a\n101. |'), false))).toBe('100. a\n     1. |');
    // a number growing by a digit: what belongs to it keeps its place against the content
    expect(show(indentLines(at('9. a\n    1. b\n    2. c|\n       - d'), true))).toBe('9. a\n    1. b\n10. c|\n    - d');
  });

  it('tasks and bullets keep their marker; a blank line inside the list block is fine', () => {
    expect(show(indentLines(at('- [ ] a\n- [x] b|'), false))).toBe('- [ ] a\n    - [x] b|');
    expect(show(indentLines(at('* a\n+ b|'), false))).toBe('* a\n    + b|');
    expect(show(indentLines(at('- a\n\n- b|'), false))).toBe('- a\n\n    - b|');
  });

  it('outside a list: undefined – Tab stays the focus change (G16-E7)', () => {
    expect(indentLines(at('Absatz|'), false)).toBeUndefined();
    expect(indentLines(at('- [eins\n\nAbsatz]'), false)).toBeUndefined();
    expect(indentLines(at('- a\n\n|'), false)).toBeUndefined();
    expect(indentLines(at('```\n- |a\n```'), false)).toBeUndefined();
    // a lazy line belongs to its item (CommonMark: the reader reads it into the item's paragraph) – Tab moves the item
    expect(show(indentLines(at('- a\n- b\nwei|ter'), false))).toBe('- a\n    - b\nwei|ter');
  });
});

describe('htmlToMarkdown (paste with text/html)', () => {
  it('headings, paragraphs, bold, italic, links', () => {
    const html = '<h1>Titel</h1><p>Ein <strong>fetter</strong> und <em>schräger</em> Satz mit <a href="https://example.org">Link</a>.</p><h2>Teil</h2><h3>Unterteil</h3><p>Zweiter&nbsp;Absatz</p>';
    expect(htmlToMarkdown(html)).toBe('# Titel\n\nEin **fetter** und *schräger* Satz mit [Link](https://example.org).\n\n## Teil\n\n### Unterteil\n\nZweiter Absatz');
  });

  it('lists, nested and numbered, and paragraphs inside items', () => {
    const html = '<ul><li>eins</li><li><p>zwei</p><ul><li>innen</li></ul></li></ul><ol start="3"><li>drei</li><li>vier</li></ol>';
    expect(htmlToMarkdown(html)).toBe('- eins\n- zwei\n  - innen\n\n3. drei\n4. vier');
  });

  it('code, code blocks, quotes, line breaks', () => {
    expect(htmlToMarkdown('<p>Nimm <code>npm ci</code>.</p><pre><code>const a = 1;\n  return a;</code></pre>')).toBe('Nimm `npm ci`.\n\n```\nconst a = 1;\n  return a;\n```');
    expect(htmlToMarkdown('<blockquote><p>Weniger, aber besser.</p></blockquote>')).toBe('> Weniger, aber besser.');
    expect(htmlToMarkdown('Zeile eins<br>Zeile zwei')).toBe('Zeile eins  \nZeile zwei');
  });

  it('other tags give their text; scripts, styles and comments nothing; entities decoded', () => {
    const html = '<html><head><style>p{color:red}</style><title>x</title></head><body><!--StartFragment--><div>Erst <span>das</span> &amp; dann <u>das</u></div><script>alert(1)</script><table><tr><td>A</td><td>B</td></tr><tr><td>1</td><td>2</td></tr></table><!--EndFragment--></body></html>';
    expect(htmlToMarkdown(html)).toBe('Erst das & dann das\n\nA | B\n1 | 2');
  });

  it('Google Docs: the bold wrapper with normal weight is no bold, styled spans are', () => {
    const html = '<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1"><p dir="ltr"><span style="font-weight:700;">Wichtig</span><span style="font-weight:400;"> und </span><span style="font-style:italic;">leise</span></p></b>';
    expect(htmlToMarkdown(html)).toBe('**Wichtig** und *leise*');
  });

  it('spaces stay outside the marks, empty marks and links without address disappear', () => {
    expect(htmlToMarkdown('<p>a<b> fett </b>b<i></i>c <a href="javascript:x()">nur Text</a></p>')).toBe('a **fett** bc nur Text');
  });

  it('a bold run over two paragraphs closes and opens again in each', () => {
    expect(htmlToMarkdown('<b><p>eins</p><p>zwei</p></b>')).toBe('**eins**\n\n**zwei**');
  });
});

describe('replacementOf', () => {
  it('the smallest single replacement', () => {
    expect(replacementOf('ein Wort hier', 'ein **Wort** hier')).toEqual({ from: 4, to: 8, insert: '**Wort**' });
    expect(replacementOf('- a', '- a\n- ')).toEqual({ from: 3, to: 3, insert: '\n- ' });
    expect(replacementOf('abc', 'abc')).toEqual({ from: 3, to: 3, insert: '' });
    expect(replacementOf('aaa', 'aa')).toEqual({ from: 2, to: 3, insert: '' });
  });
});

describe('editorKeyCommand and the native Enter', () => {
  const key = (k: string, mods: Partial<{ ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }> = {}) => ({ key: k, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...mods });

  it('Strg/Cmd+B, I, K edit; Strg/Cmd+E (also with Umschalt) switches the mode', () => {
    expect(show((editorKeyCommand(key('b', { ctrlKey: true }), at('[x]')) as { next: TextState }).next)).toBe('**[x]**');
    expect(show((editorKeyCommand(key('I', { metaKey: true }), at('[x]')) as { next: TextState }).next)).toBe('*[x]*');
    expect(show((editorKeyCommand(key('k', { ctrlKey: true }), at('[x]')) as { next: TextState }).next)).toBe('[x](|)');
    expect(editorKeyCommand(key('e', { ctrlKey: true }), at('|'))).toEqual({ kind: 'mode' });
    expect(editorKeyCommand(key('E', { ctrlKey: true, shiftKey: true }), at('|'))).toEqual({ kind: 'mode' });
  });

  it('Enter and Tab only in lists; other keys, Alt and composing stay with the field', () => {
    expect(editorKeyCommand(key('Enter'), at('Absatz|'))).toBeUndefined();
    expect(editorKeyCommand(key('Enter', { shiftKey: true }), at('- a|'))).toBeUndefined();
    expect(show((editorKeyCommand(key('Enter'), at('- a|')) as { next: TextState }).next)).toBe('- a\n- |');
    expect(show((editorKeyCommand(key('Tab', { shiftKey: true }), at('- x\n    - a|')) as { next: TextState }).next)).toBe('- x\n- a|');
    // r13-g16: Tab in a list line is always taken, also when nothing moves (the first item) – the focus stays in the field
    expect(show((editorKeyCommand(key('Tab'), at('- a|')) as { next: TextState }).next)).toBe('- a|');
    expect(show((editorKeyCommand(key('Tab', { shiftKey: true }), at('- a|')) as { next: TextState }).next)).toBe('- a|');
    expect(editorKeyCommand(key('Tab'), at('Absatz|'))).toBeUndefined();
    expect(editorKeyCommand(key('b', { ctrlKey: true, altKey: true }), at('[x]'))).toBeUndefined();
    expect(editorKeyCommand({ ...key('Enter'), isComposing: true }, at('- a|'))).toBeUndefined();
    expect(editorKeyCommand(key('x', { ctrlKey: true }), at('[x]'))).toBeUndefined();
  });

  it('listEnterFromChange: a line break typed in a list line continues the list (native)', () => {
    expect(show(listEnterFromChange('- a', 3, '- a\n'))).toBe('- a\n- |');
    expect(listEnterFromChange('Absatz', 6, 'Absatz\n')).toBeUndefined();
    expect(listEnterFromChange('- a', 3, '- ab')).toBeUndefined();
    expect(listEnterFromChange('- a', 3, '- a\n\n')).toBeUndefined();
  });
});

describe('headings (r13-u1, U-E2): the current line, not a new line', () => {
  const key = (k: string, mods: Partial<{ ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }> = {}) => ({ key: k, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...mods });
  const edit = (cmd: ReturnType<typeof editorKeyCommand>) => show((cmd as { next: TextState }).next);

  it('setHeading puts the marker in front of the caret line; the caret moves with its text', () => {
    expect(show(setHeading(at('eins\nzw|ei\ndrei'), 2))).toBe('eins\n## zw|ei\ndrei');
    expect(show(setHeading(at('# Ti|tel'), 3))).toBe('### Ti|tel');
    expect(show(setHeading(at('### Ti|tel'), 0))).toBe('Ti|tel');
    // the caret inside the old marker goes to the start of the text
    expect(show(setHeading(at('#|# Titel'), 1))).toBe('# |Titel');
    // an empty line becomes „## “ with the caret behind it
    expect(show(setHeading(at('a\n|\nb'), 2))).toBe('a\n## |\nb');
  });

  it('a list or task marker goes, quote marks stay; text keeps its list marker', () => {
    expect(show(setHeading(at('- Pu|nkt'), 2))).toBe('## Pu|nkt');
    expect(show(setHeading(at('- [x] Auf|gabe'), 1))).toBe('# Auf|gabe');
    expect(show(setHeading(at('3. Sch|ritt'), 3))).toBe('### Sch|ritt');
    expect(show(setHeading(at('> Zi|tat'), 2))).toBe('> ## Zi|tat');
    expect(show(setHeading(at('- Pu|nkt'), 0))).toBe('- Pu|nkt');
  });

  it('a selection over several lines sets each of them, blank lines stay blank', () => {
    expect(show(setHeading(at('[a\n\nb]'), 2))).toBe('## [a\n\n## b]');
    expect(show(setHeading(at('x\n[a\nb]\ny'), 1))).toBe('x\n# [a\n# b]\ny');
  });

  it('lines inside a code fence stay code', () => {
    expect(show(setHeading(at('```\nco|de\n```'), 2))).toBe('```\nco|de\n```');
    expect(show(setHeading(at('```\ncode\n```\nTe|xt'), 2))).toBe('```\ncode\n```\n## Te|xt');
  });

  it('toggleHeading: the same level again is text; another level replaces it', () => {
    expect(show(toggleHeading(at('Ti|tel'), 2))).toBe('## Ti|tel');
    expect(show(toggleHeading(at('## Ti|tel'), 2))).toBe('Ti|tel');
    expect(show(toggleHeading(at('## Ti|tel'), 1))).toBe('# Ti|tel');
  });

  it('cycleHeading (toolbar): text → H1 → H2 → H3 → text; h4 counts as H3', () => {
    let s = at('Ti|tel');
    const steps: string[] = [];
    for (let i = 0; i < 4; i++) {
      s = cycleHeading(s);
      steps.push(show(s)!);
    }
    expect(steps).toEqual(['# Ti|tel', '## Ti|tel', '### Ti|tel', 'Ti|tel']);
    expect(show(cycleHeading(at('#### Ti|tel')))).toBe('Ti|tel');
    expect(headingLevelOf('> ## x')).toBe(2);
    expect(headingLevelOf('#hashtag')).toBe(0);
  });

  it('Strg/Cmd+1/2/3 toggle the heading; Enter at the end of a heading starts normal text (no marker follows)', () => {
    expect(edit(editorKeyCommand(key('2', { ctrlKey: true }), at('Ti|tel')))).toBe('## Ti|tel');
    expect(edit(editorKeyCommand(key('1', { metaKey: true }), at('## Ti|tel')))).toBe('# Ti|tel');
    expect(edit(editorKeyCommand(key('3', { ctrlKey: true }), at('### Ti|tel')))).toBe('Ti|tel');
    expect(editorKeyCommand(key('4', { ctrlKey: true }), at('Ti|tel'))).toBeUndefined();
    expect(editorKeyCommand(key('2'), at('Ti|tel'))).toBeUndefined();
    // Enter after a heading: the browser's own line break – the new line has no marker
    expect(editorKeyCommand(key('Enter'), at('## Titel|'))).toBeUndefined();
    expect(continueList(at('## Titel|'))).toBeUndefined();
  });
});
