import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  test: {
    globals: true,
    setupFiles: [path.resolve(__dirname, 'test/network-guard.ts')],
    environment: 'node',
  },
});
