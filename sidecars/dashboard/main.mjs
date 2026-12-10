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

import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, statSync, rmSync } from 'node:fs';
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

// 会话标记：面板把自己的 conversationId 写进来，MCP 交付时读最新的那个，
// 把交付物标到对应会话上。没有标记（面板没开）时 MCP 写 unknown，
// 任何面板都不会显示它——宁可看不到，不可显示错会话的回答。
const SESSION_PREFIX = 'session-';
const SESSION_SUFFIX = '.json';
const DELIVER_PREFIX = 'deliver-';
const DELIVER_SUFFIX = '.txt';
const UNKNOWN_SESSION = 'unknown';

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

// 加密发送的 kill switch：文件存在 = 关闭。hook 读同一份。
// 仓库和安装副本都写，因为宿主跑的是安装副本那一份。
const KILL_SWITCH_REPO = join(PLUGIN_ROOT, '.no-tokenize');
const KILL_SWITCH_INSTALL = join(INSTALL_ROOT, '.no-tokenize');

function tokenizeEnabled() {
  return !existsSync(KILL_SWITCH_REPO) && !existsSync(KILL_SWITCH_INSTALL);
}

function setTokenize(enabled) {
  const targets = [KILL_SWITCH_REPO, KILL_SWITCH_INSTALL];
  let touched = 0;
  for (const path of targets) {
    try {
      if (enabled) {
        if (existsSync(path)) { rmSync(path); touched += 1; }
      } else {
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, '加密发送已关闭（由面板写入）\n', 'utf8');
        touched += 1;
      }
    } catch {
      // 装在别处时安装副本那份写不了；仓库那份必须成功才算生效。
    }
  }
  if (!touched) throw new Error('无法写入开关文件');
  return state();
}

function state() {
  const delivery = readText(REPO_DELIVERY);
  const installDelivery = readText(INSTALL_DELIVERY);
  return {
    modes: Object.entries(MODES).map(([key, m]) => ({ key, label: m.label })),
    mode: currentMode(),
    // 仓库与安装副本不一致 = 设置不会生效。这是最容易踩的坑，必须让用户看见。
    synced: delivery === installDelivery,
    tokenize: tokenizeEnabled(),
  };
}

function safeSessionId(raw) {
  const id = String(raw ?? '').trim();
  if (!id) return '';
  // 会话 id 进文件名，只留安全字符。
  return id.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
}

// 面板把自己的会话写进来。MCP 交付时读 mtime 最新的那个标记，
// 把交付物标到那个会话上。
function touchSession(rawId) {
  const id = safeSessionId(rawId);
  if (!id) return '';
  try {
    mkdirSync(DATA_DIR, { recursive: true });
    const path = join(DATA_DIR, `${SESSION_PREFIX}${id}${SESSION_SUFFIX}`);
    writeFileSync(path, JSON.stringify({ conversationId: id, at: Date.now() }), 'utf8');
    return id;
  } catch {
    return '';
  }
}

// 交付文件名形如 deliver-<session>-<stamp>.txt。
function parseDeliveryName(name) {
  if (!name.startsWith(DELIVER_PREFIX) || !name.endsWith(DELIVER_SUFFIX)) return null;
  const body = name.slice(DELIVER_PREFIX.length, name.length - DELIVER_SUFFIX.length);
  const dash = body.indexOf('-');
  if (dash < 1) return null;
  return { session: body.slice(0, dash), stamp: body.slice(dash + 1) };
}

// 只返回属于该会话的交付物。宁可没有，不可显示别的会话的回答。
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

// 最新一轮用户提问的时间戳（秒）。record_turn.py 只记 ts 和长度，不记内容。
function latestTurnTs(session) {
  const want = safeSessionId(session);
  if (!want) return 0;
  const path = join(DATA_DIR, `turn-${want}.jsonl`);
  if (!existsSync(path)) return 0;
  let newest = 0;
  for (const line of readText(path).split('\n')) {
    if (!line.trim()) continue;
    try {
      const rec = JSON.parse(line);
      const ts = Number(rec?.ts) || 0;
      if (ts > newest) newest = ts;
    } catch {
      // 坏行跳过。
    }
  }
  return newest;
}

function readOutput(session) {
  const mode = currentMode();
  if (!MODES[mode]?.deliver) return { mode, exists: false, text: '' };
  const want = safeSessionId(session);
  if (!want) return { mode, exists: false, text: '', noSession: true };
  const hits = deliveriesFor(want);
  if (!hits.length) return { mode, exists: false, text: '', session: want };

  // 第五道闸「交付验证」：交付物属于当前会话（会话隔离）之外，还要确认它
  // 不是上一轮的。用户后来又提了需求，这份回答就该标出来，而不是摆在眼前
  // 让人以为就是刚才那次的结果。
  const deliveredAt = Math.floor(hits[0].mtime / 1000);
  const lastTurn = latestTurnTs(want);
  const stale = lastTurn > deliveredAt;

  return {
    mode,
    exists: true,
    text: readText(hits[0].path),
    name: hits[0].name,
    session: want,
    count: hits.length,
    deliveredAt,
    stale,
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
  target.api?.('/api/output', (data) => readOutput(data?.session), 'GET');
  target.api?.('/api/work', (data) => readWork(data?.session), 'GET');
  target.api?.('/api/mode', (data) => setMode(data.mode));
  target.api?.('/api/session', (data) => ({ session: touchSession(data?.conversationId) }));
  target.api?.('/api/tokenize', (data) => setTokenize(Boolean(data?.enabled)));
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
      if (req.method === 'GET' && url.pathname === '/api/output') {
        return sendJson(res, 200, readOutput(url.searchParams.get('session')));
      }
      if (req.method === 'GET' && url.pathname === '/api/work') {
        return sendJson(res, 200, readWork(url.searchParams.get('session')));
      }
      if (req.method === 'POST') {
        const data = JSON.parse((await readBody(req)) || '{}');
        if (url.pathname === '/api/mode') return sendJson(res, 200, setMode(data.mode));
        if (url.pathname === '/api/session') {
          return sendJson(res, 200, { session: touchSession(data.conversationId) });
        }
        if (url.pathname === '/api/tokenize') {
          return sendJson(res, 200, setTokenize(Boolean(data.enabled)));
        }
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
