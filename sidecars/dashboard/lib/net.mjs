// helm-a 面板出网传输（Star 设备流与检查更新专用）：
// 原生 fetch 不读代理设置，这里解析显式代理 → 环境变量代理 → Windows 系统代理，
// 并在自动探测的代理连接失败时回退直连（显式配置的代理不做直连回退，尊重用户的隐私选择）。
// 支持 HTTP CONNECT 隧道（含 Basic 认证）、HTTPS 包装、超时与防降级重定向；所有请求带 User-Agent。

import { execFileSync } from 'node:child_process';
import { request as httpRequest, Agent as HttpAgent } from 'node:http';
import { request as httpsRequest, Agent } from 'node:https';
import { connect as tlsConnect } from 'node:tls';

const REQUEST_TIMEOUT_MS = 12_000;
const MAX_REDIRECTS = 5;
const USER_AGENT = 'helm-a';
const SYSTEM_PROXY_TTL_MS = 60_000;

const PROXY_ENV_KEYS = ['HTTPS_PROXY', 'https_proxy', 'ALL_PROXY', 'all_proxy', 'HTTP_PROXY', 'http_proxy'];

let cachedSystemProxy = null;
let cachedSystemProxyBypass = '';
let cachedSystemProxyAt = 0;

export function parseProxy(raw) {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (trimmed === '') return undefined;
  try {
    return new URL(trimmed.includes('://') ? trimmed : `http://${trimmed}`);
  } catch {
    return undefined;
  }
}

export function bypassed(host, list) {
  if (typeof list !== 'string' || list.trim() === '') return false;
  const lower = host.toLowerCase();
  for (const rawEntry of list.split(/[,;]/)) {
    const entry = rawEntry.trim().toLowerCase();
    if (entry === '') continue;
    if (entry === '*' || entry === '<local>') {
      if (entry === '*' || !lower.includes('.')) return true;
      continue;
    }
    if (entry.endsWith('*')) {
      if (lower.startsWith(entry.slice(0, -1))) return true;
      continue;
    }
    const bare = entry.replace(/:\d+$/, '').replace(/^\./, '');
    if (bare === '') continue;
    if (lower === bare || lower.endsWith(`.${bare}`)) return true;
  }
  return false;
}

/** Windows 系统代理（HKCU Internet Settings）。60 秒缓存，代理开关变化无需重启 sidecar。 */
export function windowsSystemProxy() {
  if (process.platform !== 'win32') return undefined;
  const now = Date.now();
  if (cachedSystemProxyAt && now - cachedSystemProxyAt < SYSTEM_PROXY_TTL_MS) {
    return cachedSystemProxy ?? undefined;
  }
  cachedSystemProxyAt = now;
  cachedSystemProxy = null;
  cachedSystemProxyBypass = '';
  const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';
  try {
    const enabled = execFileSync('reg', ['query', key, '/v', 'ProxyEnable'], { encoding: 'utf8', windowsHide: true, timeout: 3000 });
    if (!/ProxyEnable\s+REG_DWORD\s+0x1/i.test(enabled)) return undefined;
    const server = execFileSync('reg', ['query', key, '/v', 'ProxyServer'], { encoding: 'utf8', windowsHide: true, timeout: 3000 });
    const value = /ProxyServer\s+REG_SZ\s+(.+)$/m.exec(server)?.[1]?.trim();
    try {
      const overrideOut = execFileSync('reg', ['query', key, '/v', 'ProxyOverride'], { encoding: 'utf8', windowsHide: true, timeout: 3000 });
      cachedSystemProxyBypass = /ProxyOverride\s+REG_SZ\s+(.+)$/m.exec(overrideOut)?.[1]?.trim() || '';
    } catch {
      cachedSystemProxyBypass = '';
    }
    if (!value) return undefined;
    const chosen = value.includes('=')
      ? (/(?:^|;)https=([^;]+)/i.exec(value)?.[1] ?? /(?:^|;)http=([^;]+)/i.exec(value)?.[1] ?? value)
      : value;
    const trimmed = chosen.trim();
    cachedSystemProxy = trimmed || null;
    return cachedSystemProxy ?? undefined;
  } catch {
    return undefined;
  }
}

export function resetProxyCache() {
  cachedSystemProxy = null;
  cachedSystemProxyBypass = '';
  cachedSystemProxyAt = 0;
}

export function windowsSystemBypass() {
  windowsSystemProxy();
  return cachedSystemProxyBypass;
}

/**
 * 计算某主机依次尝试的代理列表（元素 undefined 表示直连）。
 * 显式 override 非空时只走该代理；否则按 env 代理、系统代理、直连顺序去重尝试。
 */
export function resolveProxyChain(host, override, env = process.env, systemProxy = windowsSystemProxy(), systemBypass) {
  const lowerHost = String(host || '').toLowerCase();
  if (lowerHost === 'localhost' || lowerHost.endsWith('.localhost') || /^127\./.test(lowerHost) || lowerHost === '::1') {
    return [undefined];
  }
  const fromOverride = parseProxy(override);
  if (fromOverride !== undefined) return [fromOverride.href];
  if (bypassed(lowerHost, env.NO_PROXY ?? env.no_proxy)) return [undefined];

  const candidates = [];
  const pushUnique = (raw) => {
    const url = parseProxy(raw);
    if (url && !candidates.includes(url.href)) candidates.push(url.href);
  };
  for (const key of PROXY_ENV_KEYS) {
    if (env[key]) { pushUnique(env[key]); break; }
  }
  const sb = systemBypass !== undefined ? systemBypass : windowsSystemBypass();
  if (systemProxy && !bypassed(lowerHost, sb)) {
    const sysUrl = parseProxy(systemProxy);
    if (sysUrl) pushUnique(sysUrl.href);
  }
  // 自动探测路径最后回退直连一次（代理未开或刚关闭时不至于整轮失败）。
  candidates.push(undefined);
  return candidates;
}

