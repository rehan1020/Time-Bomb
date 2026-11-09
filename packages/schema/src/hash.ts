import { createHash } from 'node:crypto';

/**
 * Computes a deterministic SHA-256 hex hash from input parts.
 */
export function computeStableHash(...parts: Array<string | number | undefined | null>): string {
  const hash = createHash('sha256');
  for (const part of parts) {
    hash.update(String(part ?? ''));
    hash.update('\0');
  }
  return hash.digest('hex');
}

/**
 * Creates a stable deterministic Node ID.
 * Format: `node_<sha256(type, file, startLine, label)>`
 */
export function createNodeId(
  type: string,
  file: string,
  startLine: number,
  label?: string,
): string {
  // Normalize file path separators to forward slash and strip leading ./ for cross-platform determinism
  const normalizedFile = file.replace(/\\/g, '/').replace(/^\.\//, '');
  const hash = computeStableHash(type, normalizedFile, startLine, label ?? '');
  return `node_${hash}`;
}

/**
 * Creates a stable deterministic Edge ID.
 * Format: `edge_<sha256(from, to, kind, evidenceFile, evidenceLine)>`
 */
export function createEdgeId(
  from: string,
  to: string,
  kind: string,
  evidenceFile: string,
  evidenceLine: number,
): string {
  const normalizedFile = evidenceFile.replace(/\\/g, '/').replace(/^\.\//, '');
  const hash = computeStableHash(from, to, kind, normalizedFile, evidenceLine);
  return `edge_${hash}`;
}

/**
 * Creates a stable deterministic Finding ID.
 * Format: `find_<sha256(detectorId, nodeId, evidenceFile, evidenceLine, detonatesAt)>`
 */
export function createFindingId(
  detectorId: string,
  nodeId: string,
  evidenceFile: string,
  evidenceLine: number,
  detonatesAt?: string | null,
): string {
  const normalizedFile = evidenceFile.replace(/\\/g, '/').replace(/^\.\//, '');
  const hash = computeStableHash(
    detectorId,
    nodeId,
    normalizedFile,
    evidenceLine,
    detonatesAt ?? '',
  );
  return `find_${hash}`;
}

/**
 * Normalizes a file path for deterministic cross-platform hashing.
 */
export function normalizePath(filePath: string): string {
  return filePath.replace(/\\/g, '/').replace(/^\.\//, '');
}

/**
 * Canonical Node ID helpers (Phase R3).
 * Shared across detectors and extractors to prevent identity mismatches.
 */

export function createCertNodeId(relFile: string, index: number = 0): string {
  const norm = normalizePath(relFile);
  return createNodeId('cert', norm, index, norm);
}

export function createKeyNodeId(relFile: string, index: number = 0): string {
  const norm = normalizePath(relFile);
  return createNodeId('key', norm, index, norm);
}

export function createImageNodeId(imageRef: string, declaringFile: string): string {
  const normFile = normalizePath(declaringFile);
  const normRef = imageRef.trim();
  return createNodeId('image', normFile, 1, normRef);
}

export function createModuleNodeId(relFile: string): string {
  const norm = normalizePath(relFile);
  return createNodeId('module', norm, 1, norm);
}

export function createServiceNodeId(composeFile: string, serviceName: string): string {
  const normFile = normalizePath(composeFile);
  return createNodeId('service', normFile, 1, serviceName.trim());
}

export function createEndpointNodeId(relFile: string, line: number, methodRoute: string): string {
  const norm = normalizePath(relFile);
  return createNodeId('endpoint', norm, line, methodRoute.trim());
}

export function createEnvNodeId(varName: string, declaringFile: string): string {
  const normFile = normalizePath(declaringFile);
  return createNodeId('env', normFile, 1, varName.trim());
}

export function createWorkflowNodeId(file: string, workflowName: string): string {
  const normFile = normalizePath(file);
  return createNodeId('workflow', normFile, 1, workflowName.trim());
}

export function createJobNodeId(file: string, jobId: string): string {
  const normFile = normalizePath(file);
  return createNodeId('job', normFile, 1, jobId.trim());
}

export function createDependencyNodeId(
  pkgName: string,
  declaringFile: string = 'package.json',
): string {
  const normFile = normalizePath(declaringFile);
  return createNodeId('dependency', normFile, 1, pkgName.trim());
}

export function createActionNodeId(actionRef: string, declaringFile: string): string {
  const normFile = normalizePath(declaringFile);
  return createNodeId('workflow', normFile, 1, actionRef.trim());
}

export function createCronNodeId(declaringFile: string, cronExpr: string): string {
  const normFile = normalizePath(declaringFile);
  return createNodeId('cron', normFile, 1, cronExpr.trim());
}

export function createExternalNodeId(externalRef: string, declaringFile: string): string {
  const normFile = normalizePath(declaringFile);
  return createNodeId('external', normFile, 1, externalRef.trim());
}

export function createK8sManifestNodeId(
  nodeType: string,
  declaringFile: string,
  startLine: number,
  name: string,
): string {
  const normFile = normalizePath(declaringFile);
  return createNodeId(nodeType, normFile, startLine, name.trim());
}

export function createSecretNodeId(
  secretName: string,
  declaringFile: string,
  line: number = 1,
): string {
  const normFile = normalizePath(declaringFile);
  return createNodeId('key', normFile, line, secretName.trim());
}

export function createConfigMapNodeId(
  cmName: string,
  declaringFile: string,
  line: number = 1,
): string {
  const normFile = normalizePath(declaringFile);
  return createNodeId('key', normFile, line, cmName.trim());
}
