import {
  Finding,
  createFindingId,
  createImageNodeId,
  createDependencyNodeId,
  createModuleNodeId,
} from '@rehan-shashi/timebomb-schema';
import { splitLines } from '@rehan-shashi/timebomb-parsers';
import {
  loadDefaultSnapshot,
  resolveRuntimeEol,
  resolveSemverRangeEol,
  resolveDockerImageTag,
  type RuntimeEolResolution,
} from '@rehan-shashi/timebomb-eol-data';
import { Detector, DetectorContext } from '../types.js';

export class EolDetector implements Detector {
  public readonly id = 'TB-EOL-001';
  public readonly name = 'End-of-Life Runtime / Base Image';
  public readonly defaultConfidence = 'exact' as const;

  public detect(context: DetectorContext): Finding[] {
    const findings: Finding[] = [];
    const snap = context.eolSnapshot ?? loadDefaultSnapshot();
    const staleThresholdDays = context.config?.eolStaleDays ?? 30;
    const nowIso = context.clock.nowIso();
    const snapshotDate = (snap.fetchDate ?? snap.generatedAt).slice(0, 10);

    const pushEolFinding = (opts: {
      nodeId: string;
      file: string;
      lineNum: number;
      snippet: string;
      artifactLabel: string;
      res: RuntimeEolResolution;
      confidence: 'exact' | 'heuristic';
      suggestion: string;
      rationale?: string;
    }) => {
      const { res } = opts;
      if (res.status === 'unknown') return;
      const isEol = res.status === 'eol';
      if (!isEol && (res.daysRemaining === null || res.daysRemaining > 90)) {
        return;
      }

      const detonatesAt = typeof res.eolDate === 'string' ? `${res.eolDate}T00:00:00.000Z` : null;
      const findingId = createFindingId(this.id, opts.nodeId, opts.file, opts.lineNum, detonatesAt);
      const extNote = res.extendedEol ? `, vendor extended support until ${res.extendedEol}` : '';
      const rationaleNote = opts.rationale ? ` — ${opts.rationale}` : '';

      findings.push({
        id: findingId,
        detectorId: this.id,
        nodeId: opts.nodeId,
        detonatesAt,
        daysRemaining: res.daysRemaining,
        severity: isEol ? 'critical' : 'high',
        confidence: opts.confidence,
        status: res.daysRemaining === null ? 'unknown' : isEol ? 'expired' : 'upcoming',
        evidence: [
          {
            file: opts.file,
            startLine: opts.lineNum,
            endLine: opts.lineNum,
            snippet: opts.snippet,
            message: `${opts.artifactLabel} (cycle ${res.cycle}, EOL ${res.eolDate}, snapshot ${snapshotDate}${extNote})${rationaleNote}`,
          },
        ],
        remediation: {
          suggestion: opts.suggestion,
          docsUrl: 'https://docs.timebomb.dev/detectors/TB-EOL-001',
        },
      });
    };

    for (const file of context.files) {
      const baseName = file.path.split('/').pop() ?? file.path;

      // 1. Dockerfiles (ARG defaults, --platform, multi-stage, digests, scratch, codenames)
      if (file.language === 'dockerfile') {
        const { lines } = splitLines(file.content);
        const argDefaults = new Map<string, string>();
        for (const raw of lines) {
          const t = raw.trim();
          const argMatch = t.match(/^ARG\s+([A-Za-z_][A-Za-z0-9_]*)=(.+)$/i);
          if (argMatch) {
            argDefaults.set(argMatch[1]!, argMatch[2]!.trim().replace(/^['"]|['"]$/g, ''));
          }
        }

        for (let i = 0; i < lines.length; i++) {
          const line = lines[i]?.trim() ?? '';
          if (!/^FROM\s+/i.test(line)) continue;
          const lineNum = i + 1;

          const fromMatch = line.match(
            /^FROM\s+(?:--platform=\S+\s+)?([^\s]+)(?:\s+AS\s+([a-zA-Z0-9_.-]+))?/i,
          );
          if (!fromMatch) continue;

          const rawRef = fromMatch[1] ?? '';
          const stageName = fromMatch[2];
          // Substitute only in-file ARG defaults
          const expandedRef = rawRef.replace(/\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?/g, (full, v) =>
            argDefaults.has(v) ? argDefaults.get(v)! : full,
          );

          const parsedTag = resolveDockerImageTag(expandedRef);
          if (parsedTag.status === 'scratch') {
            continue;
          }
          if (parsedTag.status !== 'resolved') {
            context.diagnostics?.push({
              code: 'EOL_UNRESOLVABLE_TAG',
              message: parsedTag.reason ?? `Cannot resolve Docker base image "${expandedRef}"`,
              file: file.path,
              line: lineNum,
              severity: 'warning',
            });
            continue;
          }

          let res = resolveRuntimeEol(parsedTag.product!, parsedTag.version!, nowIso, {
            snapshot: snap,
            staleThresholdDays,
          });
          if (res.status === 'unknown' && parsedTag.distroProduct && parsedTag.distroCycle) {
            res = resolveRuntimeEol(parsedTag.distroProduct, parsedTag.distroCycle, nowIso, {
              snapshot: snap,
              staleThresholdDays,
            });
          }

          if (res.status !== 'unknown') {
            const nodeId = createImageNodeId(
              `${parsedTag.product === 'nodejs' && expandedRef.includes('node:') ? 'node' : expandedRef.split('/').pop()!.split('@')[0]!}`,
              file.path,
            );
            // Match Docker extractor's canonical key (image:tag from raw FROM line)
            const canonicalImgRef = expandedRef.split('@')[0]!;
            const dockerNodeId = createImageNodeId(
              canonicalImgRef.includes(':')
                ? canonicalImgRef
                : `${parsedTag.product}:${parsedTag.version}`,
              file.path,
            );
            const stageSuffix = stageName ? ` [stage ${stageName}]` : '';
            pushEolFinding({
              nodeId: dockerNodeId,
              file: file.path,
              lineNum,
              snippet: line,
              artifactLabel: `image ${canonicalImgRef}${stageSuffix}`,
              res,
              confidence: this.defaultConfidence,
              suggestion: `Upgrade ${canonicalImgRef} to an active supported release cycle.`,
            });
            void nodeId;
          }
        }
      }

      // 2. .nvmrc / .node-version
      if (baseName === '.nvmrc' || baseName === '.node-version') {
        const version = file.content.trim();
        if (version.toLowerCase() === 'node') {
          context.diagnostics?.push({
            code: 'EOL_UNRESOLVABLE_TAG',
            message: `Unpinned alias "node" in ${file.path} cannot be deterministically mapped offline`,
            file: file.path,
            line: 1,
            severity: 'info',
          });
        } else {
          const rangeRes = resolveSemverRangeEol('nodejs', version, nowIso, {
            snapshot: snap,
            staleThresholdDays,
          });
          const res =
            rangeRes?.resolution ??
            resolveRuntimeEol('nodejs', version, nowIso, { snapshot: snap, staleThresholdDays });
          const nodeId = createDependencyNodeId('node', file.path);
          pushEolFinding({
            nodeId,
            file: file.path,
            lineNum: 1,
            snippet: version,
            artifactLabel: `Node.js ${version}`,
            res,
            confidence: rangeRes?.confidence ?? this.defaultConfidence,
            suggestion: `Update Node.js version pinned in ${file.path} to an active LTS version.`,
          });
        }
      }

      // 3. package.json engines.node (semver range policy)
      if (baseName === 'package.json') {
        try {
          const pkg = JSON.parse(file.content) as { engines?: { node?: string } };
          if (pkg.engines?.node) {
            const nodeReq = pkg.engines.node;
            const rangeRes = resolveSemverRangeEol('nodejs', nodeReq, nowIso, {
              snapshot: snap,
              staleThresholdDays,
            });
            if (rangeRes) {
              const nodeId = createDependencyNodeId('node', file.path);
              pushEolFinding({
                nodeId,
                file: file.path,
                lineNum: 1,
                snippet: `"node": "${nodeReq}"`,
                artifactLabel: `engines.node "${nodeReq}"`,
                res: rangeRes.resolution,
                confidence: rangeRes.confidence,
                rationale: rangeRes.rationale,
                suggestion: 'Update engines.node field to an active LTS release.',
              });
            }
          }
        } catch {
          // Skip malformed package.json softly
        }
      }

      // 4. .tool-versions (asdf multi-tool)
      if (baseName === '.tool-versions') {
        const { lines } = splitLines(file.content);
        for (let i = 0; i < lines.length; i++) {
          const t = lines[i]?.trim() ?? '';
          if (!t || t.startsWith('#')) continue;
          const m = t.match(/^([a-zA-Z0-9_-]+)\s+([^\s#]+)/);
          if (!m) continue;
          const res = resolveRuntimeEol(m[1]!, m[2]!, nowIso, {
            snapshot: snap,
            staleThresholdDays,
          });
          pushEolFinding({
            nodeId: createModuleNodeId(file.path),
            file: file.path,
            lineNum: i + 1,
            snippet: t,
            artifactLabel: `.tool-versions ${m[1]} ${m[2]}`,
            res,
            confidence: 'exact',
            suggestion: `Upgrade ${m[1]} in ${file.path} to an active supported cycle.`,
          });
        }
      }

      // 5. runtime.txt (e.g. python-3.9.18)
      if (baseName === 'runtime.txt') {
        const t = file.content.trim();
        const m = t.match(/^(python|ruby|nodejs|node)-([0-9.]+)/i);
        if (m) {
          const res = resolveRuntimeEol(m[1]!, m[2]!, nowIso, {
            snapshot: snap,
            staleThresholdDays,
          });
          pushEolFinding({
            nodeId: createModuleNodeId(file.path),
            file: file.path,
            lineNum: 1,
            snippet: t,
            artifactLabel: `runtime.txt ${t}`,
            res,
            confidence: 'exact',
            suggestion: `Upgrade runtime pin in ${file.path} to an active cycle.`,
          });
        }
      }

      // 6. pyproject.toml / setup.py / setup.cfg / Pipfile
      if (
        baseName === 'pyproject.toml' ||
        baseName === 'setup.py' ||
        baseName === 'setup.cfg' ||
        baseName === 'Pipfile'
      ) {
        const { lines } = splitLines(file.content);
        for (let i = 0; i < lines.length; i++) {
          const t = lines[i]?.trim() ?? '';
          const m = t.match(
            /(?:requires-python|python_requires|python_version)\s*[:=]\s*['"]([^'"]+)['"]/i,
          );
          if (!m) continue;
          const spec = m[1]!;
          const rangeRes = resolveSemverRangeEol('python', spec, nowIso, {
            snapshot: snap,
            staleThresholdDays,
          });
          const res =
            rangeRes?.resolution ??
            resolveRuntimeEol('python', spec, nowIso, { snapshot: snap, staleThresholdDays });
          pushEolFinding({
            nodeId: createModuleNodeId(file.path),
            file: file.path,
            lineNum: i + 1,
            snippet: t,
            artifactLabel: `Python requirement "${spec}"`,
            res,
            confidence: rangeRes?.confidence ?? 'heuristic',
            rationale: rangeRes?.rationale,
            suggestion: `Bump minimum Python version requirement in ${file.path}.`,
          });
        }
      }

      // 7. go.mod (go & toolchain lines)
      if (baseName === 'go.mod') {
        const { lines } = splitLines(file.content);
        for (let i = 0; i < lines.length; i++) {
          const t = lines[i]?.trim() ?? '';
          const m = t.match(/^(?:go|toolchain\s+go)\s*(\d+\.\d+(?:\.\d+)?)\b/);
          if (!m) continue;
          const res = resolveRuntimeEol('go', m[1]!, nowIso, {
            snapshot: snap,
            staleThresholdDays,
          });
          pushEolFinding({
            nodeId: createModuleNodeId(file.path),
            file: file.path,
            lineNum: i + 1,
            snippet: t,
            artifactLabel: `Go ${m[1]}`,
            res,
            confidence: 'exact',
            suggestion: `Update Go directive in ${file.path} to a supported Go release.`,
          });
        }
      }

      // 8. .ruby-version / Gemfile
      if (baseName === '.ruby-version' || baseName === 'Gemfile') {
        const { lines } = splitLines(file.content);
        for (let i = 0; i < lines.length; i++) {
          const t = lines[i]?.trim() ?? '';
          const m =
            baseName === '.ruby-version'
              ? t.match(/^v?(\d+\.\d+(?:\.\d+)?)$/)
              : t.match(/^ruby\s+['"]v?(\d+\.\d+(?:\.\d+)?)['"]/);
          if (!m) continue;
          const res = resolveRuntimeEol('ruby', m[1]!, nowIso, {
            snapshot: snap,
            staleThresholdDays,
          });
          pushEolFinding({
            nodeId: createModuleNodeId(file.path),
            file: file.path,
            lineNum: i + 1,
            snippet: t,
            artifactLabel: `Ruby ${m[1]}`,
            res,
            confidence: 'exact',
            suggestion: `Upgrade Ruby pin in ${file.path} to an active supported version.`,
          });
        }
      }

      // 9. pom.xml / build.gradle Java version
      if (
        baseName === 'pom.xml' ||
        baseName === 'build.gradle' ||
        baseName === 'build.gradle.kts'
      ) {
        const { lines } = splitLines(file.content);
        for (let i = 0; i < lines.length; i++) {
          const t = lines[i]?.trim() ?? '';
          const m = t.match(
            /(?:<java\.version>(\d+)<\/java\.version>|<maven\.compiler\.(?:source|target)>(\d+)<\/maven\.compiler\.(?:source|target)>|JavaLanguageVersion\.of\((\d+)\)|sourceCompatibility\s*=\s*['"]?(?:1\.)?(\d+)['"]?)/,
          );
          if (!m) continue;
          const ver = m[1] ?? m[2] ?? m[3] ?? m[4]!;
          const res = resolveRuntimeEol('java', ver, nowIso, {
            snapshot: snap,
            staleThresholdDays,
          });
          pushEolFinding({
            nodeId: createModuleNodeId(file.path),
            file: file.path,
            lineNum: i + 1,
            snippet: t,
            artifactLabel: `Java ${ver}`,
            res,
            confidence: 'exact',
            suggestion: `Upgrade Java target version in ${file.path} to an active LTS (17/21).`,
          });
        }
      }

      // 10. global.json (.NET SDK)
      if (baseName === 'global.json') {
        try {
          const parsed = JSON.parse(file.content) as { sdk?: { version?: string } };
          if (parsed.sdk?.version) {
            const res = resolveRuntimeEol('dotnet', parsed.sdk.version, nowIso, {
              snapshot: snap,
              staleThresholdDays,
            });
            pushEolFinding({
              nodeId: createModuleNodeId(file.path),
              file: file.path,
              lineNum: 1,
              snippet: `"version": "${parsed.sdk.version}"`,
              artifactLabel: `.NET SDK ${parsed.sdk.version}`,
              res,
              confidence: 'exact',
              suggestion: `Upgrade .NET SDK pin in ${file.path} to an active LTS release.`,
            });
          }
        } catch {
          // ignore malformed global.json softly
        }
      }
    }

    return findings;
  }
}
