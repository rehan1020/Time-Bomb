import { createHash } from 'node:crypto';
import { formatUtcIso, isValidCalendarDate, toUtcMs } from '@rehan-shashi/timebomb-core';

export interface DerTimeResult {
  utcMs: number;
  iso: string;
}

export interface DerCertificateInfo {
  ok: true;
  notBeforeMs: number;
  notBeforeIso: string;
  notAfterMs: number;
  notAfterIso: string;
  subject: string;
  issuer: string;
  serialHex: string;
  fingerprint256: string;
  isCa: boolean;
  hasSan: boolean;
}

export interface DerParseError {
  ok: false;
  reason: string;
}

interface Asn1Node {
  tag: number;
  contentStart: number;
  contentEnd: number;
  nextOffset: number;
}

function readAsn1Length(buf: Buffer, offset: number): { length: number; valueOffset: number } {
  if (offset >= buf.length) {
    throw new Error('Unexpected end of ASN.1 data while reading length');
  }
  const first = buf[offset]!;
  if ((first & 0x80) === 0) {
    return { length: first, valueOffset: offset + 1 };
  }
  const numBytes = first & 0x7f;
  if (numBytes === 0 || numBytes > 4 || offset + 1 + numBytes > buf.length) {
    throw new Error('Unsupported or truncated ASN.1 length');
  }
  let length = 0;
  for (let i = 0; i < numBytes; i++) {
    length = (length << 8) | buf[offset + 1 + i]!;
  }
  return { length, valueOffset: offset + 1 + numBytes };
}

function readAsn1Tlv(buf: Buffer, offset: number): Asn1Node {
  if (offset >= buf.length) {
    throw new Error('Unexpected EOF reading ASN.1 tag');
  }
  const tag = buf[offset]!;
  const { length, valueOffset } = readAsn1Length(buf, offset + 1);
  const contentEnd = valueOffset + length;
  if (contentEnd > buf.length) {
    throw new Error('Truncated ASN.1 element value');
  }
  return { tag, contentStart: valueOffset, contentEnd, nextOffset: contentEnd };
}

function readAsn1Children(buf: Buffer, start: number, end: number): Asn1Node[] {
  const children: Asn1Node[] = [];
  let cursor = start;
  while (cursor < end) {
    const node = readAsn1Tlv(buf, cursor);
    children.push(node);
    cursor = node.nextOffset;
  }
  return children;
}

/**
 * Parses ASN.1 DER UTCTime (0x17) and GeneralizedTime (0x18) directly in-repo.
 * Applies RFC 5280 UTCTime pivot: 00..49 => 2000..2049, 50..99 => 1950..1999.
 * Years >= 2050 use GeneralizedTime (YYYYMMDDHHMMSSZ).
 */
export function parseDerCertificateTime(tag: number, bytes: Buffer): DerTimeResult {
  const raw = bytes.toString('ascii').trim();
  if (tag === 0x17) {
    const m = raw.match(/^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?(Z|([+-])(\d{2})(\d{2}))$/);
    if (!m) {
      throw new Error(`Invalid ASN.1 UTCTime: "${raw}"`);
    }
    const yy = Number(m[1]);
    const year = yy <= 49 ? 2000 + yy : 1900 + yy;
    const month = Number(m[2]);
    const day = Number(m[3]);
    const hour = Number(m[4]);
    const minute = Number(m[5]);
    const second = m[6] ? Number(m[6]) : 0;
    if (!isValidCalendarDate(year, month, day) || hour > 23 || minute > 59 || second > 59) {
      throw new Error(`Invalid calendar/time values in UTCTime: "${raw}"`);
    }
    let offsetMs = 0;
    if (m[7] !== 'Z') {
      const sign = m[8] === '-' ? -1 : 1;
      offsetMs = sign * (Number(m[9]) * 60 + Number(m[10])) * 60_000;
    }
    const utcMs = toUtcMs(year, month, day, hour, minute, second, 0) - offsetMs;
    return { utcMs, iso: formatUtcIso(utcMs) };
  }

  if (tag === 0x18) {
    const m = raw.match(
      /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?(?:\.(\d+))?(Z|([+-])(\d{2})(\d{2}))$/,
    );
    if (!m) {
      throw new Error(`Invalid ASN.1 GeneralizedTime: "${raw}"`);
    }
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    const hour = Number(m[4]);
    const minute = Number(m[5]);
    const second = m[6] ? Number(m[6]) : 0;
    if (!isValidCalendarDate(year, month, day) || hour > 23 || minute > 59 || second > 59) {
      throw new Error(`Invalid calendar/time values in GeneralizedTime: "${raw}"`);
    }
    let offsetMs = 0;
    if (m[8] !== 'Z') {
      const sign = m[9] === '-' ? -1 : 1;
      offsetMs = sign * (Number(m[10]) * 60 + Number(m[11])) * 60_000;
    }
    const utcMs = toUtcMs(year, month, day, hour, minute, second, 0) - offsetMs;
    return { utcMs, iso: formatUtcIso(utcMs) };
  }

  throw new Error(`Unsupported ASN.1 time tag: 0x${tag.toString(16)}`);
}

function decodeOid(buf: Buffer, start: number, end: number): string {
  if (start >= end) return '';
  const first = buf[start]!;
  const parts = [Math.floor(first / 40), first % 40];
  let val = 0;
  for (let i = start + 1; i < end; i++) {
    const b = buf[i]!;
    val = (val << 7) | (b & 0x7f);
    if ((b & 0x80) === 0) {
      parts.push(val);
      val = 0;
    }
  }
  return parts.join('.');
}

