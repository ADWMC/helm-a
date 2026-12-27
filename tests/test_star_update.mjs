import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

import { resolveProxyChain, bypassed } from '../sidecars/dashboard/lib/net.mjs';
import { createStarGate } from '../sidecars/dashboard/lib/star.mjs';
import { createUpdateChecker, compareVersions, parseReleaseNotes } from '../sidecars/dashboard/lib/update.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WEB = join(ROOT, 'sidecars/dashboard');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitUntil(fn, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (fn()) return true;
    await sleep(20);
  }
  return Boolean(fn());
}

function makeTempDir(prefix) {
  return mkdtempSync(join(tmpdir(), prefix));
}

test('no gh CLI dependency in star backend or social UI', () => {
  const starSrc = readFileSync(join(WEB, 'lib/star.mjs'), 'utf8');
  assert.doesNotMatch(starSrc, /child_process|execFile|spawn\(/, 'star.mjs must not spawn processes');
  assert.doesNotMatch(starSrc, /['"`]gh['"`]/, 'star.mjs must not reference gh binary');
  const uiSrc = readFileSync(join(WEB, 'social.js'), 'utf8');
  assert.doesNotMatch(uiSrc, /\.innerHTML\s*=/, 'social.js must build DOM nodes without innerHTML');
  assert.doesNotMatch(uiSrc, /child_process|\bgh\s+api\b/, 'social.js must not rely on gh CLI');
  assert.ok(!uiSrc.includes('/api/star/dismiss') && !uiSrc.includes("t('star.dismiss')"), 'Star modal must not provide permanent auto-popup opt-out');

  // main.mjs must serve /social.js and expose star/update endpoints.
  const mainSrc = readFileSync(join(WEB, 'main.mjs'), 'utf8');
  for (const route of ['/social.js', '/api/star', '/api/star/device', '/api/star/check', '/api/star/cancel', '/api/update', '/api/update/check', '/api/update/dismiss']) {
    assert.ok(mainSrc.includes(`'${route}'`), `main.mjs missing ${route}`);
  }
});

test('proxy resolution order, NO_PROXY/ProxyOverride and explicit proxy privacy', () => {
  const env = { HTTPS_PROXY: 'http://127.0.0.1:7890' };
  const sysProxy = 'http://127.0.0.1:7897';
  assert.deepEqual(resolveProxyChain('127.0.0.1', undefined, env, sysProxy, ''), [undefined], 'loopback never proxied');
  assert.deepEqual(resolveProxyChain('localhost', undefined, env, sysProxy, ''), [undefined], 'localhost never proxied');

  // explicit override: only that proxy, never falls back to direct or env proxy
  const explicit = resolveProxyChain('github.com', 'http://user:pw@127.0.0.1:9000', env, sysProxy, '');
  assert.equal(explicit.length, 1);
  assert.equal(new URL(explicit[0]).port, '9000');

  // env beats system proxy, auto chain ends with direct fallback
  const auto = resolveProxyChain('github.com', '', env, sysProxy, '');
  assert.equal(new URL(auto[0]).port, '7890');
  assert.equal(new URL(auto[1]).port, '7897');
  assert.equal(auto[auto.length - 1], undefined);

  // NO_PROXY skips proxies altogether
  const noProxyEnv = { ...env, NO_PROXY: 'github.com,.githubusercontent.com' };
  assert.deepEqual(resolveProxyChain('api.github.com', '', noProxyEnv, sysProxy, ''), [undefined]);

  // Windows ProxyOverride bypasses system proxy only when no env proxy set
  const sysBypassed = resolveProxyChain('github.com', '', {}, sysProxy, 'github.com');
  assert.deepEqual(sysBypassed, [undefined]);
  assert.equal(bypassed('foo.github.com', '*.github.com') || bypassed('foo.github.com', '.github.com'), true);
});

test('star device flow: happy path stores only state flags, never token/device_code', async () => {
  const dir = makeTempDir('ha-star-happy-');
  const TOKEN = 'tok_secret_1234567890abcdef';
  const DEVICE_CODE = 'dc_secret_0123456789abcdef';
  const stateFile = join(dir, 'star.json');
  const calls = [];

  const mockRequest = async (url, init) => {
    const u = new URL(url);
    calls.push({ path: u.pathname, method: init?.method || 'GET', headers: init?.headers || {} });
    if (u.pathname === '/login/device/code') {
      return { status: 200, headers: {}, text: JSON.stringify({
        device_code: DEVICE_CODE,
        user_code: 'ABCD-1234',
        verification_uri: 'https://github.com/login/device',
        expires_in: 900,
        interval: 1,
      }) };
    }
    if (u.pathname === '/login/oauth/access_token') {
      const body = JSON.parse(init.body);
      assert.equal(body.device_code, DEVICE_CODE);
      assert.equal(body.client_id, 'Ov23linoH9hBeUmTRaX5');
      const tokenPolls = calls.filter((c) => c.path === '/login/oauth/access_token').length;
      if (tokenPolls === 1) return { status: 200, headers: {}, text: JSON.stringify({ error: 'authorization_pending' }) };
      return { status: 200, headers: {}, text: JSON.stringify({ access_token: TOKEN }) };
    }
    if (u.pathname === '/user/starred/ADWMC/helm-a') {
      assert.equal(init.headers.authorization, `Bearer ${TOKEN}`, 'star check uses bearer token in memory');
      return { status: 204, headers: {}, text: '' };
    }
    if (u.pathname === '/user') {
      return { status: 200, headers: {}, text: JSON.stringify({ login: 'tester' }) };
    }
    throw new Error(`unexpected request ${url}`);
  };

  try {
    const gate = createStarGate({ stateFile, request: mockRequest, pollIntervalMs: 20 });
    const s1 = gate.status();
    assert.equal(s1.starred, false);
    assert.equal(s1.device.active, false);

    const started = await gate.startDevice();
    assert.equal(started.device.active, true);
    assert.equal(started.device.userCode, 'ABCD-1234');
    assert.ok(!('deviceCode' in started.device), 'deviceCode must never be returned to UI');
    assert.ok(!JSON.stringify(started).includes(DEVICE_CODE), 'status JSON must not leak deviceCode');

    // Concurrent start while active is idempotent (no second /login/device/code).
    const again = await gate.startDevice();
    assert.equal(again.device.active, true);
    assert.equal(calls.filter((c) => c.path === '/login/device/code').length, 1);

    assert.ok(await waitUntil(() => gate.status().starred === true), 'starred must become true');
    await sleep(30);
    assert.equal(gate.status().device.active, false, 'session cleared right after check (no lingering token loop)');
    assert.equal(gate.status().phase, 'starred');

    const raw = readFileSync(stateFile, 'utf8');
    assert.ok(!raw.includes(TOKEN), 'state file must never contain access_token');
    assert.ok(!raw.includes(DEVICE_CODE), 'state file must never contain device_code');
    const saved = JSON.parse(raw);
    for (const key of Object.keys(saved)) {
      assert.ok(['starred', 'checkedAt', 'login'].includes(key), `unexpected persisted key ${key}`);
    }
    assert.equal(saved.login, 'tester');

    // Once starred, non-forced start is a no-op.
    const beforeCount = calls.length;
    await gate.startDevice();
    assert.equal(calls.length, beforeCount, 'no new flow when already starred');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('star device flow: authorized but not starred, cancel interrupts and no permanent opt-out', async () => {
  const dir = makeTempDir('ha-star-cancel-');
  const stateFile = join(dir, 'star.json');
  let tokenPolls = 0;

  const mock404 = async (url) => {
    const p = new URL(url).pathname;
    if (p === '/login/device/code') return { status: 200, headers: {}, text: JSON.stringify({ device_code: 'd1', user_code: 'ZZZZ-9999', expires_in: 900, interval: 1 }) };
    if (p === '/login/oauth/access_token') { tokenPolls += 1; return { status: 200, headers: {}, text: JSON.stringify({ access_token: 'tok_x' }) }; }
    if (p === '/user/starred/ADWMC/helm-a') return { status: 404, headers: {}, text: '' };
    return { status: 404, headers: {}, text: '{}' };
  };

  const mockPending = async (url) => {
    const p = new URL(url).pathname;
    if (p === '/login/device/code') return { status: 200, headers: {}, text: JSON.stringify({ device_code: 'd2', user_code: 'YYYY-8888', expires_in: 900, interval: 1 }) };
    if (p === '/login/oauth/access_token') { tokenPolls += 1; return { status: 200, headers: {}, text: JSON.stringify({ error: 'authorization_pending' }) }; }
    throw new Error('should not call star endpoint while pending');
  };

  try {
    // Not-starred after auth → token dropped, phase not-starred, retry allowed.
    const g1 = createStarGate({ stateFile, request: mock404, pollIntervalMs: 20 });
    await g1.startDevice();
    assert.ok(await waitUntil(() => g1.status().phase === 'not-starred'), 'phase not-starred');
    assert.equal(g1.status().starred, false);
    assert.equal(g1.status().device.active, false);

    // Pending loop → cancel stops polling immediately and drops session.
    tokenPolls = 0;
    const g2 = createStarGate({ stateFile, request: mockPending, pollIntervalMs: 20 });
    await g2.startDevice();
    assert.equal(g2.status().device.active, true);
    assert.ok(await waitUntil(() => tokenPolls >= 2, 2000), 'polling started');
    const cancelled = g2.cancel();
    assert.equal(cancelled.device.active, false);
    assert.equal(cancelled.phase, 'cancelled');
    const afterCancelCount = tokenPolls;
    await sleep(180);
    assert.equal(tokenPolls, afterCancelCount, 'no polling requests after cancel()');

    // 不提供「以后都不再自动弹」：后端无 dismiss/resetDismiss 方法，status 也不返回 dismissed 字段。
    assert.equal(typeof g2.dismiss, 'undefined');
    assert.equal(typeof g2.resetDismiss, 'undefined');
    assert.equal('dismissed' in g2.status(), false);
    assert.ok(existsSync(stateFile) === false || !readFileSync(stateFile, 'utf8').includes('dismissedAt'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('star token grace rule: recheck reuses memory token, close/timeout destroys it, 404 never touches disk', async () => {
  const dir = makeTempDir('ha-star-grace-');
  const TOKEN = 'tok_memory_only_abcdef123456';
  const DEVICE_CODE = 'dc_memory_only_abcdef123456';

  const makeMock = (starStatusRef, counters) => async (url, init) => {
    const p = new URL(url).pathname;
    if (p === '/login/device/code') {
      return { status: 200, headers: {}, text: JSON.stringify({ device_code: DEVICE_CODE, user_code: 'A1B2-C3D4', expires_in: 900, interval: 1 }) };
    }
    if (p === '/login/oauth/access_token') {
      counters.tokenCalls += 1;
      return { status: 200, headers: {}, text: JSON.stringify({ access_token: TOKEN }) };
    }
    if (p === '/user/starred/ADWMC/helm-a') {
      counters.starCalls += 1;
      assert.equal(init.headers.authorization, `Bearer ${TOKEN}`);
      return { status: starStatusRef.code, headers: {}, text: '' };
    }
    if (p === '/user') {
      return { status: 200, headers: {}, text: JSON.stringify({ login: 'gooduser' }) };
    }
    throw new Error(`unexpected ${url}`);
  };

  try {
    // Scenario 1: auth → 404 (no disk write, token kept in memory) → user stars → recheck reuses token → 204 destroys token & persists.
    const file1 = join(dir, 's1.json');
    const starRef = { code: 404 };
    const counters = { tokenCalls: 0, starCalls: 0 };
    const g1 = createStarGate({ stateFile: file1, request: makeMock(starRef, counters), pollIntervalMs: 10, tokenGraceMs: 60_000 });
    await g1.startDevice();
    assert.ok(await waitUntil(() => g1.status().phase === 'not-starred'), 'reached not-starred after first check');
    assert.equal(g1.status().canRecheck, true, 'token kept in memory for user-triggered recheck');
    assert.equal(g1.status().device.active, false, 'device polling stopped');
    assert.equal(existsSync(file1), false, '404 must NOT write star.json');
    assert.equal(counters.tokenCalls, 1);

    starRef.code = 204; // user went to GitHub and starred
    const after = await g1.recheck();
    assert.equal(after.starred, true);
    assert.equal(after.canRecheck, false, 'token destroyed immediately on confirmed Star');
    assert.equal(counters.tokenCalls, 1, 'no new OAuth code/token exchange needed for recheck');
    assert.equal(counters.starCalls, 2);
    const raw = readFileSync(file1, 'utf8');
    assert.ok(!raw.includes(TOKEN) && !raw.includes(DEVICE_CODE), 'persisted state never includes token/device_code');
    assert.equal(JSON.parse(raw).starred, true);

    // Scenario 2: cancel/close destroys in-memory token right away; recheck returns needAuth without hitting GitHub.
    const file2 = join(dir, 's2.json');
    const starRef2 = { code: 404 };
    const counters2 = { tokenCalls: 0, starCalls: 0 };
    const g2 = createStarGate({ stateFile: file2, request: makeMock(starRef2, counters2), pollIntervalMs: 10, tokenGraceMs: 60_000 });
    await g2.startDevice();
    assert.ok(await waitUntil(() => g2.status().canRecheck === true), 'token held before cancel');
    g2.cancel();
    assert.equal(g2.status().canRecheck, false, 'cancel destroys token in memory immediately');
    const starCallsBefore = counters2.starCalls;
    const r2 = await g2.recheck();
    assert.equal(r2.needAuth, true);
    assert.equal(counters2.starCalls, starCallsBefore, 'recheck without token makes zero Star API requests');
    assert.equal(existsSync(file2), false, 'cancel never creates star.json');

    // Scenario 3: token auto-expires after tokenGraceMs even without explicit cancel.
    const file3 = join(dir, 's3.json');
    const g3 = createStarGate({ stateFile: file3, request: makeMock({ code: 404 }, { tokenCalls: 0, starCalls: 0 }), pollIntervalMs: 10, tokenGraceMs: 40 });
    await g3.startDevice();
    assert.ok(await waitUntil(() => g3.status().canRecheck === true), 'token initially available in scenario 3');
    await sleep(90);
    assert.equal(g3.status().canRecheck, false, 'token auto-cleared after grace TTL');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('update checker: semver, 302 primary, API/ETag fallback, dismiss persistence and TTL', async () => {
  assert.equal(compareVersions('0.1.0', 'v0.1.0'), 0);
  assert.equal(compareVersions('0.1.3', '0.1.0'), 1);
  assert.equal(compareVersions('0.1.0', '0.10.0'), -1);
  assert.equal(compareVersions('bad', '0.1.0'), 0);
  assert.deepEqual(parseReleaseNotes('## 标题\n- **加粗** 与 `代码`\n- 第二条'), ['加粗 与 代码', '第二条']);

  const dir = makeTempDir('ha-update-');
  const pluginRoot = join(dir, 'plugin');
  const cacheFile = join(dir, 'data', 'update-cache.json');
  const { mkdirSync } = await import('node:fs');
  mkdirSync(pluginRoot, { recursive: true });
  writeFileSync(join(pluginRoot, 'plugin.json'), JSON.stringify({ version: '0.1.0' }), 'utf8');

  try {
    // Case A: same version via 302 → no update; newer → updateAvailable true; dismiss survives reload.
    let mode = 'same';
    let requestCount = 0;
    const reqA = async (url, init) => {
      requestCount += 1;
      assert.equal(init.noRedirect, true, 'primary source must not auto-follow redirect');
      assert.ok(new URL(url).searchParams.has('t'), 'releases/latest request must include cache-busting query param');
      if (mode === 'same') return { status: 302, headers: { location: 'https://github.com/ADWMC/helm-a/releases/tag/v0.1.0' }, text: '' };
      return { status: 302, headers: { location: 'https://github.com/ADWMC/helm-a/releases/tag/v0.2.0' }, text: '' };
    };
    const checkerA = createUpdateChecker({ pluginRoot, cacheFile, request: reqA });
    const same = await checkerA.check({ force: true });
    assert.equal(same.updateAvailable, false);
    assert.equal(same.currentVersion, '0.1.0');
    assert.equal(same.source, 'github-redirect');

    mode = 'newer';
    const newer = await checkerA.check({ force: true });
    assert.equal(newer.updateAvailable, true);
    assert.equal(newer.latestVersion, '0.2.0');
    assert.ok(existsSync(cacheFile), 'cache written to supplied cacheFile (outside repo)');

    // Fresh instance ignores cache within 6h TTL (no extra network calls).
    const afterCount = requestCount;
    const cachedView = await createUpdateChecker({ pluginRoot, cacheFile, request: reqA }).check();
    assert.equal(requestCount, afterCount, 'fresh cache within TTL does not hit network');
    assert.equal(cachedView.updateAvailable, true);

    const ignored = await createUpdateChecker({ pluginRoot, cacheFile, request: reqA }).dismissVersion('0.2.0');
    assert.equal(ignored.updateAvailable, false);
    assert.equal(ignored.ignored, true);
    const reloadedIgnored = await createUpdateChecker({ pluginRoot, cacheFile, request: reqA }).check();
    assert.equal(reloadedIgnored.updateAvailable, false, 'dismiss persists across instances');

    // Case B: 302 fails → API fallback with ETag, markdown notes stripped, 304 reuses cache.
    let etagSent = null;
    let apiCalls = 0;
    const reqB = async (url, init) => {
      if (url.includes('releases/latest') && url.includes('github.com') && !url.includes('api.github.com')) {
        return { status: 500, headers: {}, text: 'server error' };
      }
      apiCalls += 1;
      etagSent = init.headers['if-none-match'] || null;
      if (apiCalls === 1) {
        return {
          status: 200,
          headers: { etag: 'W/"v-tag-123"' },
          text: JSON.stringify({ tag_name: 'v0.3.0', html_url: 'https://github.com/ADWMC/helm-a/releases/tag/v0.3.0', body: '- 新增 A\n- 修复 B' }),
        };
      }
      return { status: 304, headers: {}, text: '' };
    };
    const checkerB = createUpdateChecker({ pluginRoot, cacheFile, request: reqB });
    const viaApi = await checkerB.check({ force: true });
    assert.equal(viaApi.source, 'github-api');
    assert.equal(viaApi.latestVersion, '0.3.0');
    assert.equal(viaApi.updateAvailable, true);
    assert.deepEqual(viaApi.releaseNotes, ['新增 A', '修复 B']);

    const via304 = await checkerB.check({ force: true });
    assert.equal(etagSent, 'W/"v-tag-123"', 'conditional ETag sent on forced refresh');
    assert.equal(via304.latestVersion, '0.3.0');
    assert.equal(via304.updateAvailable, true, '304 keeps cached latest version');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('i18n zh/en key parity and social.js referenced keys exist', () => {
  const code = readFileSync(join(WEB, 'i18n.js'), 'utf8');
  const sandbox = { window: {}, localStorage: { getItem: () => null, setItem: () => {} }, navigator: { languages: ['zh-CN'] } };
  vm.runInNewContext(code, sandbox);
  const zh = sandbox.window.HELM_I18N.t;
  const zhDict = code.match(/zh:\s*\{([\s\S]*?)\n    \},\n    en:/)[1];
  const enDict = code.match(/en:\s*\{([\s\S]*?)\n    \},\n  \};/)[1];
  const keysOf = (block) => [...block.matchAll(/^\s*['"]([^'"]+)['"]:/gm)].map((m) => m[1]);
  const zk = keysOf(zhDict);
  const ek = keysOf(enDict);
  // diag.taskOne is an intentional en-only plural key consumed directly by t('diag.taskCount').
  assert.ok(ek.includes('diag.taskOne') && !zk.includes('diag.taskOne'));
  assert.deepEqual([...zk].sort(), ek.filter((k) => k !== 'diag.taskOne').sort(), 'zh and en keys must match (excluding en-only plural helper)');
  assert.equal(zk.length, new Set(zk).size, 'no duplicate zh keys');

  const ui = readFileSync(join(WEB, 'social.js'), 'utf8');
  const tKeys = new Set([...ui.matchAll(/\bt\('([^']+)'/g)].map((m) => m[1]));
  for (const k of tKeys) {
    assert.ok(zk.includes(k), `missing i18n key in social.js: ${k}`);
  }
  assert.ok(typeof zh === 'function');
});

test('live HTTP integration: social.js page, star routes and update cache route', async () => {
  const dir = makeTempDir('ha-http-int-');
  // Pre-seed fresh update cache so GET /api/update returns immediately without network.
  writeFileSync(join(dir, 'update-cache.json'), JSON.stringify({
    latestVersion: '0.1.0',
    releaseUrl: 'https://github.com/ADWMC/helm-a/releases/tag/v0.1.0',
    checkedAtMs: Date.now(),
    source: 'test-seed',
  }), 'utf8');

  const port = 18800 + Math.floor(Math.random() * 800);
  const child = spawn(process.execPath, [join(WEB, 'main.mjs'), String(port)], {
    env: { ...process.env, HELM_A_DATA_DIR: dir },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const base = `http://127.0.0.1:${port}`;
  try {
    let token = null;
    for (let i = 0; i < 40; i += 1) {
      try {
        const r = await fetch(`${base}/`);
        const html = await r.text();
        const m = html.match(/name="helm-a-token" content="([^"]+)"/);
        token = m && m[1];
        assert.ok(html.includes('<script src="/social.js"></script>'), 'index.html loads social.js');
        break;
      } catch {
        await sleep(100);
      }
    }
    assert.ok(token, 'server started and injected CSRF token');
    const headers = { 'Content-Type': 'application/json', 'X-Sidecar-Token': token };

    const fullHtml = await (await fetch(`${base}/full`)).text();
    assert.ok(fullHtml.includes('<script src="/social.js"></script>'), 'full.html loads social.js');

    const jsRes = await fetch(`${base}/social.js`);
    assert.equal(jsRes.status, 200);
    assert.ok((await jsRes.text()).includes('ha-star-overlay'));

    const star0 = await (await fetch(`${base}/api/star`)).json();
    assert.equal(star0.starred, false);
    assert.equal(star0.device.active, false);

    // Star 弹窗不提供永久关闭接口：即使绕过界面直接 POST 也返回 404。
    const disRes = await fetch(`${base}/api/star/dismiss`, { method: 'POST', headers, body: '{}' });
    assert.equal(disRes.status, 404);
    const undRes = await fetch(`${base}/api/star/undismiss`, { method: 'POST', headers, body: '{}' });
    assert.equal(undRes.status, 404);

    const upd = await (await fetch(`${base}/api/update`)).json();
    assert.equal(upd.latestVersion, '0.1.0');
    assert.equal(upd.currentVersion, '0.1.0');
    assert.equal(upd.updateAvailable, false);

    // Star cancel is safe even with no active device session.
    const can = await (await fetch(`${base}/api/star/cancel`, { method: 'POST', headers, body: '{}' })).json();
    assert.equal(can.device.active, false);
    const chk = await (await fetch(`${base}/api/star/check`, { method: 'POST', headers, body: '{}' })).json();
    assert.equal(chk.needAuth, true);
    assert.equal(chk.canRecheck, false);
  } finally {
    child.kill('SIGKILL');
    await new Promise((r) => { child.once('exit', r); setTimeout(r, 1500); });
    for (let i = 0; i < 15; i += 1) {
      try { rmSync(dir, { recursive: true, force: true }); break; } catch { await sleep(100); }
    }
  }
});
