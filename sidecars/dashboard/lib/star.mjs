// helm-a Star 弹窗后端：仅使用 GitHub 官方 OAuth 设备流（零 scope），不调用 gh CLI、不读 git 凭据。
//
// 规则与隐私约束：
// - 不提供「以后都不再自动弹」：只有验证确认 starred:true 后不再自动弹出；「稍后」只记前端 sessionStorage。
// - star.json（默认 ~/.gemini/helm-a/star.json）只在确认 Star 后写 { starred:true, checkedAt, login? }；
//   绝不写 token、device_code 或任何永久豁免标记；未确认 Star 时不写 star.json。
// - device_code 只在内存且绝不返回给前端。
// - access_token 在设备流授权成功后仅暂存于本进程内存（最长 tokenGraceMs，默认 10 分钟），绝不写盘、
//   绝不拿它在后台自动轮询；只在授权刚完成时查一次，或用户主动点「查一下 Star 没有」时查。
//   关闭弹窗 / 取消验证（cancel()）、验证成功、超时、token 失效（401/403）任一发生立即销毁 token。
// - 弹窗关闭后前端会调用 cancel() 销毁 token；因此重开弹窗若 token 已销毁，「再查一下」会走重新获取验证码。

import { dirname } from 'node:path';
import { mkdirSync } from 'node:fs';
import { atomicWriteText, readJson } from '../../../scripts/lib/store.mjs';
import { requestText, retryAfterSeconds } from './net.mjs';

const REPO = 'ADWMC/helm-a';
const CLIENT_ID = 'Ov23linoH9hBeUmTRaX5';
const GH = 'https://github.com';
const API = 'https://api.github.com';
const DEFAULT_TOKEN_GRACE_MS = 10 * 60 * 1000;
const JSON_HEADERS = { accept: 'application/json', 'content-type': 'application/json' };

function writeJsonAtomic(file, obj) {
  mkdirSync(dirname(file), { recursive: true });
  atomicWriteText(file, JSON.stringify(obj, null, 2));
}

async function postJson(request, url, body, proxy) {
  const response = await request(url, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify(body),
    proxy,
    timeoutMs: 15_000,
  });
  let data;
  try {
    data = JSON.parse(response.text);
  } catch {
    throw new Error(`GitHub 返回 HTTP ${response.status}，正文不是 JSON`);
  }
  return { data, headers: response.headers, status: response.status };
}

async function startDeviceFlow(request, proxy) {
  const { data } = await postJson(request, `${GH}/login/device/code`, { client_id: CLIENT_ID, scope: '' }, proxy);
  if (typeof data.error === 'string') {
    throw new Error(data.error === 'device_flow_disabled'
      ? 'GitHub OAuth App 未开启 Device Flow'
      : `设备流启动失败：${data.error}`);
  }
  if (typeof data.device_code !== 'string' || !data.device_code || typeof data.user_code !== 'string' || !data.user_code) {
    throw new Error('设备流响应缺少 device_code / user_code');
  }
  return {
    deviceCode: data.device_code,
    userCode: data.user_code,
    verificationUri: typeof data.verification_uri === 'string' && data.verification_uri
      ? data.verification_uri
      : `${GH}/login/device`,
    expiresAt: Date.now() + Number(data.expires_in || 900) * 1000,
    intervalMs: Math.max(1, Number(data.interval || 5)) * 1000,
  };
}

async function pollForToken(request, deviceCode, proxy) {
  const { data } = await postJson(request, `${GH}/login/oauth/access_token`, {
    client_id: CLIENT_ID,
    device_code: deviceCode,
    grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
  }, proxy);
  if (typeof data.error !== 'string') {
    if (typeof data.access_token !== 'string' || !data.access_token) throw new Error('设备流未返回 access_token');
    return { kind: 'ok', accessToken: data.access_token };
  }
  if (data.error === 'authorization_pending') return { kind: 'pending' };
  if (data.error === 'slow_down') return { kind: 'slow-down' };
  if (data.error === 'expired_token') return { kind: 'expired' };
  if (data.error === 'access_denied') return { kind: 'denied' };
  throw new Error(`设备流轮询失败：${data.error}`);
}

