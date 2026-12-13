# Timebomb Time Semantics Specification

This document defines the exact, deterministic, locale-free UTC time model implemented by Timebomb (Contract **DET-1**, **DET-3**, Phase **R15**). Every rule below is enforced by `test/time-semantics.test.ts`.

---

## 1. UTC Instant Model & Date-Only Boundary Policy

All timestamps, deadlines, and comparisons inside Timebomb are normalized to **UTC instants** (milliseconds since Unix epoch `1970-01-01T00:00:00.000Z`). Host local timezones (`process.env.TZ`), host `Intl` locales, and JavaScript `new Date(string)` fallback parsing are forbidden in domain logic.

### Date-Only Literal Semantics (`YYYY-MM-DD`)

When a date-only string is interpreted without an explicit time-of-day component, its canonical UTC instant depends on its semantic role:

| Role / Detector Context                                                              | Boundary Policy              | Canonical UTC Instant      |
| ------------------------------------------------------------------------------------ | ---------------------------- | -------------------------- |
| `--now YYYY-MM-DD` (CLI simulated clock)                                             | Start of day UTC             | `YYYY-MM-DDT00:00:00.000Z` |
| Certificate `notBefore` / `validFrom`                                                | Start of day UTC             | `YYYY-MM-DDT00:00:00.000Z` |
| `TB-TODO-001` review/cleanup marker (`TODO(YYYY-MM-DD)`, `FIXME(YYYY-MM-DD)`)        | Start of day UTC             | `YYYY-MM-DDT00:00:00.000Z` |
| `TB-DATE-001` cutoff comparisons (`now < date`, `now >= date`)                       | Start of day UTC             | `YYYY-MM-DDT00:00:00.000Z` |
| `TB-EOL-001` end-of-life cutoff dates (`eol: "2026-04-30"`)                          | Start of day UTC             | `YYYY-MM-DDT00:00:00.000Z` |
| Strict expiry-through-date (`license_expiry`, `trial_end`, `valid_until`, `expires`) | **Inclusive end of day UTC** | `YYYY-MM-DDT23:59:59.999Z` |
| `now > YYYY-MM-DD` comparisons in code (`TB-DATE-001`)                               | **Inclusive end of day UTC** | `YYYY-MM-DDT23:59:59.999Z` |

### Strict `--now` Validation (`TimebombClock`)

`--now` MUST be one of:

1. Full ISO-8601 UTC/offset instant: `YYYY-MM-DDTHH:MM:SS(.sss)?(Z|±HH:MM|±HHMM)` (normalized to UTC), or
2. Date-only ISO-8601 calendar date: `YYYY-MM-DD` (normalized to `YYYY-MM-DDT00:00:00.000Z`).

Invalid calendar dates (e.g. `2026-02-30`), timezone-less datetimes (`2026-12-10T12:00:00`), locale strings (`Dec 10, 2026`), slash formats (`12/10/2026`), or unparseable values MUST fail with **CLI exit code 2**.

---

## 2. `daysRemaining`, Rounding, Formatting, and Status Classes

### Calculation & Rounding

```text
daysRemaining = Math.floor((deadlineMs - nowMs) / 86_400_000)
```

Because `Math.floor` rounds toward negative infinity:

- `+0.9` days (`+21.6h` remaining) -> `0` days remaining
- `-0.7` days (`-16.8h` past deadline) -> `-1` days remaining -> formatted as **`EXPIRED (-1d)`**

### Canonical Display Formatting

All human-readable outputs (Markdown tables, cards, CLI output) MUST use the single shared helper `formatDaysRemaining(daysRemaining, status)`:

| Status / `daysRemaining`             | Rendered String                         |
| ------------------------------------ | --------------------------------------- |
| `not-yet-valid`                      | `NOT YET VALID (+Xd)` / `NOT YET VALID` |
| `already-triggered-cutoff`           | `TRIGGERED (Xd)`                        |
| `expired` or `daysRemaining <= 0`    | `EXPIRED (${daysRemaining}d)`           |
| `upcoming` (`daysRemaining > 0`)     | `${daysRemaining}d`                     |
| `unknown` / `daysRemaining === null` | `Indefinite`                            |

