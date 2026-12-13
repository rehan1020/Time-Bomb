import path from 'node:path';
import {
  Node,
  Edge,
  Diagnostic,
  createEndpointNodeId,
  createModuleNodeId,
} from '@rehan-shashi/timebomb-schema';
import { splitLines } from '@rehan-shashi/timebomb-parsers';
import { Extractor, ExtractorContext, ExtractionResult } from './types.js';

function joinRoutePrefix(prefix: string, route: string): string {
  const cleanP = prefix.replace(/\/+$/, '');
  const cleanR = route.startsWith('/') ? route : `/${route}`;
  if (!cleanP || cleanP === '/') return cleanR;
  const joined = `${cleanP}${cleanR === '/' ? '' : cleanR}`;
  return joined.startsWith('/') ? joined : `/${joined}`;
}

function resolveImportTarget(fromFile: string, spec: string, allFiles: Set<string>): string | null {
  if (!spec.startsWith('.')) return null;
  const baseDir = path.posix.dirname(fromFile);
  const candidateBase = path.posix.normalize(
    baseDir === '.' ? spec : path.posix.join(baseDir, spec),
  );
  const exts = ['', '.ts', '.tsx', '.js', '.jsx', '/index.ts', '/index.js'];
  for (const ext of exts) {
    if (allFiles.has(candidateBase + ext)) return candidateBase + ext;
  }
  const stripped = candidateBase.replace(/\.(js|ts)$/, '');
  for (const ext of ['.ts', '.tsx', '.js', '.jsx']) {
    if (allFiles.has(stripped + ext)) return stripped + ext;
  }
  return null;
}

export class EntrypointsExtractor implements Extractor {
  public readonly name = 'entrypoints';

