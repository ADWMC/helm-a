// Star 校验，两条路：
//
//  1. gh CLI（首选）：机器上装了并登录了 gh 就直接查一次，一条命令，零凭据接触。
//       gh api --method GET /user/starred/ADWMC/helm-a
//         exit 0   → 已 Star
//         HTTP 404 → 没 Star
//
//  2. OAuth 设备流（备选）：没 gh 的机器用它。零 scope，token 只在内存，验证完就丢。
//       面板显示一次性 code → 用户去 github.com/login/device 授权 → 轮询换 token → 查 Star。
//       拿到 token 之后，查询失败只在查询这一层退避重试，不重开设备流。
//
// 一次性：写盘 {starred:true, checkedAt, login} 之后永不复查——用户之后取消 Star 也不管。
// 跳过写 dismissedAt，永久不再提示。
// 磁盘上只有 starred / checkedAt / login / dismissedAt，没有任何凭据。

import { execFile } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { requestText, retryAfterSeconds } from './net.js';

const REPO = 'ADWMC/helm-a';
const CLIENT_ID = 'Ov23linoH9hBeUmTRaX5';
const GH = 'https://github.com';
const API = 'https://api.github.com';
const TIMEOUT_MS = 20_000;
const WATCH_WINDOW_MS = 10 * 60 * 1000;
const STAR_POLL_MS = 30_000;
const MAX_BACKOFF_MS = 5 * 60 * 1000;
const JSON_HEADERS = { accept: 'application/json', 'content-type': 'application/json' };

function backoffMs(failures) {
  return Math.min(30_000 * 2 ** Math.max(0, failures - 1), MAX_BACKOFF_MS);
}

function defaultRun(cmd, args, env) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: TIMEOUT_MS, windowsHide: true, maxBuffer: 1024 * 1024, env: env ?? process.env }, (err, stdout, stderr) => {
      const code = err ? (typeof err.code === 'number' ? err.code : 1) : 0;
      resolve({ code, stdout: String(stdout || ''), stderr: String(stderr || (err && err.message) || '') });
    });
  });
}

