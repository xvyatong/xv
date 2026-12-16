import crypto from 'node:crypto';

export function signingPayload({ timestamp, nonce, method, pathname, rawBody }) {
  const bodyHash = crypto.createHash('sha256').update(rawBody).digest('hex');
  return `${timestamp}.${nonce}.${String(method).toUpperCase()}.${pathname}.${bodyHash}`;
}

export function signRequest(secret, fields) {
  return crypto.createHmac('sha256', secret).update(signingPayload(fields)).digest('hex');
}

export function signaturesMatch(secret, fields, presented) {
  const expected = signRequest(secret, fields);
  const got = String(presented || '').replace(/^v1=/, '');
  if (!/^[0-9a-f]{64}$/.test(got)) return false;
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(got));
}
