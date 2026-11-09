import fs from 'node:fs';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { EdgeKind, EdgeConfidence, EdgeFallback, EdgeEvidence } from '@timebomb/schema';

export interface ScanLimits {
  maxFileSizeKb: number;
  maxFiles: number;
  perFileTimeoutMs: number;
}

export interface DetectorConfig {
  minConfidence: 'exact' | 'heuristic';
  failOn: 'critical' | 'high' | 'medium' | 'low' | 'none';
  disabled: string[];
}

export interface DeclaredEdgeConfig {
  from: string;
  to: string;
  kind: EdgeKind;
  confidence: EdgeConfidence;
  evidence: EdgeEvidence;
  fallback: EdgeFallback;
}

export interface TimebombConfig {
  version: string;
  limits: ScanLimits;
  ignore: string[];
  detectors: DetectorConfig;
  declaredEdges: DeclaredEdgeConfig[];
}

export const DEFAULT_TIMEBOMB_CONFIG: TimebombConfig = {
  version: '1.0',
  limits: {
    maxFileSizeKb: 1024,
    maxFiles: 10000,
    perFileTimeoutMs: 5000,
  },
  ignore: [
    '**/node_modules/**',
    '**/.git/**',
    '**/dist/**',
    '**/build/**',
    '**/*.min.js',
    '**/*.bundle.js',
    '**/timebomb.graph.json',
    '**/timebomb.sarif',
  ],
  detectors: {
    minConfidence: 'heuristic',
    failOn: 'critical',
    disabled: [],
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
    const parsed = parseYaml(raw) as Partial<TimebombConfig>;

    return {
      version: parsed.version ?? DEFAULT_TIMEBOMB_CONFIG.version,
      limits: {
        ...DEFAULT_TIMEBOMB_CONFIG.limits,
        ...(parsed.limits ?? {}),
      },
      ignore: Array.isArray(parsed.ignore)
        ? [...DEFAULT_TIMEBOMB_CONFIG.ignore, ...parsed.ignore]
        : DEFAULT_TIMEBOMB_CONFIG.ignore,
      detectors: {
        ...DEFAULT_TIMEBOMB_CONFIG.detectors,
        ...(parsed.detectors ?? {}),
      },
      declaredEdges: Array.isArray(parsed.declaredEdges)
        ? parsed.declaredEdges
        : DEFAULT_TIMEBOMB_CONFIG.declaredEdges,
    };
  } catch (err) {
    console.warn(`[Config] Failed to parse config file at ${configFilePath}, using defaults:`, err);
    return DEFAULT_TIMEBOMB_CONFIG;
  }
}
