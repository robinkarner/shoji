// The account menu's version line (r13-k4, Auftrag runde13-kleinpaket Paket K4 requirements 1 and 2): version and build number
// from the platform, the state once the menu is open – the web asks for /stand.json at the first opening only (buildInfo.web.ts
// keeps the answer), so the topbar never renders for it while the menu is closed.

import { useEffect, useState } from 'react';

import { type BuildStand, versionLine } from '@/core/domain/versionLine';
import { APP_VERSION, appBuildNumber, loadBuildStand, peekBuildStand } from '@/platform/buildInfo';

export function useVersionLine(open: boolean): string {
  const [stand, setStand] = useState<BuildStand | null>(peekBuildStand);
  useEffect(() => {
    if (!open) return;
    let live = true;
    // a known state resolves to the same object (no render); a failed request is asked again at the next opening
    void loadBuildStand().then((s) => {
      if (live) setStand(s);
    });
    return () => {
      live = false;
    };
  }, [open]);
  return versionLine({ version: APP_VERSION, build: appBuildNumber(), stand });
}
