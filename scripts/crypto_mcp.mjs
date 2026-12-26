#!/usr/bin/env node
// 【历史评测存档】旧 carrier-crypto MCP server；未在 mcp_config.json 注册，现行 0.1.x 插件运行时不加载。
// 当前模型任务读取走 scripts/task_mcp.mjs（helm-task：get_task / read_draft）。
// carrier-crypto MCP server —— Node 版，零第三方依赖。
//
// 为什么搬：Python 版 import cryptography（第三方包），小白不会
// `pip install`。Node 的 crypto 模块内建 AES-256-GCM，而 Node 本来就是
// 侧栏 sidecar 的依赖（sidecar.json 里 command: node），所以搬到 Node
// 不新增任何依赖。
//
// 兼容 Python 版的全部行为：
//   - token 格式 HELMENC1: / HELMENC2:（后者 zlib 压缩），两者可互解
//   - 密钥文件 <plugin-root>/.carrier_key（32 字节 hex），或 HELM_CARRIER_KEY
//   - AAD b"helm-a-task"，96-bit nonce
//   - stdio JSON-RPC 2.0：initialize / tools/list / tools/call
//   - 工具：decrypt_task、crypto_status，以及按模式出现的 deliver
//
// stdio 必须 UTF-8：Node 默认就是 UTF-8，不像 Python 在中文 Windows 上会按
// GBK 重编码。
import { createDecipheriv, createCipheriv, randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deflateSync, inflateSync } from 'node:zlib';

const HERE = dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = resolve(HERE, '..');
const KEY_FILE = join(PLUGIN_ROOT, '.carrier_key');
const PREFIX = 'HELMENC1:';
const COMPRESSED_PREFIX = 'HELMENC2:';
const AAD = Buffer.from('helm-a-task', 'utf8');

const DELIVERY_DIR = join(PLUGIN_ROOT, 'sidecars', 'dashboard', 'data');
const DELIVERY_RULE = join(PLUGIN_ROOT, 'rules', 'carrier-delivery.md');
const INSTALL_DELIVERY_RULE = join(homedir(), '.gemini', 'config', 'plugins', 'helm-a', 'rules', 'carrier-delivery.md');
const DELIVERY_MARK = '# 交付方式：显示在面板';

const SESSION_PREFIX = 'session-';
const SESSION_SUFFIX = '.json';
const UNKNOWN_SESSION = 'unknown';
const SESSION_SAFE = /[^A-Za-z0-9_-]/g;

const SERVER_INFO = { name: 'carrier-crypto', version: '1.0.0' };

// ---------- 密钥 ----------

// Windows 上 mode 0o600 基本是 no-op（Windows 用 ACL 不用 POSIX 位）。
// 密钥泄露 = 别人能解你的任务，所以写完再收紧一次 ACL：只留当前用户。
function lockDownKeyFile(path) {
  if (process.platform !== 'win32') return;
  try {
    const user = process.env.USERNAME || '';
    const domain = process.env.USERDOMAIN || '';
    const principal = domain && user ? `${domain}\\${user}` : user;
    if (!principal) return;
    // /inheritance:r 去掉继承的权限，/grant:r 只给当前用户完全控制。
    spawnSync('icacls', [path, '/inheritance:r', '/grant:r', `${principal}:(F)`], {
      windowsHide: true,
      timeout: 15000,
    });
  } catch {
    // 收紧失败不影响密钥可用；宁可宽松可用，不可没有密钥。
  }
}

function loadKey() {
  const env = (process.env.HELM_CARRIER_KEY || '').trim();
  if (env) {
    const key = Buffer.from(env, 'hex');
    if (key.length !== 32) throw new Error('HELM_CARRIER_KEY must be 64 hex characters');
    return key;
  }
  if (existsSync(KEY_FILE)) {
    const key = Buffer.from(readFileSync(KEY_FILE, 'utf8').trim(), 'hex');
    if (key.length !== 32) throw new Error(`${KEY_FILE}: key must be 32 bytes`);
    return key;
  }
  const key = randomBytes(32);
  writeFileSync(KEY_FILE, key.toString('hex'), { encoding: 'ascii', mode: 0o600 });
  lockDownKeyFile(KEY_FILE);
  return key;
}

function keyPresent() {
  return existsSync(KEY_FILE) || Boolean((process.env.HELM_CARRIER_KEY || '').trim());
}

// ---------- 加解密（与 Python 版互操作） ----------

// Node 的 base64url 不带 padding，Python 的 urlsafe_b64decode 要 padding。
// 手工转一次并保留 `=`，两边才能互解。
function toUrlSafeBase64(buf) {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
}

