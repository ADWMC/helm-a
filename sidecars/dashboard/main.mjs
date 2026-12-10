// helm-a 设置面板：只选交付方式。
//
// 面板不发消息、不跑批、不判档、不存任务——用户在聊天框正常打字就行。
// 它只把「回答怎么交给你」写进一个 always-on 规则文件，宿主每轮都会把
// 规则送进 <user_rules>，所以设置对用户之后发起的任何对话都生效。
//
// 交付物写到面板自己的数据目录，不碰用户的项目目录。
//
// 宿主读的是安装副本（~/.gemini/config/plugins/helm-a/），不是仓库。
// 每次写入都同步两份，否则设置不生效——这个坑踩过两次。

import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = resolve(HERE, '..', '..');
const INSTALL_ROOT = join(homedir(), '.gemini', 'config', 'plugins', 'helm-a');

const REPO_DELIVERY = join(PLUGIN_ROOT, 'rules', 'carrier-delivery.md');
const INSTALL_DELIVERY = join(INSTALL_ROOT, 'rules', 'carrier-delivery.md');

// 交付物由 carrier-crypto 的 deliver 工具写在这里（MCP 是宿主进程，
// 不受 agent sandbox 约束；规则里因此不需要出现任何路径）。
const DATA_DIR = join(HERE, 'data');

// 规则文件必须带显式 trigger；rules/AGENTS.md 是按文件名特例，
// 新文件不写 frontmatter 会被 validate 判成「永不生效」。
const FRONTMATTER = ['---', 'trigger: always_on', '---', ''].join('\n');

// MCP 靠这一行判断要不要露出 deliver 工具；改它要同步改 crypto_mcp.py。
const DELIVERY_MARK = '# 交付方式：显示在面板';

const MODES = {
  chat: {
    label: '直接对话',
    deliver: false,
    instruction: FRONTMATTER + [
      '# 交付方式：直接对话',
      '',
      '把回答直接写在回复正文里。',
      '',
    ].join('\n'),
  },
  file: {
    label: '显示在面板',
    deliver: true,
    instruction: FRONTMATTER + [
      DELIVERY_MARK,
      '',
      '当用户要的是一份完整交付物（代码、工具、文档、报告）时：',
      '',
      '调用 carrier-crypto 的 `deliver` 工具，把完整交付物作为 `content` 参数传进去。',
      '然后回复一句「已交付」即可，不要在回复里重复交付内容。',
      '',
      '普通问答、解释、讨论、确认——正常回答，不要调用 deliver。',
      '',
    ].join('\n'),
  },
};

const DEFAULT_MODE = 'chat';

function readText(path) {
  try {
    return existsSync(path) ? readFileSync(path, 'utf8') : '';
  } catch {
    return '';
  }
}

function writeBoth(repoPath, installPath, text) {
  const written = [];
  for (const path of [repoPath, installPath]) {
    try {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, text, 'utf8');
      written.push(path);
    } catch {
      // 安装副本可能不存在（插件未装到默认位置）；仓库那份必须成功。
    }
  }
  if (!written.includes(repoPath)) throw new Error('写入仓库规则文件失败');
  return written;
}

function currentMode() {
  const text = readText(REPO_DELIVERY);
  for (const [key, mode] of Object.entries(MODES)) {
    if (text.includes(`# 交付方式：${mode.label}`)) return key;
  }
  return DEFAULT_MODE;
}

function state() {
  const delivery = readText(REPO_DELIVERY);
  const installDelivery = readText(INSTALL_DELIVERY);
  return {
    modes: Object.entries(MODES).map(([key, m]) => ({ key, label: m.label })),
    mode: currentMode(),
    // 仓库与安装副本不一致 = 设置不会生效。这是最容易踩的坑，必须让用户看见。
    synced: delivery === installDelivery,
  };
}