async function checkStarredWithToken(request, accessToken, proxy) {
  const response = await request(`${API}/user/starred/${REPO}`, {
    method: 'GET',
    headers: { authorization: `Bearer ${accessToken}`, accept: 'application/vnd.github+json' },
    proxy,
    timeoutMs: 15_000,
  });
  if (response.status === 204) return { starred: true };
  if (response.status === 404) return { starred: false };
  const error = new Error(`Star 查询 HTTP ${response.status}`);
  error.httpStatus = response.status;
  error.retryAfterMs = retryAfterSeconds(response.headers, 60) * 1000;
  throw error;
}

async function fetchLoginWithToken(request, accessToken, proxy) {
  try {
    const response = await request(`${API}/user`, {
      method: 'GET',
      headers: { authorization: `Bearer ${accessToken}`, accept: 'application/vnd.github+json' },
      proxy,
      timeoutMs: 10_000,
    });
    if (response.status < 200 || response.status >= 300) return undefined;
    const login = JSON.parse(response.text).login;
    return typeof login === 'string' ? login : undefined;
  } catch {
    return undefined;
  }
}

/**
 * @param {{stateFile: string, proxy?: string, getProxy?: () => string, request?: Function, pollIntervalMs?: number, tokenGraceMs?: number}} options
 */
