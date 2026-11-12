# DRAFT (agent-prepared; requires human review before use)

# Runbook: Handling Corpus Takedown Requests

This operational runbook guides Timebomb maintainers through processing and verifying takedown or opt-out requests for repositories analyzed in public pilot datasets or benchmarks.

## Maintainer Roles & Accounts

- **Primary Handler**: `HUMAN: primary maintainer account handle`
- **Secondary Handler (Backup)**: `HUMAN: backup maintainer account handle`
- **Security / Legal Escalation**: `HUMAN: legal or compliance liaison`

---

## Step 1: Intake and Triage

1. Monitor the dedicated takedown queue: `HUMAN: intake channel or mailbox`.
2. Acknowledge receipt of the request within `HUMAN: target acknowledgment SLA (e.g. 24 business hours)` using the template below.
3. Record the ticket in the internal tracking log: `HUMAN: internal tracking sheet or issue board`.

## Step 2: Verification of Requester Authority

Verify that the requester is authorized to request removal:

- **GitHub / GitLab / Bitbucket**: Confirm requester is an owner, admin, or documented maintainer in the target repository (via `SECURITY.md`, `CODEOWNERS`, or commit history).
- **Domain Verification**: Verify email domain matches project or organization domain.
- If authority is ambiguous, request a confirming comment or commit from a verified repository owner account.

## Step 3: Execution of Removal

Execute removal across all applicable layers:

1. **Local Pilot Directory**:
   ```bash
   # Remove repository clone and generated labels
   rm -rf corpus/pilot/repos/<target-repo-name>
   # Remove any specific labeled findings from corpus/pilot/labels.csv
   ```
2. **Recompute Summaries**:
   ```bash
   pnpm pilot:summarize
   ```
3. **Opt-Out Blocklist**:
   Add the repository canonical git URL to the opt-out blocklist to prevent re-ingestion.
4. **Git History & Releases**:
   If raw repository names or finding evidence were committed to public branches or releases, evaluate whether a release erratum or git history scrub (`git filter-repo`) is required per project policy.
   _Maintainer sign-off required: `HUMAN: maintainer sign-off`._

## Step 4: Requester Confirmation

Send the completion confirmation to the requester using the response template.

### Response Template

```text
Subject: Re: Timebomb Corpus Takedown Request - [Repository Name]

Hello [Requester Name],

We have verified your request to remove [Repository URL] from the Timebomb evaluation datasets and pilot benchmarks.

Action taken:
1. All local clone data and findings associated with your repository have been purged from our active evaluation workspace.
2. Benchmark summaries have been recomputed without your repository data.
3. Your repository URL has been added to our permanent exclusion list. Future automated corpus runs will skip it.

If you have any questions or require further assistance, please let us know.

Best regards,
Timebomb Maintainer Team
[HUMAN: maintainer signature]
```

## Step 5: Incident Logging

Log the completion date, repository URL, requester handle, and commit/hash deltas in `HUMAN: private maintainer compliance log`.
