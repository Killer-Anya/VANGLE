import fs from 'node:fs';
import fsp from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { pipeline } from 'node:stream';

const ROUTE_PATTERN = /^\/api\/local-video\/27\/([^/]+)\.mp4$/;
const KEY_PATTERN = /^[A-Za-z0-9._-]+$/;
const FETCH_SITES = new Set(['same-origin', 'none']);
const READ_FLAGS = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0);

export function createDemoMedia(root, files) {
  if (typeof root !== 'string' || root.length === 0 || root.includes('\0')) {
    throw new TypeError('root must be a non-empty directory path');
  }
  if (files === null || typeof files !== 'object' || Array.isArray(files)) {
    throw new TypeError('files must be an object of relative paths');
  }

  const rootAbs = path.resolve(root);
  const whitelist = new Map();

  for (const [key, relative] of Object.entries(files)) {
    if (!isValidKey(key)) continue;
    const parts = parseRelativePath(relative);
    if (parts === null) continue;
    const candidate = path.resolve(rootAbs, ...parts);
    if (!isStrictlyInside(rootAbs, candidate)) continue;
    whitelist.set(key, parts);
  }

  return function demoMedia(req, res, next) {
    let match = null;
    try {
      match = matchRequest(req);
    } catch {
      match = null;
    }

    if (match === null) {
      next();
      return;
    }

    const gate = checkRequest(req);
    if (gate === 405) {
      sendText(req, res, 405, 'Method Not Allowed', { Allow: 'GET, HEAD' });
      return;
    }
    if (gate !== 200) {
      sendText(req, res, 403, 'Forbidden');
      return;
    }
    if (match.key === null) {
      sendText(req, res, 404, 'Not Found');
      return;
    }

    void serveFile(req, res, match.key, whitelist, rootAbs).catch(() => {
      if (!res.headersSent) {
        sendText(req, res, 404, 'Not Found');
      } else if (!res.destroyed) {
        res.destroy();
      }
    });
  };
}

function isValidKey(key) {
  return (
    typeof key === 'string' &&
    key.length > 0 &&
    key.length <= 128 &&
    key !== '.' &&
    key !== '..' &&
    KEY_PATTERN.test(key)
  );
}

function parseRelativePath(value) {
  if (typeof value !== 'string' || value.length === 0 || value.includes('\0')) return null;
  if (path.isAbsolute(value) || path.win32.isAbsolute(value) || /^[A-Za-z]:/.test(value)) return null;
  if (value.includes('\\')) return null;

  const parts = value.split('/');
  for (const part of parts) {
    if (part === '' || part === '.' || part === '..') return null;
  }
  return Object.freeze(parts);
}

function isStrictlyInside(parent, child) {
  const relative = path.relative(parent, child);
  return (
    relative !== '' &&
    relative !== '..' &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  );
}

function matchRequest(req) {
  if (req === null || typeof req !== 'object' || typeof req.url !== 'string') return null;

  let rawPath;
  const url = req.url;
  if (url.startsWith('/')) {
    const queryAt = url.indexOf('?');
    rawPath = queryAt === -1 ? url : url.slice(0, queryAt);
  } else {
    const absolute = /^https?:\/\/[^/?#]*(\/[^?#]*)?/i.exec(url);
    if (absolute === null) return null;
    rawPath = absolute[1] ?? '/';
  }

  const route = ROUTE_PATTERN.exec(rawPath);
  if (route === null) return null;

  let key;
  try {
    key = decodeURIComponent(route[1]);
  } catch {
    return { key: null };
  }
  return { key: isValidKey(key) ? key : null };
}

function getHeader(req, name) {
  const headers = req.headers;
  if (headers === null || typeof headers !== 'object') return undefined;
  if (Object.prototype.hasOwnProperty.call(headers, name)) return headers[name];
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === name) return headers[key];
  }
  return undefined;
}

