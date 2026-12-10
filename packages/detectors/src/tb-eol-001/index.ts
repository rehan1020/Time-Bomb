import {
  Finding,
  createFindingId,
  createImageNodeId,
  createDependencyNodeId,
} from '@timebomb/schema';
import { splitLines } from '@timebomb/parsers';
import { lookupRuntimeEol } from '@timebomb/eol-data';
import { Detector, DetectorContext } from '../types.js';

export class EolDetector implements Detector {
  public readonly id = 'TB-EOL-001';
  public readonly name = 'End-of-Life Runtime / Base Image';
  public readonly defaultConfidence = 'exact' as const;

  public detect(context: DetectorContext): Finding[] {
    const findings: Finding[] = [];

    for (const file of context.files) {
      // 1. Dockerfile base images
      if (file.language === 'dockerfile') {
        const { lines } = splitLines(file.content);
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i]?.trim() ?? '';
          if (line.toUpperCase().startsWith('FROM ')) {
            const match = line.match(/^FROM\s+([a-zA-Z0-9_\-./]+)(?::([a-zA-Z0-9_\-.]+))?/i);
            if (match) {
              const image = match[1] ?? '';
              const tag = match[2] ?? 'latest';

              // Extract product name from image (e.g. "node", "python", "alpine", "ubuntu")
              const product = image.split('/').pop()?.toLowerCase() ?? '';
              const eolInfo = lookupRuntimeEol(product, tag, context.clock.nowIso());

              if (
                eolInfo &&
                (eolInfo.isEol || (eolInfo.daysRemaining !== null && eolInfo.daysRemaining <= 90))
              ) {
                const lineNum = i + 1;
                const nodeId = createImageNodeId(`${image}:${tag}`, file.path);
                const detonatesAt =
                  typeof eolInfo.eolDate === 'string' ? `${eolInfo.eolDate}T00:00:00.000Z` : null;
                const findingId = createFindingId(this.id, nodeId, file.path, lineNum, detonatesAt);

                findings.push({
                  id: findingId,
                  detectorId: this.id,
                  nodeId,
                  detonatesAt,
                  daysRemaining: eolInfo.daysRemaining,
                  severity: eolInfo.isEol ? 'critical' : 'high',
                  confidence: this.defaultConfidence,
                  status:
                    eolInfo.daysRemaining === null
                      ? 'unknown'
                      : eolInfo.isEol
                        ? 'expired'
                        : 'upcoming',
                  evidence: [
                    {
                      file: file.path,
                      startLine: lineNum,
                      endLine: lineNum,
                      snippet: line,
                      message: `Base image ${image}:${tag} (cycle ${eolInfo.cycle}) ${
                        eolInfo.isEol ? 'reached EOL' : 'reaches EOL'
                      } on ${eolInfo.eolDate}`,
                    },
                  ],
                  remediation: {
                    suggestion: `Upgrade ${image}:${tag} to an active supported release cycle.`,
                    docsUrl: 'https://docs.timebomb.dev/detectors/TB-EOL-001',
                  },
                });
              }
            }
          }
        }
      }

      // 2. .nvmrc / .node-version
      if (file.path.endsWith('.nvmrc') || file.path.endsWith('.node-version')) {
        const version = file.content.trim();
        const eolInfo = lookupRuntimeEol('nodejs', version, context.clock.nowIso());
        if (
          eolInfo &&
          (eolInfo.isEol || (eolInfo.daysRemaining !== null && eolInfo.daysRemaining <= 90))
        ) {
          const nodeId = createDependencyNodeId('node', file.path);
          const detonatesAt =
            typeof eolInfo.eolDate === 'string' ? `${eolInfo.eolDate}T00:00:00.000Z` : null;
          const findingId = createFindingId(this.id, nodeId, file.path, 1, detonatesAt);

          findings.push({
            id: findingId,
            detectorId: this.id,
            nodeId,
            detonatesAt,
            daysRemaining: eolInfo.daysRemaining,
            severity: eolInfo.isEol ? 'critical' : 'high',
            confidence: this.defaultConfidence,
            status:
              eolInfo.daysRemaining === null ? 'unknown' : eolInfo.isEol ? 'expired' : 'upcoming',
            evidence: [
              {
                file: file.path,
                startLine: 1,
                endLine: 1,
                snippet: version,
                message: `Node.js ${version} (cycle ${eolInfo.cycle}) ${
                  eolInfo.isEol ? 'reached EOL' : 'reaches EOL'
                } on ${eolInfo.eolDate}`,
              },
            ],
            remediation: {
              suggestion: `Update Node.js version pinned in ${file.path} to an active LTS version.`,
              docsUrl: 'https://docs.timebomb.dev/detectors/TB-EOL-001',
            },
          });
        }
      }

      // 3. package.json engines.node
      if (file.path.endsWith('package.json')) {
        try {
          const pkg = JSON.parse(file.content) as { engines?: { node?: string } };
          if (pkg.engines?.node) {
            const nodeReq = pkg.engines.node;
            const eolInfo = lookupRuntimeEol('nodejs', nodeReq, context.clock.nowIso());
            if (
              eolInfo &&
              (eolInfo.isEol || (eolInfo.daysRemaining !== null && eolInfo.daysRemaining <= 90))
            ) {
              const nodeId = createDependencyNodeId('node', file.path);
              const detonatesAt =
                typeof eolInfo.eolDate === 'string' ? `${eolInfo.eolDate}T00:00:00.000Z` : null;
              const findingId = createFindingId(this.id, nodeId, file.path, 1, detonatesAt);

              findings.push({
                id: findingId,
                detectorId: this.id,
                nodeId,
                detonatesAt,
                daysRemaining: eolInfo.daysRemaining,
                severity: eolInfo.isEol ? 'critical' : 'high',
                confidence: this.defaultConfidence,
                status:
                  eolInfo.daysRemaining === null
                    ? 'unknown'
                    : eolInfo.isEol
                      ? 'expired'
                      : 'upcoming',
                evidence: [
                  {
                    file: file.path,
                    startLine: 1,
                    endLine: 1,
                    snippet: `"node": "${nodeReq}"`,
                    message: `engines.node "${nodeReq}" targets EOL cycle ${eolInfo.cycle}`,
                  },
                ],
                remediation: {
                  suggestion: 'Update engines.node field to an active LTS release.',
                  docsUrl: 'https://docs.timebomb.dev/detectors/TB-EOL-001',
                },
              });
            }
          }
        } catch {
          // Skip malformed package.json softly
        }
      }
    }

    return findings;
  }
}
