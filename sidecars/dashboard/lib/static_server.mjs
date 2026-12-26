// 独立静态/本地 HTTP 服务兜底：复用同一张路由表，并补齐 CSRF Token、Origin、
// Sec-Fetch-Site、Content-Type 与 1 MiB 请求体上限校验。
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';

const MAX_BODY_BYTES = 1024 * 1024;
const NO_STORE = { 'Cache-Control': 'no-store, max-age=0' };

function sendJson(res, status, value, extraHeaders = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...NO_STORE, ...extraHeaders });
  res.end(JSON.stringify(value));
}

function tokenEquals(expected, provided) {
  if (typeof provided !== 'string' || !provided) return false;
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(provided, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

function isAllowedOrigin(req) {
  const secFetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
    return false;
  }
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    const host = String(req.headers.host || '').toLowerCase();
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:')
      && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')
      && (!host || parsed.host.toLowerCase() === host);
  } catch {
    return false;
  }
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    let aborted = false;
    req.on('data', (chunk) => {
      if (aborted) return;
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        aborted = true;
        chunks.length = 0;
        // 丢弃剩余数据而不是立即 destroy socket，保证 HTTP 413 响应能完整送达客户端。
        req.resume();
        reject(Object.assign(new Error('payload too large'), { status: 413 }));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (aborted) return;
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw.trim()) return resolve({});
      try {
        const parsed = JSON.parse(raw);
        resolve(parsed && typeof parsed === 'object' ? parsed : {});
      } catch {
        reject(Object.assign(new Error('invalid json'), { status: 400 }));
      }
    });
    req.on('error', (err) => {
      if (!aborted) reject(err);
    });
  });
}

function injectMetaToken(html, token) {
  const tag = `<meta name="helm-a-token" content="${token}">`;
  return html.includes('</head>') ? html.replace('</head>', `  ${tag}\n</head>`) : `${tag}\n${html}`;
}

export function createStaticHandler({ pages, apis, token = randomBytes(24).toString('base64url') }) {
  return async (req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
    if (req.method === 'GET' && url.pathname === '/preload.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', ...NO_STORE });
      res.end('/* standalone static mode */\n');
      return;
    }

    const pagePath = url.pathname === '/index.html' ? '/' : url.pathname;
    if (req.method === 'GET' && pages.has(pagePath)) {
      const { body, contentType } = pages.get(pagePath)();
      const finalBody = contentType.startsWith('text/html') ? injectMetaToken(body, token) : body;
      res.writeHead(200, { 'Content-Type': contentType, ...NO_STORE });
      res.end(finalBody);
      return;
    }

    const route = apis.get(url.pathname);
    if (!route) {
      sendJson(res, 404, { error: 'not found' });
      return;
    }
    const handler = route.get(req.method);
    if (!handler) {
      sendJson(res, 405, { error: 'method not allowed' });
      return;
    }

    try {
      let data = {};
      if (req.method === 'GET') {
        for (const [k, v] of url.searchParams.entries()) data[k] = v;
      } else {
        if (!tokenEquals(token, req.headers['x-sidecar-token'])) {
          sendJson(res, 401, { error: 'unauthorized' });
          return;
        }
        if (!isAllowedOrigin(req)) {
          sendJson(res, 403, { error: 'forbidden origin' });
          return;
        }
        const ctype = String(req.headers['content-type'] || '').toLowerCase();
        if (!ctype.startsWith('application/json')) {
          sendJson(res, 415, { error: 'expected application/json' });
          return;
        }
        data = await readJsonBody(req);
      }
      const result = await handler(data);
      sendJson(res, 200, result);
    } catch (err) {
      const status = Number.isInteger(err?.status) ? err.status : 400;
      sendJson(res, status, { error: String(err?.message || err) }, status === 413 ? { Connection: 'close' } : {});
    }
  };
}

export function startStaticServer({ port = 0, pages, apis, token = randomBytes(24).toString('base64url') }) {
  const server = createServer(createStaticHandler({ pages, apis, token }));
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      const addr = server.address();
      console.log(`helm-a 面板：http://127.0.0.1:${addr.port}/`);
      resolve({ server, port: addr.port, token });
    });
  });
}