function readState(stateFile) {
  try {
    const parsed = JSON.parse(readFileSync(stateFile, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeState(stateFile, state) {
  try {
    mkdirSync(dirname(stateFile), { recursive: true });
    writeFileSync(stateFile, JSON.stringify(state, null, 2), 'utf8');
  } catch {
    // 写不进去就当这次没记住。
  }
}

/** 把 gh 的输出翻译成 {starred} 或 {error}。 */
export function classify(result) {
  if (result.code === 0) return { starred: true };
  const stderr = result.stderr || '';
  if (/HTTP 404|Not Found/i.test(stderr)) return { starred: false };
  if (/HTTP 401|gh auth login|not logged in|no such host|ENOENT/i.test(stderr)) {
    return { error: '没找到已登录的 gh CLI。可以用「设备码验证」，或者直接复制链接去点 Star。' };
  }
  if (/ENOTFOUND|ETIMEDOUT|ECONNREFUSED|proxy|timed out/i.test(stderr)) {
    return { error: '连不上 GitHub，检查一下代理。' };
  }
  if (/HTTP 403|rate limit/i.test(stderr)) {
    return { error: 'GitHub 限流了，过一会儿再试。' };
  }
  return { error: `gh api 失败：${stderr.trim().slice(0, 160)}` };
}

async function ghJson(request, url, body, proxy) {
  const response = await request(url, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body), proxy });
  try {
    return { data: JSON.parse(response.text), headers: response.headers, status: response.status };
  } catch {
    throw new Error(`GitHub 返回 HTTP ${response.status}，正文不是 JSON`);
  }
}

async function startDeviceFlow(request, proxy) {
  const { data } = await ghJson(request, `${GH}/login/device/code`, { client_id: CLIENT_ID, scope: '' }, proxy);
  if (typeof data.error === 'string') {
    throw new Error(data.error === 'device_flow_disabled'
      ? '这个 OAuth App 还没打开 Enable Device Flow（GitHub → Settings → Developer settings → OAuth Apps）'
      : `设备流启动失败：${data.error}`);
  }
  const deviceCode = data.device_code;
  const userCode = data.user_code;
  if (typeof deviceCode !== 'string' || deviceCode === '' || typeof userCode !== 'string' || userCode === '') {
    throw new Error('设备流响应缺少 device_code / user_code');
  }
  return {
    deviceCode,
    userCode,
    verificationUri: data.verification_uri || `${GH}/login/device`,
    expiresAt: Date.now() + Number(data.expires_in || 900) * 1000,
    intervalMs: Math.max(5, Number(data.interval || 5)) * 1000,
  };
}

async function pollForToken(request, session, proxy) {
  const { data } = await ghJson(request, `${GH}/login/oauth/access_token`, {
    client_id: CLIENT_ID,
    device_code: session.deviceCode,
    grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
  }, proxy);
  if (typeof data.error !== 'string') {
    if (typeof data.access_token !== 'string' || data.access_token === '') throw new Error('设备流没给出 access_token');
    return { kind: 'ok', accessToken: data.access_token };
  }
  if (data.error === 'authorization_pending') return { kind: 'pending' };
  if (data.error === 'slow_down') return { kind: 'slow-down' };
  if (data.error === 'expired_token') return { kind: 'expired' };
  if (data.error === 'access_denied') return { kind: 'denied' };
  throw new Error(`设备流轮询失败：${data.error}`);
}

/** 204 = 已 Star；404 = 没 Star；其它当「暂时查不到」，交给调用方退避重试。 */
async function checkStarredWithToken(request, accessToken, proxy) {
  const response = await request(`${API}/user/starred/${REPO}`, {
    method: 'GET',
    headers: { authorization: `Bearer ${accessToken}`, accept: 'application/vnd.github+json' },
    proxy,
  });
  if (response.status === 204) return { starred: true };
  if (response.status === 404) return { starred: false };
  const error = new Error(`Star 查询 HTTP ${response.status}`);
  error.retryAfterMs = retryAfterSeconds(response.headers, 60) * 1000;
  throw error;
}

async function fetchLoginWithToken(request, accessToken, proxy) {
  try {
    const response = await request(`${API}/user`, {
      method: 'GET',
      headers: { authorization: `Bearer ${accessToken}`, accept: 'application/vnd.github+json' },
      proxy,
    });
    if (response.status < 200 || response.status >= 300) return undefined;
    const login = JSON.parse(response.text).login;
    return typeof login === 'string' ? login : undefined;
  } catch {
    return undefined;
  }
}

/**
 * @param {{stateFile: string, proxy?: string, env?: NodeJS.ProcessEnv, run?: Function}} options
 */
export function createStarGate({ stateFile, proxy, env, run = defaultRun, request = requestText }) {
  let lastError;
  let session = null;
  let accessToken = null; // 只在内存
  let generation = 0;

  function done() {
    const s = readState(stateFile);
    return s.starred === true || typeof s.dismissedAt === 'string';
  }

  function status() {
    const s = readState(stateFile);
    return {
      starred: s.starred === true,
      dismissed: typeof s.dismissedAt === 'string',
      login: typeof s.login === 'string' ? s.login : undefined,
      checkedAt: typeof s.checkedAt === 'string' ? s.checkedAt : undefined,
      repo: REPO,
      repoUrl: `https://github.com/${REPO}`,
      error: lastError,
      device: session
        ? { active: true, userCode: session.userCode, verificationUri: session.verificationUri, expiresAt: session.expiresAt }
        : { active: false },
    };
  }

  async function watch(token, myGeneration) {
    const deadline = Date.now() + WATCH_WINDOW_MS;
    let failures = 0;
    while (Date.now() < deadline) {
      if (myGeneration !== generation) return;
      try {
        const result = await checkStarredWithToken(request, token, proxy);
        if (result.starred) {
          const login = await fetchLoginWithToken(request, token, proxy);
          writeState(stateFile, { ...readState(stateFile), starred: true, checkedAt: new Date().toISOString(), ...(login ? { login } : {}) });
          lastError = undefined;
          return;
        }
        // 授权了但还没 Star：记下检查时间，继续等用户去点。
        writeState(stateFile, { ...readState(stateFile), starred: false, checkedAt: new Date().toISOString() });
        lastError = undefined;
      } catch (error) {
        failures += 1;
        lastError = error.message;
        const wait = Number.isFinite(error.retryAfterMs) ? error.retryAfterMs : backoffMs(failures);
        await new Promise((resolve) => setTimeout(resolve, wait));
        continue;
      }
      await new Promise((resolve) => setTimeout(resolve, STAR_POLL_MS));
    }
  }

  async function pollLoop(myGeneration) {
    try {
      let intervalMs = session.intervalMs;
      while (Date.now() < session.expiresAt) {
        if (myGeneration !== generation) return;
        const poll = await pollForToken(request, session, proxy);
        if (poll.kind === 'ok') {
          accessToken = poll.accessToken;
          break;
        }
        if (poll.kind === 'expired') throw new Error('验证码过期了，再点一次「设备码验证」');
        if (poll.kind === 'denied') throw new Error('授权被拒绝');
        if (poll.kind === 'slow-down') intervalMs += 5000;
        await new Promise((resolve) => setTimeout(resolve, intervalMs));
      }
      if (accessToken === null) throw new Error('验证码过期了，再点一次「设备码验证」');
      await watch(accessToken, myGeneration);
    } catch (error) {
      if (myGeneration !== generation) return;
      lastError = error.message;
    } finally {
      if (myGeneration === generation) {
        session = null;
        accessToken = null;
      }
    }
  }

  return {
    status,
    /** 路 1：gh CLI 查一次。 */
    async verify() {
      if (done()) return status();
      const result = classify(await run('gh', ['api', '--method', 'GET', `/user/starred/${REPO}`], env));
      if (result.error) {
        lastError = result.error;
        return status();
      }
      lastError = undefined;
      let login;
      if (result.starred) {
        const who = await run('gh', ['api', 'user', '--jq', '.login'], env);
        if (who.code === 0 && who.stdout.trim() !== '') login = who.stdout.trim();
      }
      const next = { ...readState(stateFile), starred: result.starred, checkedAt: new Date().toISOString() };
      if (login) next.login = login;
      writeState(stateFile, next);
      return status();
    },
    /** 路 2：起设备流。先等拿到验证码（响应里就带 code），再后台轮询。 */
    async startDevice() {
      if (done() || session !== null) return status();
      generation += 1;
      const myGeneration = generation;
      try {
        session = await startDeviceFlow(request, proxy);
        lastError = undefined;
      } catch (error) {
        lastError = error.message;
        return status();
      }
      void pollLoop(myGeneration);
      return status();
    },
    /** 面板点「跳过」：永久不再提示。 */
    dismiss() {
      const s = readState(stateFile);
      if (s.starred === true) return status();
      writeState(stateFile, { ...s, dismissedAt: new Date().toISOString() });
      generation += 1;
      session = null;
      accessToken = null;
      lastError = undefined;
      return status();
    },
  };
}
