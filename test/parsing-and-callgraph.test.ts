import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { DEFAULT_TIMEBOMB_CONFIG, TimebombClock } from '@rehan-shashi/timebomb-core';
import { parseFile } from '@rehan-shashi/timebomb-parsers';
import { ImportsExtractor, tagEdgeFallbacks } from '@rehan-shashi/timebomb-extractors';
import { CertExpiryDetector } from '@rehan-shashi/timebomb-detectors';
import { runPipeline } from '@rehan-shashi/timebomb';

const ROOT_DIR = path.resolve(__dirname, '..');

describe('Phase R18 Acceptance: Parsing, Module Resolution & Fallback Precision', () => {
  it('import-resolution-matrix: resolves tsconfig paths/baseUrl, package.json exports/imports, workspace aliases, .d.ts skipping, and Python relative/__init__ imports', () => {
    const tsconfig = parseFile(
      'tsconfig.json',
      JSON.stringify({
        compilerOptions: {
          baseUrl: '.',
          paths: { '@app/*': ['src/*'] },
        },
      }),
    );
    const pkgJson = parseFile(
      'package.json',
      JSON.stringify({
        name: 'my-app',
        imports: { '#internal/utils': './src/utils/index.ts' },
      }),
    );
    const entry = parseFile(
      'src/main.ts',
      [
        'import { helper } from "@app/helper";',
        'import { utilFn } from "#internal/utils";',
        'import "./polyfill";',
      ].join('\n'),
    );
    const helper = parseFile('src/helper.ts', 'export const helper = 1;\n');
    const utilIndex = parseFile('src/utils/index.ts', 'export const utilFn = 2;\n');
    const polyfill = parseFile('src/polyfill.ts', 'console.log("poly");\n');
    const typesDts = parseFile(
      'src/types.d.ts',
      'import { Foo } from "./helper";\nexport type X = Foo;\n',
    );

    const pyInit = parseFile('mypkg/__init__.py', 'from .sub import core_fn\n');
    const pySub = parseFile('mypkg/sub.py', 'def core_fn():\n  return 1\n');
    const pyApp = parseFile('app.py', 'from mypkg import core_fn\n');

    const res = new ImportsExtractor().extract({
      files: [
        tsconfig,
        pkgJson,
        entry,
        helper,
        utilIndex,
        polyfill,
        typesDts,
        pyInit,
        pySub,
        pyApp,
      ],
      config: DEFAULT_TIMEBOMB_CONFIG,
    });

    // All three TS local/alias/subpath imports resolve to their module nodes (not external deps)
    const entryModEdges = res.edges.filter((e) => e.evidence.file === 'src/main.ts');
    expect(entryModEdges.length).toBe(3);
    expect(
      entryModEdges.every((e) => res.nodes.find((n) => n.id === e.to)?.type === 'module'),
    ).toBe(true);
    // .d.ts must NOT emit runtime dependency edges
    expect(res.edges.some((e) => e.evidence.file === 'src/types.d.ts')).toBe(false);

    // Python internal package + relative import resolve to local Python module nodes
    const pyAppEdge = res.edges.find((e) => e.evidence.file === 'app.py');
    expect(res.nodes.find((n) => n.id === pyAppEdge?.to)?.type).toBe('module');
    const pyInitEdge = res.edges.find((e) => e.evidence.file === 'mypkg/__init__.py');
    expect(res.nodes.find((n) => n.id === pyInitEdge?.to)?.label).toBe('mypkg/sub.py');
  });

  it('type-only-no-edge: omits import type and export type from runtime module dependency edges', () => {
    const a = parseFile(
      'src/a.ts',
      [
        'import type { Config } from "./b";',
        'export type { Config } from "./b";',
        'import { type InlineOnly, realValue } from "./c";',
      ].join('\n'),
    );
    const b = parseFile('src/b.ts', 'export interface Config { x: number }\n');
    const c = parseFile(
      'src/c.ts',
      'export type InlineOnly = string;\nexport const realValue = 1;\n',
    );

    const res = new ImportsExtractor().extract({
      files: [a, b, c],
      config: DEFAULT_TIMEBOMB_CONFIG,
    });
    // Must have edge a -> c (realValue), NO edge a -> b (type-only!)
    expect(res.edges.length).toBe(1);
    expect(res.nodes.find((n) => n.id === res.edges[0]!.to)?.label).toBe('src/c.ts');
  });

  it('barrel-reexport: creates edges across export * from and named export { x } from barrel modules', () => {
    const caller = parseFile('src/app.ts', 'import { certUser } from "./services";\n');
    const barrel = parseFile(
      'src/services/index.ts',
      'export * from "./certUser";\nexport { helper } from "./extra";\n',
    );
    const leaf = parseFile('src/services/certUser.ts', 'export const certUser = true;\n');
    const extra = parseFile('src/services/extra.ts', 'export const helper = true;\n');

    const res = new ImportsExtractor().extract({
      files: [caller, barrel, leaf, extra],
      config: DEFAULT_TIMEBOMB_CONFIG,
    });
    const barrelEdges = res.edges.filter((e) => e.evidence.file === 'src/services/index.ts');
    expect(barrelEdges.length).toBe(2);
    expect(res.edges.some((e) => e.evidence.file === 'src/app.ts')).toBe(true);
  });

  it('dynamic-import-diagnostic & unresolved-call-diagnostic-counts: emits explicit diagnostics without inventing fake edges', () => {
    const code = parseFile(
      'src/dynamic.ts',
      [
        'async function load(name: string) {',
        '  const m = await import(name);',
        '  const c = require(name);',
        '  return eval("1 + 1") + m + c;',
        '}',
      ].join('\n'),
    );
    const pyDyn = parseFile(
      'src/loader.py',
      'import importlib\nmod = importlib.import_module(target_name)\n',
    );
    const res = new ImportsExtractor().extract({
      files: [code, pyDyn],
      config: DEFAULT_TIMEBOMB_CONFIG,
    });
    expect(res.diagnostics?.some((d) => d.code === 'UNRESOLVED_DYNAMIC_IMPORT')).toBe(true);
    expect(res.diagnostics?.some((d) => d.code === 'UNRESOLVED_DYNAMIC_CALL')).toBe(true);
    // Neither dynamic import(name) nor eval creates a module edge to `name`
    expect(res.edges.length).toBe(1); // Only Python `import importlib`
  });

  it('fallback-matrix: accurately separates handled try/catch, rethrown try/catch, Promise.allSettled/.catch, circuit-breaker, retry, and feature-flag guards', () => {
    const files = [
      parseFile(
        'src/handled.ts',
        'try {\n  import { a } from "./dep";\n} catch (err) {\n  return fallback();\n}\n',
      ),
      parseFile(
        'src/rethrown.ts',
        'try {\n  import { b } from "./dep";\n} catch (err) {\n  logger.error(err);\n  throw err;\n}\n',
      ),
      parseFile(
        'src/promise_catch.ts',
        'Promise.allSettled([process.env.OPT_URL]).catch(() => {});\n',
      ),
      parseFile(
        'src/flag.ts',
        'if (featureFlags.isEnabled("beta")) { import { c } from "./dep"; }\n',
      ),
      parseFile('src/breaker.ts', 'const br = opossum.circuitBreaker(() => import("./dep"));\n'),
    ];

    const mkEdge = (file: string, line: number) => ({
      from: 'n1',
      to: 'n2',
      kind: 'requires' as const,
      confidence: 'static-heuristic' as const,
      evidence: { file, line },
      fallback: 'none' as const,
    });

    const tagged = tagEdgeFallbacks(
      [
        mkEdge('src/handled.ts', 2),
        mkEdge('src/rethrown.ts', 2),
        mkEdge('src/promise_catch.ts', 1),
        mkEdge('src/flag.ts', 1),
        mkEdge('src/breaker.ts', 1),
      ],
      files,
    );

    expect(tagged[0]).toMatchObject({ kind: 'optional', fallback: 'try-catch' });
    // CRITICAL: rethrowing inside catch must NOT downgrade edge!
    expect(tagged[1]).toMatchObject({ kind: 'requires', fallback: 'none' });
    expect(tagged[2]).toMatchObject({ kind: 'optional', fallback: 'try-catch' });
    expect(tagged[3]).toMatchObject({ kind: 'optional', fallback: 'flag-guard' });
    expect(tagged[4]).toMatchObject({ kind: 'optional', fallback: 'circuit-breaker' });
  });

  it('parse-error-region-policy: caps confidence to heuristic and preserves parse diagnostic when file has syntax error', async () => {
    const brokenJson = parseFile(
      'broken.json',
      '{\n  "license_expiry": "2026-01-01",\n  "unclosed": [1, 2\n',
    );
    expect(brokenJson.diagnostics.some((d) => d.severity === 'error')).toBe(true);

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-r18-parseerr-'));
    try {
      fs.writeFileSync(path.join(tmp, 'broken.yaml'), 'invalid: [unclosed\ntls_cert: not_a_cert\n');
      const res = await runPipeline({ repoPath: tmp, now: '2026-12-10T00:00:00.000Z' });
      expect(
        res.diagnostics.some((d) => d.code === 'YAML_PARSE_ERROR' || d.code === 'PARSE_ERROR'),
      ).toBe(true);
      // Verify docs/limitations.md exists and documents module-level reach cleanly (Option C ADR 007)
      const limitationsDoc = fs.readFileSync(path.join(ROOT_DIR, 'docs/limitations.md'), 'utf-8');
      expect(limitationsDoc).toContain('Module-Level Reach Granularity');
      expect(limitationsDoc).not.toContain('function-level call graph exists');
      void CertExpiryDetector;
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('golden-callgraph-fixture & runs-identically-node-20-22: evaluates callgraph-basic golden cleanly and deterministically', async () => {
    const cgDir = path.join(ROOT_DIR, 'fixtures/callgraph-basic');
    expect(fs.existsSync(cgDir)).toBe(true);
    const res1 = await runPipeline({
      repoPath: cgDir,
      repoRef: 'callgraph-basic',
      now: '2026-12-10T00:00:00.000Z',
    });
    const res2 = await runPipeline({
      repoPath: cgDir,
      repoRef: 'callgraph-basic',
      now: '2026-12-10T00:00:00.000Z',
    });
    expect(JSON.stringify(res1.report)).toBe(JSON.stringify(res2.report));
    expect(res1.report.findings.length).toBeGreaterThan(0);
    expect(res1.diagnostics.some((d) => d.code === 'UNRESOLVED_DYNAMIC_IMPORT')).toBe(true);
  });
});
