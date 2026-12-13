import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createModuleNodeId } from '@rehan-shashi/timebomb-schema';
import { DEFAULT_TIMEBOMB_CONFIG, TimebombClock } from '@rehan-shashi/timebomb-core';
import { parseFile } from '@rehan-shashi/timebomb-parsers';
import {
  ALL_EXTRACTORS,
  DockerExtractor,
  ComposeExtractor,
  HelmK8sExtractor,
  CiExtractor,
  EnvExtractor,
  EntrypointsExtractor,
  runAllExtractors,
} from '@rehan-shashi/timebomb-extractors';
import { renderMarkdownReport } from '@rehan-shashi/timebomb-report';
import { runPipeline } from '@rehan-shashi/timebomb';

const ROOT_DIR = path.resolve(__dirname, '..');

describe('Phase R17 Acceptance: Extractors II (Infrastructure as Data)', () => {
  it('yaml-no-instantiation: rejects unsafe YAML custom tags like !!python/object and !!js/function without instantiation', () => {
    const evilYaml = [
      'a: !!js/function "function() { process.exit(1); }"',
      'b: !!python/object/apply:os.system ["echo pwned"]',
      'normal: safe_value',
    ].join('\n');
    const pf = parseFile('unsafe.yaml', evilYaml);
    expect(pf.diagnostics.some((d) => /tag|unsafe|unresolved/i.test(d.message))).toBe(true);
    // Ensure AST contains no instantiated function objects
    expect(JSON.stringify(pf.ast)).not.toContain('[Function');
  });

  it('yaml-alias-budget: aborts exponential alias bombs (billion laughs) via deterministic budget with diagnostic', () => {
    const bomb = [
      'a: &a ["lol","lol","lol","lol","lol","lol","lol","lol","lol"]',
      'b: &b [*a,*a,*a,*a,*a,*a,*a,*a,*a]',
      'c: &c [*b,*b,*b,*b,*b,*b,*b,*b,*b]',
      'd: &d [*c,*c,*c,*c,*c,*c,*c,*c,*c]',
      'e: &e [*d,*d,*d,*d,*d,*d,*d,*d,*d]',
      'f: &f [*e,*e,*e,*e,*e,*e,*e,*e,*e]',
      'g: &g [*f,*f,*f,*f,*f,*f,*f,*f,*f]',
      'h: &h [*g,*g,*g,*g,*g,*g,*g,*g,*g]',
    ].join('\n');
    const pf = parseFile('bomb.yaml', bomb);
    expect(pf.diagnostics.some((d) => /alias|budget|excess/i.test(d.message))).toBe(true);
  });

  it('duplicate-key-diagnostic: detects and diagnoses duplicate keys in YAML and JSON/JSONC', () => {
    const dupYaml = parseFile('dup.yaml', 'name: alpha\nname: beta\n');
    expect(dupYaml.diagnostics.some((d) => /duplicate/i.test(d.message))).toBe(true);

    const dupJson = parseFile('dup.json', '{\n  "a": 1,\n  "a": 2\n}\n');
    expect(dupJson.diagnostics.some((d) => /duplicate/i.test(d.message))).toBe(true);

    // JSONC comments and trailing commas in tsconfig.json succeed cleanly
    const tsconfig = parseFile(
      'tsconfig.json',
      '{\n  // comment\n  "compilerOptions": { "strict": true, },\n}\n',
    );
    expect(tsconfig.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  });

  it('dockerfile-heredoc-continuation: parses line continuations, heredocs, external URL ADDs, BuildKit secrets, and multistage deps', () => {
    const dockerfile = parseFile(
      'Dockerfile',
      [
        '# escape=`',
        'ARG BASE=node:20-alpine',
        'FROM ${BASE} AS builder',
        'WORKDIR /src',
        'RUN <<EOF',
        'FROM fake-inside-heredoc:1.0',
        'COPY fake.crt /tmp/',
        'EOF',
        'RUN --mount=type=secret,id=api_cert,target=/run/secrets/cert.pem cat /run/secrets/cert.pem',
        'ADD https://example.com/ca-bundle.pem /etc/ssl/certs/ca-bundle.pem',
        'FROM alpine:3.20 AS runner',
        'COPY --from=builder --chown=node:node /src/dist /app/dist',
      ].join('\n'),
    );
    const res = new DockerExtractor().extract({
      files: [dockerfile],
      config: DEFAULT_TIMEBOMB_CONFIG,
    });
    // Heredoc FROM must NOT become an image node
    expect(res.nodes.some((n) => n.label.includes('fake-inside-heredoc'))).toBe(false);
    // ARG resolved cleanly + stage nodes exist
    expect(res.nodes.some((n) => n.type === 'image' && n.label === 'node:20-alpine')).toBe(true);
    expect(res.nodes.some((n) => n.type === 'image' && n.label === 'alpine:3.20')).toBe(true);
    // URL ADD recorded as external node (no network fetch!)
    expect(
      res.nodes.some((n) => n.type === 'external' && n.label.includes('https://example.com')),
    ).toBe(true);
    // Multi-stage COPY --from links runner -> builder
    expect(res.edges.some((e) => e.evidence.description?.includes('multi-stage'))).toBe(true);
    // BuildKit secret mount links to secret key node
    expect(res.nodes.some((n) => n.label.includes('api_cert'))).toBe(true);
  });

  it('dockerignore-negation: honors !negation and ** patterns in .dockerignore', () => {
    const compose = parseFile(
      'docker-compose.yml',
      'services:\n  api:\n    build:\n      context: .\n      dockerfile: Dockerfile\n',
    );
    const dockerfile = parseFile('Dockerfile', 'FROM node:22-alpine\nCOPY . /app\n');
    const dockerignore = parseFile('.dockerignore', '**/*.ts\n!src/keep.ts\nignored_dir/**\n');
    const kept = parseFile('src/keep.ts', 'export const k = 1;\n');
    const dropped = parseFile('src/drop.ts', 'export const d = 1;\n');
    const subDropped = parseFile('ignored_dir/inside.js', 'export const x = 1;\n');

    const res = new ComposeExtractor().extract({
      files: [compose, dockerfile, dockerignore, kept, dropped, subDropped],
      config: DEFAULT_TIMEBOMB_CONFIG,
    });
    const moduleCopyEdges = res.edges.filter((e) =>
      e.evidence.description?.includes('copied into container image'),
    );
    expect(moduleCopyEdges.length).toBe(1);
    expect(moduleCopyEdges[0]?.from).toBe(createModuleNodeId('src/keep.ts'));
  });

  it('compose-override-merge: merges docker-compose.override.yml and supports network_mode: service:x', () => {
    const base = parseFile(
      'docker-compose.yml',
      'services:\n  db:\n    image: postgres:16\n  web:\n    image: node:20\n',
    );
    const override = parseFile(
      'docker-compose.override.yml',
      'services:\n  web:\n    network_mode: service:db\n',
    );
    const res = new ComposeExtractor().extract({
      files: [base, override],
      config: DEFAULT_TIMEBOMB_CONFIG,
    });
    expect(res.edges.some((e) => e.evidence.description?.includes('network_mode'))).toBe(true);
  });

  it('compose-interpolation-heuristic: tags interpolated compose refs static-heuristic and diagnoses out-of-repo build contexts', () => {
    const compose = parseFile(
      'deploy/docker-compose.yml',
      [
        'services:',
        '  api:',
        '    image: "myorg/api:${IMAGE_TAG:-latest}"',
        '  ext:',
        '    build: ../../outside-repo',
      ].join('\n'),
    );
    const res = new ComposeExtractor().extract({
      files: [compose],
      config: DEFAULT_TIMEBOMB_CONFIG,
    });
    const interpEdge = res.edges.find((e) => e.evidence.snippetRef?.includes('${IMAGE_TAG'));
    expect(interpEdge?.confidence).toBe('static-heuristic');
    expect(res.diagnostics?.some((d) => d.code === 'COMPOSE_CONTEXT_OUTSIDE_REPO')).toBe(true);
  });

  it('k8s-selector-matching & k8s-namespace-scoping: resolves label selectors within matching namespace only', () => {
    const manifest = parseFile(
      'k8s/multi.yaml',
      [
        'apiVersion: v1',
        'kind: Service',
        'metadata:',
        '  name: web-svc',
        '  namespace: prod',
        'spec:',
        '  selector:',
        '    app: web',
        '    tier: backend',
        '---',
        'apiVersion: apps/v1',
        'kind: Deployment',
        'metadata:',
        '  name: web-deploy-prod',
        '  namespace: prod',
        'spec:',
        '  template:',
        '    metadata:',
        '      labels:',
        '        app: web',
        '        tier: backend',
        '    spec:',
        '      containers:',
        '        - name: app',
        '          image: node:20-alpine',
        '---',
        'apiVersion: apps/v1',
        'kind: Deployment',
        'metadata:',
        '  name: web-deploy-staging',
        '  namespace: staging',
        'spec:',
        '  template:',
        '    metadata:',
        '      labels:',
        '        app: web',
        '        tier: backend',
        '    spec:',
        '      containers:',
        '        - name: app',
        '          image: node:20-alpine',
      ].join('\n'),
    );

    const res = new HelmK8sExtractor().extract({
      files: [manifest],
      config: DEFAULT_TIMEBOMB_CONFIG,
    });
    const svcNode = res.nodes.find((n) => n.label.includes('Service/web-svc'));
    const prodDeploy = res.nodes.find((n) => n.label.includes('web-deploy-prod'));
    const stagingDeploy = res.nodes.find((n) => n.label.includes('web-deploy-staging'));
    expect(svcNode).toBeDefined();
    expect(prodDeploy).toBeDefined();
    expect(stagingDeploy).toBeDefined();

    // Matches different metadata name via label selector in SAME namespace!
    expect(res.edges.some((e) => e.from === svcNode!.id && e.to === prodDeploy!.id)).toBe(true);
    // Must NEVER cross namespace into staging!
    expect(res.edges.some((e) => e.from === svcNode!.id && e.to === stagingDeploy!.id)).toBe(false);
  });

  it('kustomize-diagnostic: parses kustomization bases and diagnoses unrendered patches', () => {
    const kust = parseFile(
      'overlays/prod/kustomization.yaml',
      'resources:\n  - ../../base\npatchesStrategicMerge:\n  - replica-patch.yaml\n',
    );
    const res = new HelmK8sExtractor().extract({ files: [kust], config: DEFAULT_TIMEBOMB_CONFIG });
    expect(res.diagnostics?.some((d) => d.code === 'KUSTOMIZATION_PATCH_UNRESOLVED')).toBe(true);
  });

  it('helm-fixture-golden & helm-not-rendered-diagnostic: extracts static Helm template constructs heuristically and emits HELM_TEMPLATE_NOT_RENDERED', async () => {
    const helmDir = path.join(ROOT_DIR, 'fixtures/helm-basic');
    expect(fs.existsSync(helmDir)).toBe(true);
    const res = await runPipeline({
      repoPath: helmDir,
      repoRef: 'helm-basic',
      now: '2026-12-10T00:00:00.000Z',
    });
    expect(res.diagnostics.some((d) => d.code === 'HELM_TEMPLATE_NOT_RENDERED')).toBe(true);
    const edges = res.graphStore.getAllEdges();
    const helmTplEdge = edges.find((e) => e.evidence.file.includes('templates/'));
    expect(helmTplEdge).toBeDefined();
    expect(helmTplEdge?.confidence).toBe('static-heuristic');
  });

  it('workflow-reusable-composite: handles reusable workflows, composite actions, services images, and dynamic runs-on diagnostics', () => {
    const caller = parseFile(
      '.github/workflows/caller.yml',
      [
        'name: Caller CI',
        'jobs:',
        '  call-sub:',
        '    uses: ./.github/workflows/reusable.yml',
        '  dynamic:',
        '    runs-on: ${{ matrix.os }}',
        '    container:',
        '      image: node:18-alpine',
        '    steps:',
        '      - uses: ./.github/actions/custom',
      ].join('\n'),
    );
    const reusable = parseFile(
      '.github/workflows/reusable.yml',
      'name: Reusable\non: workflow_call\njobs:\n  test:\n    runs-on: ubuntu-22.04\n',
    );
    const composite = parseFile(
      '.github/actions/custom/action.yml',
      'name: Custom Composite\nruns:\n  using: composite\n  steps:\n    - uses: actions/checkout@v4\n',
    );
    const res = new CiExtractor().extract({
      files: [caller, reusable, composite],
      config: DEFAULT_TIMEBOMB_CONFIG,
    });
    expect(res.edges.some((e) => e.evidence.description?.includes('reusable'))).toBe(true);
    expect(res.nodes.some((n) => n.type === 'image' && n.label === 'node:18-alpine')).toBe(true);
    expect(res.diagnostics?.some((d) => d.code === 'GHA_DYNAMIC_RUNNER_UNRESOLVED')).toBe(true);
  });

  it('env-default-soft-edge: marks defaulted env reads (||, ??, os.getenv default) as optional and required reads as hard', () => {
    const envFile = parseFile(
      '.env.example',
      'export API_KEY="placeholder"\n# comment\nOPTIONAL_URL=http://localhost\n',
    );
    const codeFile = parseFile(
      'src/config.ts',
      [
        'const key = process.env.API_KEY;',
        'const url = process.env.OPTIONAL_URL ?? "http://localhost:3000";',
        'const mode = process.env.MODE || "dev";',
      ].join('\n'),
    );
    const pyFile = parseFile(
      'src/settings.py',
      ['import os', 'db = os.environ["DATABASE_URL"]', 'port = os.getenv("PORT", "8080")'].join(
        '\n',
      ),
    );
    const res = new EnvExtractor().extract({
      files: [envFile, codeFile, pyFile],
      config: DEFAULT_TIMEBOMB_CONFIG,
    });
    const apiEdge = res.edges.find((e) => e.evidence.snippetRef?.includes('API_KEY'));
    const optEdge = res.edges.find((e) => e.evidence.snippetRef?.includes('OPTIONAL_URL'));
    const modeEdge = res.edges.find((e) => e.evidence.snippetRef?.includes('MODE'));
    const pyReqEdge = res.edges.find((e) => e.evidence.snippetRef?.includes('DATABASE_URL'));
    const pyOptEdge = res.edges.find((e) => e.evidence.snippetRef?.includes('PORT'));

    expect(apiEdge?.kind).toBe('requires');
    expect(optEdge?.kind).toBe('optional');
    expect(modeEdge?.kind).toBe('optional');
    expect(pyReqEdge?.kind).toBe('requires');
    expect(pyOptEdge?.kind).toBe('optional');
  });

  it('entrypoint-prefix-composition: composes Express mounted prefixes, NestJS controllers, and Next.js file routes', () => {
    const server = parseFile(
      'src/server.ts',
      'import { usersRouter } from "./users";\napp.use("/api/v1", usersRouter);\napp.get("/health", () => {});\n',
    );
    const users = parseFile(
      'src/users.ts',
      'const usersRouter = Router();\nusersRouter.get("/profile", () => {});\n',
    );
    const nestCtrl = parseFile(
      'src/orders.controller.ts',
      '@Controller("orders")\nexport class OrdersController {\n  @Get("list")\n  list() {}\n}\n',
    );
    const nextRoute = parseFile(
      'app/api/status/route.ts',
      'export async function GET() { return new Response("ok"); }\n',
    );
    const res = new EntrypointsExtractor().extract({
      files: [server, users, nestCtrl, nextRoute],
      config: DEFAULT_TIMEBOMB_CONFIG,
    });
    expect(res.nodes.some((n) => n.label === 'GET /api/v1/profile')).toBe(true);
    expect(res.nodes.some((n) => n.label === 'GET /orders/list')).toBe(true);
    expect(res.nodes.some((n) => n.label === 'GET /api/status')).toBe(true);
  });

  it('unsupported-tech-listed: detects Terraform/Pulumi/Bicep/Nix/Bazel, emits diagnostic, and lists in report coverage header', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-r17-tech-'));
    try {
      fs.writeFileSync(path.join(tmp, 'main.tf'), 'resource "null_resource" "example" {}\n');
      fs.writeFileSync(path.join(tmp, 'Pulumi.yaml'), 'name: demo\nruntime: nodejs\n');
      fs.writeFileSync(path.join(tmp, 'Dockerfile'), 'FROM node:22-alpine\n');
      const res = await runPipeline({ repoPath: tmp, now: '2026-12-10T00:00:00.000Z' });
      expect(
        res.diagnostics.some(
          (d) =>
            d.code === 'UNSUPPORTED_TECH_DETECTED' &&
            d.message.includes('terraform-files-present-not-analyzed'),
        ),
      ).toBe(true);
      expect(res.report.technologyCoverage?.analyzed).toContain('docker');
      expect(res.report.technologyCoverage?.detectedUnanalyzed).toContain('terraform');
      expect(res.report.technologyCoverage?.detectedUnanalyzed).toContain('pulumi');
      const md = renderMarkdownReport(res.report);
      expect(md).toContain('Detected Unanalyzed Technologies');
      expect(md).toContain('terraform');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
