// helm-a 面板的出网传输：代理感知。
//
// 原生 fetch 不读代理设置，只挂代理的机器会直接失败，所以这里自己解析
// HTTPS_PROXY / ALL_PROXY / HTTP_PROXY / NO_PROXY，再退到 Windows 注册表里的系统代理，
// 经 CONNECT 隧道发请求。只给「检查更新」和「Star 校验」用，不影响其它功能。
//
// 所有请求都带 user-agent：GitHub REST 对无 UA 的请求一律 403。

import { execFileSync } from 'node:child_process';
import { request as httpRequest, Agent as HttpAgent } from 'node:http';
import { request as httpsRequest, Agent } from 'node:https';
import { connect as tlsConnect } from 'node:tls';

const REQUEST_TIMEOUT_MS = 20_000;
const MAX_REDIRECTS = 5;
const USER_AGENT = 'helm-a';

const PROXY_ENV_KEYS = ['HTTPS_PROXY', 'https_proxy', 'ALL_PROXY', 'all_proxy', 'HTTP_PROXY', 'http_proxy'];

let cachedSystemProxy;

function parseProxy(raw) {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (trimmed === '') return undefined;
  try {
    return new URL(trimmed.includes('://') ? trimmed : `http://${trimmed}`);
  } catch {
    return undefined;
  }
}

function bypassed(host, list) {
  if (typeof list !== 'string' || list.trim() === '') return false;
  const lower = host.toLowerCase();
  for (const rawEntry of list.split(',')) {
    const entry = rawEntry.trim().toLowerCase();
    if (entry === '') continue;
    if (entry === '*') return true;
    const bare = entry.replace(/:\d+$/, '').replace(/^\./, '');
    if (bare === '') continue;
    if (lower === bare || lower.endsWith(`.${bare}`)) return true;
  }
  return false;
}

/** Windows 系统代理（HKCU Internet Settings）。每个进程只查一次。 */
function windowsSystemProxy() {
  if (cachedSystemProxy !== undefined) return cachedSystemProxy ?? undefined;
  cachedSystemProxy = null;
  if (process.platform !== 'win32') return undefined;
  const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';
  try {
    const enabled = execFileSync('reg', ['query', key, '/v', 'ProxyEnable'], { encoding: 'utf8', windowsHide: true });
    if (!/ProxyEnable\s+REG_DWORD\s+0x1/i.test(enabled)) return undefined;
    const server = execFileSync('reg', ['query', key, '/v', 'ProxyServer'], { encoding: 'utf8', windowsHide: true });
    const value = /ProxyServer\s+REG_SZ\s+(\S+)/i.exec(server)?.[1];
    if (value === undefined) return undefined;
    const chosen = value.includes('=')
      ? (/(?:^|;)https=([^;]+)/i.exec(value)?.[1] ?? /(?:^|;)http=([^;]+)/i.exec(value)?.[1] ?? value)
      : value;
    const trimmed = chosen.trim();
    cachedSystemProxy = trimmed === '' ? null : trimmed;
    return cachedSystemProxy ?? undefined;
  } catch {
    return undefined;
  }
}

function resolveProxy(host, override) {
  if (host === 'localhost' || host.endsWith('.localhost') || /^127\./.test(host) || host === '[::1]') return undefined;
  if (bypassed(host, process.env.NO_PROXY ?? process.env.no_proxy)) return undefined;
  const fromOverride = parseProxy(override);
  if (fromOverride !== undefined) return fromOverride;
  for (const key of PROXY_ENV_KEYS) {
    const proxy = parseProxy(process.env[key]);
    if (proxy !== undefined) return proxy;
  }
  return parseProxy(windowsSystemProxy());
}

function connectViaProxy(proxy, host, port) {
  return new Promise((resolve, reject) => {
    const secureProxy = proxy.protocol === 'https:';
    const requestFn = secureProxy ? httpsRequest : httpRequest;
    const headers = { host: `${host}:${port}` };
    if (proxy.username !== '' || proxy.password !== '') {
      const credentials = `${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`;
      headers['proxy-authorization'] = `Basic ${Buffer.from(credentials).toString('base64')}`;
    }
    const req = requestFn({ host: proxy.hostname, port: Number(proxy.port || (secureProxy ? 443 : 80)), method: 'CONNECT', path: `${host}:${port}`, headers, timeout: REQUEST_TIMEOUT_MS });
    req.once('connect', (res, socket, head) => {
      if (res.statusCode !== 200) {
        socket.destroy();
        reject(new Error(`proxy CONNECT refused: HTTP ${res.statusCode}`));
        return;
      }
      if (head.length > 0) socket.unshift(head);
      resolve(socket);
    });
    req.once('timeout', () => req.destroy(new Error('proxy CONNECT timed out')));
    req.once('error', reject);
    req.end();
  });
}