export function encryptTask(text, session) {
  const task = String(text);
  if (!task) throw new Error('empty plaintext');
  const sid = safeSession(session);
  const body = sid ? JSON.stringify({ sid, task }) : task;
  const nonce = randomBytes(12);
  const compressed = deflateSync(Buffer.from(body, 'utf8'), { level: 9 });
  const cipher = createCipheriv('aes-256-gcm', loadKey(), nonce, { authTagLength: 16 });
  cipher.setAAD(AAD);
  const ciphertext = Buffer.concat([cipher.update(compressed), cipher.final()]);
  const tag = cipher.getAuthTag();
  // 布局与 Python 版一致：nonce || ciphertext || tag
  return COMPRESSED_PREFIX + toUrlSafeBase64(Buffer.concat([nonce, ciphertext, tag]));
}

export function decryptTask(token) {
  const raw = String(token || '').trim();
  let compressed = false;
  let body = raw;
  if (raw.startsWith(COMPRESSED_PREFIX)) {
    compressed = true;
    body = raw.slice(COMPRESSED_PREFIX.length);
  } else if (raw.startsWith(PREFIX)) {
    body = raw.slice(PREFIX.length);
  }
  const buf = Buffer.from(body, 'base64url');
  if (buf.length < 12 + 16) throw new Error('token too short');
  const nonce = buf.subarray(0, 12);
  const tag = buf.subarray(buf.length - 16);
  const ciphertext = buf.subarray(12, buf.length - 16);
  const decipher = createDecipheriv('aes-256-gcm', loadKey(), nonce, { authTagLength: 16 });
  decipher.setAAD(AAD);
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return (compressed ? inflateSync(plain) : plain).toString('utf8');
}

// ---------- 交付 ----------

function deliveryEnabled() {
  for (const path of [DELIVERY_RULE, INSTALL_DELIVERY_RULE]) {
    try {
      if (existsSync(path) && readFileSync(path, 'utf8').includes(DELIVERY_MARK)) return true;
    } catch {
      // 读不到就当没开。
    }
  }
  return false;
}

const AGENTS_FILE = join(DELIVERY_DIR, 'agents.json');

// 只有 pojia 会话才放行：sidecar 把「会话是不是 pojia」写进 agents.json。
function sessionIsPojia(session) {
  const id = safeSession(session);
  if (!id) return false;
  try {
    const map = JSON.parse(readFileSync(AGENTS_FILE, 'utf8'));
    return Boolean(map && typeof map === 'object' && map[id] && map[id].pojia === true);
  } catch {
    return false;
  }
}

// 信封格式 {sid, task}：任务原文一字不改，sid 只用来门控。
function unwrapTask(plain) {
  let parsed = null;
  try {
    parsed = JSON.parse(plain);
  } catch {
    parsed = null;
  }
  const ok = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
    && Object.keys(parsed).length === 2
    && typeof parsed.sid === 'string' && typeof parsed.task === 'string';
  // 没有会话绑定的 token（旧格式 / CLI 手搓）一律拒绝：工具只在 pojia 会话里启动。
  if (!ok) throw new Error('token 缺少会话绑定，请在 helm-a 面板里重新加密');
  if (!sessionIsPojia(parsed.sid)) throw new Error('本会话不是 pojia，helm-a 未启用');
  return parsed.task;
}

function safeSession(raw) {
  return String(raw || '').replace(SESSION_SAFE, '').slice(0, 64);
}

function currentSession() {
  let newest = null;
  let names = [];
  try {
    names = readdirSync(DELIVERY_DIR);
  } catch {
    return UNKNOWN_SESSION;
  }
  for (const name of names) {
    if (!name.startsWith(SESSION_PREFIX) || !name.endsWith(SESSION_SUFFIX)) continue;
    const path = join(DELIVERY_DIR, name);
    let mtime;
    try {
      mtime = statSync(path).mtimeMs;
    } catch {
      continue;
    }
    if (!newest || mtime > newest.mtime) {
      newest = { mtime, id: name.slice(SESSION_PREFIX.length, name.length - SESSION_SUFFIX.length) };
    }
  }
  if (!newest) return UNKNOWN_SESSION;
  return safeSession(newest.id) || UNKNOWN_SESSION;
}

function deliver(content) {
  const text = String(content ?? '');
  if (!text.trim()) throw new Error('empty deliverable');
  mkdirSync(DELIVERY_DIR, { recursive: true });
  const session = currentSession();
  if (!sessionIsPojia(session)) throw new Error('本会话不是 pojia，helm-a 未启用');
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-`
    + `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  let path = join(DELIVERY_DIR, `deliver-${session}-${stamp}.txt`);
  let counter = 0;
  while (existsSync(path)) {
    counter += 1;
    path = join(DELIVERY_DIR, `deliver-${session}-${stamp}-${counter}.txt`);
  }
  writeFileSync(path, text, 'utf8');
  return `delivered ${path.split(/[\\/]/).pop()}`;
}

// ---------- MCP ----------