  public extract(context: ExtractorContext): ExtractionResult {
    const nodes: Node[] = [];
    const edges: Edge[] = [];
    const diagnostics: Diagnostic[] = [];
    const maxLineLength = context.config?.limits?.maxLineLength ?? 20000;
    const allFilePaths = new Set(context.files.map((f) => f.path));

    // Pass 1: Discover mounted Express/Fastify/Koa/Hono router prefixes across modules
    const routerPrefixByFile = new Map<string, string>();
    const importRegex =
      /(?:import\s+(?:\{([^}]+)\}|([A-Za-z0-9_$]+))\s+from\s+['"]([^'"]+)['"]|(?:const|let|var)\s+(?:\{([^}]+)\}|([A-Za-z0-9_$]+))\s*=\s*require\s*\(\s*['"]([^'"]+)['"]\s*\))/g;
    const useMountRegex = /\.use\s*\(\s*['"]([^'"]+)['"]\s*,\s*([A-Za-z0-9_$]+)\s*\)/g;

    for (const file of context.files) {
      if (file.language !== 'typescript' && file.language !== 'javascript') continue;
      const identToFile = new Map<string, string>();
      const { lines } = splitLines(file.content);

      for (const line of lines) {
        if (line.length > maxLineLength) continue;
        if (!line.includes('import') && !line.includes('require(')) continue;
        importRegex.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = importRegex.exec(line)) !== null) {
          const spec = m[3] || m[6] || '';
          const target = resolveImportTarget(file.path, spec, allFilePaths);
          if (!target) continue;
          const named = m[1] || m[4];
          const defIdent = m[2] || m[5];
          if (named) {
            for (const part of named.split(',')) {
              const alias = part
                .trim()
                .split(/\s+as\s+/)
                .pop()
                ?.trim();
              if (alias) identToFile.set(alias, target);
            }
          } else if (defIdent) {
            identToFile.set(defIdent, target);
          }
        }
      }

      for (const line of lines) {
        if (line.length > maxLineLength) continue;
        if (!line.includes('.use(')) continue;
        useMountRegex.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = useMountRegex.exec(line)) !== null) {
          const prefix = m[1]!;
          const ident = m[2]!;
          const targetFile = identToFile.get(ident);
          if (targetFile && !routerPrefixByFile.has(targetFile)) {
            routerPrefixByFile.set(targetFile, prefix);
          }
        }
      }
    }

    const routeRegex =
      /\b(?:app|router|[a-zA-Z_][a-zA-Z0-9_]*Router)\.(get|post|put|delete|patch)\s*\(\s*['"]([^'"]+)['"]/i;
    const pyRouteRegex =
      /@(?:app|router|bp)\.(route|get|post|put|delete|patch)\s*\(\s*['"]([^'"]+)['"]/i;
    const nestControllerRegex = /@Controller\s*\(\s*['"]([^'"]*)['"]\s*\)/;
    const nestMethodRegex = /@(Get|Post|Put|Delete|Patch)\s*\(\s*(?:['"]([^'"]*)['"])?\s*\)/i;
    const nextRouteExportRegex = /export\s+(?:async\s+)?function\s+(GET|POST|PUT|DELETE|PATCH)\b/;

    for (const file of context.files) {
      if (
        file.language !== 'typescript' &&
        file.language !== 'javascript' &&
        file.language !== 'python'
      ) {
        continue;
      }

      const rel = file.relativePath ?? file.path;
      const moduleNodeId = createModuleNodeId(file.path);
      const mountedPrefix = routerPrefixByFile.get(file.path) ?? '';
      const { lines } = splitLines(file.content);

      // Next.js App Router (`app/.../route.ts`) & Pages API (`pages/api/...ts`)
      const isNextAppRoute = /(?:^|\/)app\/(.+)\/route\.(?:t|j)sx?$/.exec(file.path);
      if (isNextAppRoute) {
        const routePath = `/${isNextAppRoute[1]!.replace(/\/$/, '')}`;
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i] ?? '';
          if (line.length > maxLineLength) continue;
          const m = line.match(nextRouteExportRegex);
          if (m) {
            const method = m[1]!.toUpperCase();
            const endpointLabel = `${method} ${routePath}`;
            const lineNum = i + 1;
            const endpointNodeId = createEndpointNodeId(file.path, lineNum, endpointLabel);
            nodes.push({
              id: endpointNodeId,
              type: 'endpoint',
              label: endpointLabel,
              location: { file: file.path, startLine: lineNum, endLine: lineNum },
              env: 'prod',
              meta: { method, route: routePath, framework: 'nextjs' },
            });
            edges.push({
              from: endpointNodeId,
              to: moduleNodeId,
              kind: 'requires',
              confidence: 'static-heuristic',
              evidence: {
                file: file.path,
                line: lineNum,
                snippetRef: m[0],
                description: `Next.js App Router endpoint ${endpointLabel} handled by ${rel}`,
              },
              fallback: 'none',
            });
          }
        }
      }

      // Track NestJS @Controller('prefix')
      let nestPrefix = '';
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? '';
        if (line.length > maxLineLength) continue;
        const lineNum = i + 1;

        const ctrlMatch = line.match(nestControllerRegex);
        if (ctrlMatch) {
          nestPrefix = joinRoutePrefix('/', ctrlMatch[1] ?? '');
          continue;
        }

        const nestMatch = line.match(nestMethodRegex);
        if (nestPrefix !== '' && nestMatch) {
          const method = nestMatch[1]!.toUpperCase();
          const sub = nestMatch[2] ?? '';
          const fullRoute = joinRoutePrefix(nestPrefix, sub || '/');
          const endpointLabel = `${method} ${fullRoute}`;
          const endpointNodeId = createEndpointNodeId(file.path, lineNum, endpointLabel);
          nodes.push({
            id: endpointNodeId,
            type: 'endpoint',
            label: endpointLabel,
            location: { file: file.path, startLine: lineNum, endLine: lineNum },
            env: 'prod',
            meta: { method, route: fullRoute, framework: 'nestjs' },
          });
          edges.push({
            from: endpointNodeId,
            to: moduleNodeId,
            kind: 'requires',
            confidence: 'static-heuristic',
            evidence: {
              file: file.path,
              line: lineNum,
              snippetRef: nestMatch[0],
              description: `NestJS HTTP endpoint ${endpointLabel} handled by ${rel}`,
            },
            fallback: 'none',
          });
          continue;
        }

        const hasRouteCall =
          line.includes('(') && /\.(?:get|post|put|delete|patch|route)\s*\(/i.test(line);
        const match = hasRouteCall ? line.match(routeRegex) || line.match(pyRouteRegex) : null;
        if (match) {
          const rawMethod = match[1]?.toUpperCase() ?? 'GET';
          const method = rawMethod === 'ROUTE' ? 'GET' : rawMethod;
          const rawRoute = match[2] || '/';
          const fullRoute =
            mountedPrefix && /(?:^|\W)(?:router|[a-zA-Z_]\w*Router)\./i.test(line)
              ? joinRoutePrefix(mountedPrefix, rawRoute)
              : rawRoute;
          const endpointLabel = `${method} ${fullRoute}`;
          const endpointNodeId = createEndpointNodeId(file.path, lineNum, endpointLabel);

          nodes.push({
            id: endpointNodeId,
            type: 'endpoint',
            label: endpointLabel,
            location: { file: file.path, startLine: lineNum, endLine: lineNum },
            env: 'prod',
            meta: { method, route: fullRoute },
          });

          edges.push({
            from: endpointNodeId,
            to: moduleNodeId,
            kind: 'requires',
            confidence: 'static-heuristic',
            evidence: {
              file: file.path,
              line: lineNum,
              snippetRef: match[0],
              description: `HTTP endpoint ${endpointLabel} handled by ${rel}`,
            },
            fallback: 'none',
          });
        }
      }
    }

    return { nodes, edges, diagnostics };
  }
}