### Explicit Finding Status Classes

Every `Finding` may carry `status?: FindingStatus`:

- `expired`: `deadlineMs <= nowMs` for an expiration/deprecation/EOL finding
- `upcoming`: `deadlineMs > nowMs`
- `not-yet-valid`: X.509 `notBefore` or JWT `nbf` is strictly in the future (`notBeforeMs > nowMs`)
- `already-triggered-cutoff`: past literal in a `"now >= date"` / `"now > date"` guard (condition has already permanently flipped)
- `unknown`: pattern/cron/DST/leap issue without a deterministic scalar instant, or unparseable deadline

---

## 3. Scan Horizon (`--horizon`, Config `horizonDays`)

- Default horizon: **`730d`** (`horizonDays: 730` in `.timebomb.yml`, overridden by `--horizon <duration>` supporting `<N>d`, `<N>h`, `<N>y`, or `<N>`). Invalid `--horizon` values exit with code **2**.
- Upcoming findings with `daysRemaining !== null && daysRemaining > horizonDays` (such as Year 2038 overflow in `2038-01-19`) are placed in `report.beyondHorizonFindings` and **excluded from headline `report.findings` and headline shock counts**.
- **Expired findings**, `not-yet-valid`, `already-triggered-cutoff`, and `unknown` (`daysRemaining === null`) findings are **always kept in `report.findings`**, regardless of horizon.

---

## 4. In-Repo, Locale-Free Date Parsing Policy

All date parsing is implemented in `packages/core/src/datetime.ts` using pure integer calendar validation (`YYYY-MM-DD`, leap-year rule `y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0)` so `2100` is NOT leap and `2400` IS leap; invalid dates like `Feb 30` or `2025-02-29` are strictly rejected rather than rolled over).

- **ISO-8601**: `YYYY-MM-DD`, full ISO timestamp with `Z` or numeric offset. Years `0000`–`9999` supported explicitly (four-digit `Date.UTC` quirks avoided via `setUTCFullYear`).
- **RFC 2822 / HTTP & OpenSSL Dates**: English month names only (`Jan`..`Dec`), case-sensitive or ASCII lowercase, e.g. `Dec  9 07:05:13 2026 GMT` or `Tue, 10 Dec 2026 07:05:13 GMT`.
- **Slash / Ambiguous Dates (`AA/BB/YYYY`)**:
  - If `AA > 12` and `BB <= 12`: parsed as `DD/MM/YYYY` (`exact`).
  - If `AA <= 12` and `BB > 12`: parsed as `MM/DD/YYYY` (`exact`).
  - If **both `AA <= 12` and `BB <= 12`**: **rejected as `ambiguous_date`** — Timebomb never guesses between US and EU date order.
- **Two-Digit Years**: RFC/OpenSSL UTCTime pivot policy `00–49 => 2000–2049`, `50–99 => 1950–1999` for X.509 ASN.1 `UTCTime` (per RFC 5280 §4.1.2.5.1), and generic 2-digit pivot `00–69 => 2000–2069`, `70–99 => 1970–1999` marked `heuristic`.
- **Epoch Values**: `|n| < 1e11` interpreted as seconds, `1e11 <= |n| < 1e14` as milliseconds, `|n| >= 1e14` as microseconds (all marked `heuristic`), supporting negative (pre-1970) and far-future timestamps within JavaScript `Date` limits (`±8.64e15 ms`).
- **Leap Seconds (`23:59:60`)**: Rejected by strict validation (`reason: 'leap_second'`) unless `allowLeapSecondClamp: true` is passed, in which case it clamps cleanly to `23:59:59.999Z`.

---

## 5. Detector-Specific Time Semantics

### `TB-CERT-001` (X.509 ASN.1 DER & PEM)

