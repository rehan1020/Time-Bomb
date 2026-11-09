import { describe, it, expect } from 'vitest';
import { EntrypointsExtractor } from '../packages/extractors/src/entrypoints.js';
import { EnvExtractor } from '../packages/extractors/src/env.js';
import { ImportsExtractor } from '../packages/extractors/src/imports.js';
import { DockerExtractor } from '../packages/extractors/src/docker.js';
import { CronDetector } from '../packages/detectors/src/tb-cron-001/index.js';
import { TodoDetector } from '../packages/detectors/src/tb-todo-001/index.js';
import { parseFile } from '../packages/parsers/src/parse.js';
import { TimebombClock } from '../packages/core/src/clock.js';
import { DEFAULT_TIMEBOMB_CONFIG } from '../packages/core/src/config.js';

describe('Phase R4 Acceptance: Honest Confidence & Parser Robustness', () => {
  const clock = new TimebombClock('2026-03-01T00:00:00.000Z');
  const baseContext = (files: ReturnType<typeof parseFile>[]) => ({
    files,
    clock,
    config: DEFAULT_TIMEBOMB_CONFIG,
  });

  describe('CONF-1: Honest Confidence Tagging', () => {
    it('entrypoints: regex route matching tagged static-heuristic', () => {
      const file = parseFile(
        'server.ts',
        'app.get("/api/v1/health", (req, res) => res.send("ok"));\n',
      );
      const extractor = new EntrypointsExtractor();
      const result = extractor.extract({ files: [file], config: DEFAULT_TIMEBOMB_CONFIG });

      expect(result.edges.length).toBe(1);
      expect(result.edges[0]?.confidence).toBe('static-heuristic');
    });

    it('env: regex env matching tagged static-heuristic', () => {
      const file = parseFile('config.ts', 'export const DB = process.env.DATABASE_URL;\n');
      const extractor = new EnvExtractor();
      const result = extractor.extract({ files: [file], config: DEFAULT_TIMEBOMB_CONFIG });

      expect(result.edges.length).toBe(1);
      expect(result.edges[0]?.confidence).toBe('static-heuristic');
    });

    it('imports: regex module import matching tagged static-heuristic', () => {
      const fileA = parseFile('src/a.ts', 'import { b } from "./b.js";\n');
      const fileB = parseFile('src/b.ts', 'export const b = 1;\n');
      const extractor = new ImportsExtractor();
      const result = extractor.extract({
        files: [fileA, fileB],
        config: DEFAULT_TIMEBOMB_CONFIG,
      });

      expect(result.edges.length).toBe(1);
      expect(result.edges[0]?.confidence).toBe('static-heuristic');
    });

    it('docker: regex FROM and COPY matching tagged static-heuristic', () => {
      const file = parseFile(
        'Dockerfile',
        'FROM node:20-alpine\nCOPY certs/server.crt /etc/ssl/\n',
      );
      const cert = parseFile('certs/server.crt', 'dummy cert');
      const extractor = new DockerExtractor();
      const result = extractor.extract({
        files: [file, cert],
        config: DEFAULT_TIMEBOMB_CONFIG,
      });

      for (const edge of result.edges) {
        expect(edge.confidence).toBe('static-heuristic');
      }
    });

    it('tb-cron-001: regex cron pattern detection tagged heuristic', () => {
      const file = parseFile('cron.ts', 'cron.schedule("0 0 31 4 *", () => {});\n');
      const detector = new CronDetector();
      const findings = detector.detect(baseContext([file]));

      expect(findings.length).toBe(1);
      expect(findings[0]?.confidence).toBe('heuristic');
    });

    it('tb-todo-001: regex TODO comment detection tagged heuristic', () => {
      const file = parseFile('todo.ts', '// TODO(2026-03-15): remove deprecated API\n');
      const detector = new TodoDetector();
      const findings = detector.detect(baseContext([file]));

      expect(findings.length).toBe(1);
      expect(findings[0]?.confidence).toBe('heuristic');
    });
  });

  describe('Parser Robustness & CRLF Normalization', () => {
    it('handles CRLF line endings without affecting line numbers', () => {
      const crlfContent = 'line 1\r\nline 2\r\n// TODO(2026-04-01): clean up\r\nline 4\r\n';
      const file = parseFile('crlf.ts', crlfContent);
      const detector = new TodoDetector();
      const findings = detector.detect(baseContext([file]));

      expect(findings.length).toBe(1);
      expect(findings[0]?.evidence[0]?.startLine).toBe(3);
    });

    it('does not crash on empty files or whitespace-only files', () => {
      const empty = parseFile('empty.ts', '');
      const ws = parseFile('whitespace.py', '   \n\n\t  \r\n');
      const detector = new TodoDetector();

      expect(() => detector.detect(baseContext([empty, ws]))).not.toThrow();
    });
  });
});
