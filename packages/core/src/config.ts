import fs from 'node:fs';
import path from 'node:path';
import { parseDocument, LineCounter, isSeq, isMap, isScalar } from 'yaml';
import {
  EdgeKind,
  EdgeConfidence,
  EdgeFallback,
  EdgeEvidence,
  Environment,
} from '@rehan-shashi/timebomb-schema';
import { parseCalendarDate } from './datetime.js';

export class ConfigValidationError extends Error {
  public readonly code: string;
  public readonly exitCode = 2;

  constructor(code: string, message: string) {
    super(`${code}: ${message}`);
    this.name = 'ConfigValidationError';
    this.code = code;
  }
}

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
  failOn: string;
  disabled: string[];
  includeExperimental?: boolean;
  overrides?: Record<string, string>;
}

export interface DeclaredEdgeConfig {
  from: string;
  to: string;
  kind: EdgeKind;
  confidence?: EdgeConfidence;
  evidence?: EdgeEvidence;
  fallback?: EdgeFallback;
}

export interface WaiverConfig {
  findingId?: string;
  detectorId?: string;
  path?: string;
  reason: string;
  owner: string;
  until: string;
  file?: string;
  line?: number;
}

export interface TimebombConfig {
  version: string;
  schemaVersion?: string;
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
  waivers?: WaiverConfig[];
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
  waivers: [],
};

const ALLOWED_TOP_KEYS = new Set([
  'version',
  'schemaVersion',
  'repoRef',
  'horizonDays',
  'eolStaleDays',
  'maxLineLength',
  'respectGitignore',
  'skipGenerated',
  'envRules',
  'limits',
  'ignore',
  'detectors',
  'declaredEdges',
  'waivers',
]);

const ALLOWED_LIMIT_KEYS = new Set([
  'maxFileSizeKb',
  'maxFiles',
  'maxTotalBytes',
  'maxLineLength',
  'maxLinesPerFile',
  'maxNodes',
  'maxEdges',
]);

const ALLOWED_DETECTOR_KEYS = new Set([
  'minConfidence',
  'failOn',
  'disabled',
  'includeExperimental',
  'overrides',
]);

const ALLOWED_WAIVER_KEYS = new Set([
  'findingId',
  'detectorId',
  'path',
  'reason',
  'owner',
  'until',
]);

function applyEnvOverrides(
  base: TimebombConfig,
  env: Record<string, string | undefined>,
): TimebombConfig {
  const result: TimebombConfig = {
    ...base,
    detectors: { ...base.detectors },
    limits: { ...base.limits },
  };

  if (env.TIMEBOMB_REPO_REF !== undefined && env.TIMEBOMB_REPO_REF.trim() !== '') {
    result.repoRef = env.TIMEBOMB_REPO_REF.trim();
  }

  if (env.TIMEBOMB_HORIZON_DAYS !== undefined && env.TIMEBOMB_HORIZON_DAYS.trim() !== '') {
    const num = Number(env.TIMEBOMB_HORIZON_DAYS);
    if (!Number.isInteger(num) || num < 0) {
      throw new ConfigValidationError(
        'TBE-2003',
        `TIMEBOMB_HORIZON_DAYS must be a non-negative integer`,
      );
    }
    result.horizonDays = num;
  }

  if (env.TIMEBOMB_MIN_CONFIDENCE !== undefined && env.TIMEBOMB_MIN_CONFIDENCE.trim() !== '') {
    const val = env.TIMEBOMB_MIN_CONFIDENCE.trim();
    if (val !== 'exact' && val !== 'heuristic') {
      throw new ConfigValidationError(
        'TBE-2003',
        `TIMEBOMB_MIN_CONFIDENCE must be 'exact' or 'heuristic'`,
      );
    }
    result.detectors.minConfidence = val;
  }

  if (env.TIMEBOMB_FAIL_ON !== undefined && env.TIMEBOMB_FAIL_ON.trim() !== '') {
    result.detectors.failOn = env.TIMEBOMB_FAIL_ON.trim();
  }

  if (
    env.TIMEBOMB_INCLUDE_EXPERIMENTAL !== undefined &&
    env.TIMEBOMB_INCLUDE_EXPERIMENTAL.trim() !== ''
  ) {
    const raw = env.TIMEBOMB_INCLUDE_EXPERIMENTAL.trim().toLowerCase();
    if (raw === 'true' || raw === '1') result.detectors.includeExperimental = true;
    else if (raw === 'false' || raw === '0') result.detectors.includeExperimental = false;
    else {
      throw new ConfigValidationError(
        'TBE-2003',
        `TIMEBOMB_INCLUDE_EXPERIMENTAL must be 'true' or 'false'`,
      );
    }
  }

  return result;
}