export function retryAfterSeconds(headers, fallback = 60) {
  const raw = headers?.['retry-after'];
  const seconds = Number.parseInt(String(raw ?? ''), 10);
  if (Number.isFinite(seconds) && seconds > 0) return Math.min(seconds, 600);
  return fallback;
}

function connectViaProxy(proxy, host, port, timeoutMs) {
  return new Promise((resolve, reject) => {
    const secureProxy = proxy.protocol === 'https:';
    const requestFn = secureProxy ? httpsRequest : httpRequest;
    const headers = { host: `${host}:${port}` };
    if (proxy.username !== '' || proxy.password !== '') {
      const credentials = `${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`;
      headers['proxy-authorization'] = `Basic ${Buffer.from(credentials).toString('base64')}`;
    }
    const req = requestFn({
      host: proxy.hostname,
      port: Number(proxy.port || (secureProxy ? 443 : 80)),
      method: 'CONNECT',
      path: `${host}:${port}`,
      headers,
      timeout: timeoutMs,
    });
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

function wrapTls(socket, host, timeoutMs) {
  return new Promise((resolve, reject) => {
    const tls = tlsConnect({ socket, servername: host, ALPNProtocols: ['http/1.1'] });
    tls.setTimeout(timeoutMs, () => {
      tls.destroy(new Error('TLS handshake timed out'));
    });
    tls.once('secureConnect', () => {
      tls.setTimeout(0);
      resolve(tls);
    });
    tls.once('error', reject);
  });
}

function tunnelAgent(socket, secure) {
  const agent = secure ? new Agent({ keepAlive: false, maxSockets: 1 }) : new HttpAgent({ keepAlive: false, maxSockets: 1 });
  agent.createConnection = () => socket;
  return agent;
}

async function performOnce(target, init, proxyHref, hops, timeoutMs) {
  const secure = target.protocol === 'https:';
  const port = Number(target.port || (secure ? 443 : 80));
  const headers = { 'user-agent': USER_AGENT, ...(init.headers || {}), host: target.host };
  let agent;
  let rawSocket;
  if (proxyHref !== undefined) {
    const proxy = new URL(proxyHref);
    rawSocket = await connectViaProxy(proxy, target.hostname, port, timeoutMs);
    agent = tunnelAgent(secure ? await wrapTls(rawSocket, target.hostname, timeoutMs) : rawSocket, secure);
  }

  return await new Promise((resolve, reject) => {
    const requestFn = secure ? httpsRequest : httpRequest;
    let settled = false;
    const fail = (err) => {
      if (settled) return;
      settled = true;
      if (rawSocket) rawSocket.destroy();
      reject(err);
    };
    const req = requestFn({
      host: target.hostname,
      port,
      path: `${target.pathname}${target.search}`,
      method: init.method || 'GET',
      headers,
      timeout: timeoutMs,
      ...(agent !== undefined ? { agent } : {}),
    }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.once('error', fail);
      res.once('end', () => {
        if (settled) return;
        settled = true;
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
          const crossOrigin = next.origin !== target.origin;
          const nextHeaders = crossOrigin
            ? Object.fromEntries(Object.entries(init.headers || {}).filter(([name]) => /^(accept|content-type|user-agent)$/i.test(name)))
            : { ...(init.headers || {}) };
          resolve(requestText(next.href, { ...init, headers: nextHeaders }, hops + 1));
          return;
        }
        resolve({ status, text: Buffer.concat(chunks).toString('utf8'), headers: res.headers, url: target.href });
      });
    });
    req.once('timeout', () => req.destroy(new Error(`request timed out: ${target.hostname}`)));
    req.once('error', fail);
    if (init.body !== undefined && init.body !== null) req.write(init.body);
    req.end();
  });
}

/**
 * @param {string} url
 * @param {{method?: string, headers?: Record<string,string>, body?: string, proxy?: string, noRedirect?: boolean, timeoutMs?: number}} init
 * @param {number} hops internal redirect counter
 * @param {string} systemProxyOverride test injection only
 */
export async function requestText(url, init = {}, hops = 0, systemProxyOverride) {
  const target = new URL(url);
  if (target.protocol !== 'http:' && target.protocol !== 'https:') throw new Error('unsupported HTTP target protocol');
  const timeoutMs = Number.isFinite(init.timeoutMs) && init.timeoutMs > 0 ? init.timeoutMs : REQUEST_TIMEOUT_MS;
  const sysProxy = systemProxyOverride !== undefined ? systemProxyOverride : windowsSystemProxy();
  const chain = resolveProxyChain(target.hostname, init.proxy, process.env, sysProxy);
  let lastError;
  for (let i = 0; i < chain.length; i += 1) {
    try {
      return await performOnce(target, init, chain[i], hops, timeoutMs);
    } catch (err) {
      lastError = err;
      // 显式代理失败不回退直连；自动代理链仅在传输层失败时尝试下一个候选。
      if (init.proxy) throw err;
    }
  }
  throw lastError || new Error('request failed');
}