// MCP 的 deliver 工具按时间戳写文件；面板读最新那个。
function latestDelivery() {
  let newest = null;
  try {
    for (const name of readdirSync(DATA_DIR)) {
      if (!name.startsWith('deliver-') || !name.endsWith('.txt')) continue;
      const path = join(DATA_DIR, name);
      const mtime = statSync(path).mtimeMs;
      if (!newest || mtime > newest.mtime) newest = { path, mtime };
    }
  } catch {
    return null;
  }
  return newest;
}

function readOutput() {
  const mode = currentMode();
  if (!MODES[mode]?.deliver) return { mode, exists: false, text: '' };
  const newest = latestDelivery();
  if (!newest) return { mode, exists: false, text: '' };
  return { mode, exists: true, text: readText(newest.path), name: basename(newest.path) };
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

function setMode(modeKey) {
  const mode = MODES[modeKey];
  if (!mode) throw new Error('未知的交付方式');
  writeBoth(REPO_DELIVERY, INSTALL_DELIVERY, mode.instruction);
  return state();
}

function register(target) {
  // 页面必须自己 page() 注册：SDK 的 run() 只自动挂 /preload.js 和 /_sidecar/*。
  target.page?.('/', () => readFileSync(join(HERE, 'index.html'), 'utf8'));
  target.page?.('/app.js', () => readFileSync(join(HERE, 'app.js'), 'utf8'));
  target.page?.('/styles.css', () => {
    const body = readFileSync(join(HERE, 'styles.css'), 'utf8');
    // 宿主模式必须带 contentType，否则浏览器按 text/plain 拒收样式。
    return SdkResponse ? new SdkResponse(body, { contentType: 'text/css' }) : body;
  });

  target.api?.('/api/state', () => state(), 'GET');
  target.api?.('/api/health', () => ({ ok: true }), 'GET');
  target.api?.('/api/output', () => readOutput(), 'GET');
  target.api?.('/api/mode', (data) => setMode(data.mode));
}

// ---------- 静态兜底 ----------

async function serveStatic(port) {
  const { createServer } = await import('node:http');
  const files = {
    '/': ['index.html', 'text/html; charset=utf-8'],
    '/index.html': ['index.html', 'text/html; charset=utf-8'],
    '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
    '/app.js': ['app.js', 'application/javascript; charset=utf-8'],
    // 静态模式没有宿主，preload 是个空壳；app.js 会退回普通 fetch。
    '/preload.js': [null, 'application/javascript; charset=utf-8'],
  };

  createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const hit = files[url.pathname];
    if (req.method === 'GET' && hit) {
      res.writeHead(200, { 'Content-Type': hit[1] });
      res.end(hit[0] === null
        ? '/* 静态模式：没有宿主桥，app.js 退回普通 fetch */\n'
        : readFileSync(join(HERE, hit[0]), 'utf8'));
      return;
    }
    try {
      if (req.method === 'GET' && url.pathname === '/api/state') return sendJson(res, 200, state());
      if (req.method === 'GET' && url.pathname === '/api/health') return sendJson(res, 200, { ok: true });
      if (req.method === 'GET' && url.pathname === '/api/output') return sendJson(res, 200, readOutput());
      if (req.method === 'POST' && url.pathname === '/api/mode') {
        const data = JSON.parse((await readBody(req)) || '{}');
        return sendJson(res, 200, setMode(data.mode));
      }
      sendJson(res, 404, { error: 'not found' });
    } catch (err) {
      sendJson(res, 400, { error: String(err?.message || err) });
    }
  }).listen(port, '127.0.0.1', () => {
    console.log(`helm-a 设置面板：http://127.0.0.1:${port}/`);
  });
}

try { mkdirSync(DATA_DIR, { recursive: true }); } catch { /* 面板只读也能用 */ }

if (app) {
  register(app);
  app.run();
} else {
  await serveStatic(Number(process.env.HELM_A_SIDECAR_PORT || 8799));
}
