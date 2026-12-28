import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';

import { createDemoMedia } from '../demo-media.mjs';

const ROUTE = '/api/local-video/27';
const SPIKE = Buffer.from(Array.from({ length: 256 }, (_, index) => index));
const BLOCK = Buffer.from('block-video-payload-0123456789');
const NOT_FOUND = 'Not Found\n';
const FORBIDDEN = 'Forbidden\n';
const METHOD_NOT_ALLOWED = 'Method Not Allowed\n';
const RANGE_NOT_SATISFIABLE = 'Range Not Satisfiable\n';

let baseDir;
let rootDir;
let outsideDir;
let middleware;
let server;
let port;

before(async () => {
  baseDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'demo-media-test-'));
  rootDir = path.join(baseDir, 'root');
  outsideDir = path.join(baseDir, 'outside');

  await fsp.mkdir(path.join(rootDir, 'a'), { recursive: true });
  await fsp.mkdir(path.join(rootDir, 'x'), { recursive: true });
  await fsp.mkdir(outsideDir, { recursive: true });

  await fsp.writeFile(path.join(rootDir, 'a', 'b.mp4'), SPIKE);
  await fsp.writeFile(path.join(rootDir, 'a', 'empty.mp4'), Buffer.alloc(0));
  await fsp.writeFile(path.join(rootDir, 'x', 'y.mp4'), BLOCK);
  await fsp.writeFile(path.join(rootDir, 'secret.mp4'), 'ROOT-SECRET');
  await fsp.writeFile(path.join(outsideDir, 'escape.mp4'), 'OUTSIDE-SECRET');
  await fsp.symlink(path.join(outsideDir, 'escape.mp4'), path.join(rootDir, 'escape.mp4'));
  await fsp.symlink(outsideDir, path.join(rootDir, 'linked'));

  middleware = createDemoMedia(rootDir, {
    spike: 'a/b.mp4',
    block: 'x/y.mp4',
    empty: 'a/empty.mp4',
    missing: 'a/nope.mp4',
    dir: 'x',
    escape: 'escape.mp4',
    linkedDir: 'linked/escape.mp4',
    traversal: '../outside/escape.mp4',
    absolute: path.join(outsideDir, 'escape.mp4'),
  });

  server = http.createServer((req, res) => {
    middleware(req, res, () => {
      res.writeHead(418, {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end('NEXT');
    });
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });
  port = server.address().port;
});

after(async () => {
  if (server !== undefined) {
    await new Promise((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections?.();
    });
  }
  if (baseDir !== undefined) {
    await fsp.rm(baseDir, { recursive: true, force: true });
  }
});

function request(pathname, { method = 'GET', headers } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: pathname,
        method,
        headers,
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks),
          });
        });
      },
    );
    req.on('error', reject);
    req.end();
  });
}

function assertNoStore(res) {
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.equal(res.headers['access-control-allow-origin'], undefined);
}

function assertDoesNotLeak(body, extra = []) {
  const text = body.toString('utf8');
  for (const secret of [baseDir, rootDir, outsideDir, 'ROOT-SECRET', 'OUTSIDE-SECRET', ...extra]) {
    assert.equal(text.includes(secret), false, `response leaked ${secret}`);
  }
}

function invokeMock({
  method = 'GET',
  url = `${ROUTE}/unknown.mp4`,
  headers = { host: `127.0.0.1:${port}` },
  socket = { remoteAddress: '127.0.0.1' },
} = {}) {
  return new Promise((resolve) => {
    let nextCalled = 0;
    let status = 0;
    let responseHeaders = {};
    const chunks = [];
    const req = { method, url, headers, socket };
    const res = {
      headersSent: false,
      writableEnded: false,
      destroyed: false,
      writeHead(code, values) {
        status = code;
        responseHeaders = {};
        for (const [key, value] of Object.entries(values)) {
          responseHeaders[key.toLowerCase()] = value;
        }
        this.headersSent = true;
      },
      end(chunk) {
        if (chunk !== undefined) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
        this.writableEnded = true;
        resolve({
          status,
          headers: responseHeaders,
          body: Buffer.concat(chunks),
          nextCalled,
        });
      },
      destroy() {
        this.destroyed = true;
        resolve({
          status,
          headers: responseHeaders,
          body: Buffer.concat(chunks),
          nextCalled,
          destroyed: true,
        });
      },
    };

    middleware(req, res, () => {
      nextCalled += 1;
      resolve({ next: true, nextCalled });
    });
  });
}

