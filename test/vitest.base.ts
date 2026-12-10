import { defineConfig } from 'vitest/config';
import path from 'node:path';

const repoRoot = path.resolve(__dirname, '..');

export function createPackageVitestConfig(packageDir: string) {
  return defineConfig({
    resolve: {
      alias: {
        '@timebomb/schema': path.resolve(repoRoot, 'packages/schema/src/index.ts'),
        '@timebomb/redact': path.resolve(repoRoot, 'packages/redact/src/index.ts'),
        '@timebomb/core': path.resolve(repoRoot, 'packages/core/src/index.ts'),
        '@timebomb/parsers': path.resolve(repoRoot, 'packages/parsers/src/index.ts'),
        '@timebomb/eol-data': path.resolve(repoRoot, 'packages/eol-data/src/index.ts'),
        '@timebomb/detectors': path.resolve(repoRoot, 'packages/detectors/src/index.ts'),
        '@timebomb/extractors': path.resolve(repoRoot, 'packages/extractors/src/index.ts'),
        '@timebomb/graph': path.resolve(repoRoot, 'packages/graph/src/index.ts'),
        '@timebomb/scoring': path.resolve(repoRoot, 'packages/scoring/src/index.ts'),
        '@timebomb/report': path.resolve(repoRoot, 'packages/report/src/index.ts'),
        '@timebomb/card': path.resolve(repoRoot, 'packages/card/src/index.ts'),
        '@timebomb/cli': path.resolve(repoRoot, 'packages/cli/src/index.ts'),
        '@timebomb/action': path.resolve(repoRoot, 'packages/action/src/index.ts'),
      },
    },
    test: {
      globals: true,
      setupFiles: [path.resolve(repoRoot, 'test/network-guard.ts')],
      environment: 'node',
    },
  });
}