function isLoopbackAddress(address) {
  if (typeof address !== 'string') return false;
  const value = address.toLowerCase();

  if (net.isIPv4(value)) return value.startsWith('127.');
  if (value === '::1') return true;

  if (value.startsWith('::ffff:')) {
    const mapped = value.slice(7);
    if (net.isIPv4(mapped)) return mapped.startsWith('127.');
  }

  if (!net.isIPv6(value)) return false;
  let canonical;
  try {
    canonical = new URL(`http://[${value}]`).hostname.slice(1, -1);
  } catch {
    return false;
  }
  if (canonical === '::1') return true;

  const mappedHex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(canonical);
  if (mappedHex === null) return false;
  const high = Number.parseInt(mappedHex[1], 16);
  const low = Number.parseInt(mappedHex[2], 16);
  return high >> 8 === 127;
}

function parseLoopbackHost(hostHeader) {
  if (
    typeof hostHeader !== 'string' ||
    hostHeader.length === 0 ||
    hostHeader.length > 300 ||
    hostHeader !== hostHeader.trim()
  ) {
    return null;
  }

  const match = /^(\[[^\]]+\]|[A-Za-z0-9.-]+)(?::([1-9][0-9]{0,4}))?$/.exec(hostHeader);
  if (match === null) return null;

  let hostname;
  const rawHost = match[1];
  if (rawHost.startsWith('[')) {
    const inner = rawHost.slice(1, -1);
    if (net.isIPv6(inner) !== true) return null;
    try {
      if (new URL(`http://${rawHost}`).hostname !== '[::1]') return null;
    } catch {
      return null;
    }
    hostname = '[::1]';
  } else {
    const lowered = rawHost.toLowerCase();
    if (lowered === 'localhost') hostname = 'localhost';
    else if (net.isIPv4(lowered) && lowered.startsWith('127.')) hostname = lowered;
    else return null;
  }

  let port = null;
  if (match[2] !== undefined) {
    port = Number(match[2]);
    if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  }
  return { hostname, port };
}

function isSameOrigin(value, scheme, expectedOrigin) {
  if (typeof value !== 'string' || value.length === 0 || value !== value.trim()) return false;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) return false;
  if (value.includes('?') || value.includes('#') || value.includes('\\')) return false;
  if (value.endsWith('/')) return false;

  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }
  if (parsed.protocol !== `${scheme}:`) return false;
  if (parsed.username !== '' || parsed.password !== '') return false;
  if (parsed.pathname !== '/' || parsed.search !== '' || parsed.hash !== '') return false;
  return parsed.origin === expectedOrigin;
}

