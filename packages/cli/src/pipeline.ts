import path from 'node:path';
import {
  walkRepository,
  TimebombClock,
  loadTimebombConfig,
  classifyEnvironment,
  DiskParseCache,
  TimebombConfig,
  type ScannedFile,
} from '@rehan-shashi/timebomb-core';
import { ParsedFile, checkLongLines } from '@rehan-shashi/timebomb-parsers';
import { parseFilesParallelDeterministic } from './workers.js';
import { applySuppressions, loadBaselineIds } from './suppressions.js';
import { runAllDetectors, ALL_DETECTORS, type Detector } from '@rehan-shashi/timebomb-detectors';
import { runAllExtractors } from '@rehan-shashi/timebomb-extractors';
import { GraphStore, calculateImpact } from '@rehan-shashi/timebomb-graph';
import { scoreFinding, calculateChokepoints, ScoreBreakdown } from '@rehan-shashi/timebomb-scoring';
import {
  checkSnapshotStaleness,
  loadDefaultSnapshot,
  type EolSnapshot,
} from '@rehan-shashi/timebomb-eol-data';
import type {
  Report,
  Impact,
  Node,
  NodeType,
  Diagnostic,
  Environment,
} from '@rehan-shashi/timebomb-schema';
import {
  CURRENT_SCHEMA_VERSION,
  createModuleNodeId,
  compareCodepoints,
  canonicalizeRepoPath,
  sanitizePathForDisplay,
  analyzeRepoPathPortability,
  IdCollisionRegistry,
  stableStringify,
} from '@rehan-shashi/timebomb-schema';
import crypto from 'node:crypto';
import {
  redactReport,
  redactGraph,
  capSnippet,
  sanitizeForTerminal,
} from '@rehan-shashi/timebomb-redact';

export interface PipelineOptions {
  repoPath: string;
  repoRef?: string;
  now?: string;
  horizonDays?: number;
  eolSnapshot?: EolSnapshot;
  configPath?: string;
  minConfidence?: 'exact' | 'heuristic';
  includeExperimental?: boolean;
  customDetectors?: Detector[];
  /** Test-only override to inject synthetic or shuffled walked files */
  walkFilesOverride?: ScannedFile[];
  /** Test-only async delay hook (DET-2 slow-machine verification; must never affect outputs) */
  onFileBudgetHook?: (file: ScannedFile) => Promise<void> | void;
  /** Optional external parse cache directory (must be outside repoPath) */
  cacheDir?: string;
  /** Disable disk parse cache even if cacheDir is provided */
  noCache?: boolean;
  /** Number of worker threads for parsing (1 = in-process) */
  workers?: number;
  /** Max graph nodes / edges before deterministic truncation */
  maxGraphNodes?: number;
  maxGraphEdges?: number;
  /** Test-only hook to simulate worker thread failure */
  simulateWorkerFailure?: boolean;
  /** Optional baseline JSON path of accepted findings */
  baselinePath?: string;
}

export interface PipelineResult {
  report: Report;
  graphStore: GraphStore;
  config: TimebombConfig;
  staleSnapshot: boolean;
  findingScores: Map<string, number>;
  findingBreakdowns: Map<string, ScoreBreakdown>;
  diagnostics: Diagnostic[];
}

