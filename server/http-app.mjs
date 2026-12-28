import { localDemo } from './local-demo.mjs';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ApiError } from './errors.mjs';
import { createSessionManager, readBearer } from './auth.mjs';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.ico': 'image/x-icon', '.wasm': 'application/wasm', '.task': 'application/octet-stream', '.tflite': 'application/octet-stream', '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8', '.woff2': 'font/woff2',
};

function securityHeaders(res) {
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('referrer-policy', 'no-referrer');
  res.setHeader('x-frame-options', 'DENY');
  res.setHeader('permissions-policy', 'camera=(), microphone=(), geolocation=(), payment=()');
}

function sendJson(res, status, data, extraHeaders = {}) {
  const body = Buffer.from(JSON.stringify(data), 'utf8');
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8', 'content-length': body.length,
    'cache-control': 'no-store', ...extraHeaders,
  });
  res.end(body);
}

async function readJson(req, limit) {
  const type = String(req.headers['content-type'] ?? '');
  if (!type.toLowerCase().startsWith('application/json')) throw new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', '请求必须是 application/json。');
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new ApiError(413, 'PAYLOAD_TOO_LARGE', '请求正文过大。');
    chunks.push(chunk);
  }
  if (size === 0) return {};
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('not object');
    return value;
  } catch { throw new ApiError(400, 'INVALID_JSON', '请求正文不是合法的 JSON 对象。'); }
}

function createRateLimiter(limit, windowMs = 60_000) {
  const buckets = new Map();
  return function hit(key) {
    const now = Date.now();
    let entries = buckets.get(key);
    if (!entries) { entries = []; buckets.set(key, entries); }
    while (entries.length && entries[0] <= now - windowMs) entries.shift();
    if (entries.length >= limit) return false;
    entries.push(now);
    if (buckets.size > 5000) {
      for (const [k, v] of buckets) if (!v.length || v[v.length - 1] <= now - windowMs) buckets.delete(k);
    }
    return true;
  };
}

function createStaticHandler(distPath) {
  const root = path.resolve(distPath);
  return function serveStatic(req, res, pathname) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return false;
    let decoded;
    try { decoded = decodeURIComponent(pathname); } catch { sendJson(res, 400, { error: { code: 'BAD_PATH', message: '路径编码不合法。' } }); return true; }
    if (decoded.includes('\0') || decoded.includes('\\')) { sendJson(res, 400, { error: { code: 'BAD_PATH', message: '路径不合法。' } }); return true; }
    const parts = decoded.split('/').filter(Boolean);
    if (parts.some((p) => p.startsWith('.'))) { sendJson(res, 404, { error: { code: 'NOT_FOUND', message: '找不到资源。' } }); return true; }
    let relative;
    try { relative = decodeURIComponent(pathname); } catch { relative = pathname; }
    const candidate = path.resolve(root, '.' + relative);
    const inside = candidate === root || candidate.startsWith(root + path.sep);
    if (!inside) { sendJson(res, 403, { error: { code: 'FORBIDDEN', message: '禁止访问。' } }); return true; }
    let file = candidate;
    let stat = null;
    try { stat = fs.statSync(file); if (!stat.isFile()) stat = null; } catch { stat = null; }
    const ext = path.extname(candidate).toLowerCase();
    if (!stat) {
      if (ext && ext !== '.html') { sendJson(res, 404, { error: { code: 'NOT_FOUND', message: '找不到资源。' } }); return true; }
      file = path.join(root, 'index.html');
      try { stat = fs.statSync(file); } catch { sendJson(res, 404, { error: { code: 'NOT_BUILT', message: '前端尚未构建，请运行 npm run build。' } }); return true; }
    }
    if (!file.startsWith(root + path.sep)) { sendJson(res, 404, { error: { code: 'NOT_FOUND', message: '找不到资源。' } }); return true; }
    securityHeaders(res);
    const headers = {
      'content-type': MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
      'content-length': stat.size,
      'cache-control': file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : (path.extname(file) === '.html' ? 'no-cache' : 'public, max-age=3600'),
      'content-security-policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; worker-src 'self' blob:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
    };
    res.writeHead(200, headers);
    if (req.method === 'HEAD') { res.end(); return true; }
    fs.createReadStream(file).on('error', () => { try { res.destroy(); } catch { /* ignore */ } }).pipe(res);
    return true;
  };
}

