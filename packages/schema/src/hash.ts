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
