import { Node, Edge, createNodeId } from '@timebomb/schema';
import { Extractor, ExtractorContext, ExtractionResult } from './types.js';

export class EnvExtractor implements Extractor {
  public readonly name = 'env';

  public extract(context: ExtractorContext): ExtractionResult {
    const nodes: Node[] = [];
    const edges: Edge[] = [];
    const envRegex =
      /\b(?:process\.env\.([A-Z0-9_]+)|os\.environ(?:\.get)?\(\s*['"]([A-Z0-9_]+)['"])/g;

    for (const file of context.files) {
      if (
        file.language !== 'typescript' &&
        file.language !== 'javascript' &&
        file.language !== 'python'
      ) {
        continue;
      }

      const lines = file.content.split('\n');

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? '';
        envRegex.lastIndex = 0;
        let match: RegExpExecArray | null;

        while ((match = envRegex.exec(line)) !== null) {
          const varName = match[1] || match[2];
          if (!varName) continue;

          const lineNum = i + 1;
          const rel = file.relativePath ?? file.path;
          const envNodeId = createNodeId('env', file.path, lineNum, varName);
          const moduleNodeId = createNodeId('module', file.path, 1, rel);

          nodes.push({
            id: envNodeId,
            type: 'env',
            label: varName,
            location: { file: file.path, startLine: lineNum, endLine: lineNum },
            env: 'prod',
          });

          edges.push({
            from: moduleNodeId,
            to: envNodeId,
            kind: 'requires',
            confidence: 'static-exact',
            evidence: {
              file: file.path,
              line: lineNum,
              snippetRef: match[0],
              description: `Module reads environment variable ${varName}`,
            },
            fallback: 'none',
          });
        }
      }
    }

    return { nodes, edges };
  }
}
