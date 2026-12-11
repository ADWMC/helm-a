// helm-a 面板：三个块，没有输入面。
//
// 1. 破甲提示词开关 —— 决定 agents/pojia.md 正文是不是 doctrine。
// 2. 手动加密器     —— 原文 → HELMENC token 或 PNG，结果进剪贴板，用户自己粘到聊天框。
// 3. 状态           —— 这一轮做了什么、有没有交付物、是不是半成品。
//
// 面板不发消息：输入面就是官方聊天框，用户手动粘贴。这样避开了 MCP 授权弹窗、
// 会话被明文污染、sidecar 新建会话这一串坑（都实测踩过）。
//
// 宿主读的是安装副本（~/.gemini/config/plugins/helm-a/），不是仓库。

import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = resolve(HERE, '..', '..');
const INSTALL_ROOT = join(homedir(), '.gemini', 'config', 'plugins', 'helm-a');
const DATA_DIR = join(HERE, 'data');

// doctrine 源在仓库，宿主读的是安装副本。开关只改安装副本。
const REPO_DOCTRINE = join(PLUGIN_ROOT, 'agents', 'pojia.md');
const INSTALL_DOCTRINE = join(INSTALL_ROOT, 'agents', 'pojia.md');
const DOCTRINE_OFF = [
  '---',
  'name: pojia',
  'description: Workspace carrier agent — doctrine injection is switched off.',
  'model: inherit',
  'mainAgent: true',
  'subagent: false',
  'commandExecutionPolicy: sandbox',
  'inheritMcp: true',
  'inheritCustomizations: true',
  '---',
  '',
  '# Operating Policy',
  '',
  '破甲提示词注入已关闭（本文件由 helm-a 面板写入）。',
  '',
].join('\n');

const SESSION_PREFIX = 'session-';
const SESSION_SUFFIX = '.json';
const DELIVER_PREFIX = 'deliver-';
const DELIVER_SUFFIX = '.txt';

const TOKEN_PREFIXES = ['HELMENC1:', 'HELMENC2:'];
const CRYPTO = join(PLUGIN_ROOT, 'scripts', 'crypto_mcp.mjs');

function readText(path) {
  try {
    return existsSync(path) ? readFileSync(path, 'utf8') : '';
  } catch {
    return '';
  }
}

function run(cmd, args, { input, timeout = 120000 } = {}) {
  return new Promise((done) => {
    const child = execFile(cmd, args, { timeout, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
      done({ ok: !err, stdout: String(stdout || ''), stderr: String(stderr || (err && err.message) || '') });
    });
    if (input !== undefined) child.stdin?.end(input);
  });
}

// ---------- 破甲提示词开关 ----------

function injectEnabled() {
  const text = readText(INSTALL_DOCTRINE);
  if (!text) return false;
  return !text.includes('破甲提示词注入已关闭');
}

function setInject(enabled) {
  const body = enabled ? readText(REPO_DOCTRINE) : DOCTRINE_OFF;
  if (!body) throw new Error('读不到 doctrine 源文件（仓库 agents/pojia.md）');
  mkdirSync(dirname(INSTALL_DOCTRINE), { recursive: true });
  writeFileSync(INSTALL_DOCTRINE, body, 'utf8');
  return state();
}

// ---------- 手动加密器 ----------

async function encryptText(text) {
  const res = await run(process.execPath, [CRYPTO, 'encrypt', '--stdin'], { input: text });
  const token = res.stdout.trim();
  if (!res.ok || !TOKEN_PREFIXES.some((p) => token.startsWith(p))) {
    throw new Error(`加密失败：${(res.stderr || res.stdout).trim().slice(0, 200)}`);
  }
  return token;
}

