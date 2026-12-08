// Native: no hardware-keyboard shortcuts for „Editor & Dateien“ (web variant useLibraryKeys.web.ts, r12c/p16a requirement 3) –
// the topbar's „+ Dokument“ / „+ Notiz“, the rows and their menu do the same by touch.

export interface LibraryKeyHandlers {
  step: (dir: -1 | 1) => void;
  enter: () => void;
  release: () => void;
}

export function useLibraryKeys(_handlers: LibraryKeyHandlers): void {}
