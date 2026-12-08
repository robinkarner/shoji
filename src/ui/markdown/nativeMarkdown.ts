// Weiche für den Markdown-Renderer (Plan §1.3 Modul-Check, §6.6 „Dev Build nötig → in Expo Go Platzhalter“).
// Reine Funktion ohne react-native-Import, damit Vitest sie prüfen kann; MarkdownReader liefert Platform.OS und
// isRunningInExpoGo() aus 'expo'.
//
// Warum ein try/catch um require NICHT reicht: react-native-enriched-markdown baut seine Views über
// codegenNativeComponent, und das wirft beim Import nie (NativeComponentRegistry.get liefert nur den Namen). In Expo Go
// zeigte Fabric dann „Unimplemented component“ statt des Platzhalters. Darum entscheidet die Laufzeit, ob das Paket
// überhaupt geladen wird.

/**
 * Darf der native Markdown-Renderer geladen werden? Im Web immer (dort rendert das Paket über react-native-web; Expo Go
 * gibt es im Browser nicht), auf iOS und Android nur außerhalb von Expo Go – also im Dev- bzw. Release-Build.
 */
export function canUseNativeMarkdown(os: string, inExpoGo: boolean): boolean {
  return os === 'web' || !inExpoGo;
}