- Validity fields (`notBefore`, `notAfter`) are parsed directly in-repo from ASN.1 DER (`UTCTime` tag `0x17` with 1950–2049 pivot; `GeneralizedTime` tag `0x18` required for years `>= 2050`), cross-checked with `node:crypto` `X509Certificate` when available.
- Multi-cert PEM bundles emit one node/finding per certificate (`index = 0, 1, 2...`), tolerant of CRLF and whitespace/junk outside certificate blocks. Truncated/malformed PEM headers emit diagnostic `MALFORMED_CERTIFICATE`.
- Inline escaped PEM in config files (`.yaml`, `.json`, `.env` containing `-----BEGIN CERTIFICATE-----\\n...`) and Base64 `tls.crt` fields in Kubernetes `Secret` manifests are decoded with bounded size caps.
- Binary keystores (`.p12`, `.pfx`, `.jks`, `.keystore`) emit diagnostic `UNSUPPORTED_CERT_CONTAINER` and never attempt password guessing.

### `TB-Y2038-001` (Epoch Overflow Variants)

- Signed 32-bit `int32_t` / SQL `INT` / `INTEGER` / `INT4` / `@db.Int` / MySQL `TIMESTAMP`: **`2038-01-19T03:14:07.000Z`**
- Unsigned 32-bit `uint32_t` / `INT UNSIGNED`: **`2106-02-07T06:28:15.000Z`**
- NTP 32-bit era rollover (`ntp_time` / `ntp32`): **`2036-02-07T06:28:16.000Z`**
- 2-digit-year COBOL-style (`PIC 9(6)` YYMMDD patterns): flagged without a fixed UTC rollover (`status: 'unknown'`, heuristic)
- JavaScript `Date` max (`+275760-09-13T00:00:00.000Z`): noted when max-date sentinels are compared heuristically
- **Out of scope**: GPS 1024-week rollover (hardware/NMEA receiver firmware; documented as unsupported).

### `TB-CRON-001` (Dialects & Calendar Reachability)

- Dialects identified from context:
  - `github-actions`: 5 fields, UTC only, DOM & DOW **OR** semantics
  - `k8s-cronjob`: 5 fields or `@macros` (`@yearly`, `@monthly`, `@weekly`, `@daily`, `@hourly`, `@reboot` -> no schedule trigger), optional `CRON_TZ` / `timeZone` checked against vendored DST gap/overlap windows
  - `quartz`: 6 or 7 fields supporting `?`, `L`, `W`, `#` (`DOW#N` limited to `1..5`)
  - `aws-eventbridge`: `cron(m h dom mon dow year)` (6 fields with `?`)
  - `classic-5`: 5-field Vixie cron (`?` rejected outside Quartz/AWS; DOM+DOW OR semantics)
- Ambiguous field counts / dialect syntax emit diagnostic `CRON_AMBIGUOUS_DIALECT` rather than guessing.
- Flags impossible calendar dates (`Feb 30`, `Apr 31`, etc.), `Feb 29`-only schedules (`leap-day-only`), `DOW#6`, and unreachable schedules.

### `TB-DST-001` (No Host `Intl`)

- Recorded in **ADR 006**: `TB-DST-001` NEVER calls `Intl.DateTimeFormat` or queries host tzdata. Transition checks use only the static vendored DST table in `@rehan-shashi/timebomb-eol-data` / `@rehan-shashi/timebomb-core`.

### `TB-DATE-001` & `TB-LICENSE-001` Precision Rules

- `TB-DATE-001` handles `Date.UTC(y, m0, d)` (0-indexed month), Python `datetime(y, m, d)`, Go `time.Date(y, m, d, ...)`, Java `LocalDate.of(y, m, d)`, template literals / string concatenation, and single-hop same-file `const X = 'YYYY-MM-DD'` propagation (heuristic). Ignores copyright notices, changelogs/doc headings, and version strings (`v2026.01.01`).
- `TB-LICENSE-001` requires explicit licensing/trial/subscription/evaluation key context (rejecting bare generic `expires:` fields on sessions, caches, or cookies).
