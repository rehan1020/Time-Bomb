import fs from 'node:fs';
import path from 'node:path';
import { parseDocument, LineCounter, isSeq, isMap } from 'yaml';
import {
  EdgeKind,
  EdgeConfidence,
  EdgeFallback,
  EdgeEvidence,
  Environment,
} from '@timebomb/schema';

export interface EnvRule {
  pattern: string;
  env: Environment;
}

export interface ScanLimits {
  maxFileSizeKb: number;
  maxFiles: number;
  maxTotalBytes?: number;
  maxLineLength?: number;
  maxLinesPerFile?: number;
  maxNodes?: number;
  maxEdges?: number;
}

export interface DetectorConfig {
  minConfidence: 'exact' | 'heuristic';
  failOn: 'critical' | 'high' | 'medium' | 'low' | 'none';
  disabled: string[];
  includeExperimental?: boolean;
}

export interface DeclaredEdgeConfig {
  from: string;
  to: string;
  kind: EdgeKind;
  confidence?: EdgeConfidence;
  evidence?: EdgeEvidence;
  fallback?: EdgeFallback;
}

export interface TimebombConfig {
  version: string;
  repoRef?: string;
  horizonDays?: number;
  eolStaleDays?: number;
  maxLineLength?: number;
  respectGitignore?: boolean;
  skipGenerated?: boolean;
  envRules?: EnvRule[];
  limits: ScanLimits;
  ignore: string[];
  detectors: DetectorConfig;
  declaredEdges: DeclaredEdgeConfig[];
}

export const DEFAULT_TIMEBOMB_CONFIG: TimebombConfig = {
  version: '1.0',
  horizonDays: 730,
  eolStaleDays: 30,
  respectGitignore: false,
  skipGenerated: true,
  envRules: [],
  limits: {
    maxFileSizeKb: 1024,
    maxFiles: 10000,
    maxTotalBytes: 50 * 1024 * 1024,
    maxLineLength: 20000,
    maxLinesPerFile: 100000,
    maxNodes: 100000,
    maxEdges: 250000,
  },
  ignore: [
    '**/node_modules/**',
    '**/.git/**',
    '**/.turbo/**',
    '**/.venv/**',
    '**/venv/**',
    '**/__pycache__/**',
    '**/target/**',
    '**/.gradle/**',
    '**/.next/**',
    '**/.nuxt/**',
    '**/coverage/**',
    '**/.cache/**',
    '**/site-packages/**',
    '**/.terraform/**',
    '**/Pods/**',
    '**/dist/**',
    '**/build/**',
    '**/*.min.js',
    '**/*.bundle.js',
    '**/timebomb.graph.json',
    '**/timebomb.sarif',
    '**/expected/**',
  ],
  detectors: {
    minConfidence: 'heuristic',
    failOn: 'critical',
    disabled: [],
    includeExperimental: false,
  },
  declaredEdges: [],
};

/**
 * Loads configuration from .timebomb.yml or .timebomb.yaml in the specified path,
 * or merges with default configuration.
 */
