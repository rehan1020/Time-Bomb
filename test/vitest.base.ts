import { defineConfig } from 'vitest/config';
import path from 'node:path';

const repoRoot = path.resolve(__dirname, '..');

export function createPackageVitestConfig(packageDir: string) {
  return defineConfig({
    resolve: {
      alias: {
        '@rehan-shashi/timebomb-schema': path.resolve(repoRoot, 'packages/schema/src/index.ts'),
        '@rehan-shashi/timebomb-redact': path.resolve(repoRoot, 'packages/redact/src/index.ts'),
        '@rehan-shashi/timebomb-core': path.resolve(repoRoot, 'packages/core/src/index.ts'),
        '@rehan-shashi/timebomb-parsers': path.resolve(repoRoot, 'packages/parsers/src/index.ts'),
        '@rehan-shashi/timebomb-eol-data': path.resolve(repoRoot, 'packages/eol-data/src/index.ts'),
        '@rehan-shashi/timebomb-detectors': path.resolve(
          repoRoot,
          'packages/detectors/src/index.ts',
        ),
        '@rehan-shashi/timebomb-extractors': path.resolve(
          repoRoot,
          'packages/extractors/src/index.ts',
        ),
        '@rehan-shashi/timebomb-graph': path.resolve(repoRoot, 'packages/graph/src/index.ts'),
        '@rehan-shashi/timebomb-scoring': path.resolve(repoRoot, 'packages/scoring/src/index.ts'),
        '@rehan-shashi/timebomb-report': path.resolve(repoRoot, 'packages/report/src/index.ts'),
        '@rehan-shashi/timebomb-card': path.resolve(repoRoot, 'packages/card/src/index.ts'),
        '@rehan-shashi/timebomb': path.resolve(repoRoot, 'packages/cli/src/index.ts'),
        '@rehan-shashi/timebomb-action': path.resolve(repoRoot, 'packages/action/src/index.ts'),
      },
    },
    test: {
      globals: true,
      setupFiles: [path.resolve(repoRoot, 'test/network-guard.ts')],
      environment: 'node',
    },
  });
}