function wrapTls(socket, host) {
  return new Promise((resolve, reject) => {
    const tls = tlsConnect({ socket, servername: host, ALPNProtocols: ['http/1.1'] });
    tls.once('secureConnect', () => resolve(tls));
    tls.once('error', reject);
  });
}

function tunnelAgent(socket, secure) {
  const agent = secure ? new Agent({ keepAlive: false, maxSockets: 1 }) : new HttpAgent({ keepAlive: false, maxSockets: 1 });
  agent.createConnection = () => socket;
  return agent;
}

/**
 * @param {string} url
 * @param {{method?: string, headers?: Record<string,string>, body?: string, proxy?: string, noRedirect?: boolean}} init
 * @returns {Promise<{status: number, text: string, headers: Record<string,string>, url: string}>}
 */
export async function requestText(url, init = {}, hops = 0) {
  const target = new URL(url);
  if (target.protocol !== 'http:' && target.protocol !== 'https:') throw new Error('unsupported HTTP target protocol');
  const secure = target.protocol === 'https:';
  const port = Number(target.port || (secure ? 443 : 80));
  const headers = { 'user-agent': USER_AGENT, ...(init.headers || {}), host: target.host };
  const proxy = resolveProxy(target.hostname, init.proxy);
  let agent;
  if (proxy !== undefined) {
    const raw = await connectViaProxy(proxy, target.hostname, port);
    agent = tunnelAgent(secure ? await wrapTls(raw, target.hostname) : raw, secure);
  }

  return await new Promise((resolve, reject) => {
    const requestFn = secure ? httpsRequest : httpRequest;
    const req = requestFn({
      host: target.hostname,
      port,
      path: `${target.pathname}${target.search}`,
      method: init.method || 'GET',
      headers,
      timeout: REQUEST_TIMEOUT_MS,
      ...(agent !== undefined ? { agent } : {}),
    }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.once('end', () => {
        const status = res.statusCode ?? 0;
        const location = res.headers.location;
        if (!init.noRedirect && status >= 300 && status < 400 && typeof location === 'string' && location !== '') {
          if (hops >= MAX_REDIRECTS) {
            reject(new Error(`too many redirects: ${target.hostname}`));
            return;
          }
          const method = (init.method || 'GET').toUpperCase();
          if (method !== 'GET' && method !== 'HEAD' && status !== 307 && status !== 308) {
            reject(new Error(`refusing to redirect ${method} with HTTP ${status}`));
            return;
          }
          let next;
          try {
            next = new URL(location, target);
          } catch {
            reject(new Error(`invalid redirect from ${target.hostname}`));
            return;
          }
          if (next.protocol !== 'http:' && next.protocol !== 'https:') {
            reject(new Error(`redirect target rejected: ${next.hostname}`));
            return;
          }
          if (target.protocol === 'https:' && next.protocol === 'http:') {
            reject(new Error('refusing HTTPS to HTTP redirect'));
            return;
          }
          // 跨源时不带 Authorization。
          const crossOrigin = next.origin !== target.origin;
          const nextHeaders = crossOrigin
            ? Object.fromEntries(Object.entries(init.headers || {}).filter(([name]) => /^(accept|content-type|user-agent)$/i.test(name)))
            : { ...(init.headers || {}) };
          resolve(requestText(next.href, { ...init, headers: nextHeaders }, hops + 1));
          return;
        }
        resolve({ status, text: Buffer.concat(chunks).toString('utf8'), headers: res.headers, url: target.href });
      });
      res.once('error', reject);
    });
    req.once('timeout', () => req.destroy(new Error(`request timed out: ${target.hostname}`)));
    req.once('error', reject);
    if (init.body !== undefined) req.write(init.body);
    req.end();
  });
}

/** 限流 / 退避：读 GitHub 的头，没有就按默认秒数。 */
export function retryAfterSeconds(headers, fallback = 60) {
  const retryAfter = Number(headers?.['retry-after']);
  if (Number.isFinite(retryAfter) && retryAfter > 0) return Math.min(retryAfter, 600);
  const reset = Number(headers?.['x-ratelimit-reset']);
  if (Number.isFinite(reset) && reset > 0) {
    const wait = reset - Math.floor(Date.now() / 1000);
    if (wait > 0) return Math.min(wait, 600);
  }
  return fallback;
}
