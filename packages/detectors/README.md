# `@rehan-shashi/timebomb-detectors`

Complete temporal failure detector suite for **Timebomb** (IDs `TB-*`).

## Detectors Implemented

| ID                 | Name                            | Default Confidence | Signal                                                 |
| ------------------ | ------------------------------- | ------------------ | ------------------------------------------------------ |
| **TB-CERT-001**    | X.509 Certificate Expiry        | `exact`            | PEM certificate expiry parsing                         |
| **TB-EOL-001**     | End-of-Life Runtime / Image     | `exact`            | Dockerfile `FROM`, `.nvmrc`, `engines` vs EOL snapshot |
| **TB-CRON-001**    | Nonexistent Scheduled Date      | `exact`            | Day-31 in 30-day months, Feb 30/31                     |
| **TB-TODO-001**    | Temporal Comment Marker         | `exact`            | `TODO(YYYY-MM-DD)` / `FIXME(YYYY)` regex               |
| **TB-GHA-001**     | GitHub Action Deprecation       | `exact`            | `uses:` action refs against deprecation list           |
| **TB-DATE-001**    | Hardcoded Date Cutoff           | `heuristic`        | Date comparison operators in conditionals              |
| **TB-Y2038-001**   | Year 2038 32-bit Epoch Overflow | `heuristic`        | 32-bit integer timestamp columns                       |
| **TB-DST-001**     | DST Transition Sensitivity      | `heuristic`        | Fixed 86,400s day arithmetic                           |
| **TB-LEAP-001**    | Leap Year Sensitivity           | `heuristic`        | 365-day year constants, Feb 29 assumptions             |
| **TB-KEY-001**     | Token / Key Expiry Claim        | `heuristic`        | Embedded JWT tokens with `exp` claims                  |
| **TB-LICENSE-001** | License / Trial Expiry          | `heuristic`        | Config license expiry dates                            |

## Public API

```typescript
import {
  runAllDetectors,
  ALL_DETECTORS,
  CertExpiryDetector,
  EolDetector,
  CronDetector,
  TodoDetector,
  GhaDeprecationDetector,
  DateCutoffDetector,
  Y2038Detector,
  DstSensitivityDetector,
  LeapYearDetector,
  KeyExpiryDetector,
  LicenseExpiryDetector,
} from '@rehan-shashi/timebomb-detectors';
```
