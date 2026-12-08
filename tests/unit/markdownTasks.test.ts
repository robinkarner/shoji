import { describe, expect, it } from 'vitest';

import { appendConflictCopy, countTasks, lineAtOffset, lineCount, listTaskItems, paragraphStartOffset, toggleTaskItem } from '../../src/core/domain/markdownTasks';

const md = ['# Titel', '', '- [ ] eins', '  - [x] zwei (verschachtelt)', '', '```', '- [ ] nicht zählen', '```', '', '1. [ ] drei', 'Text'].join('\n');

describe('markdownTasks', () => {
  it('zählt Items außerhalb von Code-Fences, auch verschachtelt und nummeriert', () => {
    const items = listTaskItems(md);
    expect(items.map((t) => t.text)).toEqual(['eins', 'zwei (verschachtelt)', 'drei']);
    expect(items.map((t) => t.checked)).toEqual([false, true, false]);
    expect(countTasks(md)).toEqual({ done: 1, total: 3 });
  });
  it('schaltet das n-te Item um und lässt den Rest unverändert', () => {
    const out = toggleTaskItem(md, 2, true);
    expect(out.split('\n')[9]).toBe('1. [x] drei');
    expect(out.split('\n')[2]).toBe('- [ ] eins');
    expect(toggleTaskItem(out, 1, false).split('\n')[3]).toBe('  - [ ] zwei (verschachtelt)');
  });
  it('erhält CRLF', () => {
    const crlf = '- [ ] a\r\n- [ ] b\r\n';
    const out = toggleTaskItem(crlf, 1, true);
    expect(out).toBe('- [ ] a\r\n- [x] b\r\n');
  });
  it('unbekannter Index ändert nichts', () => {
    expect(toggleTaskItem(md, 9, true)).toBe(md);
    expect(toggleTaskItem(md, -1, true)).toBe(md);
  });
  it('liefert Zeile und Einrückung je Item (Leerzeichen und Tab), Großes X zählt als erledigt', () => {
    const items = listTaskItems('- [ ] a\n    * [X] b\n\t+ [x] c\n2) [ ]');
    expect(items.map((t) => [t.line, JSON.stringify(t.indent), t.checked, t.text])).toEqual([
      [0, '""', false, 'a'],
      [1, '"    "', true, 'b'],
      [2, '"\\t"', true, 'c'],
      [3, '""', false, ''],
    ]);
  });
  it('r13-g16: verschachtelte Kästchen (4 und 2 Leerzeichen, unter Nummern) in der Reihenfolge des Lesers – das Abhaken trifft den Unterpunkt', () => {
    const nested = '- [ ] a\n    - [ ] b\n        - [ ] c\n  - [ ] d\n1. [ ] e\n    - [ ] f\n- [ ] g';
    expect(listTaskItems(nested).map((t) => t.text)).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g']);
    expect(toggleTaskItem(nested, 1, true)).toBe('- [ ] a\n    - [x] b\n        - [ ] c\n  - [ ] d\n1. [ ] e\n    - [ ] f\n- [ ] g');
    expect(toggleTaskItem(nested, 5, true).split('\n')[5]).toBe('    - [x] f');
  });
  it('R13-G16-B3: nur Zeilen, die der Leser als Punkt liest – faule Zeile, Code nach Absatz und Nummern nach Absatz nicht ab 1 sind Text', () => {
    // the old Tab under numbers wrote „    - [ ] c“ under „  2. b“: the reader reads it as a lazy line of „b“, the only box is „d“
    const lazy = '1. a\n  2. b\n    - [ ] c\n- [ ] d';
    expect(listTaskItems(lazy).map((t) => [t.line, t.text])).toEqual([[3, 'd']]);
    expect(toggleTaskItem(lazy, 0, true)).toBe('1. a\n  2. b\n    - [ ] c\n- [x] d');
    expect(countTasks(lazy)).toEqual({ done: 0, total: 1 });
    expect(listTaskItems('Absatz\n    - [ ] faul')).toEqual([]);
    // indented code after a paragraph and a blank line
    const code = 'Absatz\n\n    - [ ] code\n- [ ] e';
    expect(listTaskItems(code).map((t) => t.text)).toEqual(['e']);
    expect(toggleTaskItem(code, 0, true).split('\n')).toEqual(['Absatz', '', '    - [ ] code', '- [x] e']);
    // an ordered list after a paragraph starts only with 1
    expect(listTaskItems('Text\n2. [ ] x\n- [ ] y').map((t) => t.text)).toEqual(['y']);
  });
});

