# @rehan-shashi/timebomb-action

Official GitHub Action for Timebomb. Scans pull requests, generates SARIF alerts for GitHub Security, and posts reach delta comments.

## Usage

```yaml
- name: Run Timebomb
  uses: timebomb-dev/timebomb@v1
  with:
    github-token: ${{ secrets.GITHUB_TOKEN }}
    fail-on: 'critical'
    sarif-file: 'timebomb.sarif'
```