test('GET serves whitelisted files with safe headers and same-origin hosts', async () => {
  assert.equal(typeof middleware, 'function');
  assert.equal(middleware.length, 3);

  const res = await request(`${ROUTE}/spike.mp4`);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, SPIKE);
  assert.equal(res.headers['content-type'], 'video/mp4');
  assert.equal(res.headers['content-length'], String(SPIKE.length));
  assert.equal(res.headers['accept-ranges'], 'bytes');
  assert.equal(res.headers['content-range'], undefined);
  assert.equal(res.headers['cross-origin-resource-policy'], 'same-origin');
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
  assertNoStore(res);

  const block = await request(`${ROUTE}/block.mp4`);
  assert.equal(block.status, 200);
  assert.deepEqual(block.body, BLOCK);
  assertNoStore(block);

  const withQuery = await request(`${ROUTE}/spike.mp4?v=1`);
  assert.equal(withQuery.status, 200);
  assert.deepEqual(withQuery.body, SPIKE);

  const sameOrigin = await request(`${ROUTE}/spike.mp4`, {
    headers: {
      Host: `127.0.0.1:${port}`,
      Origin: `http://127.0.0.1:${port}`,
      'Sec-Fetch-Site': 'same-origin',
    },
  });
  assert.equal(sameOrigin.status, 200);
  assert.deepEqual(sameOrigin.body, SPIKE);

  const localhost = await request(`${ROUTE}/spike.mp4`, {
    headers: {
      Host: `LOCALHOST:${port}`,
      Origin: `http://localhost:${port}`,
      'Sec-Fetch-Site': 'none',
    },
  });
  assert.equal(localhost.status, 200);
  assert.deepEqual(localhost.body, SPIKE);

  const ipv6Host = await request(`${ROUTE}/spike.mp4`, {
    headers: {
      Host: `[::1]:${port}`,
      Origin: `http://[::1]:${port}`,
      'Sec-Fetch-Site': 'same-origin',
    },
  });
  assert.equal(ipv6Host.status, 200);
  assert.deepEqual(ipv6Host.body, SPIKE);
});

test('HEAD returns GET headers without a body', async () => {
  const res = await request(`${ROUTE}/spike.mp4`, { method: 'HEAD' });
  assert.equal(res.status, 200);
  assert.equal(res.body.length, 0);
  assert.equal(res.headers['content-length'], String(SPIKE.length));
  assert.equal(res.headers['content-type'], 'video/mp4');
  assert.equal(res.headers['accept-ranges'], 'bytes');
  assertNoStore(res);
});

test('single byte ranges return 206 with exact bytes', async () => {
  const cases = [
    ['bytes=10-19', 10, 19],
    ['bytes=0-0', 0, 0],
    ['bytes=250-9999', 250, 255],
    ['bytes=200-', 200, 255],
    ['bytes=-8', 248, 255],
    ['bytes=-999', 0, 255],
    ['bytes=0-999999999999999999999999999999999999', 0, 255],
    ['bytes=-999999999999999999999999999999999999', 0, 255],
  ];

  for (const [range, start, end] of cases) {
    const res = await request(`${ROUTE}/spike.mp4`, { headers: { Range: range } });
    assert.equal(res.status, 206, range);
    assert.deepEqual(res.body, SPIKE.subarray(start, end + 1), range);
    assert.equal(res.headers['content-range'], `bytes ${start}-${end}/${SPIKE.length}`, range);
    assert.equal(res.headers['content-length'], String(end - start + 1), range);
    assert.equal(res.headers['content-type'], 'video/mp4', range);
    assert.equal(res.headers['accept-ranges'], 'bytes', range);
    assertNoStore(res);
  }

  const headRange = await request(`${ROUTE}/spike.mp4`, {
    method: 'HEAD',
    headers: { Range: 'bytes=0-3' },
  });
  assert.equal(headRange.status, 206);
  assert.equal(headRange.body.length, 0);
  assert.equal(headRange.headers['content-range'], `bytes 0-3/${SPIKE.length}`);
  assert.equal(headRange.headers['content-length'], '4');
  assertNoStore(headRange);
});

