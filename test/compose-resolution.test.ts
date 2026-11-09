import { describe, it, expect } from 'vitest';
import { ComposeExtractor } from '../packages/extractors/src/compose.js';
import { parseFile } from '../packages/parsers/src/parse.js';
import { DEFAULT_TIMEBOMB_CONFIG } from '../packages/core/src/config.js';
import { createModuleNodeId } from '../packages/schema/src/hash.js';

describe('Phase R7c: Compose Dockerfile COPY Resolution (D3)', () => {
  it('compose-copy-resolution: only copied modules connect to image; non-copied files do not', () => {
    const composeContent = `version: '3.8'
services:
  app:
    build: .
`;
    const dockerfileContent = `FROM node:20-alpine
WORKDIR /app
COPY src/app.js ./src/
`;
    const appJsContent = `console.log("app");`;
    const unusedJsContent = `console.log("not in dockerfile");`;

    const composeFile = parseFile('docker-compose.yml', composeContent);
    const dockerfile = parseFile('Dockerfile', dockerfileContent);
    const appFile = parseFile('src/app.js', appJsContent);
    const unusedFile = parseFile('src/unused.js', unusedJsContent);

    const extractor = new ComposeExtractor();
    const result = extractor.extract({
      files: [composeFile, dockerfile, appFile, unusedFile],
      config: DEFAULT_TIMEBOMB_CONFIG,
    });

    const appModId = createModuleNodeId('src/app.js');
    const unusedModId = createModuleNodeId('src/unused.js');

    // Check edges connecting modules
    const appEdges = result.edges.filter((e) => e.from === appModId);
    const unusedEdges = result.edges.filter((e) => e.from === unusedModId);

    expect(appEdges.length).toBeGreaterThan(0);
    // Uncopied file must NOT connect to the image/service
    expect(unusedEdges.length).toBe(0);

    // Confidence of line-parsed copy edge must be static-heuristic
    expect(appEdges[0]?.confidence).toBe('static-heuristic');
  });

  it('compose-no-dockerfile-fallback: when build context has no Dockerfile, emitted edges are static-heuristic with required description', () => {
    const composeContent = `version: '3.8'
services:
  app:
    build: ./missing-dir
`;
    const codeFileContent = `console.log("code");`;

    const composeFile = parseFile('docker-compose.yml', composeContent);
    const codeFile = parseFile('missing-dir/index.js', codeFileContent);

    const extractor = new ComposeExtractor();
    const result = extractor.extract({
      files: [composeFile, codeFile],
      config: DEFAULT_TIMEBOMB_CONFIG,
    });

    const codeModId = createModuleNodeId('missing-dir/index.js');
    const codeEdges = result.edges.filter((e) => e.from === codeModId);
    expect(codeEdges.length).toBe(1);
    expect(codeEdges[0]?.confidence).toBe('static-heuristic');
    expect(codeEdges[0]?.evidence.description).toBe(
      'no Dockerfile resolved; assumed full build context',
    );
  });
});
