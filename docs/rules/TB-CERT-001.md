# TB-CERT-001: X.509 Certificate Expiry

- **Rule ID**: `TB-CERT-001` (never reused; [Compatibility Policy](../compatibility.md))
- **Default Confidence**: `exact` (structured `X509Certificate` / ASN.1 validity parsing)
- **Tier**: `stable` ([Detector Taxonomy](../taxonomy.md))

## Signal & Semantics

Parses committed PEM and DER X.509 certificates offline using Node's `X509Certificate` and ASN.1 DER decoder without exposing private key material (`SEC-1`). Computes `daysRemaining` from the certificate `validTo` (`notAfter`) timestamp relative to `--now`.

## Known Limitations

- Password-protected or encrypted keystores (`.p12`, `.pfx`, `.jks`, `.keystore`) are not decrypted and emit `UNSUPPORTED_CERT_CONTAINER`.
- Short-lived ACME certificates provisioned strictly at runtime outside the repository are not visible statically.

## Remediation

Rotate expiring certificates ahead of `validTo`, avoid committing production certificates into source control, and prefer automated short-lived PKI rotation.
