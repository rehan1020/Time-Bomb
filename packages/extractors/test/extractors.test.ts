import { describe, it, expect } from 'vitest';
import { parseFile } from '@rehan-shashi/timebomb-parsers';
import { DEFAULT_TIMEBOMB_CONFIG } from '@rehan-shashi/timebomb-core';
import {
  DockerExtractor,
  ComposeExtractor,
  HelmK8sExtractor,
  CiExtractor,
  EnvExtractor,
  ImportsExtractor,
  EntrypointsExtractor,
  tagEdgeFallbacks,
  runAllExtractors,
} from '../src/index.js';

describe('Edge & Node Extractors (WP6, WP7)', () => {
  const baseContext = (files: ReturnType<typeof parseFile>[]) => ({
    files,
    config: DEFAULT_TIMEBOMB_CONFIG,
  });

  it('docker: extracts image and cert COPY edges', () => {
    const file = parseFile(
      'Dockerfile',
      'FROM node:20-alpine\nCOPY certs/server.crt /etc/ssl/\nCMD ["node", "app.js"]\n',
    );
    const extractor = new DockerExtractor();
    const result = extractor.extract(baseContext([file]));

    expect(result.nodes.some((n) => n.type === 'image')).toBe(true);
    expect(result.nodes.some((n) => n.type === 'cert')).toBe(true);
    expect(result.edges.length).toBe(1);
    expect(result.edges[0]?.kind).toBe('requires');
    expect(result.edges[0]?.evidence.file).toBe('Dockerfile');
  });

  it('compose: extracts services and depends_on edges', () => {
    const file = parseFile(
      'docker-compose.yml',
      `
version: '3.8'
services:
  web:
    image: nginx:alpine
    depends_on:
      - api
  api:
    image: node:20
`,
    );
    const extractor = new ComposeExtractor();
    const result = extractor.extract(baseContext([file]));

    expect(result.nodes.filter((n) => n.type === 'service').length).toBe(2);
    expect(result.edges.some((e) => e.evidence.description?.includes('depends_on'))).toBe(true);
  });

  it('helm-k8s: extracts deployment to secret dependencies', () => {
    const file = parseFile(
      'deploy.yaml',
      `
apiVersion: apps/v1
kind: Deployment
metadata:
  name: auth-service
spec:
  template:
    spec:
      containers:
        - name: app
          env:
            - name: API_KEY
              valueFrom:
                secretKeyRef:
                  name: auth-secret
`,
    );
    const extractor = new HelmK8sExtractor();
    const result = extractor.extract(baseContext([file]));

    expect(result.nodes.some((n) => n.label.includes('auth-service'))).toBe(true);
    expect(result.nodes.some((n) => n.label.includes('auth-secret'))).toBe(true);
    expect(result.edges.length).toBe(1);
    expect(result.edges[0]?.kind).toBe('requires');
  });

  it('ci: extracts workflow -> job -> action hierarchy and needs dependencies', () => {
    const file = parseFile(
      '.github/workflows/ci.yml',
      `
name: Build & Test
jobs:
  lint:
    steps:
      - uses: actions/checkout@v4
  test:
    needs: lint
    steps:
      - uses: actions/setup-node@v4
`,
    );
    const extractor = new CiExtractor();
    const result = extractor.extract(baseContext([file]));

    expect(result.nodes.some((n) => n.type === 'workflow')).toBe(true);
    expect(result.nodes.some((n) => n.type === 'job')).toBe(true);
    expect(
      result.edges.some((e) => e.evidence.description?.includes('depends on completion')),
    ).toBe(true);
  });

  it('env: extracts environment variable reads in code', () => {
    const file = parseFile('config.ts', 'export const DB_URL = process.env.DATABASE_URL;\n');
    const extractor = new EnvExtractor();
    const result = extractor.extract(baseContext([file]));

    expect(result.nodes.some((n) => n.type === 'env' && n.label === 'DATABASE_URL')).toBe(true);
    expect(result.edges.length).toBe(1);
  });

  it('imports: extracts module-to-module and module-to-dependency edges', () => {
    const modA = parseFile(
      'src/a.ts',
      'import { b } from "./b.js";\nimport express from "express";\n',
    );
    const modB = parseFile('src/b.ts', 'export const b = 42;\n');

    const extractor = new ImportsExtractor();
    const result = extractor.extract(baseContext([modA, modB]));

    expect(result.nodes.some((n) => n.label === 'src/a.ts')).toBe(true);
    expect(result.nodes.some((n) => n.label === 'src/b.ts')).toBe(true);
    expect(result.nodes.some((n) => n.label === 'express')).toBe(true);
    expect(result.edges.length).toBe(2);
  });

  it('entrypoints: extracts HTTP routes as endpoints', () => {
    const file = parseFile(
      'server.ts',
      'app.get("/api/v1/health", (req, res) => res.send("ok"));\n',
    );
    const extractor = new EntrypointsExtractor();
    const result = extractor.extract(baseContext([file]));

    expect(
      result.nodes.some((n) => n.type === 'endpoint' && n.label === 'GET /api/v1/health'),
    ).toBe(true);
    expect(result.edges.length).toBe(1);
  });

  it('fallback-tagger: downgrades try/catch enclosed edges to optional', () => {
    const file = parseFile(
      'client.ts',
      `
try {
  callRemoteService();
} catch (err) {
  console.log(err);
}
`,
    );

    const edge = {
      from: 'node_caller',
      to: 'node_callee',
      kind: 'requires' as const,
      confidence: 'static-exact' as const,
      evidence: { file: 'client.ts', line: 3 },
      fallback: 'none' as const,
    };

    const tagged = tagEdgeFallbacks([edge], [file]);
    expect(tagged[0]?.kind).toBe('optional');
    expect(tagged[0]?.fallback).toBe('try-catch');
  });

  it('runAllExtractors: deduplicates nodes and edges deterministically', () => {
    const file = parseFile('Dockerfile', 'FROM node:20-alpine\nCOPY certs/server.crt /etc/ssl/\n');
    const result = runAllExtractors(baseContext([file]));

    expect(result.nodes.length).toBeGreaterThan(0);
    expect(result.edges.length).toBeGreaterThan(0);

    // Assert deterministic sorting
    const nodeIds = result.nodes.map((n) => n.id);
    expect(nodeIds).toEqual([...nodeIds].sort());
  });
});