test('invalid, multiple and unsatisfiable ranges return 416', async () => {
  const ranges = [
    'bytes=256-',
    'bytes=300-400',
    'bytes=5-2',
    'bytes=-0',
    'bytes=',
    'bytes=-',
    'bytes=abc',
    'items=0-1',
    'bytes=0-1,3-4',
    'bytes=0-1,',
    'bytes= 0-1',
    'bytes=0 - 1',
  ];

  for (const range of ranges) {
    const res = await request(`${ROUTE}/spike.mp4`, { headers: { Range: range } });
    assert.equal(res.status, 416, range);
    assert.equal(res.headers['content-range'], `bytes */${SPIKE.length}`, range);
    assert.equal(res.headers['content-length'], String(Buffer.byteLength(RANGE_NOT_SATISFIABLE)), range);
    assert.equal(res.headers['accept-ranges'], 'bytes', range);
    assert.equal(res.body.toString(), RANGE_NOT_SATISFIABLE, range);
    assertNoStore(res);
    assertDoesNotLeak(res.body);
  }

  const headRange = await request(`${ROUTE}/spike.mp4`, {
    method: 'HEAD',
    headers: { Range: 'bytes=999-' },
  });
  assert.equal(headRange.status, 416);
  assert.equal(headRange.body.length, 0);
  assert.equal(headRange.headers['content-length'], String(Buffer.byteLength(RANGE_NOT_SATISFIABLE)));
  assert.equal(headRange.headers['content-range'], `bytes */${SPIKE.length}`);
  assertNoStore(headRange);

  const emptyFull = await request(`${ROUTE}/empty.mp4`);
  assert.equal(emptyFull.status, 200);
  assert.equal(emptyFull.body.length, 0);
  assert.equal(emptyFull.headers['content-length'], '0');
  assertNoStore(emptyFull);

  const emptyRange = await request(`${ROUTE}/empty.mp4`, {
    headers: { Range: 'bytes=0-0' },
  });
  assert.equal(emptyRange.status, 416);
  assert.equal(emptyRange.headers['content-range'], 'bytes */0');
  assertNoStore(emptyRange);
});

test('missing, non-whitelisted, encoded and escaping paths return generic 404', async () => {
  const cases = [
    'secret.mp4',
    'unknown.mp4',
    'missing.mp4',
    'dir.mp4',
    'escape.mp4',
    'linkedDir.mp4',
    'traversal.mp4',
    'absolute.mp4',
    '..%2F..%2Foutside%2Fescape.mp4',
    '..%5C..%5Coutside%5Cescape.mp4',
    '%2e%2e.mp4',
    'bad%E0%A4%A.mp4',
  ];

  for (const name of cases) {
    const res = await request(`${ROUTE}/${name}`);
    assert.equal(res.status, 404, name);
    assert.equal(res.body.toString(), NOT_FOUND, name);
    assert.equal(res.headers['content-type'], 'text/plain; charset=utf-8', name);
    assertNoStore(res);
    assertDoesNotLeak(res.body, [name]);
  }

  const headMissing = await request(`${ROUTE}/unknown.mp4`, { method: 'HEAD' });
  assert.equal(headMissing.status, 404);
  assert.equal(headMissing.body.length, 0);
  assert.equal(headMissing.headers['content-length'], String(Buffer.byteLength(NOT_FOUND)));
  assertNoStore(headMissing);
});

test('non-matching routes call next()', async () => {
  const paths = [
    '/',
    '/health',
    '/api/local-video/27',
    '/api/local-video/28/spike.mp4',
    `${ROUTE}/spike.mp4/extra`,
    `${ROUTE}/spike.mp4/`,
    `${ROUTE}/spike.mp4.bak`,
    `${ROUTE}/../secret.mp4`,
    '/other?next=/api/local-video/27/spike.mp4',
  ];

  for (const pathname of paths) {
    const res = await request(pathname);
    assert.equal(res.status, 418, pathname);
    assert.equal(res.body.toString(), 'NEXT', pathname);
  }

  const unrelatedPost = await request('/unrelated', { method: 'POST' });
  assert.equal(unrelatedPost.status, 418);
  assert.equal(unrelatedPost.body.toString(), 'NEXT');
});

