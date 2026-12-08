// Environment variables of the scripts, of Playwright and of its specs, under neutral names (r13-rb4, Robin N191; R6-E4):
// APP_ZIEL (dev = against the dev server 8082), APP_TEST_PORT (port of the test build), APP_TESTFASSUNG (stamp test-web.mjs hands
// to the global setup), APP_NO_BROWSER (the servers open no browser), APP_SHOTS (folder for evidence pictures of some specs).
// Those of the Vitest runs: tests/unit/umgebung.ts. The former names are gone (r14-kr1, V629: the transition of r13-rb4 ended with
// 1.0.2): whoever still sets one sets nothing.

/** The five names; nothing else is read under another one. */
export const ENV_NAMES = Object.freeze(['APP_ZIEL', 'APP_TEST_PORT', 'APP_TESTFASSUNG', 'APP_NO_BROWSER', 'APP_SHOTS']);