function checkRequest(req) {
  const socket = req.socket;
  if (socket === null || typeof socket !== 'object') return 403;
  if (!isLoopbackAddress(socket.remoteAddress)) return 403;

  const host = parseLoopbackHost(getHeader(req, 'host'));
  if (host === null) return 403;

  const scheme = socket.encrypted === true ? 'https' : 'http';
  let expectedOrigin;
  try {
    const authority = `${host.hostname}${host.port === null ? '' : `:${host.port}`}`;
    expectedOrigin = new URL(`${scheme}://${authority}`).origin;
  } catch {
    return 403;
  }

  const origin = getHeader(req, 'origin');
  if (origin !== undefined && !isSameOrigin(origin, scheme, expectedOrigin)) return 403;

  const fetchSite = getHeader(req, 'sec-fetch-site');
  if (fetchSite !== undefined) {
    if (typeof fetchSite !== 'string') return 403;
    if (!FETCH_SITES.has(fetchSite.trim().toLowerCase())) return 403;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') return 405;
  return 200;
}

function sendText(req, res, status, message, extraHeaders = {}) {
  if (res.headersSent || res.writableEnded || res.destroyed) return;

  const body = Buffer.from(`${message}\n`, 'utf8');
  res.writeHead(status, {
    'Cache-Control': 'no-store',
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': String(body.length),
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin',
    ...extraHeaders,
  });
  if (req.method === 'HEAD') res.end();
  else res.end(body);
}

function parseRange(header, size) {
  if (typeof header !== 'string' || size <= 0) return null;

  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
  if (match === null) return null;

  const [, first, second] = match;
  if (first === '' && second === '') return null;

  const total = BigInt(size);
  if (total <= 0n) return null;

  if (first === '') {
    const suffix = BigInt(second);
    if (suffix <= 0n) return null;
    const length = suffix >= total ? total : suffix;
    return {
      start: Number(total - length),
      end: Number(total - 1n),
    };
  }

  const start = BigInt(first);
  if (start >= total) return null;

  if (second === '') {
    return { start: Number(start), end: Number(total - 1n) };
  }

  const requestedEnd = BigInt(second);
  if (requestedEnd < start) return null;
  const end = requestedEnd >= total ? total - 1n : requestedEnd;
  return { start: Number(start), end: Number(end) };
}

async function closeQuietly(handle) {
  try {
    await handle.close();
  } catch {
    // The handle may already have been closed by stream cleanup.
  }
}

async function openWhitelistedFile(rootAbs, parts) {
  let handle = null;
  try {
    const rootReal = await fsp.realpath(rootAbs);
    let current = rootAbs;

    for (let index = 0; index < parts.length; index += 1) {
      current = path.join(current, parts[index]);
      const stats = await fsp.lstat(current);
      if (stats.isSymbolicLink()) return null;
      if (index < parts.length - 1) {
        if (!stats.isDirectory()) return null;
      } else if (!stats.isFile()) {
        return null;
      }
    }

    const real = await fsp.realpath(current);
    if (!isStrictlyInside(rootReal, real)) return null;

    handle = await fsp.open(real, READ_FLAGS);
    const stats = await handle.stat();
    if (!stats.isFile()) {
      await closeQuietly(handle);
      handle = null;
      return null;
    }
    return { handle, size: stats.size };
  } catch {
    if (handle !== null) await closeQuietly(handle);
    return null;
  }
}

async function serveFile(req, res, key, whitelist, rootAbs) {
  const parts = whitelist.get(key);
  if (parts === undefined) {
    sendText(req, res, 404, 'Not Found');
    return;
  }

  const opened = await openWhitelistedFile(rootAbs, parts);
  if (opened === null) {
    sendText(req, res, 404, 'Not Found');
    return;
  }

  const { handle, size } = opened;
  let range = null;
  const rangeHeader = getHeader(req, 'range');
  if (rangeHeader !== undefined) {
    range = parseRange(rangeHeader, size);
    if (range === null) {
      await closeQuietly(handle);
      sendText(req, res, 416, 'Range Not Satisfiable', {
        'Accept-Ranges': 'bytes',
        'Content-Range': `bytes */${size}`,
      });
      return;
    }
  }

  const status = range === null ? 200 : 206;
  const start = range === null ? 0 : range.start;
  const end = range === null ? size - 1 : range.end;
  const length = range === null ? size : end - start + 1;

  const headers = {
    'Cache-Control': 'no-store',
    'Content-Type': 'video/mp4',
    'Accept-Ranges': 'bytes',
    'Content-Length': String(length),
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin',
  };
  if (status === 206) {
    headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
  }

  if (res.destroyed || res.writableEnded) {
    await closeQuietly(handle);
    return;
  }

  if (req.method === 'HEAD' || length === 0) {
    await closeQuietly(handle);
    res.writeHead(status, headers);
    res.end();
    return;
  }

  try {
    res.writeHead(status, headers);
  } catch (error) {
    await closeQuietly(handle);
    throw error;
  }

  let stream;
  try {
    stream = handle.createReadStream({ start, end, autoClose: true });
  } catch (error) {
    await closeQuietly(handle);
    throw error;
  }

  pipeline(stream, res, (error) => {
    if (error && !res.destroyed) res.destroy();
  });
}

export default createDemoMedia;
