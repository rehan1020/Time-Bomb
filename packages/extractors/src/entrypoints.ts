import { Node, Edge, createEndpointNodeId, createModuleNodeId } from '@timebomb/schema';
import { splitLines } from '@timebomb/parsers';
import { Extractor, ExtractorContext, ExtractionResult } from './types.js';

export class EntrypointsExtractor implements Extractor {
  public readonly name = 'entrypoints';

  public extract(context: ExtractorContext): ExtractionResult {
    const nodes: Node[] = [];
    const edges: Edge[] = [];
    const maxLineLength = context.config?.limits?.maxLineLength ?? 20000;
    const routeRegex = /(?:app|router)\.(get|post|put|delete|patch)\s*\(\s*['"]([^'"]+)['"]/i;
    const pyRouteRegex = /@(?:app|router)\.(?:route|get|post)\s*\(\s*['"]([^'"]+)['"]/i;

    for (const file of context.files) {
      if (
        file.language !== 'typescript' &&
        file.language !== 'javascript' &&
        file.language !== 'python'
      ) {
        continue;
      }

      const { lines } = splitLines(file.content);

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? '';
        if (line.length > maxLineLength) continue;
        const match = line.match(routeRegex) || line.match(pyRouteRegex);

        if (match) {
          const lineNum = i + 1;
          const method = match[1]?.toUpperCase() ?? 'GET';
          const routePath = match[2] || match[1] || '/';
          const endpointLabel = `${method} ${routePath}`;
          const rel = file.relativePath ?? file.path;
          const endpointNodeId = createEndpointNodeId(file.path, lineNum, endpointLabel);
          const moduleNodeId = createModuleNodeId(file.path);

          nodes.push({
            id: endpointNodeId,
            type: 'endpoint',
            label: endpointLabel,
            location: { file: file.path, startLine: lineNum, endLine: lineNum },
            env: 'prod',
            meta: { method, route: routePath },
          });

          // Endpoint -> Module handler edge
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

    return { nodes, edges };
  }
}