test('methods other than GET and HEAD return 405 on the media route', async () => {
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
    const res = await request(`${ROUTE}/spike.mp4`, { method });
    assert.equal(res.status, 405, method);
    assert.equal(res.headers.allow, 'GET, HEAD', method);
    assert.equal(res.body.toString(), METHOD_NOT_ALLOWED, method);
    assertNoStore(res);
    assertDoesNotLeak(res.body);
  }
});

test('bad Host, cross-origin Origin and bad Sec-Fetch-Site return 403', async () => {
  const badHosts = [
    'evil.example',
    `localhost.evil.example:${port}`,
    `127.0.0.1.evil.example:${port}`,
    `evil@127.0.0.1:${port}`,
    `127.0.0.1:${port},evil.example`,
    '127.0.0.1:0',
    '127.0.0.1:99999',
    `127.0.0.1:${port}/path`,
    '[::2]:3000',
  ];
  for (const host of badHosts) {
    const res = await request(`${ROUTE}/spike.mp4`, { headers: { Host: host } });
    assert.equal(res.status, 403, host);
    assert.equal(res.body.toString(), FORBIDDEN, host);
    assertNoStore(res);
    assertDoesNotLeak(res.body, [host]);
  }

  const badOrigins = [
    'http://evil.example',
    'null',
    `https://127.0.0.1:${port}`,
    `http://127.0.0.1:${port + 1}`,
    `http://localhost:${port}`,
    `http://127.0.0.1:${port}/`,
    `http://127.0.0.1:${port}/path`,
    `http://127.0.0.1:${port}?x`,
    `http://user@127.0.0.1:${port}`,
    '',
  ];
  for (const origin of badOrigins) {
    const res = await request(`${ROUTE}/spike.mp4`, { headers: { Origin: origin } });
    assert.equal(res.status, 403, origin);
    assert.equal(res.body.toString(), FORBIDDEN, origin);
    assertNoStore(res);
  }

  const badFetchSites = ['cross-site', 'same-site', 'bogus', ''];
  for (const site of badFetchSites) {
    const res = await request(`${ROUTE}/spike.mp4`, {
      headers: { 'Sec-Fetch-Site': site },
    });
    assert.equal(res.status, 403, site);
    assert.equal(res.body.toString(), FORBIDDEN, site);
    assertNoStore(res);
  }

  const crossOriginWithSameSite = await request(`${ROUTE}/spike.mp4`, {
    headers: {
      Origin: 'http://evil.example',
      'Sec-Fetch-Site': 'same-origin',
    },
  });
  assert.equal(crossOriginWithSameSite.status, 403);

  const sameOriginWithCrossSite = await request(`${ROUTE}/spike.mp4`, {
    headers: {
      Origin: `http://127.0.0.1:${port}`,
      'Sec-Fetch-Site': 'cross-site',
    },
  });
  assert.equal(sameOriginWithCrossSite.status, 403);

  const allowedOriginWithNone = await request(`${ROUTE}/spike.mp4`, {
    headers: {
      Origin: `http://127.0.0.1:${port}`,
      'Sec-Fetch-Site': 'none',
    },
  });
  assert.equal(allowedOriginWithNone.status, 200);
  assert.deepEqual(allowedOriginWithNone.body, SPIKE);
});

