import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { runPipeline } from '../packages/cli/src/pipeline.js';
import { CertExpiryDetector } from '../packages/detectors/src/tb-cert-001/index.js';
import { DockerExtractor } from '../packages/extractors/src/docker.js';
import { ComposeExtractor } from '../packages/extractors/src/compose.js';
import { parseFile } from '../packages/parsers/src/parse.js';
import { TimebombClock } from '../packages/core/src/clock.js';
import { DEFAULT_TIMEBOMB_CONFIG } from '../packages/core/src/config.js';
import { scoreFinding } from '../packages/scoring/src/index.js';
import {
  createCertNodeId,
  createImageNodeId,
  createModuleNodeId,
  createServiceNodeId,
  createEndpointNodeId,
} from '../packages/schema/src/hash.js';

const CASCADE_BASIC_DIR = path.resolve(__dirname, '../fixtures/cascade-basic');
const CASCADE_OPTIONAL_DIR = path.resolve(__dirname, '../fixtures/cascade-optional');
const CASCADE_OBSERVES_DIR = path.resolve(__dirname, '../fixtures/cascade-observes');
const CASCADE_UNRESOLVED_DIR = path.resolve(__dirname, '../fixtures/cascade-unresolved');

describe('Phase R3: Cascade and Graph Linkage', () => {
  const clockNow = '2026-12-10T00:00:00.000Z';

  it('linkage-ids: detector and extractor emit identical node IDs for the same cert', () => {
    const certPath = 'certs/server.crt';
    const pem = `-----BEGIN CERTIFICATE-----
MIIDHTCCAgWgAwIBAgIUZwSbZy+CN0uSJtKvKEPoMOaDI9gwDQYJKoZIhvcNAQEL
BQAwHjEcMBoGA1UEAwwTY2FzY2FkZS5leGFtcGxlLmNvbTAeFw0yNjExMDkwNzA1
MTNaFw0yNjEyMDkwNzA1MTNaMB4xHDAaBgNVBAMME2Nhc2NhZGUuZXhhbXBsZS5j
b20wggEiMA0GCSqGSIb3DQEBAQUAA4IBDwAwggEKAoIBAQCeRx02BCZdNVRXJQG9
wJj+nzoKlPG8Xdolb9qGulfYU5EGQ4YzXLoIS5EiaLd6ic0kNbu0tl9qdc8It0Aa
RXxUUzyk8twhbQTa/6+jUvcrJJMJeK+Y71sISJdb0ilzqaY0wK2/NG80dvWLXfFh
Qz7KVxNQWvzSvtEYbJiJHGwihYPi/zYYq2RgWf7MSiFCyaQa8KZSIGGUUVLHppxm
UuMfvBQ4DA2XZhG/EB5MnzCKGrj5r6UzoxcmyXv+6sm4SARzdCvO9lN3aDpKGeNv
64IONthBOlcSD/yTEIflWg20AHYSlHqAqiDxJdKDxAeQOBfSkqCTOYIr+vv8MtW5
lF/zAgMBAAGjUzBRMB0GA1UdDgQWBBTwV5+lMBr0L5tvvfy6ADgYtDx4OTAfBgNV
HSMEGDAWgBTwV5+lMBr0L5tvvfy6ADgYtDx4OTAPBgNVHRMBAf8EBTADAQH/MA0G
CSqGSIb3DQEBCwUAA4IBAQA9ZWM97tsJkn6yxyoVKS+A76WH6HmJ4/+HpX2AQgMl
w9lRXGsJ8saFjjqTn7GBKsfUwGqlJwd9zEtr0APa3+uXBWNIimodzxCt5OqNfQFR
So/5kjMgVDbgnxvpeYEHE0vmuS6OFVwV9CkF2mul59CW4QnIeIYHqzpTFlH093ie
de7kpRx/DKA3+4ugVgc1gIrA+zi0fUuUtx/dAKN1nHuLR99mmqY2Wvy5pYw6xhkQ
xicd3Gdj1rJhc4XfaDj0nzgo0V5buy2+RJiqJ4lwyHN9z8hGVQPyUPNYNbBhwa66
c+nYNNA4V+dD3I8gOMfH/9hAD2l+akBg/c1c1mO61DW3
-----END CERTIFICATE-----`;

    const certFile = parseFile(certPath, pem, { relativePath: certPath });
    const dockerfile = parseFile(
      'Dockerfile',
      'FROM node:20-alpine\nCOPY certs/server.crt /etc/ssl/certs/server.crt\n',
      { relativePath: 'Dockerfile' },
    );

    const clock = new TimebombClock(clockNow);
    const detector = new CertExpiryDetector();
    const findings = detector.detect({
      files: [certFile],
      clock,
      config: DEFAULT_TIMEBOMB_CONFIG,
    });

    expect(findings.length).toBe(1);
    const detectorNodeId = findings[0]!.nodeId;

    const dockerExtractor = new DockerExtractor();
    const extractResult = dockerExtractor.extract({
      files: [certFile, dockerfile],
      config: DEFAULT_TIMEBOMB_CONFIG,
    });

    const certNode = extractResult.nodes.find((n) => n.type === 'cert');
    expect(certNode).toBeDefined();
    expect(certNode!.id).toBe(detectorNodeId);
    expect(detectorNodeId).toBe(createCertNodeId(certPath, 0));
  });

  it('compose-evidence-lines: no compose-derived node or edge has line 1 unless key is on line 1', () => {
    const composeContent = `version: '3.8'
services:
  web:
    image: nginx:alpine
    ports:
      - "80:80"
  api:
    image: node:20
    depends_on:
      - web
`;
    const file = parseFile('docker-compose.yml', composeContent, {
      relativePath: 'docker-compose.yml',
    });
    const extractor = new ComposeExtractor();
    const result = extractor.extract({
      files: [file],
      config: DEFAULT_TIMEBOMB_CONFIG,
    });

    const webServiceNode = result.nodes.find((n) => n.label === 'web');
    expect(webServiceNode).toBeDefined();
    expect(webServiceNode!.location.startLine).toBe(3);

    const apiServiceNode = result.nodes.find((n) => n.label === 'api');
    expect(apiServiceNode).toBeDefined();
    expect(apiServiceNode!.location.startLine).toBe(7);

    const dependsOnEdge = result.edges.find((e) => e.evidence.description?.includes('depends_on'));
    expect(dependsOnEdge).toBeDefined();
    expect(dependsOnEdge!.evidence.line).toBeGreaterThan(1);
  });

  it('cascade-golden: full cascade propagates cert finding to image, service, and endpoint', async () => {
    const result = await runPipeline({
      repoPath: CASCADE_BASIC_DIR,
      now: clockNow,
    });

    expect(result.report.findings.length).toBeGreaterThan(0);
    const certFinding = result.report.findings.find((f) => f.detectorId === 'TB-CERT-001');
    expect(certFinding).toBeDefined();

    const certImpact = result.report.impacts?.find((imp) => imp.findingId === certFinding!.id);
    expect(certImpact).toBeDefined();

    // Must reach image, service, module, and endpoint
    expect(certImpact!.hardReach).toBeGreaterThanOrEqual(3);
    expect(certImpact!.entryPoints.length).toBeGreaterThanOrEqual(1);

    // Path must include endpoint -> ... -> cert
    expect(certImpact!.paths.length).toBeGreaterThan(0);
    const primaryPath = certImpact!.paths[0]!;
    expect(primaryPath.nodes.length).toBeGreaterThanOrEqual(4);

    // Verify all path edges have non-empty evidence
    for (const edge of primaryPath.edges) {
      expect(edge.evidence.file).toBeTruthy();
      expect(edge.evidence.line).toBeGreaterThan(0);
    }
  });

  it('optional-endpoint-degraded-only: endpoint is strictly in degradedReach, excluded from hardReach, and failure-mode factor strictly lowers rank score', async () => {
    // 1. Run pipeline on cascade-basic (unguarded)
    const basicResult = await runPipeline({
      repoPath: CASCADE_BASIC_DIR,
      now: clockNow,
    });
    const basicCertFinding = basicResult.report.findings.find(
      (f) => f.detectorId === 'TB-CERT-001',
    )!;
    const basicImpact = basicResult.report.impacts?.find(
      (imp) => imp.findingId === basicCertFinding.id,
    )!;
    const basicNode = basicResult.graphStore.getNode(basicCertFinding.nodeId)!;
    const basicScore = scoreFinding(
      basicCertFinding,
      basicImpact,
      basicNode,
      basicResult.graphStore,
    );

    // 2. Run pipeline on cascade-optional (guarded with try/catch)
    const optResult = await runPipeline({
      repoPath: CASCADE_OPTIONAL_DIR,
      now: clockNow,
    });
    const optCertFinding = optResult.report.findings.find((f) => f.detectorId === 'TB-CERT-001')!;
    const optImpact = optResult.report.impacts?.find((imp) => imp.findingId === optCertFinding.id)!;
    const optNode = optResult.graphStore.getNode(optCertFinding.nodeId)!;
    const optScore = scoreFinding(optCertFinding, optImpact, optNode, optResult.graphStore);

    // 3. Verify degraded reach semantics (LOWER-1)
    expect(optImpact.degradedReach).toBe(1);
    expect(optImpact.hardReach).toBe(3); // 3 downstream nodes (image, service, module), origin cert excluded, endpoint in degradedReach
    expect(basicImpact.hardReach).toBe(4); // 4 downstream nodes (image, service, module, endpoint), origin cert excluded

    // Endpoint is present in optImpact.entryPoints reachable only via optional edge
    expect(optImpact.entryPoints.length).toBe(1);
    const optEndpointNode = optResult.graphStore.getNode(optImpact.entryPoints[0]!);
    expect(optEndpointNode?.type).toBe('endpoint');

    // 4. Verify failure-mode factor strictly lowers rank score below unguarded finding (CONF-1 / R6 / Fact T5)
    expect(optScore.failureModeFactor).toBe(0.5);
    expect(basicScore.failureModeFactor).toBe(1.0);
    expect(optScore.failureModeFactor).toBeLessThan(basicScore.failureModeFactor);
    expect(optScore.finalScore).toBeLessThan(basicScore.finalScore);
  });

  it('cascade-unresolved: COPY of nonexistent path creates unresolved node with heuristic confidence', async () => {
    const unresResult = await runPipeline({
      repoPath: CASCADE_UNRESOLVED_DIR,
      now: clockNow,
    });

    const allNodes = unresResult.graphStore.getAllNodes();
    const unresolvedNode = allNodes.find((n) => n.meta?.unresolved === true);
    expect(unresolvedNode).toBeDefined();

    const allEdges = unresResult.graphStore.getAllEdges();
    const unresolvedEdge = allEdges.find(
      (e) => e.to === unresolvedNode!.id || e.from === unresolvedNode!.id,
    );
    expect(unresolvedEdge).toBeDefined();
    expect(unresolvedEdge!.confidence).toBe('static-heuristic');
  });
});
