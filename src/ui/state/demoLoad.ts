// Fetching the demo data set (r13-ad1, AD1 requirement 3): kennung.json, daten.json (checked fully, parseExportBundle) and every
// picture it names, each checked against its content hash – all within DEMO_FETCH_MS, else „Zeitüberschreitung“. A failure is a
// German message for the toast „Beispieldaten nicht geladen: …“ (AD-E7); nothing is written here.

import { DEMO_DATA_FILE, DEMO_FETCH_MS, DEMO_KENNUNG_FILE, type DemoKennung, demoAssetPaths, parseDemoKennung } from '@/core/exchange/demoData';
import type { AssetFile } from '@/core/exchange/importPackage';
import { assetIdOf } from '@/core/media/assets';
import { type ExportBundle, parseExportBundle } from '@/core/store/repository';
import type { DemoSource } from '@/platform/demo';

/** The data set as fetched: its name and anchor, the bundle as written for the anchor week, the pictures' bytes. */
export interface DemoLoad {
  kennung: DemoKennung;
  bundle: ExportBundle;
  assetFiles: AssetFile[];
}

export async function fetchDemo(source: DemoSource, ms: number = DEMO_FETCH_MS): Promise<DemoLoad> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    const kennung = parseDemoKennung(await source.text(DEMO_KENNUNG_FILE, ctl.signal));
    const bundle = parseExportBundle(await source.text(DEMO_DATA_FILE, ctl.signal));
    const assetFiles: AssetFile[] = [];
    for (const a of demoAssetPaths(bundle)) {
      const bytes = await source.bytes(a.path, ctl.signal);
      if (assetIdOf(bytes) !== a.id) throw new Error(`Bild ${a.path} passt nicht zu seinem Datensatz`);
      assetFiles.push({ id: a.id, mime: a.mime, bytes });
    }
    return { kennung, bundle, assetFiles };
  } catch (e) {
    if (ctl.signal.aborted) throw new Error('Zeitüberschreitung');
    throw e instanceof Error ? e : new Error(String(e));
  } finally {
    clearTimeout(timer);
  }
}
