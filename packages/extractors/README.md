# `@rehan-shashi/timebomb-extractors`

Edge and node extractors across Docker, Compose, Kubernetes/Helm, GitHub Actions CI, Environment variables, and Module Imports for **Timebomb**.

## Extractors Included

- `DockerExtractor`: Image nodes, Dockerfile instructions, COPY certificate mounts
- `ComposeExtractor`: Services, `depends_on`, service-to-image, volume mounts
- `HelmK8sExtractor`: Ingress -> Service -> Deployment -> Secret/ConfigMap
- `CiExtractor`: Workflow -> Job -> Action hierarchy and `needs:` job ordering
- `EnvExtractor`: `process.env` / `os.environ` code reads connected to manifests
- `ImportsExtractor`: Module-to-module local imports and external dependency declarations
- `EntrypointsExtractor`: HTTP route handlers and ingress points
- `tagEdgeFallbacks`: Automatically downgrades edges to `optional` when wrapped in `try/catch` or retry logic

## Public API

```typescript
import {
  runAllExtractors,
  ALL_EXTRACTORS,
  DockerExtractor,
  ComposeExtractor,
  HelmK8sExtractor,
  CiExtractor,
  EnvExtractor,
  ImportsExtractor,
  EntrypointsExtractor,
  tagEdgeFallbacks,
} from '@rehan-shashi/timebomb-extractors';
```
