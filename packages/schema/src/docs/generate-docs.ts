import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CURRENT_SCHEMA_VERSION, SUPPORTED_SCHEMA_VERSIONS } from '../version.js';
import { NODE_TYPES, ENVIRONMENTS } from '../entities/node.js';
import { EDGE_KINDS, EDGE_CONFIDENCES, EDGE_FALLBACKS } from '../entities/edge.js';
import { FINDING_SEVERITIES, FINDING_CONFIDENCES } from '../entities/finding.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Project root is 4 levels up: packages/schema/src/docs -> packages/schema/src -> packages/schema -> packages -> root
const rootDir = path.resolve(__dirname, '../../../../');
const docsDir = path.join(rootDir, 'docs');

function generateMarkdownDocs(): string {
  return `# Timebomb Domain Schema Reference

- **Current Schema Version**: \`${CURRENT_SCHEMA_VERSION}\`
- **Supported Schema Versions**: \`${SUPPORTED_SCHEMA_VERSIONS.join(', ')}\`

## 1. Node Entity

A **Node** represents any discrete, inspectable asset or program element tracked by Timebomb.

| Field | Type | Description |
|---|---|---|
| \`id\` | \`string\` | Content-hash based stable identifier (\`node_<sha256>\`) |
| \`type\` | Enum | Element kind: \`${NODE_TYPES.join('`, `')}\` |
| \`label\` | \`string\` | Human-readable label (e.g. filename, service name, function name) |
| \`location\` | \`Location\` | Source location: \`file\`, \`startLine\`, \`endLine\`, optional columns |
| \`env\` | Enum | Environment scope: \`${ENVIRONMENTS.join('`, `')}\` |
| \`meta\` | \`Record<string, unknown>\` | Extensible metadata dictionary |

## 2. Edge Entity

An **Edge** defines a directional dependency relationship between two nodes.

| Field | Type | Description |
|---|---|---|
| \`from\` | \`string\` | Originating node ID |
| \`to\` | \`string\` | Target node ID |
| \`kind\` | Enum | \`${EDGE_KINDS.join('`, `')}\` |
| \`confidence\` | Enum | \`${EDGE_CONFIDENCES.join('`, `')}\` |
| \`evidence\` | \`EdgeEvidence\` | **Required**: \`file\`, \`line\`, optional \`endLine\`, \`snippetRef\`, \`description\` |
| \`fallback\` | Enum | Mitigation mechanism: \`${EDGE_FALLBACKS.join('`, `')}\` |

### Edge Propagation Rules
- \`requires\`: Hard dependency. Failure propagates immediately.
- \`optional\`: Degraded dependency. Failure degrades reach but does not hard-fail.
- \`observes\`: Non-blocking observation. **Never propagates impact.**

## 3. Finding Entity

A **Finding** represents a latent temporal hazard discovered by a detector.

| Field | Type | Description |
|---|---|---|
| \`id\` | \`string\` | Content-hash based stable identifier (\`find_<sha256>\`) |
| \`detectorId\` | \`string\` | Catalog detector identifier (e.g., \`TB-CERT-001\`, \`TB-EOL-001\`) |
| \`nodeId\` | \`string\` | Node ID where the hazard originates |
| \`detonatesAt\` | \`string \| null\` | ISO 8601 UTC timestamp of detonation, or null if indefinite |
| \`daysRemaining\`| \`number \| null\`| Calendar days from clock until detonation |
| \`severity\` | Enum | \`${FINDING_SEVERITIES.join('`, `')}\` |
| \`confidence\` | Enum | \`${FINDING_CONFIDENCES.join('`, `')}\` |
| \`evidence\` | \`FindingEvidence[]\` | **Required non-empty**: file, line range, code snippet, message |
| \`remediation\` | \`FindingRemediation\` | Actionable suggestion, diff snippet, documentation URL |

## 4. Impact Entity

An **Impact** captures downstream blast radius from a detonated finding or hypothetical node failure.

| Field | Type | Description |
|---|---|---|
| \`findingId\` / \`nodeId\` | \`string\` | Target finding or node identifier (at least one required) |
| \`hardReach\` | \`number\` | Count of distinct downstream nodes reached via hard \`requires\` edges |
| \`degradedReach\` | \`number\` | Count of distinct downstream nodes reached via \`optional\` edges |
| \`entryPoints\` | \`string[]\` | Critical ingress points (HTTP endpoints, cron, workers) affected |
| \`paths\` | \`ImpactPath[]\` | Top-K traversal paths complete with edge evidence |
| \`lowerBound\` | \`true\` | Strictly enforced literal \`true\` invariant |

## 5. Report Entity

The top-level output emitted by the \`timebomb scan\` CLI command.

| Field | Type | Description |
|---|---|---|
| \`schemaVersion\` | \`string\` | Target schema version (\`${CURRENT_SCHEMA_VERSION}\`) |
| \`repoRef\` | \`string\` | Repository URL or commit ref |
| \`scannedAt\` | \`string\` | ISO 8601 timestamp of scan execution |
| \`clock\` | \`ClockInfo\` | Clock timestamp and simulation status |
| \`findings\` | \`Finding[]\` | List of detected temporal findings |
| \`graphStats\` | \`GraphStats\` | Total node/edge counts, density, isolated nodes |
| \`chokepoints\` | \`Chokepoint[]\` | Critical single points of failure ranked by downstream reach |
| \`impacts\` | \`Impact[]\` | Optional blast-radius impact analysis per finding |

## 6. Graph Serialization (\`timebomb.graph.json\`)

Complete serialized dependency graph representation.

| Field | Type | Description |
|---|---|---|
| \`schemaVersion\` | \`string\` | Target schema version (\`${CURRENT_SCHEMA_VERSION}\`) |
| \`createdAt\` | \`string\` | Optional creation timestamp |
| \`nodes\` | \`Node[]\` | All extracted graph nodes |
| \`edges\` | \`Edge[]\` | All extracted dependency edges |
| \`metadata\` | \`Record<string, unknown>\` | Pipeline execution metadata |
`;
}

