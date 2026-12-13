# @rehan-shashi/timebomb-edge

Serverless edge functions powering Timebomb badges, OpenGraph preview cards, and repository URL-swap endpoints.

## Endpoints

- `GET /badge.svg?days=14&label=expires`: Dynamic shields.io-compatible SVG countdown badge.
- `GET /card.svg?detector=...&days=...&severity=...`: Dynamic 1200x630 OpenGraph visual preview card.
- `GET /swap?url=https://github.com/org/repo`: URL-swap handler for repo viewer redirection.
- `GET /healthz`: Health check endpoint.
