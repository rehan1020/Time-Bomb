import { Node, Edge, createEnvNodeId, createModuleNodeId } from '@rehan-shashi/timebomb-schema';
import { splitLines } from '@rehan-shashi/timebomb-parsers';
import { Extractor, ExtractorContext, ExtractionResult } from './types.js';

export class EnvExtractor implements Extractor {
  public readonly name = 'env';

  public extract(context: ExtractorContext): ExtractionResult {
    const nodes: Node[] = [];
    const edges: Edge[] = [];
    const maxLineLength = context.config?.limits?.maxLineLength ?? 20000;
    const jsEnvRegex = /\bprocess\.env(?:\.([A-Z0-9_]+)|\[\s*['"]([A-Z0-9_]+)['"]\s*\])/g;
    const pyEnvRegex = /\bos\.(?:environ(?:\.get)?|getenv)\s*(?:\[\s*|\(\s*)['"]([A-Z0-9_]+)['"]/g;

    for (const file of context.files) {
      const baseName = file.path.split('/').pop()?.toLowerCase() ?? '';

      // Dotenv files (.env, .env.example, .env.local, etc.)
      if (baseName === '.env' || baseName.startsWith('.env.')) {
        const { lines } = splitLines(file.content);
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i]?.trim() ?? '';
          if (!line || line.startsWith('#') || line.length > maxLineLength) continue;
          const kvMatch = line.match(/^(?:export\s+)?([A-Z_][A-Z0-9_]*)\s*=/);
          if (!kvMatch) continue;
          const varName = kvMatch[1]!;
          const envNodeId = createEnvNodeId(varName, file.path);
          nodes.push({
            id: envNodeId,
            type: 'env',
            label: varName,
            location: { file: file.path, startLine: i + 1, endLine: i + 1 },
            env: baseName.includes('example') ? 'dev' : 'prod',
          });
        }
        continue;
      }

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
        const lineNum = i + 1;

        const processVar = (
          varName: string,
          rawMatch: string,
          matchEndIndex: number,
          isPython: boolean,
        ) => {
          const tail = line.slice(matchEndIndex);
          let hasDefault = false;
          if (isPython) {
            // os.getenv("X", "default") or os.environ.get("X", "default") or `or "..."`
            hasDefault = /^\s*,\s*[^)\s]/.test(tail) || /^\s*(?:\]|\))\s+or\s+/.test(tail);
          } else {
            // process.env.X ?? 'd' OR process.env.X || 'd'
            hasDefault = /^\s*(?:\?\?|\|\|)/.test(tail);
          }

          const envNodeId = createEnvNodeId(varName, file.path);
          const moduleNodeId = createModuleNodeId(file.path);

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
            kind: hasDefault ? 'optional' : 'requires',
            confidence: 'static-heuristic',
            evidence: {
              file: file.path,
              line: lineNum,
              snippetRef: rawMatch,
              description: hasDefault
                ? `Module reads environment variable ${varName} with fallback default (soft dependency)`
                : `Module reads required environment variable ${varName}`,
            },
            fallback: 'none',
          });
        };

        jsEnvRegex.lastIndex = 0;
        let match: RegExpExecArray | null;
        while ((match = jsEnvRegex.exec(line)) !== null) {
          const varName = match[1] || match[2];
          if (varName) processVar(varName, match[0], match.index + match[0].length, false);
        }

        if (file.language === 'python') {
          pyEnvRegex.lastIndex = 0;
          while ((match = pyEnvRegex.exec(line)) !== null) {
            const varName = match[1];
            if (varName) processVar(varName, match[0], match.index + match[0].length, true);
          }
        }
      }
    }

    return { nodes, edges };
  }
}
