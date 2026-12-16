// The app's entry to its local native modules (Expo autolinking finds each folder under ./modules by its
// expo-module.config.json; this file is not a module). src/ imports them from here – the folder names stay out of src/, where
// the product name stands only in src/core/domain/appName.ts (tests/unit/appName.test.ts).

export { loadShojiFolder as loadFolderModule } from './shoji-folder';