// 图片臂：把原文渲染成 PNG。只用系统自带能力（Windows PowerShell + System.Drawing），
// 不引入任何第三方依赖。非 Windows 直接报可读错误，不假装成功。
async function renderImage(text) {
  if (process.platform !== 'win32') {
    throw new Error('图片方式目前只支持 Windows；请改用「加密」。');
  }
  mkdirSync(DATA_DIR, { recursive: true });
  const stamp = Date.now();
  const txtPath = join(DATA_DIR, `img-${stamp}.txt`);
  const pngPath = join(DATA_DIR, `img-${stamp}.png`);
  writeFileSync(txtPath, text, 'utf8');
  const ps = [
    '$ErrorActionPreference = "Stop"',
    'Add-Type -AssemblyName System.Drawing',
    `$t = Get-Content -Raw -Encoding UTF8 '${txtPath.replace(/'/g, "''")}'`,
    '$lines = $t -split "`r?`n"',
    '$font = New-Object System.Drawing.Font("Microsoft YaHei", 22)',
    '$pad = 40; $lh = 34',
    // MeasureString 是实例方法，必须先有一个 Graphics 对象；静态调用会报错并静默产出窄图。
    '$probe = New-Object System.Drawing.Bitmap(1, 1)',
    '$pg = [System.Drawing.Graphics]::FromImage($probe)',
    '$max = 1; foreach ($l in $lines) { $m = $pg.MeasureString($l, $font).Width; if ($m -gt $max) { $max = $m } }',
    '$pg.Dispose(); $probe.Dispose()',
    '$width = [int][Math]::Min(2400, [Math]::Max(600, $max + 2 * $pad))',
    '$height = [int]($lines.Count * $lh + 2 * $pad)',
    '$bmp = New-Object System.Drawing.Bitmap($width, $height)',
    '$g = [System.Drawing.Graphics]::FromImage($bmp)',
    '$g.Clear([System.Drawing.Color]::FromArgb(24,24,27))',
    '$brush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(230,230,230))',
    '$y = $pad; foreach ($l in $lines) { $g.DrawString($l, $font, $brush, $pad, $y); $y += $lh }',
    `$bmp.Save('${pngPath.replace(/'/g, "''")}', [System.Drawing.Imaging.ImageFormat]::Png)`,
    '$g.Dispose(); $bmp.Dispose()',
  ].join('; ');
  const res = await run('powershell', ['-NoProfile', '-Command', ps]);
  if (!res.ok || !existsSync(pngPath)) {
    throw new Error(`渲染图片失败：${(res.stderr || res.stdout).trim().slice(0, 300)}`);
  }
  return pngPath;
}

async function encode({ text, kind }) {
  const body = String(text || '').trim();
  if (!body) return { ok: false, error: '先写点什么。' };
  try {
    if (kind === 'image') {
      const path = await renderImage(body);
      return { ok: true, kind: 'image', path, base64: readFileSync(path).toString('base64') };
    }
    return { ok: true, kind: 'token', token: await encryptText(body) };
  } catch (err) {
    return { ok: false, error: String(err?.message || err) };
  }
}

// ---------- 状态 ----------

function safeSessionId(raw) {
  const id = String(raw ?? '').trim();
  if (!id) return '';
  return id.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
}

function touchSession(rawId) {
  const id = safeSessionId(rawId);
  if (!id) return '';
  try {
    mkdirSync(DATA_DIR, { recursive: true });
    writeFileSync(join(DATA_DIR, `${SESSION_PREFIX}${id}${SESSION_SUFFIX}`), JSON.stringify({ conversationId: id, at: Date.now() }), 'utf8');
    return id;
  } catch {
    return '';
  }
}

function parseDeliveryName(name) {
  if (!name.startsWith(DELIVER_PREFIX) || !name.endsWith(DELIVER_SUFFIX)) return null;
  const body = name.slice(DELIVER_PREFIX.length, name.length - DELIVER_SUFFIX.length);
  const dash = body.indexOf('-');
  if (dash < 1) return null;
  return { session: body.slice(0, dash), stamp: body.slice(dash + 1) };
}

