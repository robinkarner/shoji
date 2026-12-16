import type { Config } from 'drizzle-kit';

// `npx drizzle-kit generate` nach jeder Schema-Änderung; der Ordner drizzle/ wird committet.
export default {
  schema: './src/core/store/schema.ts',
  out: './drizzle',
  dialect: 'sqlite',
  driver: 'expo',
} satisfies Config;
