// Report of a run (r12c2/p15-tempo, Anf. 6): Playwright's json reporter writes one file per run (PW_BERICHT, by default
// .werkstatt/pw/<time stamp>.json); this reporter copies it to letzter-lauf.json once every reporter has finished and names
// both files at the end of the log, so a later run never overwrites the protocol of an earlier one.

import { copyFileSync, existsSync } from 'node:fs';

import type { Reporter } from '@playwright/test/reporter';

export default class LaufReporter implements Reporter {
  constructor(private readonly options: { report: string; latest: string }) {}

  printsToStdio(): boolean {
    return false;
  }

  async onExit(): Promise<void> {
    const { report, latest } = this.options;
    if (!existsSync(report)) return;
    copyFileSync(report, latest);
    console.log(`Bericht: ${report} (Kopie ${latest})`);
  }
}