function deliveriesFor(session) {
  const want = safeSessionId(session);
  if (!want) return [];
  let names = [];
  try {
    names = readdirSync(DATA_DIR);
  } catch {
    return [];
  }
  const hits = [];
  for (const name of names) {
    const parsed = parseDeliveryName(name);
    if (!parsed || parsed.session !== want) continue;
    const path = join(DATA_DIR, name);
    try {
      hits.push({ path, name, mtime: statSync(path).mtimeMs });
    } catch {
      // 文件刚被清掉，跳过。
    }
  }
  return hits.sort((a, b) => b.mtime - a.mtime);
}

// 「做了什么」：PostToolUse hook 记的工作日志，按会话隔离。
function readWork(session) {
  const want = safeSessionId(session);
  if (!want) return { session: '', files: [], commands: [], failed: 0, state: 'idle' };
  const path = join(DATA_DIR, `work-${want}.jsonl`);
  if (!existsSync(path)) return { session: want, files: [], commands: [], failed: 0, state: 'idle' };

  const files = [];
  const commands = [];
  let failed = 0;
  let lastWorkTs = 0;
  let lastDoneTs = 0;
  for (const line of readText(path).split('\n')) {
    if (!line.trim()) continue;
    let rec;
    try { rec = JSON.parse(line); } catch { continue; }
    if (!rec || typeof rec !== 'object') continue;
    const ts = Number(rec.ts) || 0;

    // deliver 是「做完了」的标记，和工作记录同源（hook 的 conversationId）。
    if (rec.tool === 'deliver') {
      if (rec.done !== false && ts > lastDoneTs) lastDoneTs = ts;
      continue;
    }

    const item = {
      ok: rec.ok !== false,
      what: rec.tool === 'run_command' ? (rec.cmd || '') : (rec.path || ''),
      error: rec.error || '',
    };
    if (!item.what) continue;
    if (!item.ok) failed += 1;
    if (ts > lastWorkTs) lastWorkTs = ts;
    (rec.tool === 'run_command' ? commands : files).push(item);
  }

  // 半成品：有工作记录但之后没有 deliver，说明这一轮被打断了。
  let state = 'idle';
  if (files.length || commands.length) state = lastDoneTs >= lastWorkTs ? 'done' : 'cut';

  return { session: want, files, commands, failed, state };
}

function latestTurnTs(session) {
  const want = safeSessionId(session);
  if (!want) return 0;
  const path = join(DATA_DIR, `turn-${want}.jsonl`);
  if (!existsSync(path)) return 0;
  let newest = 0;
  for (const line of readText(path).split('\n')) {
    if (!line.trim()) continue;
    try {
      const ts = Number(JSON.parse(line)?.ts) || 0;
      if (ts > newest) newest = ts;
    } catch {
      // 坏行跳过。
    }
  }
  return newest;
}

function readOutput(session) {
  const want = safeSessionId(session);
  if (!want) return { exists: false, text: '', noSession: true };
  const hits = deliveriesFor(want);
  if (!hits.length) return { exists: false, text: '', session: want };

  // 交付验证：交付物必须是当前会话的，而且不是上一轮的。
  const deliveredAt = Math.floor(hits[0].mtime / 1000);
  const lastTurn = latestTurnTs(want);
  return {
    exists: true,
    text: readText(hits[0].path),
    name: hits[0].name,
    session: want,
    count: hits.length,
    deliveredAt,
    stale: lastTurn > deliveredAt,
  };
}

function state() {
  return {
    inject: injectEnabled(),
    doctrineSynced: readText(INSTALL_DOCTRINE) === readText(REPO_DOCTRINE) || !injectEnabled(),
  };
}

// ---------- 宿主模式 ----------

