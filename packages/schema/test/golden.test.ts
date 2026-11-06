import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  validateGraph,
  validateReport,
  validateNode,
  validateEdge,
  validateFinding,
  validateImpact,
} from '../src/index.js';

const FIXTURES_DIR = path.resolve(__dirname, '../../../fixtures/wp1-schema');

describe('Golden Schema Fixtures', () => {
  it('validates golden valid-graph.json', () => {
    const raw = fs.readFileSync(path.join(FIXTURES_DIR, 'valid-graph.json'), 'utf-8');
    const data = JSON.parse(raw);
    const result = validateGraph(data);
    expect(result.success).toBe(true);
  });

  it('validates golden valid-report.json', () => {
    const raw = fs.readFileSync(path.join(FIXTURES_DIR, 'valid-report.json'), 'utf-8');
    const data = JSON.parse(raw);
    const result = validateReport(data);
    expect(result.success).toBe(true);
  });

  it('rejects golden invalid-node-type.json with proper error', () => {
    const raw = fs.readFileSync(path.join(FIXTURES_DIR, 'invalid-node-type.json'), 'utf-8');
    const data = JSON.parse(raw);
    const result = validateNode(data);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.errors.some((e) => e.path.includes('type'))).toBe(true);
    }
  });

  it('rejects golden invalid-edge-missing-evidence.json with evidence error', () => {
    const raw = fs.readFileSync(
      path.join(FIXTURES_DIR, 'invalid-edge-missing-evidence.json'),
      'utf-8',
    );
    const data = JSON.parse(raw);
    const result = validateEdge(data);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.errors.some((e) => e.path.includes('evidence'))).toBe(true);
    }
  });

  it('rejects golden invalid-finding-no-evidence.json with evidence array error', () => {
    const raw = fs.readFileSync(
      path.join(FIXTURES_DIR, 'invalid-finding-no-evidence.json'),
      'utf-8',
    );
    const data = JSON.parse(raw);
    const result = validateFinding(data);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.errors.some((e) => e.path.includes('evidence'))).toBe(true);
    }
  });

  it('rejects golden invalid-impact-missing-lower-bound.json with lowerBound error', () => {
    const raw = fs.readFileSync(
      path.join(FIXTURES_DIR, 'invalid-impact-missing-lower-bound.json'),
      'utf-8',
    );
    const data = JSON.parse(raw);
    const result = validateImpact(data);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.errors.some((e) => e.path.includes('lowerBound'))).toBe(true);
    }
  });

  it('rejects golden invalid-edge-kind.json with kind error', () => {
    const raw = fs.readFileSync(path.join(FIXTURES_DIR, 'invalid-edge-kind.json'), 'utf-8');
    const data = JSON.parse(raw);
    const result = validateEdge(data);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.errors.some((e) => e.path.includes('kind'))).toBe(true);
    }
  });
});
