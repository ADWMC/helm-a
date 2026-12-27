import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtempSync, existsSync, readFileSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WEB = join(ROOT, 'sidecars/dashboard');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function freePort() {
  return await new Promise((resolve, reject) => {
    const srv = createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const p = srv.address().port;
      srv.close(() => resolve(p));
    });
  });
}

test('social modal browser e2e (Star device code live + update dialog + interruptibility)', { timeout: 120000 }, async () => {
  const EDGE = process.env.HELM_TEST_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
  const PRELOAD = process.env.HELM_TEST_PRELOAD || join(homedir(), '.gemini/antigravity/lib/node_modules/sidecar_sdk/preload.js');
  assert.ok(existsSync(EDGE), 'Set HELM_TEST_BROWSER to Edge/Chromium binary');

  const DATA_DIR = mkdtempSync(join(tmpdir(), 'helm-a-social-data-'));
  const PROFILE = mkdtempSync(join(tmpdir(), 'helm-a-social-prof-'));
  const SHOTS = process.env.HELM_TEST_SOCIAL_SHOTS || mkdtempSync(join(tmpdir(), 'helm-a-social-shots-'));
  mkdirSync(SHOTS, { recursive: true });

  // Seed update cache with a future version to exercise update chip/modal without network flakiness.
  writeFileSync(join(DATA_DIR, 'update-cache.json'), JSON.stringify({
    latestVersion: '99.1.0',
    releaseUrl: 'https://github.com/ADWMC/helm-a/releases/tag/v99.1.0',
    releaseNotes: ['测试更新要点 A', '测试更新要点 B'],
    source: 'test-seed',
    checkedAt: new Date().toISOString(),
    checkedAtMs: Date.now(),
  }), 'utf8');

  const port = await freePort();
  const serverChild = spawn(process.execPath, [join(WEB, 'main.mjs'), String(port)], {
    env: { ...process.env, HELM_A_DATA_DIR: DATA_DIR },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let serverStderr = '';
  serverChild.stderr.on('data', (d) => { serverStderr += String(d); });

  const browser = spawn(EDGE, [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${PROFILE}`,
    '--no-first-run', '--disable-gpu', '--disable-background-timer-throttling', 'about:blank',
  ], { stdio: 'ignore' });

  let ws;
  try {
    // Wait server up
    const base = `http://127.0.0.1:${port}`;
    let up = false;
    for (let i = 0; i < 50; i += 1) {
      try {
        const r = await fetch(`${base}/`);
        if (r.ok) { up = true; break; }
      } catch { /* retry */ }
      await sleep(100);
    }
    assert.ok(up, `main.mjs did not start: ${serverStderr}`);

    // Edge 159+ launcher may exit 0 immediately while child writes DevToolsActivePort
    let debug = '';
    for (let i = 0; i < 80; i += 1) {
      const f = join(PROFILE, 'DevToolsActivePort');
      if (existsSync(f)) { debug = readFileSync(f, 'utf8').trim().split('\n')[0]; break; }
      await sleep(100);
    }
    assert.ok(debug, 'Edge debugging port file not created');

    const tabs = await (await fetch(`http://127.0.0.1:${debug}/json/list`)).json();
    ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
    await new Promise((r, j) => { ws.addEventListener('open', r, { once: true }); ws.addEventListener('error', j, { once: true }); });
    let seq = 0;
    const pending = new Map();
    const exceptions = [];
    ws.addEventListener('message', (e) => {
      const d = JSON.parse(e.data);
      if (d.id && pending.has(d.id)) {
        const p = pending.get(d.id);
        pending.delete(d.id);
        if (d.error) p.reject(Error(d.error.message));
        else p.resolve(d.result);
      }
      if (d.method === 'Runtime.exceptionThrown') exceptions.push(d.params.exceptionDetails.text);
    });
    const call = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++seq;
      const timer = setTimeout(() => { pending.delete(id); reject(Error(`Timeout ${method}`)); }, 15000);
      pending.set(id, {
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (err) => { clearTimeout(timer); reject(err); },
      });
      ws.send(JSON.stringify({ id, method, params }));
    });
    const evaluate = async (expression) => {
      const d = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      assert.ok(!d.exceptionDetails, JSON.stringify(d.exceptionDetails));
      return d.result.value;
    };
    await call('Page.enable');
    await call('Runtime.enable');

    let checks = 0;
    const ok = (cond, msg) => { assert.ok(cond, msg); checks += 1; };

    for (const view of ['/', '/full']) {
      for (const osTheme of ['dark', 'light']) {
        await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: osTheme }] });
        await call('Emulation.setDeviceMetricsOverride', { width: 760, height: 920, deviceScaleFactor: 1, mobile: false });
        await call('Page.navigate', { url: `http://127.0.0.1:${port}${view}?themeRun=${view}-${osTheme}-${Date.now()}` });
        await sleep(900);

        // Star modal auto-opens whenever not starred (only per-page sessionStorage 'later' suppresses within one page session).
        await evaluate(`sessionStorage.removeItem('ha-star-closed')`);
        await call('Page.reload');
        await sleep(800);

        const initial = await evaluate(`(() => {
          const ov = document.getElementById('ha-star-overlay');
          const m = ov?.querySelector('.ha-modal');
          const cs = m ? getComputedStyle(m) : null;
          return {
            open: Boolean(ov && !ov.hidden),
            role: m?.getAttribute('role'),
            starBtn: Boolean(document.getElementById('ha-star-open-btn')),
            updateChipVisible: !document.getElementById('ha-update-chip')?.hidden,
            shadow: cs?.boxShadow,
            overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
            theme: document.documentElement.dataset.haTheme,
          };
        })()`);
        ok(initial.open && initial.role === 'dialog', `Star modal should auto-open ${view}/${osTheme}: ${JSON.stringify(initial)}`);
        const btnTexts = await evaluate(`[...document.querySelectorAll('#ha-star-overlay button, #ha-star-overlay a')].map((b) => b.textContent.trim())`);
        ok(!btnTexts.includes('不再提示') && !btnTexts.includes("Don't show again") && btnTexts.includes('稍后'), `Star modal has Later only, no permanent opt-out: ${JSON.stringify(btnTexts)}`);
        const cta = await evaluate(`(() => { const a = document.getElementById('ha-star-open-repo-btn'); return a ? { tag: a.tagName, text: a.textContent.trim(), href: a.href } : null; })()`);
        ok(cta && cta.tag === 'A' && cta.text === '去 GitHub 点 Star' && cta.href.includes('github.com/ADWMC/helm-a'), 'Primary CTA is Open repo to Star link: ' + JSON.stringify(cta));
        ok(initial.starBtn && initial.updateChipVisible, 'topbar star button and update chip present');
        ok(initial.shadow === 'none', 'modal has no box-shadow');
        ok(!initial.overflow, 'no horizontal overflow');

        // Escape closes immediately and does not block composer focus afterwards.
        await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
        await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
        await sleep(120);
        const afterEsc = await evaluate(`(() => {
          const ov = document.getElementById('ha-star-overlay');
          const input = document.getElementById('task-input') || document.getElementById('draft-editor') || document.querySelector('textarea');
          if (input) { input.focus(); }
          return { closed: Boolean(ov?.hidden), focusable: !input || document.activeElement === input, sessionClosed: sessionStorage.getItem('ha-star-closed') === '1' };
        })()`);
        ok(afterEsc.closed && afterEsc.sessionClosed, 'Escape closes modal and marks session closed');
        ok(afterEsc.focusable, 'input focusable immediately after closing modal');

        // Reopen via topbar star button.
        await evaluate(`document.getElementById('ha-star-open-btn').click()`);
        await sleep(250);
        ok(await evaluate(`!document.getElementById('ha-star-overlay').hidden`), 'star button reopens modal');
      }
    }

    // Live device-code test (light theme for screenshot contrast & dark theme screenshot)
    for (const [theme, label] of [['dark', 'dark'], ['light', 'light']]) {
      await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
      await call('Emulation.setDeviceMetricsOverride', { width: 680, height: 880, deviceScaleFactor: 1, mobile: false });
      await call('Page.navigate', { url: `http://127.0.0.1:${port}/?liveDevice=${theme}-${Date.now()}` });
      await sleep(700);
      await evaluate(`sessionStorage.setItem('ha-star-closed', '1')`);
      // Open via star icon then click 设备码验证 / Verify with device code button (first .btn inside star modal foot)
      await evaluate(`document.getElementById('ha-star-open-btn').click()`);
      await sleep(300);
      await evaluate(`(() => { const b = document.getElementById('ha-star-check-btn'); b && b.click(); })()`);

      let codeInfo = null;
      for (let i = 0; i < 40; i += 1) {
        codeInfo = await evaluate(`(() => {
          const c = document.querySelector('#ha-star-overlay .ha-code');
          return c ? c.textContent.trim() : null;
        })()`);
        if (codeInfo) break;
        await sleep(400);
      }
      ok(Boolean(codeInfo) && /^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(codeInfo), `real GitHub user_code rendered in modal (${theme}): ${codeInfo}`);

      // Backend status exposes userCode but never deviceCode
      const tok = await pageToken(base);
      const st = await (await fetch(`${base}/api/star`)).json();
      ok(st.device && st.device.active === true && !('deviceCode' in st.device), 'active device session on backend; deviceCode withheld from client');
      // Persist dark and light screenshots once before closing
      const shot = await call('Page.captureScreenshot', { format: 'png' });
      writeFileSync(join(SHOTS, `star-modal-device-${label}.png`), Buffer.from(shot.data, 'base64'));

      // Interrupt mid-flow via Escape: modal closes, backend stops device polling quickly.
      await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
      await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
      await sleep(100);
      ok(await evaluate(`document.getElementById('ha-star-overlay').hidden`), 'Escape closes active device modal immediately');
      let stopped = false;
      for (let i = 0; i < 20; i += 1) {
        const s = await (await fetch(`${base}/api/star`)).json();
        if (!s.device.active) { stopped = true; break; }
        await sleep(100);
      }
      ok(stopped, 'backend device polling stopped right after modal closed');

      if (existsSync(join(DATA_DIR, 'star.json'))) {
        const raw = readFileSync(join(DATA_DIR, 'star.json'), 'utf8');
        ok(!raw.includes('access_token') && !raw.includes('device_code'), 'star.json contains no credentials');
      }
    }

    // Update modal + ignore version flow (both themes)
    for (const theme of ['dark', 'light']) {
      await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
      await call('Emulation.setDeviceMetricsOverride', { width: 680, height: 880, deviceScaleFactor: 1, mobile: false });
      await call('Page.navigate', { url: `http://127.0.0.1:${port}/?upd=${theme}-${Date.now()}` });
      await sleep(700);
      // undismiss update via clearing cache dismissedVersion? For first theme it is not dismissed yet.
      if (theme === 'dark') {
        await evaluate(`document.getElementById('ha-update-chip').click()`);
        await sleep(250);
        const u = await evaluate(`(() => {
          const ov = document.getElementById('ha-update-overlay');
          const text = ov.innerText;
          return { open: !ov.hidden, hasVer: text.includes('99.1.0'), hasNotes: text.includes('测试更新要点 A') && text.includes('测试更新要点 B') };
        })()`);
        ok(u.open && u.hasVer && u.hasNotes, `update modal renders version and notes: ${JSON.stringify(u)}`);
        const shot = await call('Page.captureScreenshot', { format: 'png' });
        writeFileSync(join(SHOTS, 'update-modal-dark.png'), Buffer.from(shot.data, 'base64'));

        // Light screenshot too before dismissing
        await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
        await sleep(150);
        const shotL = await call('Page.captureScreenshot', { format: 'png' });
        writeFileSync(join(SHOTS, 'update-modal-light.png'), Buffer.from(shotL.data, 'base64'));

        // Click 忽略此版本 (first .ha-btn-row button in foot)
        await evaluate(`document.querySelector('#ha-update-overlay .ha-modal-foot button.btn-ghost').click()`);
        await sleep(300);
        const afterIgnore = await evaluate(`({
          modalClosed: document.getElementById('ha-update-overlay').hidden,
          chipHidden: document.getElementById('ha-update-chip').hidden,
        })`);
        ok(afterIgnore.modalClosed && afterIgnore.chipHidden, 'ignore version closes modal and hides chip');
        const updRes = await (await fetch(`${base}/api/update`)).json();
        ok(updRes.updateAvailable === false && updRes.ignored === true, 'backend persisted ignored version');
      }
    }

    assert.deepEqual(exceptions, [], 'no uncaught browser JS exceptions');
    console.log(`PASS ${checks} social browser checks; screenshots in ${SHOTS}; no user star or real data touched`);
  } finally {
    if (process.platform === 'win32') {
      const ps = spawn('powershell', ['-NoProfile', '-Command',
        "Get-CimInstance Win32_Process -Filter \"Name='msedge.exe'\" | Where-Object { $_.CommandLine -like '*' + $env:HELM_TEST_PROFILE_NAME + '*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }",
      ], { stdio: 'ignore', env: { ...process.env, HELM_TEST_PROFILE_NAME: basename(PROFILE) } });
      await new Promise((r) => { ps.once('exit', r); ps.once('error', r); });
    } else {
      try { browser.kill('SIGKILL'); } catch {}
    }
    try { ws?.close(); } catch {}
    try { browser.kill(); } catch {}
    try { serverChild.kill('SIGKILL'); } catch {}
    await new Promise((r) => { serverChild.once('exit', r); setTimeout(r, 1500); });
    for (const dir of [PROFILE, DATA_DIR]) {
      for (let i = 0; i < 20; i += 1) {
        try { rmSync(dir, { recursive: true, force: true }); break; } catch { await sleep(150); }
      }
    }
  }
});

async function pageToken(base) {
  const html = await (await fetch(`${base}/`)).text();
  const m = html.match(/name="helm-a-token" content="([^"]+)"/);
  return m ? m[1] : '';
}
