import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

describe('Architecture Gate: Dependency Cycle Check', () => {
  it('ensures zero cyclic dependencies among workspace packages', () => {
    const packagesDir = path.resolve(__dirname, '../packages');
    const packageDirs = fs
      .readdirSync(packagesDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name);

    const graph = new Map<string, string[]>();
    const pkgNameToDir = new Map<string, string>();
    const pkgJsons = new Map<
      string,
      { dependencies?: Record<string, string>; devDependencies?: Record<string, string> }
    >();

    for (const pkgName of packageDirs) {
      const pkgJsonPath = path.join(packagesDir, pkgName, 'package.json');
      if (!fs.existsSync(pkgJsonPath)) continue;

      const pkgJson = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf-8'));
      pkgNameToDir.set(pkgJson.name, pkgName);
      pkgJsons.set(pkgName, pkgJson);
    }

    for (const [pkgName, pkgJson] of pkgJsons) {
      const deps = Object.keys({
        ...(pkgJson.dependencies || {}),
        ...(pkgJson.devDependencies || {}),
      })
        .filter((d) => pkgNameToDir.has(d))
        .map((d) => pkgNameToDir.get(d)!);

      graph.set(pkgName, deps);
    }

    // Cycle detection via DFS
    function detectCycle(
      node: string,
      visited: Set<string>,
      recStack: Set<string>,
      currentPath: string[],
    ): string[] | null {
      visited.add(node);
      recStack.add(node);
      currentPath.push(node);

      const neighbors = graph.get(node) ?? [];
      for (const neighbor of neighbors) {
        if (!visited.has(neighbor)) {
          const cycle = detectCycle(neighbor, visited, recStack, [...currentPath]);
          if (cycle) return cycle;
        } else if (recStack.has(neighbor)) {
          return [...currentPath, neighbor];
        }
      }

      recStack.delete(node);
      return null;
    }

    const visited = new Set<string>();
    const recStack = new Set<string>();

    for (const pkg of graph.keys()) {
      if (!visited.has(pkg)) {
        const cycle = detectCycle(pkg, visited, recStack, []);
        expect(cycle, `Dependency cycle detected: ${cycle?.join(' -> ')}`).toBeNull();
      }
    }
  });
});
