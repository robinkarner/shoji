// Nativ: keine Geisterklicks – iOS und Android erzeugen nach einem Tipp keine Kompatibilitäts-Mausereignisse. Der Schild
// (useGhostClickShield) ist hier leer; die Web-Variante steht in ghostClickShield.web.ts.
// useScrimGuard holds on all platforms and lives in scrimGuard.ts; re-exported here so importers keep their path.

export { SCRIM_ARM_MS, useScrimGuard } from './scrimGuard';

export function useGhostClickShield(): void {}
