import {
  Node,
  Edge,
  Diagnostic,
  createModuleNodeId,
  createDependencyNodeId,
  compareCodepoints,
} from '@rehan-shashi/timebomb-schema';
import { splitLines, parseJsonValue } from '@rehan-shashi/timebomb-parsers';
import { classifyEnvironment } from '@rehan-shashi/timebomb-core';
import path from 'node:path';
import { Extractor, ExtractorContext, ExtractionResult } from './types.js';

const TS_JS_EXTS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'];
const DTS_EXTS = ['.d.ts', '.d.mts', '.d.cts'];

function isDtsFile(rel: string): boolean {
  return DTS_EXTS.some((ext) => rel.endsWith(ext));
}

function normalizePosix(p: string): string {
  const norm = path.posix.normalize(p.replace(/\\/g, '/'));
  return norm.startsWith('./') ? norm.slice(2) : norm === '.' ? '' : norm;
}

function joinPosix(base: string, rel: string): string {
  if (!base) return normalizePosix(rel);
  return normalizePosix(path.posix.join(base, rel));
}

function stripKnownExt(rel: string): string {
  for (const ext of TS_JS_EXTS) {
    if (rel.endsWith(ext)) return rel.slice(0, -ext.length);
  }
  return rel.replace(/\.[^/.]+$/, '');
}

function mapJsExtToTsCandidates(rel: string): string[] {
  if (rel.endsWith('.js')) {
    const base = rel.slice(0, -3);
    return [`${base}.ts`, `${base}.tsx`];
  }
  if (rel.endsWith('.jsx')) {
    return [`${rel.slice(0, -4)}.tsx`, `${rel.slice(0, -4)}.ts`];
  }
  if (rel.endsWith('.mjs')) return [`${rel.slice(0, -4)}.mts`];
  if (rel.endsWith('.cjs')) return [`${rel.slice(0, -4)}.cts`];
  return [];
}

interface TsConfigPathsEntry {
  baseDir: string;
  pattern: string;
  targets: string[];
}

interface WorkspacePkgInfo {
  dir: string;
  name?: string;
  exports?: unknown;
  imports?: Record<string, unknown>;
  main?: string;
}

function pickExportTarget(target: unknown): string | undefined {
  if (typeof target === 'string') return target;
  if (target && typeof target === 'object' && !Array.isArray(target)) {
    const rec = target as Record<string, unknown>;
    for (const key of ['import', 'node', 'default', 'require', 'browser', 'types']) {
      if (rec[key] !== undefined) {
        const picked = pickExportTarget(rec[key]);
        if (picked) return picked;
      }
    }
  }
  if (Array.isArray(target)) {
    for (const item of target) {
      const picked = pickExportTarget(item);
      if (picked) return picked;
    }
  }
  return undefined;
}

function hasOnlyTypeSpecifiers(clause: string): boolean {
  const trimmed = clause.trim();
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) {
    // Handles patterns like "Foo, { type Bar }" -> has runtime default binding
    const braceIdx = trimmed.indexOf('{');
    if (braceIdx > 0) {
      const beforeBrace = trimmed.slice(0, braceIdx).replace(/,/g, '').trim();
      if (beforeBrace.length > 0) return false;
    } else {
      return false;
    }
  }
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start === -1 || end <= start) return false;
  const inner = trimmed.slice(start + 1, end).trim();
  if (!inner) return false;
  const parts = inner
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return false;
  return parts.every((p) => p.startsWith('type ') || p.startsWith('type\t'));
}

export class ImportsExtractor implements Extractor {
  public readonly name = 'imports';

