// Links into the settings at one section (r14-gf17, Auftrag runde14-1.0.1 Paket GF17 requirement 2; Systemanalyse N222,
// Navigation N9: „Spalten verwalten“ landed at the top of the settings, „Spalten“ is the sixth section – on the phone several
// screens down). `/settings?abschnitt=spalten` opens the page scrolled to its section „Spalten“ (src/app/settings.tsx).

/** The sections a link can name (the route's parameter `abschnitt`). */
export const SETTINGS_SECTIONS = { columns: 'spalten' } as const;

export type SettingsSection = (typeof SETTINGS_SECTIONS)[keyof typeof SETTINGS_SECTIONS];

/** The route of the settings scrolled to `section`. */
export function settingsHref(section: SettingsSection) {
  return { pathname: '/settings', params: { abschnitt: section } } as const;
}
