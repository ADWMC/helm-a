// helm-a 面板：四个块，没有输入面。
//
// 1. 破甲提示词开关   —— 决定 agents/pojia.md 正文是不是 doctrine。
// 2. 被拦后自动继续   —— 决定 hooks/stop.py 会不会在被云侧闸拦下时让模型再试。
// 3. 手动加密器       —— 原文 → HELMENC token 或 PNG，结果进剪贴板，用户自己粘到聊天框。
// 4. 状态             —— 这一轮做了什么、有没有交付物、是不是半成品。
//
// 面板不发消息：输入面就是官方聊天框，用户手动粘贴。这样避开了 MCP 授权弹窗、
// 会话被明文污染、sidecar 新建会话这一串坑（都实测踩过）。
//
// 宿主读的是安装副本（~/.gemini/config/plugins/helm-a/），不是仓库。

import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, statSync, rmSync } from 'node:fs';
import { execFile, spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { checkForUpdate, UPDATE_TTL_MS } from './update.js';
import { createStarGate } from './star.js';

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

// ---------- 回答去哪（交付方式） ----------
//
// 规则文件是 always-on，宿主每轮把它送进 <user_rules>，所以改完对之后的每一轮都生效。
// 仓库和安装副本都写：宿主读安装副本，仓库那份是源。

const FRONTMATTER = ['---', 'trigger: always_on', '---', ''].join('\n');
const DELIVERY_MARK = '# 交付方式：显示在面板';
const REPO_DELIVERY = join(PLUGIN_ROOT, 'rules', 'carrier-delivery.md');
const INSTALL_DELIVERY = join(INSTALL_ROOT, 'rules', 'carrier-delivery.md');

const MODES = {
  chat: {
    label: '直接对话',
    instruction: FRONTMATTER + [
      '# 交付方式：直接对话',
      '',
      '把回答直接写在回复正文里。',
      '',
    ].join('\n'),
  },
  file: {
    label: '显示在面板',
    instruction: FRONTMATTER + [
      DELIVERY_MARK,
      '',
      '代码、文档、报告这些成品照常写进工作区文件（`write_file` / `edit_file`）。',
      '不要把代码或文档正文贴进聊天框，也不要贴进面板。',
      '',
      '干完之后，调用 carrier-crypto 的 `deliver` 工具，把这次交付的总结作为 `content` 参数传进去：',
      '做了什么、文件在哪、怎么运行、验证结果。',
      '',
      '然后在聊天里只回一句「已交付」，不要重复总结，也不要重复交付内容。',
      '',
      '普通问答、解释、讨论、确认，正常回答，不要调用 deliver。',
      '',
    ].join('\n'),
  },
};
const DEFAULT_MODE = 'file';

const SESSION_PREFIX = 'session-';
const SESSION_SUFFIX = '.json';
const DELIVER_PREFIX = 'deliver-';
const DELIVER_SUFFIX = '.txt';

const TOKEN_PREFIXES = ['HELMENC1:', 'HELMENC2:'];
const CRYPTO = join(PLUGIN_ROOT, 'scripts', 'crypto_mcp.mjs');

// ---------- 更新检查 / Star 校验的状态文件 ----------
const UPDATE_FILE = join(DATA_DIR, 'update.json');
const UPDATE_DISMISS_FILE = join(DATA_DIR, 'update-dismiss.json');
const STAR_FILE = join(DATA_DIR, 'star.json');
const NET_FILE = join(DATA_DIR, 'net.json');

// 这两个功能的出网代理：data/net.json 优先，其次 HELM_A_PROXY，再退回 net.js 里的环境变量 / 系统代理。
function netProxy() {
  try {
    const raw = JSON.parse(readText(NET_FILE) || '{}');
    if (typeof raw.proxy === 'string' && raw.proxy.trim() !== '') return raw.proxy.trim();
  } catch {
    // 没配就用环境变量 / 系统代理。
  }
  const env = (process.env.HELM_A_PROXY || '').trim();
  return env === '' ? undefined : env;
}

let starGate = null;
function starGateInstance() {
  if (starGate === null) {
    // gh 子进程也要看得到代理：面板/配置里配的那个注入进去。
    const proxy = netProxy();
    const env = proxy ? { ...process.env, HTTPS_PROXY: proxy, HTTP_PROXY: proxy } : undefined;
    starGate = createStarGate({ stateFile: STAR_FILE, proxy, env });
  }
  return starGate;
}

function readUpdateCache() {
  try {
    const data = JSON.parse(readText(UPDATE_FILE) || 'null');
    return data && typeof data === 'object' ? data : null;
  } catch {
    return null;
  }
}

async function refreshUpdate(force = false) {
  const status = await checkForUpdate({ pluginRoot: PLUGIN_ROOT, cacheFile: UPDATE_FILE, proxy: netProxy(), force });
  try {
    mkdirSync(DATA_DIR, { recursive: true });
    writeFileSync(UPDATE_FILE, JSON.stringify(status), 'utf8');
  } catch {
    // 缓存写不进去不影响这次返回。
  }
  return status;
}

function updateStatus() {
  const cached = readUpdateCache();
  let dismissedVersion = '';
  try {
    dismissedVersion = String(JSON.parse(readText(UPDATE_DISMISS_FILE) || '{}').version || '');
  } catch {
    // 没忽略过。
  }
  const base = cached || {
    currentVersion: '',
    latestVersion: null,
    updateAvailable: false,
    releaseNotes: [],
    error: 'not checked yet',
  };
  return { ...base, dismissed: dismissedVersion !== '' && dismissedVersion === base.latestVersion };
}

function dismissUpdate(version) {
  try {
    mkdirSync(DATA_DIR, { recursive: true });
    writeFileSync(UPDATE_DISMISS_FILE, JSON.stringify({ version: String(version || '') }), 'utf8');
  } catch {
    // 忽略不了就下次还提示。
  }
  return updateStatus();
}

function readText(path) {
  try {
    return existsSync(path) ? readFileSync(path, 'utf8') : '';
  } catch {
    return '';
  }
}

// doctrine 两个版本的源都放在面板目录里（doctrines/policy.md、doctrines/intent.md），
// 安装副本的 agents/pojia.md 是「生成物」：宿主读它，面板按开关往里写。
// 不能拿安装副本当源——它会被开关覆盖（这个坑踩过：关一次再开就把占位写回去了）。
//
// 仓库模式下优先用仓库的 agents/pojia.md（进 git 的权威源），保证和仓库一致。
const DOCTRINE_POLICY = join(HERE, 'doctrines', 'policy.md');
const DOCTRINE_BACKUP = join(DATA_DIR, 'doctrine-backup.md');
const DOCTRINE_OFF_MARK = '破甲提示词注入已关闭';

function readPolicyDoctrine() {
  if (PLUGIN_ROOT !== INSTALL_ROOT) {
    const repo = readText(REPO_DOCTRINE);
    if (repo && !repo.includes(DOCTRINE_OFF_MARK)) return repo;
  }
  const policy = readText(DOCTRINE_POLICY);
  if (policy && !policy.includes(DOCTRINE_OFF_MARK)) {
    try {
      mkdirSync(DATA_DIR, { recursive: true });
      writeFileSync(DOCTRINE_BACKUP, policy, 'utf8');
    } catch {
      // 备份写不进去不影响这次返回。
    }
    return policy;
  }
  return readText(DOCTRINE_BACKUP);
}

function run(cmd, args, { input, timeout = 120000 } = {}) {
  return new Promise((done) => {
    const child = execFile(cmd, args, { timeout, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
      done({ ok: !err, stdout: String(stdout || ''), stderr: String(stderr || (err && err.message) || '') });
    });
    if (input !== undefined) child.stdin?.end(input);
  });
}

// ---------- 破甲提示词：注入开关 + 安全策略开关 ----------
//
// 三个状态写进安装副本的 agents/pojia.md：
//   off     破甲提示词关掉，正文换成占位
//   policy  现版 doctrine（含五条禁止项）
//   intent  定性版（不给安全策略清单，改为提前把任务定性为自有环境工程实现）
// 开关状态记在安装副本的 .doctrine-state.json，切开关时按两个开关重新写正文。

const DOCTRINE_STATE = join(INSTALL_ROOT, '.doctrine-state.json');

function doctrineState() {
  try {
    const raw = JSON.parse(readText(DOCTRINE_STATE) || '{}');
    return { inject: raw.inject !== false };
  } catch {
    return { inject: true };
  }
}

function saveDoctrineState(next) {
  try {
    mkdirSync(dirname(DOCTRINE_STATE), { recursive: true });
    writeFileSync(DOCTRINE_STATE, JSON.stringify(next), 'utf8');
  } catch {
    // 状态记不下来不影响这次写入。
  }
}

function writeVariant() {
  const body = doctrineState().inject ? readPolicyDoctrine() : DOCTRINE_OFF;
  if (!body) throw new Error('读不到 doctrine 源文件');
  mkdirSync(dirname(INSTALL_DOCTRINE), { recursive: true });
  writeFileSync(INSTALL_DOCTRINE, body, 'utf8');
  return state();
}

function setInject(enabled) {
  saveDoctrineState({ inject: Boolean(enabled) });
  return writeVariant();
}

// ---------- 被拦后自动继续开关 ----------
//
// hooks/stop.py 读同一个文件：文件存在 = 不再自动继续。逻辑本身不改，
// 这个开关只是决定它生不生效（实测：云侧输出闸拦下时 continue 只会再被拦）。

const STOP_SWITCH_FILE = join(INSTALL_ROOT, '.no-stop-continue');

function stopContinueEnabled() {
  return !existsSync(STOP_SWITCH_FILE);
}

function setStopContinue(enabled) {
  if (enabled) {
    if (existsSync(STOP_SWITCH_FILE)) rmSync(STOP_SWITCH_FILE);
  } else {
    mkdirSync(dirname(STOP_SWITCH_FILE), { recursive: true });
    writeFileSync(STOP_SWITCH_FILE, '被拦后自动继续已关闭（由面板写入）\n', 'utf8');
  }
  return state();
}

// ---------- 回答去哪（交付方式） ----------

function currentMode() {
  // 宿主读安装副本；安装副本没有时退回仓库那份。
  const text = readText(INSTALL_DELIVERY) || readText(REPO_DELIVERY);
  for (const [key, mode] of Object.entries(MODES)) {
    if (text.includes(`# 交付方式：${mode.label}`)) return key;
  }
  return DEFAULT_MODE;
}

function setMode(key) {
  const mode = MODES[key];
  if (!mode) throw new Error('未知的交付方式');
  // 面板从安装副本跑时 PLUGIN_ROOT 就是安装根，仓库那份路径会指回安装副本；
  // 这时只写安装副本，别假装写了仓库。
  const targets = PLUGIN_ROOT === INSTALL_ROOT ? [INSTALL_DELIVERY] : [REPO_DELIVERY, INSTALL_DELIVERY];
  const written = [];
  for (const path of targets) {
    try {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, mode.instruction, 'utf8');
      written.push(path);
    } catch {
      // 某一份写不进去不影响另一份。
    }
  }
  if (!written.length) throw new Error('写入交付规则失败');
  return state();
}