function formatDnName(buf: Buffer, seqNode: Asn1Node): string {
  const oidNames: Record<string, string> = {
    '2.5.4.3': 'CN',
    '2.5.4.10': 'O',
    '2.5.4.11': 'OU',
    '2.5.4.6': 'C',
  };
  const parts: string[] = [];
  try {
    const rdns = readAsn1Children(buf, seqNode.contentStart, seqNode.contentEnd);
    for (const rdn of rdns) {
      const attrs = readAsn1Children(buf, rdn.contentStart, rdn.contentEnd);
      for (const attr of attrs) {
        const pair = readAsn1Children(buf, attr.contentStart, attr.contentEnd);
        if (pair.length >= 2) {
          const oid = decodeOid(buf, pair[0]!.contentStart, pair[0]!.contentEnd);
          const label = oidNames[oid];
          if (label) {
            const val = buf.subarray(pair[1]!.contentStart, pair[1]!.contentEnd).toString('utf8');
            parts.push(`${label}=${val}`);
          }
        }
      }
    }
  } catch {
    // ignore malformed optional DN children
  }
  return parts.join(', ');
}

/**
 * Parses an ASN.1 DER-encoded X.509 certificate in-repo without OpenSSL version quirks.
 */
export function parseDerCertificateInfo(der: Buffer): DerCertificateInfo | DerParseError {
  try {
    const root = readAsn1Tlv(der, 0);
    if (root.tag !== 0x30) {
      return { ok: false, reason: 'Root element is not an ASN.1 SEQUENCE' };
    }
    const certChildren = readAsn1Children(der, root.contentStart, root.contentEnd);
    if (certChildren.length < 3) {
      return { ok: false, reason: 'X.509 Certificate missing required fields' };
    }
    const tbs = certChildren[0]!;
    const tbsChildren = readAsn1Children(der, tbs.contentStart, tbs.contentEnd);

    let idx = 0;
    // Optional explicit [0] version tag (0xa0)
    if (tbsChildren[idx]?.tag === 0xa0) {
      idx++;
    }
    const serialNode = tbsChildren[idx++];
    idx++; // signature alg
    const issuerNode = tbsChildren[idx++];
    const validityNode = tbsChildren[idx++];
    const subjectNode = tbsChildren[idx++];

    if (!serialNode || !issuerNode || !validityNode || !subjectNode || validityNode.tag !== 0x30) {
      return { ok: false, reason: 'TBSCertificate missing serial/issuer/validity/subject' };
    }

    const validityChildren = readAsn1Children(
      der,
      validityNode.contentStart,
      validityNode.contentEnd,
    );
    if (validityChildren.length < 2) {
      return { ok: false, reason: 'Validity SEQUENCE has fewer than two timestamps' };
    }
    const notBefore = parseDerCertificateTime(
      validityChildren[0]!.tag,
      der.subarray(validityChildren[0]!.contentStart, validityChildren[0]!.contentEnd),
    );
    const notAfter = parseDerCertificateTime(
      validityChildren[1]!.tag,
      der.subarray(validityChildren[1]!.contentStart, validityChildren[1]!.contentEnd),
    );

    let isCa = false;
    let hasSan = false;
    for (let i = idx; i < tbsChildren.length; i++) {
      const child = tbsChildren[i]!;
      if (child.tag === 0xa3) {
        const extSeqs = readAsn1Children(der, child.contentStart, child.contentEnd);
        for (const extSeq of extSeqs) {
          if (extSeq.tag !== 0x30) continue;
          const exts = readAsn1Children(der, extSeq.contentStart, extSeq.contentEnd);
          for (const ext of exts) {
            const fields = readAsn1Children(der, ext.contentStart, ext.contentEnd);
            if (fields.length === 0 || fields[0]!.tag !== 0x06) continue;
            const oid = decodeOid(der, fields[0]!.contentStart, fields[0]!.contentEnd);
            if (oid === '2.5.29.17') {
              hasSan = true;
            } else if (oid === '2.5.29.19') {
              const oct = fields[fields.length - 1]!;
              if (oct.tag === 0x04 && oct.contentEnd - oct.contentStart >= 5) {
                const inner = readAsn1Children(der, oct.contentStart, oct.contentEnd);
                if (inner[0]?.tag === 0x30) {
                  const bcChildren = readAsn1Children(
                    der,
                    inner[0]!.contentStart,
                    inner[0]!.contentEnd,
                  );
                  if (bcChildren[0]?.tag === 0x01 && der[bcChildren[0]!.contentStart] !== 0) {
                    isCa = true;
                  }
                }
              }
            }
          }
        }
      }
    }

    const serialHex = der
      .subarray(serialNode.contentStart, serialNode.contentEnd)
      .toString('hex')
      .toUpperCase();

    const digestHex = createHash('sha256').update(der).digest('hex').toUpperCase();
    const fingerprint256 = digestHex.match(/../g)?.join(':') ?? digestHex;

    return {
      ok: true,
      notBeforeMs: notBefore.utcMs,
      notBeforeIso: notBefore.iso,
      notAfterMs: notAfter.utcMs,
      notAfterIso: notAfter.iso,
      subject: formatDnName(der, subjectNode) || 'SAN-only / unspecified CN',
      issuer: formatDnName(der, issuerNode) || 'Unknown Issuer',
      serialHex,
      fingerprint256,
      isCa,
      hasSan,
    };
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof Error ? err.message : String(err),
    };
  }
}
