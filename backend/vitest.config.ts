import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// El mismo alias que en tsconfig.json.
export default defineConfig({
  resolve: { alias: { '@shared': fileURLToPath(new URL('../shared/src', import.meta.url)) } },
});