test('loopback TCP check handles IPv4, IPv6, mapped addresses and header casing', async () => {
  const badRemotes = [
    '192.168.1.20',
    '10.0.0.5',
    '::ffff:192.168.1.20',
    '::2',
    '',
    undefined,
  ];
  for (const remoteAddress of badRemotes) {
    const res = await invokeMock({
      headers: { host: `127.0.0.1:${port}` },
      socket: { remoteAddress },
    });
    assert.equal(res.status, 403, String(remoteAddress));
    assert.equal(res.body.toString(), FORBIDDEN);
    assertNoStore(res);
    assert.equal(res.nextCalled, 0);
  }

  const allowedLoopback = [
    ['127.0.0.1', `127.0.0.1:${port}`],
    ['127.0.0.2', `127.0.0.2:${port}`],
    ['::1', `[::1]:${port}`],
    ['0:0:0:0:0:0:0:1', `[::1]:${port}`],
    ['::ffff:127.0.0.1', `127.0.0.1:${port}`],
    ['::ffff:7f00:1', `127.0.0.1:${port}`],
  ];
  for (const [remoteAddress, host] of allowedLoopback) {
    const res = await invokeMock({
      headers: { host },
      socket: { remoteAddress },
    });
    assert.equal(res.status, 404, remoteAddress);
    assert.equal(res.body.toString(), NOT_FOUND);
  }

  const casedHeaders = await invokeMock({
    headers: {
      Host: `localhost:${port}`,
      Origin: `http://localhost:${port}`,
      'Sec-Fetch-Site': 'same-origin',
    },
    socket: { remoteAddress: '::1' },
  });
  assert.equal(casedHeaders.status, 404);

  const minimalHeaders = await invokeMock({
    headers: { host: `localhost:${port}` },
  });
  assert.equal(minimalHeaders.status, 404);

  const missingHost = await invokeMock({ headers: {} });
  assert.equal(missingHost.status, 403);

  const arrayOrigin = await invokeMock({
    headers: {
      host: `127.0.0.1:${port}`,
      origin: [`http://127.0.0.1:${port}`],
    },
  });
  assert.equal(arrayOrigin.status, 403);

  const arrayFetchSite = await invokeMock({
    headers: {
      host: `127.0.0.1:${port}`,
      'sec-fetch-site': ['same-origin'],
    },
  });
  assert.equal(arrayFetchSite.status, 403);

  const arrayHost = await invokeMock({
    headers: { host: [`127.0.0.1:${port}`] },
  });
  assert.equal(arrayHost.status, 403);

  const headForbidden = await invokeMock({
    method: 'HEAD',
    headers: { host: 'evil.example' },
  });
  assert.equal(headForbidden.status, 403);
  assert.equal(headForbidden.body.length, 0);
  assert.equal(headForbidden.headers['content-length'], String(Buffer.byteLength(FORBIDDEN)));
  assertNoStore(headForbidden);
});

test('configuration guards and missing roots stay generic', async () => {
  assert.throws(() => createDemoMedia('', {}), TypeError);
  assert.throws(() => createDemoMedia(rootDir, null), TypeError);
  assert.throws(() => createDemoMedia(rootDir, []), TypeError);

  const missingRoot = path.join(baseDir, 'does-not-exist');
  const missingMiddleware = createDemoMedia(missingRoot, { spike: 'a/b.mp4' });
  const missingServer = http.createServer((req, res) => {
    missingMiddleware(req, res, () => {
      res.writeHead(418);
      res.end('NEXT');
    });
  });

  await new Promise((resolve, reject) => {
    missingServer.once('error', reject);
    missingServer.listen(0, '127.0.0.1', () => {
      missingServer.off('error', reject);
      resolve();
    });
  });

  try {
    const missingPort = missingServer.address().port;
    const res = await new Promise((resolve, reject) => {
      const req = http.request(
        {
          host: '127.0.0.1',
          port: missingPort,
          path: `${ROUTE}/spike.mp4`,
        },
        (response) => {
          const chunks = [];
          response.on('data', (chunk) => chunks.push(chunk));
          response.on('end', () => {
            resolve({
              status: response.statusCode,
              headers: response.headers,
              body: Buffer.concat(chunks),
            });
          });
        },
      );
      req.on('error', reject);
      req.end();
    });

    assert.equal(res.status, 404);
    assert.equal(res.body.toString(), NOT_FOUND);
    assertNoStore(res);
    assert.equal(res.body.toString().includes(missingRoot), false);
    assert.equal(res.body.toString().includes(baseDir), false);
  } finally {
    await new Promise((resolve) => {
      missingServer.close(() => resolve());
      missingServer.closeAllConnections?.();
    });
  }
});
