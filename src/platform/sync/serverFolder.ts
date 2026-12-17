// „Ordner auf diesem Server“ (Los 1.1-W, Paket W2) is a web-only provider: the app has no page server of its own. The browser
// variant is serverFolder.web.ts.

export function probeServerFolder(): Promise<boolean> {
  return Promise.resolve(false);
}
