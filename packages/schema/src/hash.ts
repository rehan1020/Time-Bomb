import { createHash } from 'node:crypto';
import { sanitizeLoneSurrogates } from './serialize.js';

/**
 * Truncation length in hex chars for SHA-256 derived IDs.
 * 64 hex chars = full 256 bits (strictly >= 96 bits required by DET-3/PORT-1).
 */
export const ID_HASH_HEX_LENGTH = 64;

/**
 * Canonicalizes a repository-relative path for deterministic cross-platform IDs:
 * - Replaces lone UTF-16 surrogates with U+FFFD
 * - Applies Unicode NFC normalization (eliminates macOS NFD vs Linux NFC drift)
 * - Converts backslashes to forward slashes
 * - Collapses consecutive slashes and strips leading `./` and trailing `/`
 */
export function canonicalizeRepoPath(filePath: string): string {
  let norm = sanitizeLoneSurrogates(filePath).normalize('NFC').replace(/\\/g, '/');
  while (norm.includes('//')) {
    norm = norm.replace(/\/\//g, '/');
  }
  while (norm.startsWith('./')) {
    norm = norm.slice(2);
  }
  if (norm.length > 1 && norm.endsWith('/')) {
    norm = norm.slice(0, -1);
  }
  return norm;
}

/**
 * Escapes control characters (`\n`, `\r`, `\t`, C0/C1) and lone surrogates in a path
 * for safe diagnostic/evidence display while preserving identity semantics.
 */
export function sanitizePathForDisplay(filePath: string): string {
  const safe = sanitizeLoneSurrogates(filePath);
  let out = '';
  for (let i = 0; i < safe.length; i++) {
    const ch = safe[i]!;
    const code = safe.charCodeAt(i);
    if (ch === '\n') out += '\\n';
    else if (ch === '\r') out += '\\r';
    else if (ch === '\t') out += '\\t';
    else if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) {
      out += `\\x${code.toString(16).padStart(2, '0')}`;
    } else {
      out += ch;
    }
  }
  return out;
}

const WINDOWS_RESERVED_BASENAMES = new Set([
  'CON',
  'PRN',
  'AUX',
  'NUL',
  'COM1',
  'COM2',
  'COM3',
  'COM4',
  'COM5',
  'COM6',
  'COM7',
  'COM8',
  'COM9',
  'LPT1',
  'LPT2',
  'LPT3',
  'LPT4',
  'LPT5',
  'LPT6',
  'LPT7',
  'LPT8',
  'LPT9',
]);

export interface PathPortabilityIssue {
  kind:
    | 'windows_reserved_name'
    | 'trailing_dot_or_space'
    | 'control_char'
    | 'exceeds_260_chars'
    | 'leading_dash'
    | 'drive_letter_prefix';
  detail: string;
}

/**
 * Inspects a repo-relative path for cross-OS portability edge cases
 * (reserved names, trailing dots/spaces, control chars, >260 length, leading dash).
 */
export function analyzeRepoPathPortability(relPath: string): PathPortabilityIssue[] {
  const issues: PathPortabilityIssue[] = [];
  if (/^[A-Za-z]:/.test(relPath)) {
    issues.push({
      kind: 'drive_letter_prefix',
      detail: 'Path begins with a Windows drive letter prefix',
    });
  }
  if (relPath.length > 260) {
    issues.push({
      kind: 'exceeds_260_chars',
      detail: `Path length (${relPath.length}) exceeds legacy MAX_PATH 260 characters`,
    });
  }
  for (let i = 0; i < relPath.length; i++) {
    const code = relPath.charCodeAt(i);
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) {
      issues.push({
        kind: 'control_char',
        detail: `Path contains control character 0x${code.toString(16).padStart(2, '0')}`,
      });
      break;
    }
  }
  const segments = relPath.replace(/\\/g, '/').split('/').filter(Boolean);
  for (const seg of segments) {
    if (seg.startsWith('-')) {
      issues.push({
        kind: 'leading_dash',
        detail: `Path segment "${sanitizePathForDisplay(seg)}" begins with '-'`,
      });
    }
    if (seg.endsWith('.') || seg.endsWith(' ')) {
      issues.push({
        kind: 'trailing_dot_or_space',
        detail: `Path segment "${sanitizePathForDisplay(seg)}" ends with a dot or space`,
      });
    }
    const baseNoExt = (seg.split('.')[0] ?? '').toUpperCase();
    if (WINDOWS_RESERVED_BASENAMES.has(baseNoExt)) {
      issues.push({
        kind: 'windows_reserved_name',
        detail: `Path segment "${sanitizePathForDisplay(seg)}" uses Windows reserved name "${baseNoExt}"`,
      });
    }
  }
  return issues;
}

/**
 * In-run hash collision registry for verifying that two distinct canonical preimages
 * never map to the same derived entity ID.
 */
export class IdCollisionRegistry {
  private readonly seen = new Map<string, string>();
  public readonly collisions: Array<{ id: string; keyA: string; keyB: string }> = [];

  public register(id: string, canonicalKey: string): boolean {
    const existing = this.seen.get(id);
    if (existing !== undefined && existing !== canonicalKey) {
      this.collisions.push({ id, keyA: existing, keyB: canonicalKey });
      return true;
    }
    if (existing === undefined) {
      this.seen.set(id, canonicalKey);
    }
    return false;
  }
}

/**
 * Computes a deterministic SHA-256 hex hash from input parts (256-bit / 64 hex chars >= 96 bits).
 */
export function computeStableHash(...parts: Array<string | number | undefined | null>): string {
  const hash = createHash('sha256');
  for (const part of parts) {
    hash.update(sanitizeLoneSurrogates(String(part ?? '')));
    hash.update('\0');
  }
  return hash.digest('hex').slice(0, ID_HASH_HEX_LENGTH);
}

/**
 * Creates a stable deterministic Node ID.
 * Format: `node_<sha256(type, canonicalFile, startLine, label)>`
 */
export function createNodeId(
  type: string,
  file: string,
  startLine: number,
  label?: string,
): string {
  const normalizedFile = canonicalizeRepoPath(file);
  const hash = computeStableHash(type, normalizedFile, startLine, label ?? '');
  return `node_${hash}`;
}

/**
 * Creates a stable deterministic Edge ID.
 * Format: `edge_<sha256(from, to, kind, canonicalEvidenceFile, evidenceLine)>`
 */
export function createEdgeId(
  from: string,
  to: string,
  kind: string,
  evidenceFile: string,
  evidenceLine: number,
): string {
  const normalizedFile = canonicalizeRepoPath(evidenceFile);
  const hash = computeStableHash(from, to, kind, normalizedFile, evidenceLine);
  return `edge_${hash}`;
}

/**
 * Creates a stable deterministic Finding ID.
 * Format: `find_<sha256(detectorId, nodeId, canonicalEvidenceFile, evidenceLine, detonatesAt)>`
 */
export function createFindingId(
  detectorId: string,
  nodeId: string,
  evidenceFile: string,
  evidenceLine: number,
  detonatesAt?: string | null,
): string {
  const normalizedFile = canonicalizeRepoPath(evidenceFile);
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
  return canonicalizeRepoPath(filePath);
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
