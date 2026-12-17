// The stamp of a delivered web version (Los 1.1-W Paket W3; scripts/auslieferung.mjs, called by build-stable.mjs): which files the
// service worker keeps and under which URL path, the data facts read from src/core/store/db.ts (must equal DB_VERSION and
// DB_NAME), and the stamp itself – stand.json with `datenstufe`, the marker in index.html (once, also when stamped again), BUILD in
// sw.js with every file – and its refusals. Plus the guard of public/sw.js: the line the build fills is there exactly once, and
// the cache headers of the checked version (serve-static.mjs behind start-web.bat): sw.js and stand.json never long in a cache.

/// <reference types="node" />

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { BUILD_LINE, dataFacts, dataFactsFromSource, deliveryFiles, inDelivery, MARKER, stampDelivery, urlPathOf } from '../../scripts/auslieferung.mjs';
import { createStaticServer } from '../../scripts/serve-static.mjs';
import { DELIVERY_MARKER } from '../../src/core/domain/delivery';
import { DB_NAME, DB_VERSION } from '../../src/core/store/db';

const REPO = process.cwd();
let dir = '';

function file(rel: string, text = 'x'): void {
  const full = join(dir, ...rel.split('/'));
  mkdirSync(join(full, '..'), { recursive: true });
  writeFileSync(full, text);
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'auslieferung-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('Dateiliste', () => {
  it('ohne Stand, Worker, Quellkarten, Werbe-Daten und Stempel', () => {
    expect(inDelivery('index.html')).toBe(true);
    expect(inDelivery('_expo/static/js/web/entry-abc.js')).toBe(true);
    expect(inDelivery('assets/node_modules/@expo-google-fonts/inter/Inter.ttf')).toBe(true);
    expect(inDelivery('icons/icon-512.png')).toBe(true);
    for (const rel of ['stand.json', 'sw.js', 'stempel.json', '_expo/static/js/web/entry-abc.js.map', 'werbung/daten.json', 'werbung/assets/a.png']) expect(inDelivery(rel), rel).toBe(false);
  });

  it('URL-Pfade wie der Browser sie fragt: @ bleibt, Leerzeichen, %, # und ? maskiert', () => {
    expect(urlPathOf('assets/node_modules/@expo/a b.ttf')).toBe('/assets/node_modules/@expo/a%20b.ttf');
    expect(urlPathOf('x/50%#1?.png')).toBe('/x/50%25%231%3F.png');
    expect(urlPathOf('index.html')).toBe('/index.html');
  });

  it('alle Dateien des Exports, sortiert', () => {
    for (const rel of ['index.html', 'sw.js', 'stand.json', 'manifest.json', '_expo/static/js/web/entry-1.js', '_expo/static/js/web/entry-1.js.map', 'werbung/daten.json', 'icons/a.png']) file(rel);
    expect(deliveryFiles(dir)).toEqual(['/_expo/static/js/web/entry-1.js', '/icons/a.png', '/index.html', '/manifest.json']);
  });
});

describe('Datenstufe und Datenbankname aus db.ts', () => {
  it('gleich DB_VERSION und DB_NAME des Codes', () => {
    expect(dataFacts(REPO)).toEqual({ datenstufe: DB_VERSION, datenbank: DB_NAME });
  });

  it('ohne Stufen oder Namen: Fehler', () => {
    expect(() => dataFactsFromSource('export const X = 1;')).toThrow(/nicht gefunden/);
  });
});

