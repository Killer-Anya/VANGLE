import crypto from 'node:crypto';

function sign(value, secret) {
  return crypto.createHmac('sha256', secret).update(value).digest('base64url');
}

export function createSessionManager(secret, ttlSeconds = 30 * 24 * 3600) {
  if (!secret || secret.length < 16) throw new Error('Session secret must be at least 16 characters');
  return {
    issue(deviceId) {
      const payload = Buffer.from(JSON.stringify({
        sub: deviceId, iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + ttlSeconds,
      })).toString('base64url');
      return `${payload}.${sign(payload, secret)}`;
    },
    verify(token) {
      if (typeof token !== 'string' || token.length > 2048) return null;
      const [payload, signature, extra] = token.split('.');
      if (!payload || !signature || extra !== undefined) return null;
      const expected = Buffer.from(sign(payload, secret));
      const got = Buffer.from(signature);
      if (expected.length !== got.length || !crypto.timingSafeEqual(expected, got)) return null;
      try {
        const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
        if (typeof data.sub !== 'string' || !/^[a-zA-Z0-9_-]{8,80}$/.test(data.sub)) return null;
        if (!Number.isInteger(data.exp) || data.exp < Math.floor(Date.now() / 1000)) return null;
        return data.sub;
      } catch { return null; }
    },
  };
}

export function readBearer(req) {
  const header = req.headers.authorization;
  if (typeof header !== 'string') return null;
  const match = /^Bearer\s+([^\s]+)$/i.exec(header.trim());
  return match ? match[1] : null;
}