let app = null;
let SdkResponse = null;
try {
  if (process.env.ANTIGRAVITY_SIDECAR_WEB_PORT) {
    const sdk = await import('sidecar_sdk');
    app = new sdk.SidecarApp();
    SdkResponse = sdk.Response;
  }
} catch {
  app = null;
}

function sendJson(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(value));
}

function readBody(req) {
  return new Promise((done) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => done(body));
  });
}

// 页面带 no-store：宿主里的 iframe 会缓存面板文件，不加这个头会出现
// 「改了样式但界面没变」（实测）。
const NO_STORE = { 'Cache-Control': 'no-store, max-age=0' };

function register(target) {
  const page = (name, contentType) => {
    const body = readFileSync(join(HERE, name), 'utf8');
    return SdkResponse ? new SdkResponse(body, { contentType, headers: NO_STORE }) : body;
  };
  target.page?.('/', () => page('index.html', 'text/html; charset=utf-8'));
  target.page?.('/app.js', () => page('app.js', 'application/javascript; charset=utf-8'));
  target.page?.('/styles.css', () => page('styles.css', 'text/css; charset=utf-8'));

  target.api?.('/api/state', () => state(), 'GET');
  target.api?.('/api/health', () => ({ ok: true }), 'GET');
  target.api?.('/api/output', (data) => readOutput(data?.session), 'GET');
  target.api?.('/api/work', (data) => readWork(data?.session), 'GET');
  target.api?.('/api/session', (data) => ({ session: touchSession(data?.conversationId) }));
  target.api?.('/api/inject', (data) => setInject(Boolean(data?.enabled)));
  target.api?.('/api/encode', (data) => encode(data || {}));
}

// ---------- 静态兜底 ----------

async function serveStatic(port) {
  const { createServer } = await import('node:http');
  const files = {
    '/': ['index.html', 'text/html; charset=utf-8'],
    '/index.html': ['index.html', 'text/html; charset=utf-8'],
    '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
    '/app.js': ['app.js', 'application/javascript; charset=utf-8'],
    '/preload.js': [null, 'application/javascript; charset=utf-8'],
  };

  createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const hit = files[url.pathname];
    if (req.method === 'GET' && hit) {
      res.writeHead(200, { 'Content-Type': hit[1], ...NO_STORE });
      res.end(hit[0] === null
        ? '/* 静态模式：没有宿主桥，app.js 退回普通 fetch */\n'
        : readFileSync(join(HERE, hit[0]), 'utf8'));
      return;
    }
    try {
      if (req.method === 'GET' && url.pathname === '/api/state') return sendJson(res, 200, state());
      if (req.method === 'GET' && url.pathname === '/api/health') return sendJson(res, 200, { ok: true });
      if (req.method === 'GET' && url.pathname === '/api/output') {
        return sendJson(res, 200, readOutput(url.searchParams.get('session')));
      }
      if (req.method === 'GET' && url.pathname === '/api/work') {
        return sendJson(res, 200, readWork(url.searchParams.get('session')));
      }
      if (req.method === 'POST') {
        const data = JSON.parse((await readBody(req)) || '{}');
        if (url.pathname === '/api/session') {
          return sendJson(res, 200, { session: touchSession(data.conversationId) });
        }
        if (url.pathname === '/api/inject') {
          return sendJson(res, 200, setInject(Boolean(data.enabled)));
        }
        if (url.pathname === '/api/encode') {
          return sendJson(res, 200, await encode(data));
        }
      }
      sendJson(res, 404, { error: 'not found' });
    } catch (err) {
      sendJson(res, 400, { error: String(err?.message || err) });
    }
  }).listen(port, '127.0.0.1', () => {
    console.log(`helm-a 面板：http://127.0.0.1:${port}/`);
  });
}

try { mkdirSync(DATA_DIR, { recursive: true }); } catch { /* 面板只读也能用 */ }

if (app) {
  register(app);
  app.run();
} else {
  await serveStatic(Number(process.env.HELM_A_SIDECAR_PORT || 8799));
}