describe('stampDelivery', () => {
  const sw = `'use strict';\n${BUILD_LINE}\nconst A = 1;\n`;
  const html = '<!DOCTYPE html><html><head><title>t</title></head><body></body></html>';

  it('stand.json mit Datenstufe, Marke in index.html, BUILD in sw.js mit allen Dateien', () => {
    file('index.html', html);
    file('sw.js', sw);
    file('_expo/static/js/web/entry-1.js');
    const out = stampDelivery(dir, { commit: 'abc123', titel: 'Titel mit </script> und $& drin', sauber: true }, { datenstufe: 6, datenbank: 'db' });
    expect(out).toEqual({ stand: { commit: 'abc123', titel: 'Titel mit </script> und $& drin', sauber: true, datenstufe: 6 }, dateien: 2 });
    expect(JSON.parse(readFileSync(join(dir, 'stand.json'), 'utf8'))).toEqual(out.stand);
    const page = readFileSync(join(dir, 'index.html'), 'utf8');
    expect(page.match(/<script data-auslieferung>/g)).toHaveLength(1);
    expect(page.indexOf('<script data-auslieferung>')).toBeLessThan(page.indexOf('</head>'));
    expect(page).not.toContain('</script> und'); // the title cannot close the script element
    const marker = /globalThis\.(\w+) = (.*);<\/script>/.exec(page);
    expect(marker?.[1]).toBe(MARKER);
    expect(MARKER).toBe(DELIVERY_MARKER);
    expect(JSON.parse(marker![2])).toEqual(out.stand);
    const worker = readFileSync(join(dir, 'sw.js'), 'utf8');
    expect(worker).not.toContain(BUILD_LINE);
    const build = JSON.parse(/const BUILD = (.*);\n/.exec(worker)![1]);
    expect(build).toEqual({ commit: 'abc123', datenstufe: 6, datenbank: 'db', dateien: ['/_expo/static/js/web/entry-1.js', '/index.html'] });
  });

  it('ein zweiter Stempel ersetzt die Marke in index.html (nie zwei)', () => {
    file('index.html', html);
    file('sw.js', sw);
    stampDelivery(dir, { commit: 'eins' }, { datenstufe: 6, datenbank: 'db' });
    file('sw.js', sw);
    stampDelivery(dir, { commit: 'zwei' }, { datenstufe: 6, datenbank: 'db' });
    const page = readFileSync(join(dir, 'index.html'), 'utf8');
    expect(page.match(/data-auslieferung/g)).toHaveLength(1);
    expect(page).toContain('"commit":"zwei"');
  });

  it('verweigert: ohne Commit, ohne sw.js, sw.js ohne die Zeile, index.html ohne </head>', () => {
    file('index.html', html);
    expect(() => stampDelivery(dir, { commit: '' }, { datenstufe: 6, datenbank: 'db' })).toThrow(/ohne Commit/);
    expect(() => stampDelivery(dir, { commit: 'a' }, { datenstufe: 6, datenbank: 'db' })).toThrow(/sw\.js fehlt/);
    file('sw.js', 'const BUILD = {};');
    expect(() => stampDelivery(dir, { commit: 'a' }, { datenstufe: 6, datenbank: 'db' })).toThrow(/nicht genau einmal/);
    file('index.html', '<html><body></body></html>');
    file('sw.js', sw);
    expect(() => stampDelivery(dir, { commit: 'a' }, { datenstufe: 6, datenbank: 'db' })).toThrow(/<\/head>/);
  });
});

describe('public/sw.js', () => {
  it('trägt die Zeile, die der Bau füllt, genau einmal', () => {
    expect(readFileSync(join(REPO, 'public', 'sw.js'), 'utf8').split(BUILD_LINE)).toHaveLength(2);
  });
});

describe('geprüfte Version (serve-static.mjs hinter start-web.bat, Anforderung 5)', () => {
  it('sw.js, stand.json und index.html ohne langen Cache, gehashte Bündel ein Jahr', async () => {
    file('index.html', '<html><head></head></html>');
    file('stand.json', '{}');
    file('sw.js', BUILD_LINE);
    file('_expo/static/js/web/entry-0123456789abcdef0123456789abcdef.js', '1');
    const server: Server = createStaticServer({ rootFor: () => dir });
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', () => ok()));
    const port = (server.address() as AddressInfo).port;
    try {
      const cacheOf = async (path: string) => (await fetch(`http://127.0.0.1:${port}${path}`)).headers.get('cache-control');
      expect(await cacheOf('/sw.js')).toBe('no-cache');
      expect(await cacheOf('/stand.json')).toBe('no-cache');
      expect(await cacheOf('/index.html')).toBe('no-cache');
      expect(await cacheOf('/calendar')).toBe('no-cache'); // the page itself (index.html)
      expect(await cacheOf('/_expo/static/js/web/entry-0123456789abcdef0123456789abcdef.js')).toBe('public, max-age=31536000, immutable');
    } finally {
      await new Promise<void>((ok) => server.close(() => ok()));
    }
  });
});
