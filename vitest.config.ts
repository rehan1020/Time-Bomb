import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      '@rehan-shashi/timebomb-schema': path.resolve(__dirname, 'packages/schema/src/index.ts'),
      '@rehan-shashi/timebomb-redact': path.resolve(__dirname, 'packages/redact/src/index.ts'),
      '@rehan-shashi/timebomb-core': path.resolve(__dirname, 'packages/core/src/index.ts'),
      '@rehan-shashi/timebomb-parsers': path.resolve(__dirname, 'packages/parsers/src/index.ts'),
      '@rehan-shashi/timebomb-eol-data': path.resolve(__dirname, 'packages/eol-data/src/index.ts'),
      '@rehan-shashi/timebomb-detectors': path.resolve(
        __dirname,
        'packages/detectors/src/index.ts',
      ),
      '@rehan-shashi/timebomb-extractors': path.resolve(
        __dirname,
        'packages/extractors/src/index.ts',
      ),
      '@rehan-shashi/timebomb-graph': path.resolve(__dirname, 'packages/graph/src/index.ts'),
      '@rehan-shashi/timebomb-scoring': path.resolve(__dirname, 'packages/scoring/src/index.ts'),
      '@rehan-shashi/timebomb-report': path.resolve(__dirname, 'packages/report/src/index.ts'),
      '@rehan-shashi/timebomb-card': path.resolve(__dirname, 'packages/card/src/index.ts'),
      '@rehan-shashi/timebomb': path.resolve(__dirname, 'packages/cli/src/index.ts'),
      '@rehan-shashi/timebomb-action': path.resolve(__dirname, 'packages/action/src/index.ts'),
    },
  },
  test: {
    globals: true,
    setupFiles: [path.resolve(__dirname, 'test/network-guard.ts')],
    environment: 'node',
  },
});
