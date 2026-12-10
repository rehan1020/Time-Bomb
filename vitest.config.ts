import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      '@timebomb/schema': path.resolve(__dirname, 'packages/schema/src/index.ts'),
      '@timebomb/redact': path.resolve(__dirname, 'packages/redact/src/index.ts'),
      '@timebomb/core': path.resolve(__dirname, 'packages/core/src/index.ts'),
      '@timebomb/parsers': path.resolve(__dirname, 'packages/parsers/src/index.ts'),
      '@timebomb/eol-data': path.resolve(__dirname, 'packages/eol-data/src/index.ts'),
      '@timebomb/detectors': path.resolve(__dirname, 'packages/detectors/src/index.ts'),
      '@timebomb/extractors': path.resolve(__dirname, 'packages/extractors/src/index.ts'),
      '@timebomb/graph': path.resolve(__dirname, 'packages/graph/src/index.ts'),
      '@timebomb/scoring': path.resolve(__dirname, 'packages/scoring/src/index.ts'),
      '@timebomb/report': path.resolve(__dirname, 'packages/report/src/index.ts'),
      '@timebomb/card': path.resolve(__dirname, 'packages/card/src/index.ts'),
      '@timebomb/cli': path.resolve(__dirname, 'packages/cli/src/index.ts'),
      '@timebomb/action': path.resolve(__dirname, 'packages/action/src/index.ts'),
    },
  },
  test: {
    globals: true,
    setupFiles: [path.resolve(__dirname, 'test/network-guard.ts')],
    environment: 'node',
  },
});
