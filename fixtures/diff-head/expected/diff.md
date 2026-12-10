### 💣 Timebomb Temporal Impact Diff

| Metric | Base | Head | Delta |
|---|---|---|---|
| Total Findings | 2 | 2 | 0 |
| Downstream Hard Reach | 7 | 12 | +5 |
| Downstream Degraded Reach | 0 | 0 | 0 |

#### 🔄 Changed Risk / Reach
| Finding ID | Severity Shift | Hard Reach Delta | Degraded Reach Delta | Days Left Delta |
|---|---|---|---|---|
| `find_bb1f6d6...` | critical -> critical | +2 | 0 | 0d |
| `find_eee5313...` | critical -> critical | +3 | 0 | 0d |

##### Propagating Edges Delta: `find_bb1f6d6...`
| Edge | Kind | Location | Evidence |
|---|---|---|---|
| `node_58091e5ba286d4dd21378df73d7bf84e0b97af8188c1b526a3ea0cf2ab406562` -> `node_f9f1b9acbbc8ad2b36a9c2c05850b2fcacc9418d7c1fb048ba607e8a4ed7ae70` | `requires` | `Dockerfile:5` | Module src/gateway.js is copied into container image node:20-alpine |
| `node_58091e5ba286d4dd21378df73d7bf84e0b97af8188c1b526a3ea0cf2ab406562` -> `node_93d46363e5dd89f7529dbcf8d93a7b4ae89ea3dd63409ddecb4da39d50c9a1ed` | `requires` | `src/gateway.js:1` | Module imports/re-exports local file ./routes |
| `node_59b8ac470e52561fd9d75e78a67d485a339ed17bf942d2a4e9e24b7b7d0acc53` -> `node_58091e5ba286d4dd21378df73d7bf84e0b97af8188c1b526a3ea0cf2ab406562` | `requires` | `src/gateway.js:5` | HTTP endpoint GET /health handled by src/gateway.js |

##### Propagating Edges Delta: `find_eee5313...`
| Edge | Kind | Location | Evidence |
|---|---|---|---|
| `node_58091e5ba286d4dd21378df73d7bf84e0b97af8188c1b526a3ea0cf2ab406562` -> `node_f9f1b9acbbc8ad2b36a9c2c05850b2fcacc9418d7c1fb048ba607e8a4ed7ae70` | `requires` | `Dockerfile:5` | Module src/gateway.js is copied into container image node:20-alpine |
| `node_141d553b1bf9d5111b165a4be62701d5a0c47647002f93d0019a500bfcfee9ca` -> `node_1057c8815f68b0e14277f47bdb3d223e40e7f502721447b55d2bdf5ee4e521e0` | `requires` | `docker-compose.yml:10` | Compose service admin bind mounts certificate ./certs/server.crt |
| `node_58091e5ba286d4dd21378df73d7bf84e0b97af8188c1b526a3ea0cf2ab406562` -> `node_93d46363e5dd89f7529dbcf8d93a7b4ae89ea3dd63409ddecb4da39d50c9a1ed` | `requires` | `src/gateway.js:1` | Module imports/re-exports local file ./routes |
| `node_59b8ac470e52561fd9d75e78a67d485a339ed17bf942d2a4e9e24b7b7d0acc53` -> `node_58091e5ba286d4dd21378df73d7bf84e0b97af8188c1b526a3ea0cf2ab406562` | `requires` | `src/gateway.js:5` | HTTP endpoint GET /health handled by src/gateway.js |

