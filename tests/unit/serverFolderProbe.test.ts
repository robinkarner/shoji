// R14-W2-B3 (Sammelrunde Los 1.1-W): the probe of the sync folder on the page's own server (src/platform/sync/serverFolder.web.ts)
// keeps only a „yes“ for the page load. A „no“ after a network error or a plain answer is asked again at the next opening of the
// sync page – the row „Ordner auf diesem Server“ is not missing until a reload when the Pi was briefly unreachable.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Probe = () => Promise<boolean>;

async function freshProbe(): Promise<Probe> {
  vi.resetModules();
  return (await import('../../src/platform/sync/serverFolder.web')).probeServerFolder;
}

const answer = (status: number) => Promise.resolve(new Response(status === 207 ? '<multistatus/>' : '', { status }));

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('probeServerFolder (R14-W2-B3)', () => {
  it('a network error is no lasting „no“: the next opening asks again and finds the folder', async () => {
    const probe = await freshProbe();
    fetchMock.mockImplementationOnce(() => Promise.reject(new TypeError('Failed to fetch')));
    expect(await probe()).toBe(false);
    fetchMock.mockImplementationOnce(() => answer(207));
    expect(await probe()).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('a plain answer (200, 404) is asked again too', async () => {
    const probe = await freshProbe();
    fetchMock.mockImplementationOnce(() => answer(404));
    expect(await probe()).toBe(false);
    fetchMock.mockImplementationOnce(() => answer(200));
    expect(await probe()).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('a „yes“ is kept for the page load: no second question', async () => {
    const probe = await freshProbe();
    fetchMock.mockImplementation(() => answer(207));
    expect(await probe()).toBe(true);
    expect(await probe()).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('callers at the same time share the one question in flight', async () => {
    const probe = await freshProbe();
    fetchMock.mockImplementation(() => answer(207));
    const [a, b] = await Promise.all([probe(), probe()]);
    expect([a, b]).toEqual([true, true]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((fetchMock.mock.calls[0][1] as RequestInit).method).toBe('PROPFIND');
  });
});