export function loadTimebombConfig(targetPath: string): TimebombConfig {
  let configFilePath: string | null = null;

  if (fs.existsSync(targetPath)) {
    const stat = fs.statSync(targetPath);
    if (stat.isFile()) {
      configFilePath = targetPath;
    } else if (stat.isDirectory()) {
      const candidates = [
        path.join(targetPath, '.timebomb.yml'),
        path.join(targetPath, '.timebomb.yaml'),
        path.join(targetPath, '.timebomb.example.yml'),
      ];
      for (const candidate of candidates) {
        if (fs.existsSync(candidate)) {
          configFilePath = candidate;
          break;
        }
      }
    }
  }

  if (!configFilePath) {
    return DEFAULT_TIMEBOMB_CONFIG;
  }

  try {
    const raw = fs.readFileSync(configFilePath, 'utf-8');
    const lc = new LineCounter();
    const doc = parseDocument(raw, { lineCounter: lc });
    const parsed = (doc.toJSON() ?? {}) as Partial<TimebombConfig>;

    const declaredEdgesNode = doc.get('declaredEdges');
    const declaredEdges: DeclaredEdgeConfig[] = [];

    const targetDir =
      fs.existsSync(targetPath) && fs.statSync(targetPath).isDirectory()
        ? targetPath
        : path.dirname(targetPath);
    const relConfigFile = path.isAbsolute(configFilePath)
      ? path.relative(targetDir, configFilePath).replace(/\\/g, '/') ||
        path.basename(configFilePath)
      : configFilePath.replace(/\\/g, '/');

    if (isSeq(declaredEdgesNode)) {
      for (const item of declaredEdgesNode.items) {
        if (isMap(item)) {
          const startLine = item.range ? lc.linePos(item.range[0]).line : 1;
          const json = item.toJSON() as DeclaredEdgeConfig;
          declaredEdges.push({
            ...json,
            confidence: json.confidence ?? 'declared',
            evidence: {
              file: json.evidence?.file ?? relConfigFile,
              line: json.evidence?.line ?? startLine,
              endLine: json.evidence?.endLine,
              description: json.evidence?.description ?? 'Declared dependency from configuration',
            },
            fallback: json.fallback ?? 'none',
          });
        }
      }
    }

    const finalDeclaredEdges =
      declaredEdges.length > 0
        ? declaredEdges
        : Array.isArray(parsed.declaredEdges)
          ? (parsed.declaredEdges as DeclaredEdgeConfig[]).map((e) => ({
              ...e,
              confidence: e.confidence ?? 'declared',
              evidence: {
                file: e.evidence?.file ?? relConfigFile,
                line: e.evidence?.line ?? 1,
                endLine: e.evidence?.endLine,
                description: e.evidence?.description ?? 'Declared dependency from configuration',
              },
              fallback: e.fallback ?? 'none',
            }))
          : DEFAULT_TIMEBOMB_CONFIG.declaredEdges;

    const maxLineLength =
      parsed.maxLineLength ??
      parsed.limits?.maxLineLength ??
      DEFAULT_TIMEBOMB_CONFIG.limits.maxLineLength;

    return {
      version: parsed.version ?? DEFAULT_TIMEBOMB_CONFIG.version,
      repoRef: parsed.repoRef,
      horizonDays:
        typeof parsed.horizonDays === 'number' && parsed.horizonDays >= 0
          ? Math.floor(parsed.horizonDays)
          : DEFAULT_TIMEBOMB_CONFIG.horizonDays,
      eolStaleDays:
        typeof parsed.eolStaleDays === 'number' && parsed.eolStaleDays >= 0
          ? Math.floor(parsed.eolStaleDays)
          : DEFAULT_TIMEBOMB_CONFIG.eolStaleDays,
      maxLineLength,
      respectGitignore: parsed.respectGitignore ?? DEFAULT_TIMEBOMB_CONFIG.respectGitignore,
      skipGenerated: parsed.skipGenerated ?? DEFAULT_TIMEBOMB_CONFIG.skipGenerated,
      envRules: Array.isArray(parsed.envRules) ? parsed.envRules : DEFAULT_TIMEBOMB_CONFIG.envRules,
      limits: {
        ...DEFAULT_TIMEBOMB_CONFIG.limits,
        ...(parsed.limits ?? {}),
        maxLineLength,
      },
      ignore: Array.isArray(parsed.ignore)
        ? [...DEFAULT_TIMEBOMB_CONFIG.ignore, ...parsed.ignore]
        : DEFAULT_TIMEBOMB_CONFIG.ignore,
      detectors: {
        ...DEFAULT_TIMEBOMB_CONFIG.detectors,
        ...(parsed.detectors ?? {}),
      },
      declaredEdges: finalDeclaredEdges,
    };
  } catch (err) {
    console.warn(`[Config] Failed to parse config file at ${configFilePath}, using defaults:`, err);
    return DEFAULT_TIMEBOMB_CONFIG;
  }
}
