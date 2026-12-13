# `@rehan-shashi/timebomb-parsers`

Multi-language AST parser engine with content-hash based caching and safety caps for **Timebomb**.

## Features

- **6 Supported File Types**: TypeScript (`.ts`), JavaScript (`.js`), Python (`.py`), YAML (`.yaml`/`.yml`), Dockerfile, and JSON (`.json`).
- **Content-Hash Caching (`ParserCache`)**: Guarantees zero duplicate parse work for identical files across runs or pipeline stages.
- **Fail-Soft Safety**: Never crashes on malformed code or syntax errors; surfaces issues cleanly in `diagnostics[]`.
- **Pure & Deterministic**: Zero network calls, zero non-deterministic side effects.

## Public API

```typescript
import {
  parseFile,
  detectLanguage,
  ParserCache,
  ParsedFile,
  AstNode,
  Language,
} from '@rehan-shashi/timebomb-parsers';
```
