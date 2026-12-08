// Register of the open drafts (r14-gf14, Auftrag runde14-1.0.1 Paket GF14 requirement 1, Systemanalyse Z-2): every registered field
// saves when the app leaves, a field that closed does not, one failing saver does not stop the others; and the error text of the
// error page (requirement 3, core/domain/errorReport).

import { afterEach, describe, expect, it, vi } from 'vitest';

import { errorReportText, errorSummary, REPORT_STACK_LINES } from '../../src/core/domain/errorReport';
import { crashProbe, crashText } from '../../src/dev/crashSwitch';
import { openDraftCount, registerOpenDraft, saveOpenDrafts } from '../../src/ui/state/openDrafts';

const offs: (() => void)[] = [];
afterEach(() => {
  for (const off of offs.splice(0)) off();
  vi.restoreAllMocks();
});

describe('openDrafts: the register of open fields', () => {
  it('saves every registered field, in the order the fields opened', () => {
    const saved: string[] = [];
    offs.push(registerOpenDraft(() => saved.push('Titel im Kasterl')));
    offs.push(registerOpenDraft(() => saved.push('Details')));
    offs.push(registerOpenDraft(() => saved.push('Spaltenname')));
    expect(saveOpenDrafts()).toBe(3);
    expect(saved).toEqual(['Titel im Kasterl', 'Details', 'Spaltenname']);
  });

  it('a field that closed is no longer saved', () => {
    const saved: string[] = [];
    const off = registerOpenDraft(() => saved.push('Zeitbereich'));
    off();
    expect(openDraftCount()).toBe(0);
    expect(saveOpenDrafts()).toBe(0);
    expect(saved).toEqual([]);
  });

  it('one saver that throws does not cost the others their text', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const saved: string[] = [];
    offs.push(
      registerOpenDraft(() => {
        throw new Error('Element weg');
      }),
    );
    offs.push(registerOpenDraft(() => saved.push('Details')));
    expect(saveOpenDrafts()).toBe(1);
    expect(saved).toEqual(['Details']);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('a saver that closes its field while saving does not disturb the run', () => {
    const saved: string[] = [];
    const off = registerOpenDraft(() => {
      saved.push('eins');
      off();
    });
    offs.push(registerOpenDraft(() => saved.push('zwei')));
    saveOpenDrafts();
    expect(saved).toEqual(['eins', 'zwei']);
    expect(openDraftCount()).toBe(1);
  });
});

describe('errorReport: the text of the error page', () => {
  it('names error, view, version and time, then the first lines of the stack without the repeated summary', () => {
    const error = new TypeError('cell is undefined');
    error.stack = ['TypeError: cell is undefined', ...Array.from({ length: 20 }, (_, i) => `    at frame${i} (index.bundle:1:${i})`)].join('\n');
    const text = errorReportText({ error, where: 'Kalender', version: 'Shoji 1.0.0 (7)', at: '2026-11-19T10:00:00.000Z' }).split('\n');
    expect(text.slice(0, 5)).toEqual(['TypeError: cell is undefined', 'Ansicht: Kalender', 'Version: Shoji 1.0.0 (7)', 'Zeit: 2026-11-19T10:00:00.000Z', '']);
    expect(text.slice(5)).toHaveLength(REPORT_STACK_LINES);
    expect(text[5]).toBe('    at frame0 (index.bundle:1:0)');
  });

  it('a thrown value that is no Error is named by its text', () => {
    expect(errorSummary('kaputt')).toBe('kaputt');
    expect(errorSummary({ code: 7 })).toBe('{"code":7}');
    expect(errorSummary(new Error(''))).toBe('Error');
    expect(errorReportText({ error: 'kaputt', where: 'App', version: '1.0.0', at: 't' })).toBe('kaputt\nAnsicht: App\nVersion: 1.0.0\nZeit: t');
  });

  it('the test switch throws only in the route it names', () => {
    expect(() => crashProbe('kalender', { __APP_ABSTURZ__: 'kalender' })).toThrow(crashText('kalender'));
    expect(() => crashProbe('wochenboard', { __APP_ABSTURZ__: 'kalender' })).not.toThrow();
    expect(() => crashProbe('kalender', {})).not.toThrow();
  });
});