// Zeilen-Helfer für das Umschalten Lesen ↔ Schreiben (Plan §6.6): Cursor-Zeile ↔ Absatz
describe('lineCount / lineAtOffset', () => {
  it('zählt Zeilen über „\\n“: leerer Text = eine Zeile, abschließender Umbruch öffnet eine weitere', () => {
    expect(lineCount('')).toBe(1);
    expect(lineCount('eins')).toBe(1);
    expect(lineCount('eins\nzwei')).toBe(2);
    expect(lineCount('eins\n')).toBe(2);
    expect(lineCount('\n\n')).toBe(3);
  });
  it('CRLF zählt wie LF – das „\\r“ gehört zur Zeile davor', () => {
    expect(lineCount('a\r\nb\r\n')).toBe(3);
    const crlf = 'ab\r\ncd';
    expect(lineAtOffset(crlf, 2)).toBe(0); // vor dem \r
    expect(lineAtOffset(crlf, 3)).toBe(0); // zwischen \r und \n
    expect(lineAtOffset(crlf, 4)).toBe(1); // direkt hinter \n
  });
  it('Offset am Zeilenanfang, mitten in der Zeile, auf dem Umbruch und am Ende', () => {
    const md = 'eins\nzwei\n\ndrei';
    expect(lineAtOffset(md, 0)).toBe(0);
    expect(lineAtOffset(md, 2)).toBe(0);
    expect(lineAtOffset(md, 4)).toBe(0); // Cursor vor dem \n steht noch in Zeile 0
    expect(lineAtOffset(md, 5)).toBe(1);
    expect(lineAtOffset(md, 10)).toBe(2); // Leerzeile
    expect(lineAtOffset(md, md.length)).toBe(3);
    expect(lineAtOffset('eins\n', 5)).toBe(1); // hinter dem abschließenden Umbruch: die neue, leere Zeile
  });
  it('klemmt Offsets außerhalb des Texts, NaN und Bruchteile', () => {
    const md = 'a\nb\nc';
    expect(lineAtOffset(md, -5)).toBe(0);
    expect(lineAtOffset(md, 999)).toBe(2);
    expect(lineAtOffset(md, Number.POSITIVE_INFINITY)).toBe(2);
    expect(lineAtOffset(md, Number.NaN)).toBe(0);
    expect(lineAtOffset(md, 2.9)).toBe(1); // 2 → hinter dem ersten \n
    expect(lineAtOffset('', 3)).toBe(0);
  });
});