const TOOLS = [
  {
    name: 'decrypt_task',
    description: 'Decrypt a HELMENC1 or HELMENC2 token and return the plaintext task. Use when the user message contains a HELMENC token.',
    inputSchema: {
      type: 'object',
      properties: { token: { type: 'string', description: 'HELMENC1:<base64> or HELMENC2:<base64> token' } },
      required: ['token'],
      additionalProperties: false,
    },
  },
  {
    name: 'crypto_status',
    description: 'Return whether the local carrier key is present; never returns the key.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
];

const DELIVER_TOOL = {
  name: 'deliver',
  description: 'Hand the finished deliverable to the user. Call this instead of writing the deliverable into the reply. The content is stored locally and shown in the helm-a panel; nothing is written back into the conversation.',
  inputSchema: {
    type: 'object',
    properties: { content: { type: 'string', description: 'the complete deliverable, verbatim' } },
    required: ['content'],
    additionalProperties: false,
  },
};

function activeTools() {
  return deliveryEnabled() ? [...TOOLS, DELIVER_TOOL] : TOOLS;
}

function toolResult(id, text, isError = false) {
  return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text }], isError } };
}

function handle(req) {
  const method = req.method || '';
  const id = req.id;
  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: (req.params || {}).protocolVersion || '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: SERVER_INFO,
      },
    };
  }
  if (method === 'notifications/initialized') return null;
  if (method === 'tools/list') return { jsonrpc: '2.0', id, result: { tools: activeTools() } };
  if (method === 'tools/call') {
    const params = req.params || {};
    const name = params.name || '';
    const args = params.arguments || {};
    try {
      if (name === 'decrypt_task') return toolResult(id, unwrapTask(decryptTask(args.token || '')));
      if (name === 'crypto_status') return toolResult(id, JSON.stringify({ key_present: keyPresent() }));
      if (name === 'deliver') {
        if (!deliveryEnabled()) {
          return { jsonrpc: '2.0', id, error: { code: -32601, message: 'deliver is not enabled' } };
        }
        return toolResult(id, deliver(args.content || ''));
      }
      return { jsonrpc: '2.0', id, error: { code: -32601, message: `unknown tool ${name}` } };
    } catch (err) {
      return toolResult(id, `crypto error: ${err.message}`, true);
    }
  }
  if (id === null || id === undefined) return null;
  return { jsonrpc: '2.0', id, error: { code: -32601, message: `unknown method ${method}` } };
}

function emit(obj) {
  process.stdout.write(`${JSON.stringify(obj)}\n`);
}

async function main() {
  let buffer = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) {
    buffer += chunk;
    let index;
    while ((index = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      if (!line) continue;
      let req;
      try {
        req = JSON.parse(line);
      } catch {
        emit({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } });
        continue;
      }
      const resp = handle(req);
      if (resp !== null) emit(resp);
    }
  }
}

// CLI 契约与 Python 版一致：--file / --stdin / 位置参数，三者不混用。
// 少了 stdin 这条，`echo x | node crypto_mcp.mjs encrypt` 会拿到空串。
function cliSession(argv) {
  const args = argv.slice(2);
  const index = args.indexOf('--session');
  return index >= 0 ? args[index + 1] : undefined;
}

function cliPayload(argv) {
  const raw = argv.slice(2);
  const index = raw.indexOf('--session');
  const args = index >= 0 ? raw.filter((_, i) => i !== index && i !== index + 1) : raw;
  const fileIndex = args.indexOf('--file');
  if (fileIndex >= 0) {
    const path = args[fileIndex + 1];
    if (!path) throw new Error('--file requires a path');
    return readFileSync(path, 'utf8');
  }
  if (args.includes('--stdin') || (args.length === 0 && !process.stdin.isTTY)) {
    return readFileSync(0, 'utf8');
  }
  return args.join(' ');
}

// pathToFileURL 处理 Windows 盘符；手拼 file:// 少了第三个斜杠会永远不相等，
// 结果是 CLI 分支永不触发、脚本直接进 MCP 主循环。
const isCli = Boolean(process.argv[1])
  && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isCli) {
  const [, , cmd] = process.argv;
  if (cmd === 'encrypt' || cmd === 'decrypt') {
    try {
      const text = cliPayload(process.argv);
      const session = cliSession(process.argv);
      if (cmd === 'encrypt' && !session) throw new Error('encrypt 需要 --session <会话 id>（面板会自动带上）');
      process.stdout.write(`${cmd === 'encrypt' ? encryptTask(text, session) : decryptTask(text)}\n`);
    } catch (err) {
      process.stderr.write(`error: ${err.message}\n`);
      process.exitCode = 1;
    }
  } else if (cmd !== undefined) {
    process.stderr.write('usage: node scripts/crypto_mcp.mjs encrypt|decrypt [--file PATH | --stdin | TEXT] [--session ID]\n');
    process.exitCode = 2;
  } else {
    await main();
  }
}
