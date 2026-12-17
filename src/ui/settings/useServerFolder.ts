// Los 1.1-W W2: whether the page's own server offers „Ordner auf diesem Server“ (the probe of platform/sync/serverFolder, once per
// page load; natively never). False until the answer is in – the row then appears at the top of the list.

import { useEffect, useState } from 'react';

import { probeServerFolder } from '@/platform/sync/serverFolder';

export function useServerFolder(): boolean {
  const [offered, setOffered] = useState(false);
  useEffect(() => {
    let live = true;
    void probeServerFolder().then((yes) => {
      if (live && yes) setOffered(true);
    });
    return () => {
      live = false;
    };
  }, []);
  return offered;
}