/**
 * Loads configuration from .timebomb.yml or .timebomb.yaml in the specified path,
 * validates keys strictly with line:column reporting, and merges env overrides + defaults.
 */
export function loadTimebombConfig(
  targetPath: string,
  env: Record<string, string | undefined> = process.env,
  explicitConfigFile = false,
): TimebombConfig {
  let configFilePath: string | null = null;

  if (fs.existsSync(targetPath)) {
    const stat = fs.statSync(targetPath);
    if (stat.isFile()) {
      configFilePath = targetPath;
    } else if (stat.isDirectory()) {
      const candidates = [
        path.join(targetPath, '.timebomb.yml'),
        path.join(targetPath, '.timebomb.yaml'),
      ];
      for (const candidate of candidates) {
        if (fs.existsSync(candidate)) {
          configFilePath = candidate;
          break;
        }
      }
    }
  } else if (explicitConfigFile) {
    throw new ConfigValidationError(
      'TBE-2001',
      `Configuration file not found: ${path.basename(targetPath)}`,
    );
  }

  if (!configFilePath) {
    return applyEnvOverrides(DEFAULT_TIMEBOMB_CONFIG, env);
  }

  const raw = fs.readFileSync(configFilePath, 'utf-8');
  const lc = new LineCounter();
  const doc = parseDocument(raw, { lineCounter: lc });

  const targetDir =
    fs.existsSync(targetPath) && fs.statSync(targetPath).isDirectory()
      ? targetPath
      : path.dirname(targetPath);
  const relConfigFile = path.isAbsolute(configFilePath)
    ? path.relative(targetDir, configFilePath).replace(/\\/g, '/') || path.basename(configFilePath)
    : configFilePath.replace(/\\/g, '/');

  if (doc.errors.length > 0) {
    const e0 = doc.errors[0]!;
    const pos = e0.linePos?.[0] ?? { line: 1, col: 1 };
    throw new ConfigValidationError(
      'TBE-2002',
      `${relConfigFile}:${pos.line}:${pos.col}: Invalid YAML syntax in configuration`,
    );
  }

  if (doc.contents && isMap(doc.contents)) {
    for (const pair of doc.contents.items) {
      if (isScalar(pair.key)) {
        const keyName = String(pair.key.value);
        if (!ALLOWED_TOP_KEYS.has(keyName)) {
          const pos = pair.key.range ? lc.linePos(pair.key.range[0]) : { line: 1, col: 1 };
          throw new ConfigValidationError(
            'TBE-2002',
            `${relConfigFile}:${pos.line}:${pos.col}: Unknown configuration key '${keyName}'`,
          );
        }
      }
    }
  } else if (doc.contents !== null) {
    throw new ConfigValidationError(
      'TBE-2002',
      `${relConfigFile}:1:1: Configuration root must be a YAML mapping`,
    );
  }

  const parsed = (doc.toJSON() ?? {}) as Partial<TimebombConfig>;

  // Validate nested maps
  const limitsNode = doc.get('limits', true);
  if (limitsNode && isMap(limitsNode)) {
    for (const pair of limitsNode.items) {
      if (isScalar(pair.key) && !ALLOWED_LIMIT_KEYS.has(String(pair.key.value))) {
        const pos = pair.key.range ? lc.linePos(pair.key.range[0]) : { line: 1, col: 1 };
        throw new ConfigValidationError(
          'TBE-2002',
          `${relConfigFile}:${pos.line}:${pos.col}: Unknown limits key '${String(pair.key.value)}'`,
        );
      }
    }
  }

  const detectorsNode = doc.get('detectors', true);
  if (detectorsNode && isMap(detectorsNode)) {
    for (const pair of detectorsNode.items) {
      if (isScalar(pair.key) && !ALLOWED_DETECTOR_KEYS.has(String(pair.key.value))) {
        const pos = pair.key.range ? lc.linePos(pair.key.range[0]) : { line: 1, col: 1 };
        throw new ConfigValidationError(
          'TBE-2002',
          `${relConfigFile}:${pos.line}:${pos.col}: Unknown detectors key '${String(pair.key.value)}'`,
        );
      }
    }
  }

  if (
    parsed.horizonDays !== undefined &&
    (typeof parsed.horizonDays !== 'number' || parsed.horizonDays < 0)
  ) {
    throw new ConfigValidationError(
      'TBE-2003',
      `${relConfigFile}: horizonDays must be >= 0 number`,
    );
  }
  if (
    parsed.eolStaleDays !== undefined &&
    (typeof parsed.eolStaleDays !== 'number' || parsed.eolStaleDays < 0)
  ) {
    throw new ConfigValidationError(
      'TBE-2003',
      `${relConfigFile}: eolStaleDays must be >= 0 number`,
    );
  }

  // Parse declared edges with exact source lines
  const declaredEdgesNode = doc.get('declaredEdges');
  const declaredEdges: DeclaredEdgeConfig[] = [];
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

  // Parse and strictly validate waivers
  const waivers: WaiverConfig[] = [];
  const waiversNode = doc.get('waivers');
  if (waiversNode !== undefined) {
    if (!isSeq(waiversNode)) {
      throw new ConfigValidationError('TBE-2005', `${relConfigFile}: 'waivers' must be an array`);
    }
    for (const item of waiversNode.items) {
      if (!isMap(item)) {
        throw new ConfigValidationError('TBE-2005', `${relConfigFile}: waiver entry must be a map`);
      }
      const pos = item.range ? lc.linePos(item.range[0]) : { line: 1, col: 1 };
      for (const pair of item.items) {
        if (isScalar(pair.key) && !ALLOWED_WAIVER_KEYS.has(String(pair.key.value))) {
          throw new ConfigValidationError(
            'TBE-2005',
            `${relConfigFile}:${pos.line}:${pos.col}: Unknown waiver key '${String(pair.key.value)}'`,
          );
        }
      }
      const wJson = item.toJSON() as Partial<WaiverConfig>;
      if (typeof wJson.reason !== 'string' || !wJson.reason.trim()) {
        throw new ConfigValidationError(
          'TBE-2005',
          `${relConfigFile}:${pos.line}:${pos.col}: Waiver missing non-empty 'reason'`,
        );
      }
      if (typeof wJson.owner !== 'string' || !wJson.owner.trim()) {
        throw new ConfigValidationError(
          'TBE-2005',
          `${relConfigFile}:${pos.line}:${pos.col}: Waiver missing non-empty 'owner'`,
        );
      }
      if (typeof wJson.until !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(wJson.until)) {
        throw new ConfigValidationError(
          'TBE-2005',
          `${relConfigFile}:${pos.line}:${pos.col}: Waiver 'until' must be YYYY-MM-DD`,
        );
      }
      const parsedUntil = parseCalendarDate(wJson.until);
      if (!parsedUntil.ok) {
        throw new ConfigValidationError(
          'TBE-2005',
          `${relConfigFile}:${pos.line}:${pos.col}: Invalid waiver 'until' date '${wJson.until}'`,
        );
      }
      if (!wJson.findingId && !wJson.detectorId && !wJson.path) {
        throw new ConfigValidationError(
          'TBE-2005',
          `${relConfigFile}:${pos.line}:${pos.col}: Waiver must specify at least one of findingId, detectorId, or path`,
        );
      }
      waivers.push({
        findingId: wJson.findingId,
        detectorId: wJson.detectorId,
        path: wJson.path?.replace(/\\/g, '/').replace(/^\.\//, ''),
        reason: wJson.reason.trim(),
        owner: wJson.owner.trim(),
        until: wJson.until,
        file: relConfigFile,
        line: pos.line,
      });
    }
  }

  const maxLineLength =
    parsed.maxLineLength ??
    parsed.limits?.maxLineLength ??
    DEFAULT_TIMEBOMB_CONFIG.limits.maxLineLength;

  const merged: TimebombConfig = {
    version: parsed.version ?? parsed.schemaVersion ?? DEFAULT_TIMEBOMB_CONFIG.version,
    schemaVersion: parsed.schemaVersion,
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
    declaredEdges,
    waivers,
  };

  return applyEnvOverrides(merged, env);
}
