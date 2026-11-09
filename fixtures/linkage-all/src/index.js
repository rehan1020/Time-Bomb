// Source file demonstrating various latent timebombs

// TB-DATE-001: Date cutoff
if (Date.now() < new Date('2026-12-31')) {
  console.log('Active before cutoff');
}

// TB-TODO-001: Temporal TODO marker
// TODO(2026-11-30): migrate legacy token validation

// TB-LICENSE-001: License expiration constant
const license_expiry = '2026-12-31';

// TB-Y2038-001: 32-bit timestamp column
// CREATE TABLE sessions (expires_at INT NOT NULL);

// TB-DST-001: Daylight saving time 24h arithmetic
const nextDay = Date.now() + 86400000;

// TB-LEAP-001: Leap year hardcoded Feb 29
const leapDate = '2028-02-29';

// TB-KEY-001: Committed JWT token with exp claim (exp: 1789123456 -> 2026-09-12)
const token =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiZXhwIjoxNzg5MTIzNDU2fQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';

module.exports = { cutoff, license_expiry, nextDay, leapDate, token };
