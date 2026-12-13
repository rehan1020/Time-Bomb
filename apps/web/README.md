# @rehan-shashi/timebomb-web

Static Cascade Graph Report Viewer and Landing Page for Timebomb.

## Features

- **Concentric Cascade Rings**: Groups nodes by topological hop distance from ingress/entry points.
- **Reach Proportional Sizing**: Visualizes single points of failure (SPOF) with node radius scaled by downstream casualties.
- **Color Coded Urgency**: Immediate visual cue for detonating timebombs (red <= 30d, orange <= 90d, cyan entrypoints).
- **Interactive Inspector**: Click any node to inspect blast radius, causal propagation paths, and active findings.
- **Zero Backend**: Fully static client-side single page app.
