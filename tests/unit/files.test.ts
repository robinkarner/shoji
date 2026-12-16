// Files platform, shared part (src/platform/files/types.ts): Markdown is a file type of its own (r12c/p15b requirement 6) –
// MIME text/markdown, UTI net.daringfireball.markdown, and the native picker accepts .md/.markdown (Android also as plain text or
// octet stream, as it reports them depending on the source).

import { describe, expect, it } from 'vitest';

import { DATA_IMPORT_ACCEPT, MARKDOWN_ACCEPT, MARKDOWN_IMPORT_ACCEPT, MIME, pickerTypes, UTI } from '../../src/platform/files/types';

describe('files: Markdown', () => {
  it('MIME and UTI', () => {
    expect(MIME.markdown).toBe('text/markdown');
    expect(UTI[MIME.markdown]).toBe('net.daringfireball.markdown');
    expect(MARKDOWN_ACCEPT).toEqual(['text/markdown', '.md', '.markdown']);
  });

  it('pickerTypes maps endings to MIME; Android adds plain text and octet stream for JSON and Markdown; nothing known → any file', () => {
    expect(pickerTypes(MARKDOWN_ACCEPT, 'ios')).toEqual(['text/markdown']);
    expect(pickerTypes(['.MD'], 'web')).toEqual(['text/markdown']);
    expect(pickerTypes(MARKDOWN_ACCEPT, 'android')).toEqual(['text/markdown', 'text/plain', 'application/octet-stream']);
    expect(pickerTypes([MIME.json, '.json'], 'android')).toEqual(['application/json', 'text/plain', 'application/octet-stream']);
    expect(pickerTypes(['.ics'], 'android')).toEqual(['text/calendar']);
    expect(pickerTypes(['.xyz'], 'ios')).toEqual(['*/*']);
  });

  it('r12c/p16c: the document import also takes plain text files (.txt); the native picker gets Markdown and plain text', () => {
    expect(MARKDOWN_IMPORT_ACCEPT).toEqual(['text/markdown', '.md', '.markdown', '.txt']);
    expect(pickerTypes(MARKDOWN_IMPORT_ACCEPT, 'ios')).toEqual(['text/markdown', 'text/plain']);
    expect(pickerTypes(MARKDOWN_IMPORT_ACCEPT, 'android')).toEqual(['text/markdown', 'text/plain', 'application/octet-stream']);
  });
});

describe('files: package (r13-s5)', () => {
  it('„Importieren …“ takes ZIP, JSON and Markdown; ZIP has its UTI; Android also gets the older ZIP type', () => {
    expect(UTI[MIME.zip]).toBe('public.zip-archive');
    expect(pickerTypes(DATA_IMPORT_ACCEPT, 'ios')).toEqual(['application/zip', 'application/json', 'text/markdown', 'text/plain']);
    expect(pickerTypes(DATA_IMPORT_ACCEPT, 'android')).toEqual(['application/zip', 'application/json', 'text/markdown', 'text/plain', 'application/octet-stream', 'application/x-zip-compressed']);
  });
});