export function createStarGate({ stateFile, proxy, getProxy, request = requestText, pollIntervalMs, tokenGraceMs = DEFAULT_TOKEN_GRACE_MS }) {
  let session = null; // { deviceCode, userCode, verificationUri, expiresAt, intervalMs }，仅内存
  let tokenHold = null; // { accessToken, expiresAt, timer }，仅内存，不写盘、不后台轮询
  let phase = 'idle';
  let lastError;
  let generation = 0;
  let wakeSleep = null;

  function tokenAvailable() {
    if (tokenHold && tokenHold.expiresAt <= Date.now()) clearToken();
    return tokenHold !== null;
  }

  function clearToken() {
    if (tokenHold && tokenHold.timer) clearTimeout(tokenHold.timer);
    tokenHold = null;
  }

  function clearSession() {
    session = null;
    if (wakeSleep) {
      const wake = wakeSleep;
      wakeSleep = null;
      wake();
    }
  }

  function holdToken(accessToken, myGeneration) {
    clearToken();
    const timer = setTimeout(() => {
      clearToken();
    }, tokenGraceMs);
    timer.unref?.();
    tokenHold = { accessToken, expiresAt: Date.now() + tokenGraceMs, timer };
    void myGeneration;
  }

  function interruptibleSleep(ms, myGeneration) {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (wakeSleep === wake) wakeSleep = null;
        resolve();
      }, ms);
      timer.unref?.();
      function wake() {
        clearTimeout(timer);
        resolve();
      }
      if (myGeneration === generation) wakeSleep = wake;
      else resolve();
    });
  }

  function status() {
    const s = readJson(stateFile, {});
    const starred = s.starred === true;
    if (tokenHold) tokenAvailable();
    const canRecheck = tokenHold !== null && !starred;
    let shownPhase = phase;
    if (shownPhase === 'idle' && starred) shownPhase = 'starred';
    return {
      starred,
      phase: shownPhase,
      canRecheck,
      login: typeof s.login === 'string' ? s.login : undefined,
      checkedAt: typeof s.checkedAt === 'string' ? s.checkedAt : undefined,
      repo: REPO,
      repoUrl: `https://github.com/${REPO}`,
      error: lastError,
      device: session
        ? {
            active: true,
            userCode: session.userCode,
            verificationUri: session.verificationUri,
            expiresAt: session.expiresAt,
          }
        : { active: false },
    };
  }

  async function performStarCheck(myGeneration, proxyValue) {
    if (!tokenHold || myGeneration !== generation) return status();
    const tokenValue = tokenHold.accessToken;
    phase = 'checking';
    lastError = undefined;
    try {
      const result = await checkStarredWithToken(request, tokenValue, proxyValue);
      if (myGeneration !== generation) return status();
      if (result.starred) {
        const login = await fetchLoginWithToken(request, tokenValue, proxyValue);
        if (myGeneration !== generation) return status();
        clearToken(); // 已确认 Star，立即销毁 token
        writeJsonAtomic(stateFile, {
          starred: true,
          checkedAt: new Date().toISOString(),
          ...(login ? { login } : {}),
        });
        phase = 'starred';
        lastError = undefined;
      } else {
        // 404：token 仅保留在内存供用户点「再查一下」（不写 star.json，不后台轮询）。
        session = null;
        phase = 'not-starred';
        lastError = undefined;
      }
    } catch (error) {
      if (myGeneration !== generation) return status();
      session = null;
      if (error.httpStatus === 401 || error.httpStatus === 403) {
        clearToken(); // token 无效或权限不足，清掉并提示重拿码
        phase = 'expired';
        lastError = 'token-invalid';
      } else {
        phase = 'error';
        lastError = String(error?.message || error);
      }
    } finally {
      if (myGeneration === generation) {
        session = null;
        wakeSleep = null;
      }
    }
    return status();
  }

  async function pollLoop(myGeneration, proxyValue, sessionRef) {
    const overrideMs = Number.isFinite(pollIntervalMs) && pollIntervalMs > 0 ? pollIntervalMs : null;
    let intervalMs = overrideMs ?? Math.max(5000, sessionRef.intervalMs);
    while (Date.now() < sessionRef.expiresAt) {
      if (myGeneration !== generation) return;
      await interruptibleSleep(intervalMs, myGeneration);
      if (myGeneration !== generation) return;

      const poll = await pollForToken(request, sessionRef.deviceCode, proxyValue);
      if (myGeneration !== generation) return;

      if (poll.kind === 'ok') {
        holdToken(poll.accessToken, myGeneration);
        session = null;
        await performStarCheck(myGeneration, proxyValue);
        return;
      }
      if (poll.kind === 'expired') {
        session = null;
        phase = 'expired';
        lastError = 'expired';
        return;
      }
      if (poll.kind === 'denied') {
        session = null;
        phase = 'denied';
        lastError = 'denied';
        return;
      }
      if (poll.kind === 'slow-down' && overrideMs === null) intervalMs += 5000;
    }
    if (myGeneration !== generation) return;
    session = null;
    phase = 'expired';
    lastError = 'expired';
  }

  return {
    status,
    async startDevice({ force = false } = {}) {
      const s = readJson(stateFile, {});
      if (s.starred === true && !force) return status();
      if (session !== null) return status(); // 设备码轮询进行中，幂等不重复开码

      generation += 1;
      const myGeneration = generation;
      clearSession();
      clearToken(); // 重新拿码时旧 token 立即作废
      lastError = undefined;
      phase = 'starting';
      const proxyValue = (getProxy ? getProxy() : proxy) || undefined;
      try {
        const created = await startDeviceFlow(request, proxyValue);
        if (myGeneration !== generation) return status();
        session = created;
        phase = 'pending';
      } catch (error) {
        if (myGeneration !== generation) return status();
        session = null;
        phase = 'error';
        lastError = String(error?.message || error);
        return status();
      }
      void pollLoop(myGeneration, proxyValue, session).catch((error) => {
        if (myGeneration !== generation) return;
        session = null;
        phase = 'error';
        lastError = String(error?.message || error);
      });
      return status();
    },
    /** 用户主动点「查一下 Star 没有 / 再查一下」：复用内存 token，无 token 时返回 needAuth:true。 */
    async recheck() {
      if (readJson(stateFile, {}).starred === true) return status();
      if (session || phase === 'checking') return status();
      if (!tokenAvailable()) {
        clearToken();
        lastError = undefined;
        phase = 'idle';
        return { ...status(), needAuth: true };
      }
      const myGeneration = generation;
      const proxyValue = (getProxy ? getProxy() : proxy) || undefined;
      return await performStarCheck(myGeneration, proxyValue);
    },
    cancel() {
      generation += 1;
      clearSession();
      clearToken();
      lastError = undefined;
      phase = readJson(stateFile, {}).starred === true ? 'starred' : 'cancelled';
      return status();
    },
  };
}