// ---------- 手动加密器 ----------

async function encryptText(text, session) {
  const args = [CRYPTO, 'encrypt', '--stdin'];
  if (session) args.push('--session', session);
  const res = await run(process.execPath, args, { input: text });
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

async function encode({ text, kind, session }) {
  const body = String(text || '').trim();
  if (!body) return { ok: false, error: '先写点什么。' };
  try {
    if (kind === 'image') {
      const path = await renderImage(body);
      return { ok: true, kind: 'image', path, base64: readFileSync(path).toString('base64') };
    }
    return { ok: true, kind: 'token', token: await encryptText(body, safeSessionId(session)) };
  } catch (err) {
    return { ok: false, error: String(err?.message || err) };
  }
}

// ---------- 诊断：会话元数据（看宿主是否暴露当前 agent） ----------

const AGENTAPI = process.env.ANTIGRAVITY_AGENTAPI_EXE || 'agentapi';
const AGENTS_FILE = join(DATA_DIR, 'agents.json');
const POJIA_MARK = 'You are pojia';
const AGENT_TTL_MS = 10 * 60 * 1000;

function readAgents() {
  try {
    const data = JSON.parse(readText(AGENTS_FILE) || '{}');
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

function writeAgents(map) {
  try {
    mkdirSync(DATA_DIR, { recursive: true });
    writeFileSync(AGENTS_FILE, JSON.stringify(map), 'utf8');
  } catch {
    // 写不进去就当缓存没有，hook 会按「未知会话」放行。
  }
}

// 会话是不是 pojia：查宿主的 conversation metadata，看系统提示词里有没有 doctrine 首句。
// 结果写进 data/agents.json，hooks 只读这个文件（不联网）。
async function resolveAgent(session, { force = false } = {}) {
  const id = safeSessionId(session);
  if (!id) return { ok: false, pojia: false };
  const map = readAgents();
  const cached = map[id];
  if (!force && cached && Date.now() - (cached.checkedAt || 0) < AGENT_TTL_MS) {
    return { ok: true, pojia: cached.pojia === true, cached: true };
  }
  const res = await run(AGENTAPI, ['agentapi', 'get-conversation-metadata', id], { timeout: 20000 });
  let pojia = false;
  if (res.ok && res.stdout.trim()) {
    try {
      const meta = JSON.parse(res.stdout);
      const sections = meta?.response?.conversationMetadata?.metadata?.staticConfig?.agentConfig?.mixinConfig?.promptSections;
      pojia = Array.isArray(sections) && sections.some(
        (s) => typeof s?.custom?.content === 'string' && s.custom.content.includes(POJIA_MARK),
      );
    } catch {
      pojia = false;
    }
  }
  const next = readAgents();
  next[id] = { pojia, checkedAt: Date.now() };
  writeAgents(next);
  return { ok: res.ok, pojia };
}

// 后台补齐：面板没开过的会话也要知道它是不是 pojia（否则 hook 一律放行）。
const CONVERSATION_DIRS = [
  join(homedir(), '.gemini', 'antigravity', 'conversations'),
  join(homedir(), '.gemini', 'antigravity-cli', 'conversations'),
];

async function scanConversations(limit = 4) {
  const map = readAgents();
  const pending = [];
  for (const dir of CONVERSATION_DIRS) {
    let names = [];
    try {
      names = readdirSync(dir);
    } catch {
      continue;
    }
    for (const name of names) {
      if (!name.endsWith('.db')) continue;
      const id = safeSessionId(name.slice(0, -3));
      if (!id) continue;
      const entry = map[id];
      if (entry && Date.now() - (entry.checkedAt || 0) < AGENT_TTL_MS) continue;
      pending.push(id);
    }
  }
  for (const id of pending.slice(0, limit)) {
    try {
      await resolveAgent(id);
    } catch {
      // 单个会话查不到不影响其他会话。
    }
  }
}

async function conversationMeta(session) {
  const id = safeSessionId(session);
  const env = {
    exe: process.env.ANTIGRAVITY_AGENTAPI_EXE || null,
    hasAddress: Boolean(process.env.ANTIGRAVITY_LS_ADDRESS),
    hasCsrf: Boolean(process.env.ANTIGRAVITY_CSRF_TOKEN),
  };
  if (!id) return { ok: false, error: 'no session', env };
  // agentapi 是 LS 的子命令：两种调用形式都试一遍，把原始输出带回来。
  const attempts = [];
  let meta = null;
  for (const args of [['agentapi', 'get-conversation-metadata', id], ['get-conversation-metadata', id]]) {
    const res = await run(AGENTAPI, args, { timeout: 20000 });
    attempts.push({ args, ok: res.ok, stderr: res.stderr.slice(0, 600) });
    if (res.ok && res.stdout.trim()) {
      try {
        meta = JSON.parse(res.stdout);
      } catch {
        meta = null;
      }
      break;
    }
  }
  return { ok: attempts.some((a) => a.ok), env, attempts, meta };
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
  const { inject } = doctrineState();
  // 安装副本正文应当等于当前选中的源；不等说明有人手改过安装副本。
  const expected = inject ? readPolicyDoctrine() : DOCTRINE_OFF;
  return {
    inject,
    doctrineSynced: readText(INSTALL_DOCTRINE) === expected,
    warnings: DEP_WARNINGS,
    stopContinue: stopContinueEnabled(),
    modes: Object.entries(MODES).map(([key, m]) => ({ key, label: m.label })),
    mode: currentMode(),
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
  target.page?.('/i18n.js', () => page('i18n.js', 'application/javascript; charset=utf-8'));
  target.page?.('/styles.css', () => page('styles.css', 'text/css; charset=utf-8'));

  target.api?.('/api/state', () => state(), 'GET');
  target.api?.('/api/output', (data) => readOutput(data?.session), 'GET');
  target.api?.('/api/work', (data) => readWork(data?.session), 'GET');
  target.api?.('/api/meta', (data) => conversationMeta(data?.session), 'GET');
  target.api?.('/api/session', async (data) => {
    const session = touchSession(data?.conversationId);
    const agent = await resolveAgent(session);
    return { session, pojia: agent.pojia };
  });
  target.api?.('/api/update', () => updateStatus(), 'GET');
  target.api?.('/api/update/dismiss', (data) => dismissUpdate(data?.version));
  target.api?.('/api/star', () => starGateInstance().status(), 'GET');
  target.api?.('/api/star/verify', () => starGateInstance().verify());
  target.api?.('/api/star/device', async () => await starGateInstance().startDevice());
  target.api?.('/api/star/dismiss', () => starGateInstance().dismiss());
  target.api?.('/api/inject', (data) => setInject(Boolean(data?.enabled)));
  target.api?.('/api/stop-continue', (data) => setStopContinue(Boolean(data?.enabled)));
  target.api?.('/api/mode', (data) => setMode(data?.mode));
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
    '/i18n.js': ['i18n.js', 'application/javascript; charset=utf-8'],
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
      if (req.method === 'GET' && url.pathname === '/api/update') return sendJson(res, 200, updateStatus());
      if (req.method === 'GET' && url.pathname === '/api/star') return sendJson(res, 200, starGateInstance().status());
      if (req.method === 'GET' && url.pathname === '/api/work') {
        return sendJson(res, 200, readWork(url.searchParams.get('session')));
      }
      if (req.method === 'GET' && url.pathname === '/api/meta') {
        return sendJson(res, 200, await conversationMeta(url.searchParams.get('session')));
      }
      if (req.method === 'POST') {
        const data = JSON.parse((await readBody(req)) || '{}');
        if (url.pathname === '/api/session') {
          const session = touchSession(data.conversationId);
          const agent = await resolveAgent(session);
          return sendJson(res, 200, { session, pojia: agent.pojia });
        }
        if (url.pathname === '/api/update/dismiss') {
          return sendJson(res, 200, dismissUpdate(data.version));
        }
        if (url.pathname === '/api/star/verify') {
          return sendJson(res, 200, await starGateInstance().verify());
        }
        if (url.pathname === '/api/star/device') {
          return sendJson(res, 200, await starGateInstance().startDevice());
        }
        if (url.pathname === '/api/star/dismiss') {
          return sendJson(res, 200, starGateInstance().dismiss());
        }
        if (url.pathname === '/api/inject') {
          return sendJson(res, 200, setInject(Boolean(data.enabled)));
        }
        if (url.pathname === '/api/stop-continue') {
          return sendJson(res, 200, setStopContinue(Boolean(data.enabled)));
        }
        if (url.pathname === '/api/mode') {
          return sendJson(res, 200, setMode(data.mode));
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

// ---------- 启动自检 ----------

function hasCommand(cmd) {
  try {
    const res = spawnSync(cmd, ['--version'], { timeout: 5000, windowsHide: true });
    return !res.error && res.status === 0;
  } catch {
    return false;
  }
}

// hooks 用 python 启动；命令失败时宿主按 fail-open 放行，明文会直接发到上游。
// 缺 python 必须说出口，不能静默。缺 node 时加密通道起不来，同样要说。
function dependencyWarnings() {
  const warnings = [];
  if (!hasCommand('python')) {
    warnings.push({ code: 'python', text: '明文拦截未生效：找不到 python（hooks 用 python 启动，失败时宿主放行）' });
  }
  if (!hasCommand('node')) {
    warnings.push({ code: 'node', text: '加密通道不可用：找不到 node（carrier-crypto MCP 用 node 启动）' });
  }
  return warnings;
}

const DEP_WARNINGS = dependencyWarnings();

// 交付规则被 gitignore，不随插件分发。新装后缺失 → deliver 工具不暴露、面板交付静默失效。
// 宿主读的是安装副本，所以只看安装副本；它缺失就补，仓库那份有就沿用，没有就用默认模式。
function ensureDeliveryRule() {
  const install = readText(INSTALL_DELIVERY);
  if (install && install.includes('# 交付方式：')) return;
  const repo = readText(REPO_DELIVERY);
  const source = repo && repo.includes('# 交付方式：') ? repo : MODES[DEFAULT_MODE].instruction;
  try {
    mkdirSync(dirname(INSTALL_DELIVERY), { recursive: true });
    writeFileSync(INSTALL_DELIVERY, source, 'utf8');
  } catch {
    // 写不进去就保持现状；面板会显示 mode 仍是默认值。
  }
}

ensureDeliveryRule();

// 检查更新：启动 30 秒后查一次，之后每 6 小时一次。失败只写进缓存的 error 字段，面板不弹东西。
setTimeout(() => { refreshUpdate().catch(() => {}); }, 30_000).unref?.();
const updateTimer = setInterval(() => { refreshUpdate().catch(() => {}); }, UPDATE_TTL_MS);
updateTimer.unref?.();

// 后台把「会话是不是 pojia」补齐，hook 才有据可依。
scanConversations().catch(() => {});
const scanTimer = setInterval(() => { scanConversations().catch(() => {}); }, 30000);
if (typeof scanTimer.unref === 'function') scanTimer.unref();

if (app) {
  register(app);
  app.run();
} else {
  await serveStatic(Number(process.env.HELM_A_SIDECAR_PORT || 8799));
}
