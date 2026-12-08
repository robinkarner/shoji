// IndexedDB für Dexie in Node (fake-indexeddb), damit das Web-Repository im Kern-Test läuft.
import 'fake-indexeddb/auto';

// r13-s3a: the native sign-in (src/platform/sync/oauth.ts) imports expo-web-browser, whose native module needs React Native's
// globals – the core tests reach it through syncStore and never open a sign-in sheet (Jest tests it with its own mock).
import { vi } from 'vitest';

vi.mock('expo-web-browser', () => ({ openAuthSessionAsync: async () => ({ type: 'cancel' }) }));
// r13-sic1: the native sync folder (src/platform/sync/transport.ts) loads the iOS folder module through `expo`, whose entry needs
// React Native's globals (__DEV__) – the core tests reach it through syncStore with the switch off and never load the module
// (Jest tests the platform with a stand-in module, tests/components/syncIcloudPlatform.test.tsx).
vi.mock('expo', () => ({ requireOptionalNativeModule: () => null, isRunningInExpoGo: () => false }));
