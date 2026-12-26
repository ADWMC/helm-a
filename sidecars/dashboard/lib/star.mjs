// helm-a Star 弹窗后端：仅使用 GitHub 官方 OAuth 设备流（零 scope），不调用 gh CLI、不读 git 凭据。
//
// 隐私与状态约束：
// - 一次性：stateFile（默认 ~/.gemini/helm-a/star.json）只写 { starred, checkedAt, dismissedAt, login }；
//   绝不把 access_token、device_code 写进磁盘，也绝不把 device_code 返回给前端。
// - access_token 只在授权成功后的单次 Star 查询（及可选 login 读取）中使用，用完立刻随局部变量释放，
//   不保留在实例字段里、不拿它后台挂着轮询。
// - 取消 / 关闭弹窗 / 不再提示 都会立刻中断后台设备流轮询并清空内存会话。

import { dirname } from 'node:path';
import { mkdirSync } from 'node:fs';
import { atomicWriteText, readJson } from '../../../scripts/lib/store.mjs';
import { requestText, retryAfterSeconds } from './net.mjs';

const REPO = 'ADWMC/helm-a';
const CLIENT_ID = 'Ov23linoH9hBeUmTRaX5';
const GH = 'https://github.com';
const API = 'https://api.github.com';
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
 * @param {{stateFile: string, proxy?: string, getProxy?: () => string, request?: Function, minIntervalMs?: number}} options
 */
export function createStarGate({ stateFile, proxy, getProxy, request = requestText, pollIntervalMs }) {
  let session = null; // 仅内存：含 deviceCode，绝不整体暴露
  let phase = 'idle';
  let lastError;
  let generation = 0;
  let wakeSleep = null;

  function clearSession() {
    session = null;
    if (wakeSleep) {
      const wake = wakeSleep;
      wakeSleep = null;
      wake();
    }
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
    const dismissed = typeof s.dismissedAt === 'string';
    let shownPhase = phase;
    if (shownPhase === 'idle' && starred) shownPhase = 'starred';
    return {
      starred,
      dismissed,
      phase: shownPhase,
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

  async function pollLoop(myGeneration, proxyValue, sessionRef) {
    try {
      const overrideMs = Number.isFinite(pollIntervalMs) && pollIntervalMs > 0 ? pollIntervalMs : null;
      let intervalMs = overrideMs ?? Math.max(5000, sessionRef.intervalMs);
      let tokenResult = null;
      while (Date.now() < sessionRef.expiresAt) {
        if (myGeneration !== generation) return;
        await interruptibleSleep(intervalMs, myGeneration);
        if (myGeneration !== generation) return;

        const poll = await pollForToken(request, sessionRef.deviceCode, proxyValue);
        if (myGeneration !== generation) return;

        if (poll.kind === 'ok') {
          tokenResult = poll.accessToken;
          break;
        }
        if (poll.kind === 'expired') {
          phase = 'expired';
          lastError = 'expired';
          return;
        }
        if (poll.kind === 'denied') {
          phase = 'denied';
          lastError = 'denied';
          return;
        }
        if (poll.kind === 'slow-down' && overrideMs === null) intervalMs += 5000;
      }

      if (!tokenResult) {
        phase = 'expired';
        lastError = 'expired';
        return;
      }

      // tokenResult 仅存在于这个局部作用域；查询完立即随函数返回释放，绝不写盘。
      const accessToken = tokenResult;
      tokenResult = null;
      const result = await checkStarredWithToken(request, accessToken, proxyValue);
      if (myGeneration !== generation) return;
      if (result.starred) {
        const login = await fetchLoginWithToken(request, accessToken, proxyValue);
        if (myGeneration !== generation) return;
        writeJsonAtomic(stateFile, {
          starred: true,
          checkedAt: new Date().toISOString(),
          ...(login ? { login } : {}),
        });
        phase = 'starred';
      } else {
        const prev = readJson(stateFile, {});
        writeJsonAtomic(stateFile, {
          ...prev,
          starred: false,
          checkedAt: new Date().toISOString(),
        });
        phase = 'not-starred';
      }
      lastError = undefined;
    } catch (error) {
      if (myGeneration !== generation) return;
      phase = 'error';
      lastError = String(error?.message || error);
    } finally {
      if (myGeneration === generation) {
        session = null;
        wakeSleep = null;
      }
    }
  }

  return {
    status,
    async startDevice({ force = false } = {}) {
      const s = readJson(stateFile, {});
      const alreadyDone = s.starred === true || typeof s.dismissedAt === 'string';
      if (session && !alreadyDone) return status();
      if (alreadyDone && !force) return status();

      generation += 1;
      const myGeneration = generation;
      clearSession();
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
    cancel() {
      generation += 1;
      clearSession();
      lastError = undefined;
      if (phase !== 'starred' && readJson(stateFile, {}).starred !== true) phase = 'cancelled';
      else phase = 'starred';
      return status();
    },
    dismiss() {
      generation += 1;
      clearSession();
      const s = readJson(stateFile, {});
      writeJsonAtomic(stateFile, { ...s, dismissedAt: new Date().toISOString() });
      lastError = undefined;
      return status();
    },
    resetDismiss() {
      const s = readJson(stateFile, {});
      const next = { ...s };
      delete next.dismissedAt;
      writeJsonAtomic(stateFile, next);
      return status();
    },
  };
}