export function resolveNodeSelector(
  selector: string,
  graphStore: GraphStore,
): { id?: string; diagnostic?: Diagnostic } {
  // 1. Exact node ID match
  if (graphStore.getNode(selector)) {
    return { id: selector };
  }

  // 2. Parse selector syntax: <nodeType>:<repo-relative-path>[#<label>]
  const match = selector.match(/^([a-zA-Z0-9_-]+):([^#]+)(?:#(.*))?$/);
  if (!match) {
    return {
      diagnostic: {
        code: 'DECLARED_EDGE_INVALID_SELECTOR',
        message: `Declared edge selector '${selector}' is not a valid node ID or selector syntax (<nodeType>:<repo-relative-path>[#<label>])`,
        severity: 'error',
      },
    };
  }

  const nodeType = match[1]!;
  const filePath = match[2]!;
  const label = match[3];
  const normalizedPath = filePath.replace(/\\/g, '/').replace(/^\.\//, '').trim();
  const trimmedLabel = label !== undefined ? label.trim() : undefined;

  const allNodes = graphStore.getAllNodes();
  const candidates = allNodes.filter((node) => {
    if (node.type !== nodeType) return false;
    const nodeFile = (node.location.file ?? '').replace(/\\/g, '/').replace(/^\.\//, '');
    if (nodeFile !== normalizedPath) return false;
    if (trimmedLabel !== undefined && trimmedLabel !== '') {
      return node.label === trimmedLabel || node.meta?.serviceName === trimmedLabel;
    }
    return true;
  });

  if (candidates.length === 0) {
    return {
      diagnostic: {
        code: 'DECLARED_EDGE_UNRESOLVED',
        message: `Declared edge selector '${selector}' could not be resolved to any node in the graph`,
        severity: 'warning',
      },
    };
  }

  // Deterministically sort candidates by node.id
  candidates.sort((a, b) => compareCodepoints(a.id, b.id));

  if (candidates.length > 1) {
    return {
      id: candidates[0]!.id,
      diagnostic: {
        code: 'DECLARED_EDGE_AMBIGUOUS',
        message: `Declared edge selector '${selector}' is ambiguous, matched ${candidates.length} nodes (${candidates.map((c) => c.id).join(', ')}). Using first sorted ID.`,
        severity: 'warning',
      },
    };
  }

  return { id: candidates[0]!.id };
}

function inferNodeType(detectorId: string): NodeType {
  if (detectorId.startsWith('TB-CERT')) return 'cert';
  if (detectorId.startsWith('TB-KEY')) return 'key';
  if (detectorId.startsWith('TB-EOL')) return 'dependency';
  if (detectorId.startsWith('TB-CRON')) return 'cron';
  if (detectorId.startsWith('TB-GHA')) return 'workflow';
  return 'module';
}

export async function runPipeline(options: PipelineOptions): Promise<PipelineResult> {
  const repoPath = path.resolve(options.repoPath);
  const clock = new TimebombClock(options.now);
  const config = loadTimebombConfig(options.configPath ?? repoPath, process.env, false);

  // Stage 1: Walk (or use injected override, always sorted by canonical relativePath)
  const walkResult = options.walkFilesOverride
    ? { files: [...options.walkFilesOverride], skipped: [] }
    : await walkRepository(repoPath, config);

  const files = [...walkResult.files].sort((a, b) =>
    compareCodepoints(
      canonicalizeRepoPath(a.relativePath ?? a.path),
      canonicalizeRepoPath(b.relativePath ?? b.path),
    ),
  );

  const eolSnapshot = options.eolSnapshot ?? loadDefaultSnapshot();
  const snapshotId = eolSnapshot.id ?? `eol-snapshot-${eolSnapshot.version}`;
  const configHash = crypto
    .createHash('sha256')
    .update(stableStringify(config), 'utf-8')
    .digest('hex');

  const parseCache =
    options.cacheDir && !options.noCache
      ? new DiskParseCache(options.cacheDir, repoPath)
      : undefined;

  // Stage 2: Parse (deterministic worker pool + optional external content-hash cache)
  const poolRes = await parseFilesParallelDeterministic(files, {
    workers: options.workers,
    maxLines: config.limits.maxLinesPerFile,
    maxBytes: config.limits.maxFileSizeKb * 1024,
    cache: parseCache,
    toolVersion: CURRENT_SCHEMA_VERSION,
    configHash,
    snapshotId,
    onFileBudgetHook: options.onFileBudgetHook,
    simulateWorkerFailure: options.simulateWorkerFailure,
  });

  const analyzedTech = new Set<string>();
  const parsedFiles: ParsedFile[] = poolRes.parsedFiles;
  for (const parsed of parsedFiles) {
    const pfLang = parsed.language;
    if (pfLang === 'javascript' || pfLang === 'typescript' || pfLang === 'python') {
      analyzedTech.add(pfLang);
    } else if (
      pfLang === 'yaml' &&
      /(?:^|\n)kind:\s*(?:Deployment|Service|Ingress|CronJob|Secret|ConfigMap)\b/.test(
        parsed.content,
      )
    ) {
      analyzedTech.add('kubernetes');
    }
  }

  // Stage 3: Detect
  const includeExperimental = Boolean(
    options.includeExperimental ?? config.detectors.includeExperimental,
  );
  const effectiveConfig = {
    ...config,
    detectors: {
      ...config.detectors,
      ...(options.minConfidence ? { minConfidence: options.minConfidence } : {}),
      includeExperimental,
    },
  };

  const diagnostics: Diagnostic[] = [...poolRes.diagnostics];
  const incompleteReasons = new Set<string>();
  if (poolRes.workerFailed) {
    incompleteReasons.add('WORKER_FAILURE');
  }

  // Record deterministic skip, encoding, path collision, and portability diagnostics
  let maxFilesTruncatedCount = 0;
  for (const skipped of walkResult.skipped) {
    if (skipped.reason === 'utf16_encoding') {
      diagnostics.push({
        code: 'FILE_SKIPPED_UTF16',
        message: skipped.details ?? `Skipped UTF-16 file: ${sanitizePathForDisplay(skipped.path)}`,
        file: sanitizePathForDisplay(skipped.path),
        line: 1,
        severity: 'warning',
      });
    } else if (skipped.reason === 'total_bytes_exceeded') {
      incompleteReasons.add('TOTAL_BYTES_EXCEEDED');
      diagnostics.push({
        code: 'TOTAL_BYTES_EXCEEDED',
        message:
          skipped.details ??
          `Skipped file due to repo byte budget: ${sanitizePathForDisplay(skipped.path)}`,
        file: sanitizePathForDisplay(skipped.path),
        line: 1,
        severity: 'warning',
      });
    } else if (skipped.reason === 'max_files_reached') {
      incompleteReasons.add('MAX_FILES_TRUNCATED');
      maxFilesTruncatedCount++;
    } else if (skipped.reason === 'non_regular_file') {
      diagnostics.push({
        code: 'NON_REGULAR_FILE_SKIPPED',
        message:
          skipped.details ?? `Skipped non-regular file: ${sanitizePathForDisplay(skipped.path)}`,
        file: sanitizePathForDisplay(skipped.path),
        line: 1,
        severity: 'warning',
      });
    } else if (skipped.reason === 'unreadable_file') {
      diagnostics.push({
        code: 'UNREADABLE_FILE_SKIPPED',
        message:
          skipped.details ?? `Skipped unreadable file: ${sanitizePathForDisplay(skipped.path)}`,
        file: sanitizePathForDisplay(skipped.path),
        line: 1,
        severity: 'warning',
      });
    } else if (skipped.reason === 'submodule_skipped') {
      diagnostics.push({
        code: 'SUBMODULE_SKIPPED',
        message:
          skipped.details ??
          `Skipped nested repository/submodule: ${sanitizePathForDisplay(skipped.path)}`,
        file: sanitizePathForDisplay(skipped.path),
        line: 1,
        severity: 'info',
      });
    } else if (skipped.reason === 'generated_file') {
      diagnostics.push({
        code: 'GENERATED_FILE_SKIPPED',
        message:
          skipped.details ??
          `Skipped generated/minified file: ${sanitizePathForDisplay(skipped.path)}`,
        file: sanitizePathForDisplay(skipped.path),
        line: 1,
        severity: 'info',
      });
    } else if (skipped.reason === 'symlink_outside_root') {
      diagnostics.push({
        code: 'SYMLINK_OUTSIDE_ROOT',
        message:
          skipped.details ??
          `Skipped symlink pointing outside root: ${sanitizePathForDisplay(skipped.path)}`,
        file: sanitizePathForDisplay(skipped.path),
        line: 1,
        severity: 'warning',
      });
    } else if (skipped.reason === 'symlink_skipped') {
      diagnostics.push({
        code: 'SYMLINK_SKIPPED',
        message:
          skipped.details ?? `Skipped symbolic link: ${sanitizePathForDisplay(skipped.path)}`,
        file: sanitizePathForDisplay(skipped.path),
        line: 1,
        severity: 'info',
      });
    } else if (skipped.reason === 'bare_repository') {
      diagnostics.push({
        code: 'BARE_REPOSITORY',
        message: skipped.details ?? 'Repository appears to be a bare git repository',
        file: sanitizePathForDisplay(skipped.path),
        line: 1,
        severity: 'info',
      });
    } else if (skipped.reason === 'unsupported_cert_container') {
      diagnostics.push({
        code: 'UNSUPPORTED_CERT_CONTAINER',
        message:
          skipped.details ??
          `Unsupported password-protected certificate container: ${sanitizePathForDisplay(skipped.path)}`,
        file: sanitizePathForDisplay(skipped.path),
        line: 1,
        severity: 'warning',
      });
    }
  }

  if (maxFilesTruncatedCount > 0) {
    diagnostics.push({
      code: 'MAX_FILES_TRUNCATED',
      message: `Repository exceeded maxFiles limit (${config.limits.maxFiles}); ${maxFilesTruncatedCount} additional file(s) were truncated deterministically`,
      severity: 'warning',
    });
  }

  const detectedUnanalyzedTech = new Set<string>();
  const fileEnvMap = new Map<string, Environment>();
  const byLowerPath = new Map<string, string[]>();
  const byNfcPath = new Map<string, string[]>();
  for (const file of files) {
    const rawRel = (file.rawRelativePath ?? file.relativePath ?? file.path)
      .replace(/\\/g, '/')
      .replace(/^\.\//, '');
    const nfcRel = canonicalizeRepoPath(rawRel);
    const baseLower = nfcRel.split('/').pop()?.toLowerCase() ?? '';
    fileEnvMap.set(nfcRel, file.envTag ?? classifyEnvironment(nfcRel, config.envRules));
    const lowerRel = nfcRel.toLowerCase();

    // Technology coverage & unsupported-tech diagnostics (R17)
    if (baseLower === 'dockerfile' || baseLower.startsWith('dockerfile.')) {
      analyzedTech.add('docker');
    } else if (/^(?:docker-compose|compose)(?:\.[a-z0-9_-]+)?\.ya?ml$/.test(baseLower)) {
      analyzedTech.add('compose');
    } else if (baseLower === 'chart.yaml' || baseLower === 'chart.yml') {
      analyzedTech.add('helm');
    } else if (lowerRel.includes('.github/workflows')) {
      analyzedTech.add('github-actions');
    } else if (baseLower.endsWith('.tf') || baseLower.endsWith('.tfvars')) {
      detectedUnanalyzedTech.add('terraform');
      diagnostics.push({
        code: 'UNSUPPORTED_TECH_DETECTED',
        message: `terraform-files-present-not-analyzed: ${sanitizePathForDisplay(nfcRel)} (Terraform/HCL resources are out of scope)`,
        file: sanitizePathForDisplay(nfcRel),
        line: 1,
        severity: 'info',
      });
    } else if (baseLower === 'pulumi.yaml' || baseLower === 'pulumi.yml') {
      detectedUnanalyzedTech.add('pulumi');
      diagnostics.push({
        code: 'UNSUPPORTED_TECH_DETECTED',
        message: `Pulumi project manifest ${sanitizePathForDisplay(nfcRel)} is out of scope`,
        file: sanitizePathForDisplay(nfcRel),
        line: 1,
        severity: 'info',
      });
    } else if (baseLower.endsWith('.bicep')) {
      detectedUnanalyzedTech.add('bicep');
      diagnostics.push({
        code: 'UNSUPPORTED_TECH_DETECTED',
        message: `Azure Bicep file ${sanitizePathForDisplay(nfcRel)} is out of scope`,
        file: sanitizePathForDisplay(nfcRel),
        line: 1,
        severity: 'info',
      });
    } else if (baseLower === 'flake.nix' || baseLower.endsWith('.nix')) {
      detectedUnanalyzedTech.add('nix');
      diagnostics.push({
        code: 'UNSUPPORTED_TECH_DETECTED',
        message: `Nix configuration ${sanitizePathForDisplay(nfcRel)} is out of scope`,
        file: sanitizePathForDisplay(nfcRel),
        line: 1,
        severity: 'info',
      });
    } else if (baseLower === 'build.bazel' || baseLower === 'workspace.bazel') {
      detectedUnanalyzedTech.add('bazel');
      diagnostics.push({
        code: 'UNSUPPORTED_TECH_DETECTED',
        message: `Bazel build definition ${sanitizePathForDisplay(nfcRel)} is out of scope`,
        file: sanitizePathForDisplay(nfcRel),
        line: 1,
        severity: 'info',
      });
    } else if (file.content.includes('AWSTemplateFormatVersion')) {
      detectedUnanalyzedTech.add('cloudformation');
      diagnostics.push({
        code: 'UNSUPPORTED_TECH_DETECTED',
        message: `CloudFormation template ${sanitizePathForDisplay(nfcRel)} is out of scope`,
        file: sanitizePathForDisplay(nfcRel),
        line: 1,
        severity: 'info',
      });
    }

    const lowerList = byLowerPath.get(lowerRel) ?? [];
    if (!lowerList.includes(rawRel)) lowerList.push(rawRel);
    byLowerPath.set(lowerRel, lowerList);

    const nfcList = byNfcPath.get(nfcRel) ?? [];
    if (!nfcList.includes(rawRel)) nfcList.push(rawRel);
    byNfcPath.set(nfcRel, nfcList);

    if (file.replacedInvalidUtf8) {
      diagnostics.push({
        code: 'INVALID_UTF8_REPLACED',
        message: `File ${sanitizePathForDisplay(nfcRel)} contained invalid UTF-8 sequences replaced with U+FFFD`,
        file: sanitizePathForDisplay(nfcRel),
        line: 1,
        severity: 'warning',
      });
    }

    for (const issue of analyzeRepoPathPortability(rawRel)) {
      diagnostics.push({
        code: 'PATH_PORTABILITY_WARNING',
        message: `${issue.kind}: ${issue.detail}`,
        file: sanitizePathForDisplay(nfcRel),
        line: 1,
        severity: 'info',
      });
    }
  }

  for (const [, rawList] of [...byLowerPath.entries()].sort(([a], [b]) =>
    compareCodepoints(a, b),
  )) {
    if (rawList.length > 1) {
      const sorted = [...rawList].sort(compareCodepoints).map(sanitizePathForDisplay);
      diagnostics.push({
        code: 'PATH_CASE_COLLISION',
        message: `Case-colliding files detected (unsafe on Windows/macOS checkouts): ${sorted.join(', ')}`,
        file: sorted[0],
        line: 1,
        severity: 'warning',
      });
    }
  }

  for (const [nfcRel, rawList] of [...byNfcPath.entries()].sort(([a], [b]) =>
    compareCodepoints(a, b),
  )) {
    if (rawList.length > 1) {
      const sorted = [...rawList].sort(compareCodepoints).map(sanitizePathForDisplay);
      diagnostics.push({
        code: 'PATH_NORMALIZATION_COLLISION',
        message: `Unicode normalization-colliding paths map to "${sanitizePathForDisplay(nfcRel)}": ${sorted.join(', ')}`,
        file: sanitizePathForDisplay(nfcRel),
        line: 1,
        severity: 'warning',
      });
    }
  }

  const maxLineLength =
    effectiveConfig.limits?.maxLineLength ??
    (effectiveConfig as { maxLineLength?: number }).maxLineLength ??
    20000;

  for (const file of parsedFiles) {
    const longCheck = checkLongLines(file.content, maxLineLength);
    if (longCheck.hasLongLines) {
      diagnostics.push({
        code: 'LINE_TOO_LONG',
        message: `Line ${longCheck.firstLine} exceeds maxLineLength of ${maxLineLength} (${longCheck.skippedCount} line(s) skipped)`,
        file: file.relativePath ?? file.path,
        line: longCheck.firstLine,
        severity: 'warning',
      });
    }
  }

  const activeDetectors = options.customDetectors ?? ALL_DETECTORS;
  const hasExperimental = activeDetectors.some((d) => d.experimental);

  if (hasExperimental && !includeExperimental) {
    diagnostics.push({
      code: 'EXPERIMENTAL_DETECTORS_EXCLUDED',
      message:
        'Experimental detectors were excluded from scan (enable with --include-experimental)',
      severity: 'info',
    });
  }

  const rawFindings = runAllDetectors(
    {
      files: parsedFiles,
      clock,
      config: effectiveConfig,
      diagnostics,
      eolSnapshot,
    },
    activeDetectors,
  );

  // Stage 4: Extract
  const extraction = runAllExtractors({
    files: parsedFiles,
    config,
  });

  // Stage 5: Link
  const graphStore = new GraphStore();
  if (extraction.diagnostics) {
    diagnostics.push(...extraction.diagnostics);
  }

  // Forward file parse error diagnostics (if not already emitted by an extractor)
  // and record affected files for the parse-error-region confidence policy (ADR 007).
  const filesWithParseErrors = new Set<string>();
  const existingDiagKeys = new Set(
    diagnostics.map((d) => `${d.code}|${d.file ?? ''}|${d.line ?? 0}`),
  );
  for (const parsed of parsedFiles) {
    const fileRel = canonicalizeRepoPath(parsed.relativePath ?? parsed.path);
    for (const pd of parsed.diagnostics) {
      if (pd.severity === 'error') {
        filesWithParseErrors.add(fileRel);
        const code =
          parsed.language === 'yaml'
            ? 'YAML_PARSE_ERROR'
            : parsed.language === 'json'
              ? 'JSON_PARSE_ERROR'
              : 'PARSE_ERROR';
        const line = pd.line ?? 1;
        const key = `${code}|${fileRel}|${line}`;
        if (!existingDiagKeys.has(key)) {
          existingDiagKeys.add(key);
          diagnostics.push({
            code,
            message: pd.message,
            file: fileRel,
            line,
            severity: pd.severity,
          });
        }
      }
    }
  }

  for (const node of extraction.nodes) {
    graphStore.addNode(node);
  }
  for (const edge of extraction.edges) {
    graphStore.addEdge(edge);
  }

  // Merge declared edges from config
  if (config.declaredEdges && config.declaredEdges.length > 0) {
    for (const declared of config.declaredEdges) {
      const validKinds = ['requires', 'optional', 'observes'];
      if (!validKinds.includes(declared.kind)) {
        diagnostics.push({
          code: 'DECLARED_EDGE_INVALID_KIND',
          message: `Declared edge has invalid kind '${declared.kind}'. Must be 'requires', 'optional', or 'observes'.`,
          file: declared.evidence?.file,
          line: declared.evidence?.line,
          severity: 'error',
        });
        continue;
      }

      const resolvedFrom = resolveNodeSelector(declared.from, graphStore);
      if (resolvedFrom.diagnostic) {
        diagnostics.push({
          ...resolvedFrom.diagnostic,
          file: declared.evidence?.file,
          line: declared.evidence?.line,
        });
      }

      const resolvedTo = resolveNodeSelector(declared.to, graphStore);
      if (resolvedTo.diagnostic) {
        diagnostics.push({
          ...resolvedTo.diagnostic,
          file: declared.evidence?.file,
          line: declared.evidence?.line,
        });
      }

      if (!resolvedFrom.id || !resolvedTo.id) {
        continue;
      }

      if (resolvedFrom.id === resolvedTo.id) {
        diagnostics.push({
          code: 'DECLARED_EDGE_SELF_LOOP',
          message: `Declared edge creates a self-loop on node '${resolvedFrom.id}'. Edge omitted.`,
          file: declared.evidence?.file,
          line: declared.evidence?.line,
          severity: 'error',
        });
        continue;
      }

      graphStore.addEdge({
        from: resolvedFrom.id,
        to: resolvedTo.id,
        kind: declared.kind,
        confidence: 'declared',
        evidence: {
          file: declared.evidence?.file ?? '.timebomb.yml',
          line: declared.evidence?.line ?? 1,
          endLine: declared.evidence?.endLine,
          description: declared.evidence?.description ?? 'Declared edge in configuration',
        },
        fallback: declared.fallback ?? 'none',
      });
    }
  }

  // Ensure all finding nodes exist in the graph
  let unresolvedFindingsCount = 0;
  for (const finding of rawFindings) {
    if (!graphStore.getNode(finding.nodeId)) {
      unresolvedFindingsCount++;
      const ev = finding.evidence[0];
      diagnostics.push({
        code: 'PIPELINE_UNRESOLVED_FINDING',
        message: `Finding ${finding.id} (${finding.detectorId}) references node ${finding.nodeId} which was not modeled by an extractor`,
        file: ev?.file,
        line: ev?.startLine,
        severity: 'warning',
      });
      const resolvedEnv: Environment = ev?.file
        ? (fileEnvMap.get(canonicalizeRepoPath(ev.file)) ??
          classifyEnvironment(ev.file, config.envRules))
        : 'unknown';
      const virtualNode: Node = {
        id: finding.nodeId,
        type: inferNodeType(finding.detectorId),
        label: capSnippet(ev?.snippet || `${finding.detectorId} trigger`, 80),
        location: {
          file: ev?.file ? sanitizeForTerminal(ev.file) : '',
          startLine: ev?.startLine ?? 1,
          endLine: ev?.endLine ?? 1,
        },
        env: resolvedEnv,
        meta: { detectorId: finding.detectorId, unresolved: true },
      };
      graphStore.addNode(virtualNode);

      // Connect to module node if exists for file with honest static-heuristic confidence
      if (ev?.file) {
        const fileNodeId = createModuleNodeId(ev.file);
        if (graphStore.getNode(fileNodeId)) {
          graphStore.addEdge({
            from: fileNodeId,
            to: virtualNode.id,
            kind: 'requires',
            confidence: 'static-heuristic',
            evidence: {
              file: ev.file,
              line: ev.startLine,
              endLine: ev.endLine,
              description: 'finding attached to enclosing module; node not modeled by an extractor',
            },
            fallback: 'none',
          });
        }
      }
    }
  }

  // Apply deterministic graph size limits (DET-2 / R19)
  const maxNodes = options.maxGraphNodes ?? config.limits.maxNodes ?? 100000;
  const maxEdges = options.maxGraphEdges ?? config.limits.maxEdges ?? 250000;
  const trunc = graphStore.truncateDeterministic(maxNodes, maxEdges);
  if (trunc.truncated) {
    incompleteReasons.add('GRAPH_TRUNCATED');
    diagnostics.push({
      code: 'GRAPH_TRUNCATED',
      message: `Graph exceeded deterministic size caps (maxNodes=${maxNodes}, maxEdges=${maxEdges}); dropped ${trunc.droppedNodes} node(s) and ${trunc.droppedEdges} edge(s)`,
      severity: 'warning',
    });
  }

  const enrichedFindings = rawFindings.map((finding) => {
    const evFile = finding.evidence[0]?.file;
    const normEvFile = evFile ? canonicalizeRepoPath(evFile) : undefined;
    const env: Environment =
      finding.env ??
      (normEvFile
        ? (fileEnvMap.get(normEvFile) ?? classifyEnvironment(evFile!, config.envRules))
        : 'unknown');
    const downgradedConfidence =
      normEvFile && filesWithParseErrors.has(normEvFile) && finding.confidence === 'exact'
        ? 'heuristic'
        : finding.confidence;
    return {
      ...finding,
      confidence: downgradedConfidence,
      env,
    };
  });

  const baselineIds = options.baselinePath ? loadBaselineIds(options.baselinePath) : undefined;
  const { activeFindings, suppressedFindings } = applySuppressions({
    findings: enrichedFindings,
    parsedFiles,
    config,
    clock,
    baselineIds,
    graphStore,
  });

  // Stage 6: Propagate
  const impacts: Impact[] = [];
  const findingScores = new Map<string, number>();
  const findingBreakdowns = new Map<string, ScoreBreakdown>();

  for (const finding of activeFindings) {
    const impact = calculateImpact(finding.nodeId, graphStore, { findingId: finding.id });
    impacts.push(impact);

    const node =
      graphStore.getNode(finding.nodeId) ??
      ({
        id: finding.nodeId,
        type: inferNodeType(finding.detectorId),
        label: finding.detectorId,
        location: { file: finding.evidence[0]?.file ?? '', startLine: 1, endLine: 1 },
        env: finding.env ?? 'unknown',
      } as Node);

    const scoreResult = scoreFinding(finding, impact, node, graphStore);
    findingScores.set(finding.id, scoreResult.finalScore);
    findingBreakdowns.set(finding.id, scoreResult);
  }

  impacts.sort((a, b) =>
    compareCodepoints(a.findingId ?? a.nodeId ?? '', b.findingId ?? b.nodeId ?? ''),
  );

  // Deterministically sort findings by rank:
  // Primary: highest score first
  // Secondary: daysRemaining ascending (earliest detonation first, indefinite/null last)
  // Tertiary: deterministic finding ID
  const sortedFindings = [...activeFindings].sort((a, b) => {
    const scoreA = findingScores.get(a.id) ?? 0;
    const scoreB = findingScores.get(b.id) ?? 0;
    const diff = scoreB - scoreA;
    if (diff !== 0) return diff;
    const timeA = a.daysRemaining ?? Number.MAX_SAFE_INTEGER;
    const timeB = b.daysRemaining ?? Number.MAX_SAFE_INTEGER;
    const timeDiff = timeA - timeB;
    if (timeDiff !== 0) return timeDiff;
    return compareCodepoints(a.id, b.id);
  });

  // Stage 7: Score chokepoints
  const chokepoints = calculateChokepoints(graphStore);

  // Verify in-run ID hash collision absence (DET-3)
  const idRegistry = new IdCollisionRegistry();
  for (const f of sortedFindings) {
    const ev = f.evidence[0];
    idRegistry.register(
      f.id,
      `find:${f.detectorId}:${f.nodeId}:${ev?.file ?? ''}:${ev?.startLine ?? 1}:${f.detonatesAt ?? ''}`,
    );
  }
  for (const c of idRegistry.collisions) {
    diagnostics.push({
      code: 'ID_HASH_COLLISION',
      message: `Hash collision detected for ID ${c.id} between "${c.keyA}" and "${c.keyB}"`,
      severity: 'error',
    });
  }

  // Check EOL snapshot staleness
  const staleness = checkSnapshotStaleness(eolSnapshot, clock.nowDate(), config.eolStaleDays ?? 30);

  // Sort diagnostics deterministically
  diagnostics.sort((a, b) => {
    const c0 = compareCodepoints(a.code, b.code);
    if (c0 !== 0) return c0;
    const c1 = compareCodepoints(a.file ?? '', b.file ?? '');
    if (c1 !== 0) return c1;
    const c2 = (a.line ?? 0) - (b.line ?? 0);
    if (c2 !== 0) return c2;
    return compareCodepoints(a.message, b.message);
  });

  // Stage 8: Formulate Report (apply horizon separation, redaction & sanitization)
  const horizonDays = options.horizonDays ?? config.horizonDays ?? 730;
  const headlineFindings: typeof sortedFindings = [];
  const beyondHorizonFindings: typeof sortedFindings = [];
  for (const f of sortedFindings) {
    const isUpcomingBeyond =
      f.daysRemaining !== null &&
      f.daysRemaining > horizonDays &&
      f.status !== 'expired' &&
      f.status !== 'not-yet-valid' &&
      f.status !== 'already-triggered-cutoff';
    if (isUpcomingBeyond) {
      beyondHorizonFindings.push(f);
    } else {
      headlineFindings.push(f);
    }
  }

  const rawReport: Report = {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    repoRef: options.repoRef ?? config.repoRef ?? 'repository',
    scannedAt: clock.nowIso(),
    clock: {
      now: clock.nowIso(),
      isSimulated: clock.isSimulated(),
    },
    horizonDays,
    eolSnapshot: {
      id: eolSnapshot.id ?? `eol-snapshot-${eolSnapshot.version}`,
      fetchDate: eolSnapshot.fetchDate ?? eolSnapshot.generatedAt,
      checksum: eolSnapshot.checksum,
      stale: staleness.isStale,
    },
    technologyCoverage: {
      analyzed: [...analyzedTech].sort(compareCodepoints),
      detectedUnanalyzed: [...detectedUnanalyzedTech].sort(compareCodepoints),
    },
    findings: headlineFindings,
    suppressedFindings: suppressedFindings.length > 0 ? suppressedFindings : undefined,
    beyondHorizonFindings: beyondHorizonFindings.length > 0 ? beyondHorizonFindings : undefined,
    graphStats: {
      nodeCount: graphStore.getAllNodes().length,
      edgeCount: graphStore.getAllEdges().length,
    },
    chokepoints,
    impacts,
    diagnostics: diagnostics.length > 0 ? diagnostics : undefined,
    incomplete: incompleteReasons.size > 0 ? true : undefined,
    incompleteReasons:
      incompleteReasons.size > 0 ? [...incompleteReasons].sort(compareCodepoints) : undefined,
  };

  const report = redactReport(rawReport);
  // Redact graph store in-place so downstream graph exports never leak secrets
  const redactedGraph = redactGraph(graphStore.toGraph(undefined, clock.nowIso()));
  graphStore.load(redactedGraph);

  return {
    report,
    graphStore,
    config,
    staleSnapshot: staleness.isStale,
    findingScores,
    findingBreakdowns,
    diagnostics: report.diagnostics ?? [],
  };
}
