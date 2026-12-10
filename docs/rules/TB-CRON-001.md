# TB-CRON-001: Nonexistent Scheduled Date

- **Rule ID**: `TB-CRON-001` (never reused; [Compatibility Policy](../compatibility.md))
- **Default Confidence**: `heuristic`
- **Tier**: `stable` ([Detector Taxonomy](../taxonomy.md))

## Signal & Semantics

Detects cron expressions and Kubernetes `CronJob` / GitHub workflow `schedule` triggers configured for impossible calendar combinations (such as February 30 or day-31 in months with 30 days) or subtle day-of-month vs day-of-week OR semantics.

## Known Limitations

- Dynamic schedules computed at runtime outside YAML/cron strings are not evaluated.

## Remediation

Verify cron schedules against calendar boundaries and explicitly test monthly/leap-day triggers.