function generateJsonSchema(): Record<string, unknown> {
  return {
    $schema: 'http://json-schema.org/draft-07/schema#',
    title: 'TimebombReport',
    version: CURRENT_SCHEMA_VERSION,
    type: 'object',
    required: [
      'schemaVersion',
      'repoRef',
      'scannedAt',
      'clock',
      'findings',
      'graphStats',
      'chokepoints',
    ],
    properties: {
      schemaVersion: {
        type: 'string',
        enum: SUPPORTED_SCHEMA_VERSIONS,
      },
      repoRef: { type: 'string' },
      scannedAt: { type: 'string', format: 'date-time' },
      clock: {
        type: 'object',
        required: ['now', 'isSimulated'],
        properties: {
          now: { type: 'string', format: 'date-time' },
          isSimulated: { type: 'boolean' },
        },
      },
      findings: {
        type: 'array',
        items: {
          type: 'object',
          required: [
            'id',
            'detectorId',
            'nodeId',
            'detonatesAt',
            'daysRemaining',
            'severity',
            'confidence',
            'evidence',
            'remediation',
          ],
          properties: {
            id: { type: 'string' },
            detectorId: { type: 'string' },
            nodeId: { type: 'string' },
            detonatesAt: { type: ['string', 'null'], format: 'date-time' },
            daysRemaining: { type: ['integer', 'null'] },
            severity: { type: 'string', enum: FINDING_SEVERITIES },
            confidence: { type: 'string', enum: FINDING_CONFIDENCES },
            evidence: {
              type: 'array',
              minItems: 1,
              items: {
                type: 'object',
                required: ['file', 'startLine', 'endLine'],
                properties: {
                  file: { type: 'string' },
                  startLine: { type: 'integer' },
                  endLine: { type: 'integer' },
                  snippet: { type: 'string' },
                  message: { type: 'string' },
                },
              },
            },
            remediation: {
              type: 'object',
              required: ['suggestion'],
              properties: {
                suggestion: { type: 'string' },
                diffSnippet: { type: 'string' },
                docsUrl: { type: 'string' },
              },
            },
          },
        },
      },
      graphStats: {
        type: 'object',
        required: ['nodeCount', 'edgeCount'],
        properties: {
          nodeCount: { type: 'integer' },
          edgeCount: { type: 'integer' },
          density: { type: 'number' },
          isolatedNodes: { type: 'integer' },
        },
      },
      chokepoints: {
        type: 'array',
        items: {
          type: 'object',
          required: ['nodeId', 'reach', 'label', 'score'],
          properties: {
            nodeId: { type: 'string' },
            reach: { type: 'integer' },
            label: { type: 'string' },
            score: { type: 'number' },
          },
        },
      },
      impacts: {
        type: 'array',
        items: {
          type: 'object',
          required: ['hardReach', 'degradedReach', 'entryPoints', 'paths', 'lowerBound'],
          properties: {
            findingId: { type: 'string' },
            nodeId: { type: 'string' },
            hardReach: { type: 'integer' },
            degradedReach: { type: 'integer' },
            entryPoints: { type: 'array', items: { type: 'string' } },
            paths: { type: 'array' },
            lowerBound: { type: 'boolean', const: true },
          },
        },
      },
    },
  };
}

export function main(): void {
  if (!fs.existsSync(docsDir)) {
    fs.mkdirSync(docsDir, { recursive: true });
  }

  const markdownDocs = generateMarkdownDocs();
  const mdPath = path.join(docsDir, 'schema.md');
  fs.writeFileSync(mdPath, markdownDocs, 'utf-8');
  console.log(`Generated schema docs at: ${mdPath}`);

  const jsonSchema = generateJsonSchema();
  const jsonPath = path.join(docsDir, 'schema-v1.json');
  fs.writeFileSync(jsonPath, JSON.stringify(jsonSchema, null, 2), 'utf-8');
  console.log(`Generated JSON schema at: ${jsonPath}`);
}

main();
