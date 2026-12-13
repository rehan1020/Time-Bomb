# Third-Party Notices

Timebomb keeps its production runtime dependency footprint minimal (`2` direct external dependencies). All external runtime dependencies are inspected against the project license allowlist (`MIT`, `ISC`, `Apache-2.0`, `BSD-2-Clause`, `BSD-3-Clause`, `0BSD`, `CC0-1.0`, `BlueOak-1.0.0`).

## Production Runtime Dependencies

| Package | Resolved Version | License | Usage in Timebomb                                                   | Architecture Reference                               |
| ------- | ---------------- | ------- | ------------------------------------------------------------------- | ---------------------------------------------------- |
| `yaml`  | `2.9.1`          | `ISC`   | YAML parsing with AST source positions and alias-bomb resource caps | [ADR 001](docs/decisions/001-parser-architecture.md) |
| `zod`   | `3.24.2`         | `MIT`   | Schema validation for reports, findings, edges, and configs         | [Compatibility Policy](docs/compatibility.md)        |

## Development Tooling (Not Shipped)

Build, formatting, and testing rely on workspace `devDependencies` (`typescript`, `vitest`, `prettier`, `turbo`, `@types/node`), which are excluded from all published `@rehan-shashi/timebomb*` tarballs via explicit `"files"` whitelists.
