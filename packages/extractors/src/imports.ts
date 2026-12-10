import { Node, Edge, createModuleNodeId, createDependencyNodeId } from '@timebomb/schema';
import { splitLines } from '@timebomb/parsers';
import { classifyEnvironment } from '@timebomb/core';
import path from 'node:path';
import { Extractor, ExtractorContext, ExtractionResult } from './types.js';

export class ImportsExtractor implements Extractor {
  public readonly name = 'imports';

  public extract(context: ExtractorContext): ExtractionResult {
    const nodes: Node[] = [];
    const edges: Edge[] = [];
    const fileByRelPath = new Map<string, string>();
    const maxLineLength = context.config?.limits?.maxLineLength ?? 20000;

    // Index all source files
    for (const file of context.files) {
      const rel = file.relativePath ?? file.path;
      const modNodeId = createModuleNodeId(file.path);
      fileByRelPath.set(rel, modNodeId);
      // Strip extensions for flexible matching
      const noExt = rel.replace(/\.[^/.]+$/, '');
      fileByRelPath.set(noExt, modNodeId);

      nodes.push({
        id: modNodeId,
        type: 'module',
        label: rel,
        location: { file: file.path, startLine: 1, endLine: splitLines(file.content).lines.length },
        env: classifyEnvironment(rel, context.config?.envRules),
      });

      // Extract package.json runtime and dependencies
      if (file.path.endsWith('package.json')) {
        try {
          const pkg = JSON.parse(file.content) as {
            engines?: { node?: string };
            dependencies?: Record<string, string>;
            devDependencies?: Record<string, string>;
          };
          if (pkg.engines?.node) {
            const depNodeId = createDependencyNodeId('node', file.path);
            nodes.push({
              id: depNodeId,
              type: 'dependency',
              label: `node (${pkg.engines.node})`,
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
                snippetRef: `"node": "${pkg.engines.node}"`,
                description: `Package requires Node.js runtime ${pkg.engines.node}`,
              },
              fallback: 'none',
            });
          }
        } catch {
          // Ignore JSON parse errors softly
        }
      }
    }

    const tsJsImportRegex =
      /(?:import\s+(?:[\w*\s{},]+from\s+)?['"]([^'"]+)['"]|require\(\s*['"]([^'"]+)['"]\s*\))/g;
    const pyImportRegex = /(?:from\s+([a-zA-Z0-9_.]+)\s+import|import\s+([a-zA-Z0-9_.]+))/g;

    for (const file of context.files) {
      const fileRel = file.relativePath ?? file.path;
      const fromModuleId = fileByRelPath.get(fileRel);
      if (!fromModuleId) continue;

      const { lines } = splitLines(file.content);

      if (file.language === 'typescript' || file.language === 'javascript') {
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i] ?? '';
          if (line.length > maxLineLength) continue;
          tsJsImportRegex.lastIndex = 0;
          let match: RegExpExecArray | null;

          while ((match = tsJsImportRegex.exec(line)) !== null) {
            const importSpecifier = match[1] || match[2];
            if (!importSpecifier) continue;

            const lineNum = i + 1;

            // Relative import
            if (importSpecifier.startsWith('.')) {
              const fileDir = path.dirname(fileRel);
              const targetRel = path
                .normalize(path.join(fileDir, importSpecifier))
                .replace(/\\/g, '/');
              const targetNoExt = targetRel.replace(/\.[^/.]+$/, '');

              const targetNodeId = fileByRelPath.get(targetRel) || fileByRelPath.get(targetNoExt);
              if (targetNodeId && targetNodeId !== fromModuleId) {
                edges.push({
                  from: fromModuleId,
                  to: targetNodeId,
                  kind: 'requires',
                  confidence: 'static-heuristic',
                  evidence: {
                    file: file.path,
                    line: lineNum,
                    snippetRef: match[0],
                    description: `Module imports local file ${importSpecifier}`,
                  },
                  fallback: 'none',
                });
              }
            } else {
              // External package dependency
              const pkgName = importSpecifier.startsWith('@')
                ? importSpecifier.split('/').slice(0, 2).join('/')
                : importSpecifier.split('/')[0]!;

              const depNodeId = createDependencyNodeId(pkgName, 'package.json');
              nodes.push({
                id: depNodeId,
                type: 'dependency',
                label: pkgName,
                location: { file: file.path, startLine: lineNum, endLine: lineNum },
                env: 'prod',
              });

              edges.push({
                from: fromModuleId,
                to: depNodeId,
                kind: 'requires',
                confidence: 'static-heuristic',
                evidence: {
                  file: file.path,
                  line: lineNum,
                  snippetRef: match[0],
                  description: `Module imports external dependency ${pkgName}`,
                },
                fallback: 'none',
              });
            }
          }
        }
      } else if (file.language === 'python') {
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i] ?? '';
          if (line.length > maxLineLength) continue;
          pyImportRegex.lastIndex = 0;
          let match: RegExpExecArray | null;

          while ((match = pyImportRegex.exec(line)) !== null) {
            const rawMod = match[1] || match[2];
            if (!rawMod) continue;

            const lineNum = i + 1;
            const depNodeId = createDependencyNodeId(rawMod, 'requirements.txt');
            nodes.push({
              id: depNodeId,
              type: 'dependency',
              label: rawMod,
              location: { file: file.path, startLine: lineNum, endLine: lineNum },
              env: 'prod',
            });

            edges.push({
              from: fromModuleId,
              to: depNodeId,
              kind: 'requires',
              confidence: 'static-heuristic',
              evidence: {
                file: file.path,
                line: lineNum,
                snippetRef: match[0],
                description: `Python module imports ${rawMod}`,
              },
              fallback: 'none',
            });
          }
        }
      }
    }

    return { nodes, edges };
  }
}