describe('paragraphStartOffset', () => {
  const md = ['# Titel', '', 'Absatz eins', 'geht weiter', '', '', '- [ ] Aufgabe', 'Ende'].join('\n');
  const offsetOfLine = (s: string, line: number) => s.split('\n').slice(0, line).reduce((n, l) => n + l.length + 1, 0);

  it('geht bis hinter die letzte Leerzeile zurück', () => {
    expect(paragraphStartOffset(md, 0)).toBe(0);
    expect(paragraphStartOffset(md, 2)).toBe(offsetOfLine(md, 2));
    expect(paragraphStartOffset(md, 3)).toBe(offsetOfLine(md, 2)); // Folgezeile → Anfang „Absatz eins“
    expect(paragraphStartOffset(md, 7)).toBe(offsetOfLine(md, 6)); // „Ende“ hängt ohne Leerzeile an der Aufgabe
    expect(md.slice(paragraphStartOffset(md, 3))).toMatch(/^Absatz eins/);
  });
  it('eine Leerzeile gehört zum Absatz darüber; mehrere Leerzeilen in Folge ebenso (der Renderer zeigt sie wie eine)', () => {
    expect(paragraphStartOffset(md, 1)).toBe(0); // Leerzeile unter dem Titel → Titel
    expect(paragraphStartOffset(md, 4)).toBe(offsetOfLine(md, 2));
    expect(paragraphStartOffset(md, 5)).toBe(offsetOfLine(md, 2)); // zweite Leerzeile in Folge: ebenso „Absatz eins“
    expect(paragraphStartOffset('a\n\n\n\nb', 3)).toBe(0); // auch drei in Folge
  });
  it('Leerzeilen vor dem ersten Absatz gehören zum Textanfang', () => {
    const s = '\n \n\nerster Absatz';
    expect(paragraphStartOffset(s, 0)).toBe(0);
    expect(paragraphStartOffset(s, 2)).toBe(0);
    expect(paragraphStartOffset(s, 3)).toBe(s.indexOf('erster'));
  });
  it('Leerraum-Zeilen zählen als Leerzeile', () => {
    const s = 'a\n  \t\nb';
    expect(paragraphStartOffset(s, 2)).toBe(6);
  });
  it('CRLF: „\\r“-Zeilen sind leer, Offsets zählen das „\\r“ mit', () => {
    const crlf = 'eins\r\nzwei\r\n\r\ndrei\r\nvier';
    const start = paragraphStartOffset(crlf, 4);
    expect(start).toBe(crlf.indexOf('drei'));
    expect(paragraphStartOffset(crlf, 1)).toBe(0);
    expect(lineAtOffset(crlf, start)).toBe(3);
  });
  it('klemmt die Zeile: negativ/NaN → erste, zu groß → letzte; Bruchteile abgeschnitten', () => {
    expect(paragraphStartOffset(md, -1)).toBe(0);
    expect(paragraphStartOffset(md, Number.NaN)).toBe(0);
    expect(paragraphStartOffset(md, 99)).toBe(offsetOfLine(md, 6));
    expect(paragraphStartOffset(md, 2.7)).toBe(offsetOfLine(md, 2));
    expect(paragraphStartOffset('', 0)).toBe(0);
  });
  it('Offset am Ende: Text mit abschließendem Umbruch – die letzte (leere) Zeile gehört zum Absatz davor', () => {
    const s = 'a\n\nb\nc\n';
    expect(paragraphStartOffset(s, lineAtOffset(s, s.length))).toBe(3);
  });
  it('Rundlauf: der Absatzanfang liegt in derselben oder einer früheren Zeile', () => {
    for (let off = 0; off <= md.length; off++) {
      const line = lineAtOffset(md, off);
      const start = paragraphStartOffset(md, line);
      expect(start).toBeLessThanOrEqual(offsetOfLine(md, line));
      expect(lineAtOffset(md, start)).toBeLessThanOrEqual(line);
    }
  });
});

describe('appendConflictCopy (Konfliktkopie unter dem Dokument)', () => {
  it('Linie, fette Herkunftszeile, dann der Entwurf; Leerraum am Ende beider Texte fällt weg', () => {
    expect(appendConflictCopy('# Plan\n- [ ] Uhr\n\n', '- [x] Schuhe\n', 'dieses Gerät, 2026-10-09 12:00')).toBe(
      '# Plan\n- [ ] Uhr\n\n---\n\n**Konfliktkopie** – dieses Gerät, 2026-10-09 12:00\n\n- [x] Schuhe\n',
    );
  });

  it('ein leeres Dokument bekommt nur den Block; CRLF bleibt CRLF, auch im angehängten Entwurf', () => {
    expect(appendConflictCopy('', 'a', 'x')).toBe('---\n\n**Konfliktkopie** – x\n\na\n');
    expect(appendConflictCopy('  \n', 'a', 'x')).toBe('---\n\n**Konfliktkopie** – x\n\na\n');
    expect(appendConflictCopy('eins\r\nzwei', 'drei\nvier', 'x')).toBe('eins\r\nzwei\r\n\r\n---\r\n\r\n**Konfliktkopie** – x\r\n\r\ndrei\r\nvier\r\n');
  });

  it('ein am Ende offener Code-Block wird vorher geschlossen – die Kopie steht nie darin; die Checklisten bleiben zählbar', () => {
    const open = '- [ ] a\n```js\nconst x = 1;';
    const out = appendConflictCopy(open, '- [x] a', 'x');
    expect(out).toBe('- [ ] a\n```js\nconst x = 1;\n```\n\n---\n\n**Konfliktkopie** – x\n\n- [x] a\n');
    expect(listTaskItems(out).map((t) => t.checked)).toEqual([false, true]);
    // ~~~ öffnet, ``` schließt nicht – geschlossen wird mit dem öffnenden Zeichen
    expect(appendConflictCopy('~~~\n```\ncode', 'b', 'x')).toBe('~~~\n```\ncode\n~~~\n\n---\n\n**Konfliktkopie** – x\n\nb\n');
    // geschlossener Block: nichts hinzugefügt
    expect(appendConflictCopy('```\nc\n```', 'b', 'x')).toBe('```\nc\n```\n\n---\n\n**Konfliktkopie** – x\n\nb\n');
  });
});
