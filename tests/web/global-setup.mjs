// Global setup against the test build (r12c2/p15-tempo, P15-TEMPO-B2): runs once in Playwright's main process after the
// webServer is up. A server already listening on the port is reused (reuseExistingServer) – it may be one started by hand
// earlier, or the one of another working tree. So: bring the build of THIS working tree up to date (unless the start script
// scripts/test-web.mjs just did, APP_TESTFASSUNG = its stamp) and check that the server serves exactly that build
// (/stempel.json). Otherwise stop with a clear message instead of testing a stale or foreign state.

import { describeResult, ensureTestExport, REPO } from '../../scripts/export-test.mjs';

export default async function globalSetup(config) {
  const baseURL = config.projects[0]?.use?.baseURL;
  if (!baseURL) return;
  let expected = process.env.APP_TESTFASSUNG;
  if (!expected) {
    const result = ensureTestExport();
    console.log(describeResult(result));
    expected = result.stand.stempel;
  }
  let served;
  try {
    const res = await fetch(new URL('/stempel.json', baseURL), { cache: 'no-store' });
    served = res.ok ? await res.json() : null;
  } catch {
    served = null;
  }
  if (!served) throw new Error(`Testfassung: ${baseURL}/stempel.json antwortet nicht – läuft dort ein anderer Server? Port freigeben oder APP_TEST_PORT=<anderer Port> setzen.`);
  if (served.stempel === expected) return;
  if (served.baum && served.baum !== REPO) {
    throw new Error(`Testfassung: ${baseURL} liefert den Stand eines anderen Arbeitsbaums (${served.baum}). Eigenen Port wählen: APP_TEST_PORT=${Number(new URL(baseURL).port) + 1} (oder den anderen Server beenden).`);
  }
  throw new Error(`Testfassung: ${baseURL} liefert Stempel ${String(served.stempel).slice(0, 12)}, dieser Arbeitsbaum hat ${expected.slice(0, 12)}. Den Server auf dem Port beenden und neu starten.`);
}
