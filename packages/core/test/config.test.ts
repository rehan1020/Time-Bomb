import { describe, it, expect } from 'vitest';
import { loadTimebombConfig, DEFAULT_TIMEBOMB_CONFIG } from '../src/index.js';
import path from 'node:path';

describe('Config Loader', () => {
  it('returns default config when no config path is given or file absent', () => {
    const config = loadTimebombConfig('/nonexistent/directory');
    expect(config.limits.maxFileSizeKb).toBe(DEFAULT_TIMEBOMB_CONFIG.limits.maxFileSizeKb);
    expect(config.detectors.minConfidence).toBe('heuristic');
  });

  it('loads valid .timebomb.example.yml properly', () => {
    const rootDir = path.resolve(__dirname, '../../../');
    const examplePath = path.join(rootDir, '.timebomb.example.yml');
    const config = loadTimebombConfig(examplePath);

    expect(config.version).toBe('1.0');
    expect(config.limits.maxFileSizeKb).toBe(1024);
    expect(config.limits.maxFiles).toBe(10000);
    expect(config.detectors.failOn).toBe('critical');
    expect(config.declaredEdges.length).toBeGreaterThan(0);
    expect(config.declaredEdges[0]?.kind).toBe('requires');
  });
});