export function createHttpServer({ config, service, sessions = createSessionManager(config.sessionSecret, config.sessionTtlSeconds), staticDir = null, nowMs = () => Date.now() }) {
  const rateLimit = createRateLimiter(config.rateLimitPerMinute);
  const serveStatic = staticDir ? createStaticHandler(staticDir) : null;
  return http.createServer(async (req, res) => {
    securityHeaders(res);
    let url;
    try { url = new URL(req.url ?? '/', `http://${req.headers.host ?? '127.0.0.1'}`); }
    catch { sendJson(res, 400, { error: { code: 'BAD_URL', message: '请求地址不合法。' } }); return; }
    const { pathname } = url;
    if (serveStatic && pathname.startsWith('/api/local-video/')) {
      localDemo(req, res, () => { res.writeHead(404); res.end(); });
      return;
    }
    const origin = req.headers.origin;
    const ownHostOrigin = `http://${req.headers.host ?? ''}`;
    const originAllowed = !origin || origin === ownHostOrigin || config.allowedOrigins.includes(origin);
    if (originAllowed && origin) {
      res.setHeader('access-control-allow-origin', origin);
      res.setHeader('access-control-allow-headers', 'authorization, content-type, idempotency-key');
      res.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS');
      res.setHeader('vary', 'Origin');
    }
    if (req.method === 'OPTIONS') {
      if (!originAllowed) { sendJson(res, 403, { error: { code: 'ORIGIN_NOT_ALLOWED', message: '请求来源不在白名单中。' } }); return; }
      res.writeHead(204, { 'access-control-max-age': '600' }); res.end(); return;
    }
    if (!pathname.startsWith('/api/')) {
      if (serveStatic && originAllowed) { if (serveStatic(req, res, pathname)) return; }
      sendJson(res, 404, { error: { code: 'NOT_FOUND', message: '找不到资源。' } }); return;
    }
    if (!originAllowed) { sendJson(res, 403, { error: { code: 'ORIGIN_NOT_ALLOWED', message: '请求来源不在白名单中。' } }); return; }
    let deviceId = null;
    const bearer = readBearer(req);
    if (bearer) deviceId = sessions.verify(bearer);
    const ip = (config.trustProxy && typeof req.headers['x-forwarded-for'] === 'string' ? req.headers['x-forwarded-for'].split(',')[0].trim() : req.socket.remoteAddress) ?? 'unknown';
    const rateKey = deviceId || ip;
    if (!rateLimit(rateKey)) {
      sendJson(res, 429, { error: { code: 'RATE_LIMITED', message: '请求过于频繁，请稍后重试。' } }, { 'retry-after': '60' });
      return;
    }
    try {
      if (req.method === 'GET' && pathname === '/api/health') {
        sendJson(res, 200, { ...service.getHealth(), service: 'vangle-ai-gateway', version: '0.1.0', serverTime: new Date(nowMs()).toISOString() });
        return;
      }
      if (req.method === 'GET' && pathname === '/api/ai/pricing') {
        sendJson(res, 200, service.getPricingPublic());
        return;
      }
      if (req.method === 'POST' && pathname === '/api/session') {
        const keep = bearer ? sessions.verify(bearer) : null;
        const id = keep || `dev_${crypto.randomUUID()}`;
        sendJson(res, 200, { deviceId: id, token: sessions.issue(id), tokenType: 'Bearer', anonymous: true, note: '匿名设备令牌，只用于配额、幂等与隔离；不是账号。' });
        return;
      }
      const requireAuth = () => {
        if (!deviceId) throw new ApiError(401, 'AUTH_REQUIRED', '缺少或无效的匿名会话令牌。');
      };
      if (req.method === 'GET' && pathname === '/api/ai/history') {
        requireAuth();
        const limit = Number(url.searchParams.get('limit') ?? 20);
        sendJson(res, 200, { items: service.history(deviceId, Number.isFinite(limit) ? limit : 20) });
        return;
      }
      if (req.method === 'POST' && pathname === '/api/ai/quote') {
        requireAuth();
        const body = await readJson(req, 128 * 1024);
        sendJson(res, 200, service.quote(deviceId, body));
        return;
      }
      const requestMatch = /^\/api\/ai\/requests\/([^/]+)(?:\/(confirm|cancel))?$/.exec(pathname);
      if (requestMatch) {
        requireAuth();
        const id = requestMatch[1];
        const action = requestMatch[2];
        if (req.method === 'GET' && !action) { sendJson(res, 200, { request: service.getRequest(deviceId, id) }); return; }
        if (req.method === 'POST' && action === 'confirm') {
          // Drain/cap the small body (confirm has no meaningful fields).
          try { await readJson(req, 4096); } catch (error) { if (!(error instanceof ApiError && error.code === 'UNSUPPORTED_MEDIA_TYPE')) throw error; }
          const key = req.headers['idempotency-key'];
          const result = await service.confirm(deviceId, id, Array.isArray(key) ? key[0] : key);
          sendJson(res, 200, { request: result });
          return;
        }
        if (req.method === 'POST' && action === 'cancel') { sendJson(res, 200, { request: service.cancel(deviceId, id) }); return; }
      }
      throw new ApiError(404, 'NOT_FOUND', '找不到 API 资源。');
    } catch (error) {
      if (error instanceof ApiError) {
        sendJson(res, error.status, { error: { code: error.code, message: error.message, ...error.extra } });
        return;
      }
      // Never reflect internal error messages or request data to the client.
      console.error(`[vangle] internal error ${new Date().toISOString()}: ${error instanceof Error ? error.name : 'unknown'}`);
      sendJson(res, 500, { error: { code: 'INTERNAL_ERROR', message: '服务内部错误，请稍后重试。' } });
    }
  });
}

export { createStaticHandler, createRateLimiter, readJson };
