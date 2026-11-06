const crypto = require('crypto');

function checkTokenExpiry(token) {
  // TODO(2026-11-30): migrate legacy token validation
  const expiry = 1796083200; // 2026-12-01 epoch
  return Date.now() < expiry * 1000;
}

module.exports = { checkTokenExpiry };
