# Security Policy

## Supported Versions

| Version | Supported          |
| ------- | ------------------ |
| 1.x     | :white_check_mark: |
| < 1.0   | :x:                |

## Reporting a Vulnerability

The Timebomb project treats security seriously. Because Timebomb analyzes third-party codebases, security boundaries around static parsing and untrusted file handling are paramount:

- **No Code Execution**: Timebomb is strictly a static analyzer. Any behavior that causes execution of scanned repository files is considered a critical security vulnerability.
- **Path Traversal**: Timebomb strictly confines all file access within the scanned repository root. Symlinks pointing outside the repository root are ignored.
- **Resource Exhaustion**: Parser timeouts and file size limits protect against ReDoS and decompression bombs.

If you discover a security vulnerability in Timebomb:

1. Please **do not** report it as a public issue.
2. Email security findings to `security@timebomb.dev` (or open a confidential security advisory on GitHub).
3. Include reproduction steps, a minimal reproduction fixture, and potential impact.

We will acknowledge receipt within 48 hours and provide updates through coordinated disclosure.