  public extract(context: ExtractorContext): ExtractionResult {
    const nodes: Node[] = [];
    const edges: Edge[] = [];
    const diagnostics: Diagnostic[] = [];
    const fileByRelPath = new Map<string, string>();
    const runtimeFileByRelPath = new Map<string, string>();
    const pyByDottedName = new Map<string, string>();
    const tsConfigPaths: TsConfigPathsEntry[] = [];
    const tsConfigBaseDirs: string[] = [];
    const workspacePkgs: WorkspacePkgInfo[] = [];
    const rawJsonByPath = new Map<string, Record<string, unknown>>();
    const maxLineLength = context.config?.limits?.maxLineLength ?? 20000;

    // Sort files deterministically for resolution precedence
    const sortedFiles = [...context.files].sort((a, b) =>
      compareCodepoints(a.relativePath ?? a.path, b.relativePath ?? b.path),
    );

    // Index all source files and collect JSON configs
    for (const file of sortedFiles) {
      const rel = normalizePosix(file.relativePath ?? file.path);
      const modNodeId = createModuleNodeId(file.path);
      fileByRelPath.set(rel, modNodeId);

      if (!isDtsFile(rel)) {
        runtimeFileByRelPath.set(rel, modNodeId);
        const noExt = stripKnownExt(rel);
        if (!runtimeFileByRelPath.has(noExt)) {
          runtimeFileByRelPath.set(noExt, modNodeId);
        }
      }

      if (rel.endsWith('.py')) {
        const dotted = rel.slice(0, -3).replace(/\//g, '.');
        if (rel.endsWith('/__init__.py') || rel === '__init__.py') {
          const pkgDotted =
            rel === '__init__.py' ? '' : rel.slice(0, -'/__init__.py'.length).replace(/\//g, '.');
          if (pkgDotted) {
            pyByDottedName.set(pkgDotted, modNodeId);
          }
        } else {
          pyByDottedName.set(dotted, modNodeId);
        }
      }

      nodes.push({
        id: modNodeId,
        type: 'module',
        label: rel,
        location: { file: file.path, startLine: 1, endLine: splitLines(file.content).lines.length },
        env: classifyEnvironment(rel, context.config?.envRules),
      });

      if (rel === 'package.json' || rel.endsWith('/package.json')) {
        const parsed = parseJsonValue(file.content, file.path);
        if (parsed.value && typeof parsed.value === 'object' && !Array.isArray(parsed.value)) {
          const pkg = parsed.value as Record<string, unknown>;
          const pkgDir = path.posix.dirname(rel) === '.' ? '' : path.posix.dirname(rel);
          workspacePkgs.push({
            dir: pkgDir,
            name: typeof pkg.name === 'string' ? pkg.name : undefined,
            exports: pkg.exports,
            imports:
              pkg.imports && typeof pkg.imports === 'object' && !Array.isArray(pkg.imports)
                ? (pkg.imports as Record<string, unknown>)
                : undefined,
            main: typeof pkg.main === 'string' ? pkg.main : undefined,
          });

          const engines = pkg.engines as Record<string, unknown> | undefined;
          if (engines && typeof engines.node === 'string') {
            const depNodeId = createDependencyNodeId('node', file.path);
            nodes.push({
              id: depNodeId,
              type: 'dependency',
              label: `node (${engines.node})`,
              location: { file: file.path, startLine: 1, endLine: 1 },
              env: 'prod',
            });
            edges.push({
              from: modNodeId,
              to: depNodeId,
              kind: 'requires',
              confidence: 'static-exact',
              evidence: {
                file: file.path,
                line: 1,
                snippetRef: `"node": "${engines.node}"`,
                description: `Package requires Node.js runtime ${engines.node}`,
              },
              fallback: 'none',
            });
          }
        }
      } else if (
        rel === 'tsconfig.json' ||
        rel.endsWith('/tsconfig.json') ||
        /^tsconfig\.[^/]+\.json$/.test(path.posix.basename(rel))
      ) {
        const parsed = parseJsonValue(file.content, file.path);
        if (parsed.value && typeof parsed.value === 'object' && !Array.isArray(parsed.value)) {
          rawJsonByPath.set(rel, parsed.value as Record<string, unknown>);
        }
      }
    }

    // Build tsconfig baseUrl and paths entries (resolving single-level extends when present)
    for (const [rel, json] of rawJsonByPath.entries()) {
      const tsDir = path.posix.dirname(rel) === '.' ? '' : path.posix.dirname(rel);
      let compilerOpts = (json.compilerOptions as Record<string, unknown> | undefined) ?? {};
      if (typeof json.extends === 'string') {
        const extPath = joinPosix(tsDir, json.extends);
        const extJson = rawJsonByPath.get(extPath) ?? rawJsonByPath.get(`${extPath}.json`);
        if (extJson && typeof extJson.compilerOptions === 'object' && extJson.compilerOptions) {
          compilerOpts = {
            ...(extJson.compilerOptions as Record<string, unknown>),
            ...compilerOpts,
          };
        }
      }

      const baseUrl = typeof compilerOpts.baseUrl === 'string' ? compilerOpts.baseUrl : undefined;
      const baseDir = baseUrl ? joinPosix(tsDir, baseUrl) : tsDir;
      if (baseUrl !== undefined && !tsConfigBaseDirs.includes(baseDir)) {
        tsConfigBaseDirs.push(baseDir);
      }

      if (
        compilerOpts.paths &&
        typeof compilerOpts.paths === 'object' &&
        !Array.isArray(compilerOpts.paths)
      ) {
        const pathsObj = compilerOpts.paths as Record<string, unknown>;
        for (const [pattern, rawTargets] of Object.entries(pathsObj).sort(([a], [b]) =>
          compareCodepoints(a, b),
        )) {
          if (Array.isArray(rawTargets)) {
            const targets = rawTargets.filter((t): t is string => typeof t === 'string');
            if (targets.length > 0) {
              tsConfigPaths.push({ baseDir, pattern, targets });
            }
          }
        }
      }
    }

    const resolveTsTarget = (candidate: string): string | undefined => {
      const clean = normalizePosix(candidate);
      if (!clean) return undefined;
      const direct = runtimeFileByRelPath.get(clean);
      if (direct) return direct;
      for (const ext of TS_JS_EXTS) {
        const withExt = runtimeFileByRelPath.get(`${clean}${ext}`);
        if (withExt) return withExt;
      }
      for (const ext of TS_JS_EXTS) {
        const idx = runtimeFileByRelPath.get(`${clean}/index${ext}`);
        if (idx) return idx;
      }
      for (const mapped of mapJsExtToTsCandidates(clean)) {
        const hit = runtimeFileByRelPath.get(mapped);
        if (hit) return hit;
      }
      return undefined;
    };

    const resolveAliasOrPkg = (fileRel: string, specifier: string): string | undefined => {
      // 1. Subpath imports ("#...") from nearest package.json
      if (specifier.startsWith('#')) {
        const sortedPkgs = [...workspacePkgs].sort((a, b) => b.dir.length - a.dir.length);
        for (const pkg of sortedPkgs) {
          if (!pkg.dir || fileRel.startsWith(`${pkg.dir}/`)) {
            const impMap = pkg.imports;
            if (impMap && impMap[specifier] !== undefined) {
              const target = pickExportTarget(impMap[specifier]);
              if (target) {
                const resolved = resolveTsTarget(joinPosix(pkg.dir, target));
                if (resolved) return resolved;
              }
            }
          }
        }
      }

      // 2. tsconfig paths
      for (const entry of tsConfigPaths) {
        const starIdx = entry.pattern.indexOf('*');
        if (starIdx === -1) {
          if (specifier === entry.pattern) {
            for (const t of entry.targets) {
              const resolved = resolveTsTarget(joinPosix(entry.baseDir, t));
              if (resolved) return resolved;
            }
          }
        } else {
          const prefix = entry.pattern.slice(0, starIdx);
          const suffix = entry.pattern.slice(starIdx + 1);
          if (specifier.startsWith(prefix) && specifier.endsWith(suffix)) {
            const matched = specifier.slice(prefix.length, specifier.length - suffix.length);
            for (const t of entry.targets) {
              const candidate = t.replace('*', matched);
              const resolved = resolveTsTarget(joinPosix(entry.baseDir, candidate));
              if (resolved) return resolved;
            }
          }
        }
      }

      // 3. tsconfig baseUrl non-relative lookup
      for (const baseDir of tsConfigBaseDirs) {
        const resolved = resolveTsTarget(joinPosix(baseDir, specifier));
        if (resolved) return resolved;
      }

      // 4. Workspace package name / exports
      for (const pkg of workspacePkgs) {
        if (!pkg.name) continue;
        if (specifier === pkg.name || specifier.startsWith(`${pkg.name}/`)) {
          const subpath =
            specifier === pkg.name ? '.' : `./${specifier.slice(pkg.name.length + 1)}`;
          if (pkg.exports !== undefined) {
            if (typeof pkg.exports === 'string' && subpath === '.') {
              const resolved = resolveTsTarget(joinPosix(pkg.dir, pkg.exports));
              if (resolved) return resolved;
            } else if (
              pkg.exports &&
              typeof pkg.exports === 'object' &&
              !Array.isArray(pkg.exports)
            ) {
              const expObj = pkg.exports as Record<string, unknown>;
              if (expObj[subpath] !== undefined) {
                const picked = pickExportTarget(expObj[subpath]);
                if (picked) {
                  const resolved = resolveTsTarget(joinPosix(pkg.dir, picked));
                  if (resolved) return resolved;
                }
              } else if (subpath === '.' && (expObj.import || expObj.default || expObj.require)) {
                const picked = pickExportTarget(expObj);
                if (picked) {
                  const resolved = resolveTsTarget(joinPosix(pkg.dir, picked));
                  if (resolved) return resolved;
                }
              }
            }
          }
          if (subpath === '.' && pkg.main) {
            const resolved = resolveTsTarget(joinPosix(pkg.dir, pkg.main));
            if (resolved) return resolved;
          } else if (subpath !== '.') {
            const resolved = resolveTsTarget(joinPosix(pkg.dir, subpath));
            if (resolved) return resolved;
          }
        }
      }

      return undefined;
    };

    const resolvePythonTarget = (fileRel: string, rawMod: string): string | undefined => {
      if (rawMod.startsWith('.')) {
        let dotCount = 0;
        while (dotCount < rawMod.length && rawMod[dotCount] === '.') dotCount++;
        const rest = rawMod.slice(dotCount);
        let dir = path.posix.dirname(fileRel);
        if (dir === '.') dir = '';
        for (let up = 1; up < dotCount; up++) {
          dir = path.posix.dirname(dir);
          if (dir === '.') dir = '';
        }
        const subPath = rest ? rest.replace(/\./g, '/') : '';
        const candidates = subPath
          ? [joinPosix(dir, `${subPath}.py`), joinPosix(dir, `${subPath}/__init__.py`)]
          : [joinPosix(dir, '__init__.py')];
        for (const c of candidates) {
          const hit = fileByRelPath.get(c);
          if (hit) return hit;
        }
        return undefined;
      }

      const direct = pyByDottedName.get(rawMod);
      if (direct) return direct;
      return undefined;
    };

    // Anchored/guarded linear-time regexes (only called when fast literal guards succeed)
    const fromSpecRegex =
      /(?:^|[\s;])(?:import|export)\s+([^;'"\n]{0,200}?)\s+from\s+['"]([^'"]+)['"]/g;
    const bareImportRegex = /(?:^|[\s;])import\s+['"]([^'"]+)['"]/g;
    const staticRequireRegex = /\brequire\(\s*['"]([^'"]+)['"]\s*\)/g;
    const staticDynamicImportRegex = /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g;
    const dynImportExprRegex = /\b(?:import|require)\(\s*([^)'"\s][^)]*)\)/g;
    const dynEvalCallRegex = /\b(?:eval|Function)\s*\(/g;

    const pyFromRegex = /^\s*from\s+(\.+[a-zA-Z0-9_.]*|[a-zA-Z0-9_.]+)\s+import\b/;
    const pyImportRegex = /^\s*import\s+([a-zA-Z0-9_.,\s]+)/;
    const pyDynImportRegex = /\b(?:importlib\.import_module|__import__)\(\s*([^)'"\s][^)]*)\)/g;

    for (const file of sortedFiles) {
      const fileRel = normalizePosix(file.relativePath ?? file.path);
      if (isDtsFile(fileRel)) continue;

      const fromModuleId = fileByRelPath.get(fileRel);
      if (!fromModuleId) continue;

      const { lines } = splitLines(file.content);

      if (file.language === 'typescript' || file.language === 'javascript') {
        let unresolvedDynCallCount = 0;
        let firstDynCallLine = 0;

        for (let i = 0; i < lines.length; i++) {
          const line = lines[i] ?? '';
          if (line.length > maxLineLength) continue;
          const trimmed = line.trim();
          if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('*')) continue;

          const lineNum = i + 1;
          const hasImportKw = line.includes('import');
          const hasExportKw = line.includes('export');
          const hasRequireKw = line.includes('require(');

          const extractedSpecifiers: { spec: string; snippet: string }[] = [];

          if (hasImportKw || hasExportKw) {
            fromSpecRegex.lastIndex = 0;
            let m: RegExpExecArray | null;
            while ((m = fromSpecRegex.exec(line)) !== null) {
              const rawStatement = m[0].trim();
              const clause = (m[1] ?? '').trim();
              const spec = m[2];
              if (!spec) continue;
              // Skip import type / export type / type-only specifiers
              if (
                rawStatement.startsWith('import type ') ||
                rawStatement.startsWith('import type{') ||
                rawStatement.startsWith('export type ') ||
                rawStatement.startsWith('export type{') ||
                hasOnlyTypeSpecifiers(clause)
              ) {
                continue;
              }
              extractedSpecifiers.push({ spec, snippet: rawStatement });
            }
          }

          if (hasImportKw) {
            bareImportRegex.lastIndex = 0;
            let m: RegExpExecArray | null;
            while ((m = bareImportRegex.exec(line)) !== null) {
              if (m[1]) extractedSpecifiers.push({ spec: m[1], snippet: m[0].trim() });
            }
          }

          if (hasRequireKw) {
            staticRequireRegex.lastIndex = 0;
            let m: RegExpExecArray | null;
            while ((m = staticRequireRegex.exec(line)) !== null) {
              if (m[1]) extractedSpecifiers.push({ spec: m[1], snippet: m[0] });
            }
          }

          if (line.includes('import(')) {
            staticDynamicImportRegex.lastIndex = 0;
            let m: RegExpExecArray | null;
            while ((m = staticDynamicImportRegex.exec(line)) !== null) {
              if (m[1]) extractedSpecifiers.push({ spec: m[1], snippet: m[0] });
            }
          }

          // Detect unresolved non-literal dynamic import/require
          if (line.includes('import(') || hasRequireKw) {
            dynImportExprRegex.lastIndex = 0;
            let dm: RegExpExecArray | null;
            while ((dm = dynImportExprRegex.exec(line)) !== null) {
              // Avoid matching declaration `function foo(x: import('...'))` or static quotes
              if (!dm[1]?.startsWith('`') || dm[1].includes('${')) {
                diagnostics.push({
                  code: 'UNRESOLVED_DYNAMIC_IMPORT',
                  message: `Non-literal dynamic import/require (${dm[0]}) cannot be statically resolved`,
                  file: fileRel,
                  line: lineNum,
                  severity: 'warning',
                });
              }
            }
          }

          // Detect unresolved dynamic execution calls (eval / new Function)
          if (line.includes('eval(') || line.includes('Function(')) {
            dynEvalCallRegex.lastIndex = 0;
            while (dynEvalCallRegex.exec(line) !== null) {
              unresolvedDynCallCount++;
              if (firstDynCallLine === 0) firstDynCallLine = lineNum;
            }
          }

          for (const { spec, snippet } of extractedSpecifiers) {
            if (spec.startsWith('.')) {
              const fileDir =
                path.posix.dirname(fileRel) === '.' ? '' : path.posix.dirname(fileRel);
              const candidate = joinPosix(fileDir, spec);
              const targetNodeId = resolveTsTarget(candidate);
              if (targetNodeId && targetNodeId !== fromModuleId) {
                edges.push({
                  from: fromModuleId,
                  to: targetNodeId,
                  kind: 'requires',
                  confidence: 'static-heuristic',
                  evidence: {
                    file: fileRel,
                    line: lineNum,
                    snippetRef: snippet,
                    description: `Module imports/re-exports local file ${spec}`,
                  },
                  fallback: 'none',
                });
              }
            } else {
              const aliasTargetId = resolveAliasOrPkg(fileRel, spec);
              if (aliasTargetId && aliasTargetId !== fromModuleId) {
                edges.push({
                  from: fromModuleId,
                  to: aliasTargetId,
                  kind: 'requires',
                  confidence: 'static-heuristic',
                  evidence: {
                    file: fileRel,
                    line: lineNum,
                    snippetRef: snippet,
                    description: `Module resolves alias/workspace import ${spec}`,
                  },
                  fallback: 'none',
                });
              } else {
                const pkgName = spec.startsWith('@')
                  ? spec.split('/').slice(0, 2).join('/')
                  : spec.split('/')[0]!;

                const depNodeId = createDependencyNodeId(pkgName, 'package.json');
                nodes.push({
                  id: depNodeId,
                  type: 'dependency',
                  label: pkgName,
                  location: { file: fileRel, startLine: lineNum, endLine: lineNum },
                  env: 'prod',
                });

                edges.push({
                  from: fromModuleId,
                  to: depNodeId,
                  kind: 'requires',
                  confidence: 'static-heuristic',
                  evidence: {
                    file: fileRel,
                    line: lineNum,
                    snippetRef: snippet,
                    description: `Module imports external dependency ${pkgName}`,
                  },
                  fallback: 'none',
                });
              }
            }
          }
        }

        if (unresolvedDynCallCount > 0) {
          diagnostics.push({
            code: 'UNRESOLVED_DYNAMIC_CALL',
            message: `${unresolvedDynCallCount} unresolved dynamic call(s) (eval/Function) in ${fileRel}`,
            file: fileRel,
            line: firstDynCallLine,
            severity: 'info',
          });
        }
      } else if (file.language === 'python') {
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i] ?? '';
          if (line.length > maxLineLength) continue;
          const trimmed = line.trim();
          if (!trimmed || trimmed.startsWith('#')) continue;
          const lineNum = i + 1;

          // Detect importlib.import_module(var) or __import__(var)
          if (line.includes('import_module(') || line.includes('__import__(')) {
            pyDynImportRegex.lastIndex = 0;
            let dm: RegExpExecArray | null;
            while ((dm = pyDynImportRegex.exec(line)) !== null) {
              diagnostics.push({
                code: 'UNRESOLVED_DYNAMIC_IMPORT',
                message: `Dynamic Python import (${dm[0]}) cannot be statically resolved`,
                file: fileRel,
                line: lineNum,
                severity: 'warning',
              });
            }
          }

          if (!line.includes('import')) continue;

          const fromMatch = pyFromRegex.exec(line);
          if (fromMatch && fromMatch[1]) {
            const rawMod = fromMatch[1];
            const targetModId = resolvePythonTarget(fileRel, rawMod);
            if (targetModId && targetModId !== fromModuleId) {
              edges.push({
                from: fromModuleId,
                to: targetModId,
                kind: 'requires',
                confidence: 'static-heuristic',
                evidence: {
                  file: fileRel,
                  line: lineNum,
                  snippetRef: trimmed,
                  description: `Python module imports local module ${rawMod}`,
                },
                fallback: 'none',
              });
            } else if (!rawMod.startsWith('.')) {
              const depNodeId = createDependencyNodeId(rawMod, 'requirements.txt');
              nodes.push({
                id: depNodeId,
                type: 'dependency',
                label: rawMod,
                location: { file: fileRel, startLine: lineNum, endLine: lineNum },
                env: 'prod',
              });
              edges.push({
                from: fromModuleId,
                to: depNodeId,
                kind: 'requires',
                confidence: 'static-heuristic',
                evidence: {
                  file: fileRel,
                  line: lineNum,
                  snippetRef: trimmed,
                  description: `Python module imports ${rawMod}`,
                },
                fallback: 'none',
              });
            }
            continue;
          }

          const impMatch = pyImportRegex.exec(line);
          if (impMatch && impMatch[1]) {
            const mods = impMatch[1]
              .split(',')
              .map((s) =>
                s
                  .trim()
                  .split(/\s+as\s+/)[0]!
                  .trim(),
              )
              .filter(Boolean);
            for (const rawMod of mods) {
              const targetModId = resolvePythonTarget(fileRel, rawMod);
              if (targetModId && targetModId !== fromModuleId) {
                edges.push({
                  from: fromModuleId,
                  to: targetModId,
                  kind: 'requires',
                  confidence: 'static-heuristic',
                  evidence: {
                    file: fileRel,
                    line: lineNum,
                    snippetRef: trimmed,
                    description: `Python module imports local module ${rawMod}`,
                  },
                  fallback: 'none',
                });
              } else {
                const depNodeId = createDependencyNodeId(rawMod, 'requirements.txt');
                nodes.push({
                  id: depNodeId,
                  type: 'dependency',
                  label: rawMod,
                  location: { file: fileRel, startLine: lineNum, endLine: lineNum },
                  env: 'prod',
                });
                edges.push({
                  from: fromModuleId,
                  to: depNodeId,
                  kind: 'requires',
                  confidence: 'static-heuristic',
                  evidence: {
                    file: fileRel,
                    line: lineNum,
                    snippetRef: trimmed,
                    description: `Python module imports ${rawMod}`,
                  },
                  fallback: 'none',
                });
              }
            }
          }
        }
      }
    }

    return { nodes, edges, diagnostics };
  }
}
