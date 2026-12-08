// Kanonisches JSON (Plan §8.2): Grundlage der Prüfsumme je Log-Zeile und des Snapshots. Gleicher Inhalt = gleicher Text,
// auf jedem Gerät und später auf einem Server: Schlüssel lexikographisch (UTF-16) sortiert, kein Leerraum, Zahlen und
// Zeichenketten genau wie JSON.stringify. `undefined` in Objekten entfällt (in Feld-Patches steht „entfernt“ als null).

export function canonicalJson(value: unknown): string {
  if (value === null) return 'null';
  switch (typeof value) {
    case 'boolean':
      return value ? 'true' : 'false';
    case 'number':
      if (!Number.isFinite(value)) throw new Error('Kanonisches JSON: Zahl ist nicht endlich');
      return JSON.stringify(value);
    case 'string':
      return JSON.stringify(value);
    case 'object': {
      if (Array.isArray(value)) return `[${value.map((v) => (v === undefined ? 'null' : canonicalJson(v))).join(',')}]`;
      const obj = value as Record<string, unknown>;
      const parts: string[] = [];
      for (const key of Object.keys(obj).sort()) {
        if (obj[key] === undefined) continue;
        parts.push(`${JSON.stringify(key)}:${canonicalJson(obj[key])}`);
      }
      return `{${parts.join(',')}}`;
    }
    default:
      throw new Error(`Kanonisches JSON: Typ „${typeof value}“ ist nicht erlaubt`);
  }
}

/** Nur echte Objekte (kein Array, kein null) — für die Formprüfung geparster Zeilen. */
export function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function hasOwn(obj: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}
