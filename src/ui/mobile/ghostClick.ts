// Langer Druck öffnet ein Menü (Abschnittstitel am Handy-Board, D10): Beim Loslassen schickt der Browser noch einen click
// an die Stelle des Zeigers. Er träfe, was jetzt dort liegt – den Hintergrund des eben geöffneten Menüs, der es sofort wieder
// schlösse, oder (früher) den nachgerückten Nachbar-Abschnitt. Am Touch fängt ihn auch der zentrale Schild (D1,
// ghostClickShield.web.ts); mit der Maus (langer Druck im schmalen Desktop-Fenster) greift nur dieser Auslöser-eigene Fang.
// Nur im Web; nativ gibt es keine Kompatibilitäts-Ereignisse.

import { Platform } from 'react-native';

/** Nach dem Loslassen kommt der click sofort (ohne 300-ms-Verzögerung: Viewport mit device-width); Reserve für langsame Geräte. */
const AFTER_RELEASE_MS = 400;
/** Sicherheitsnetz, falls weder Loslassen noch click ankommen. */
const MAX_WAIT_MS = 8000;

/**
 * Den nächsten click im Dokument verschlucken (Capture-Phase, vor React und RNGH), höchstens bis AFTER_RELEASE_MS nach dem
 * Loslassen. mousedown/mouseup bleiben unberührt: der Responder des gedrückten Pressables braucht sie zum Beenden.
 */
export function swallowClickAfterLongPress(): void {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return;
  let releaseTimer: ReturnType<typeof setTimeout> | undefined;
  const guard = setTimeout(stop, MAX_WAIT_MS);
  function swallow(e: Event) {
    e.preventDefault();
    e.stopImmediatePropagation();
    stop();
  }
  function released() {
    if (releaseTimer === undefined) releaseTimer = setTimeout(stop, AFTER_RELEASE_MS);
  }
  function stop() {
    clearTimeout(guard);
    if (releaseTimer !== undefined) clearTimeout(releaseTimer);
    document.removeEventListener('click', swallow, true);
    document.removeEventListener('pointerup', released, true);
    document.removeEventListener('pointercancel', released, true);
  }
  document.addEventListener('click', swallow, true);
  document.addEventListener('pointerup', released, true);
  document.addEventListener('pointercancel', released, true);
}
