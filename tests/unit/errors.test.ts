import { describe, expect, it } from 'vitest';

import { errorMessage, errorName } from '../../src/core/domain/errors';

describe('errorMessage', () => {
  it('nimmt die Meldung eines Error', () => {
    expect(errorMessage(new Error('kaputt'))).toBe('kaputt');
    expect(errorMessage(new TypeError('falscher Typ'))).toBe('falscher Typ');
  });

  it('wandelt alles andere mit String um', () => {
    expect(errorMessage('nur Text')).toBe('nur Text');
    expect(errorMessage(42)).toBe('42');
    expect(errorMessage(null)).toBe('null');
    expect(errorMessage(undefined)).toBe('undefined');
    expect(errorMessage({ name: 'NotFoundError', message: 'kein Error' })).toBe('[object Object]');
  });
});

describe('errorName', () => {
  it('liest den Namen eines Error oder Objekts', () => {
    expect(errorName(new TypeError('x'))).toBe('TypeError');
    expect(errorName({ name: 'NotAllowedError' })).toBe('NotAllowedError');
    expect(errorName({ name: 7 })).toBe('7');
  });

  it('liefert einen leeren Text ohne Namen', () => {
    expect(errorName({ message: 'ohne Namen' })).toBe('');
    expect(errorName('NotFoundError')).toBe('');
    expect(errorName(null)).toBe('');
    expect(errorName(undefined)).toBe('');
  });
});
