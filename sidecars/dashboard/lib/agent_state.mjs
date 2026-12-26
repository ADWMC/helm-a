// 会话 agent 状态解析：复用 SidecarApp.getConversationMetadata，
// 失败绝不缓存为 pojia: false，并用串行队列避免并发覆盖 agents.json。
import { execFile } from 'node:child_process';
import {
  getDataDir,
  isFreshAgentEntry,
  readAgents,
  safeSessionId,
  setAgentEntry,
} from '../../../scripts/lib/store.mjs';

export const POJIA_MARK = 'You are pojia';

let writeChain = Promise.resolve();
let draining = false;

export function parsePojiaFromMeta(meta) {
  const conv = meta?.response?.conversationMetadata || meta?.response?.conversation_metadata;
  const md = conv?.metadata;
  const staticCfg = md?.staticConfig || md?.static_config;
  const agentCfg = staticCfg?.agentConfig || staticCfg?.agent_config;
  const mixin = agentCfg?.mixinConfig || agentCfg?.mixin_config;
  const sections = mixin?.promptSections || mixin?.prompt_sections;
  if (!Array.isArray(sections)) return false;
  return sections.some((s) => typeof s?.custom?.content === 'string' && s.custom.content.includes(POJIA_MARK));
}

function runAgentApi(args, timeout = 20000) {
  const exe = process.env.ANTIGRAVITY_AGENTAPI_EXE;
  const file = exe || 'agentapi';
  const execArgs = exe ? ['agentapi', ...args] : args;
  return new Promise((resolve) => {
    execFile(file, execArgs, { timeout, windowsHide: true, encoding: 'utf8' }, (err, stdout, stderr) => {
      resolve({
        ok: !err,
        stdout: String(stdout || ''),
        stderr: String(stderr || (err && err.message) || ''),
      });
    });
  });
}

async function fetchMeta(id, app) {
  if (app && typeof app.getConversationMetadata === 'function') {
    try {
      const meta = await app.getConversationMetadata(id);
      return { ok: true, meta, error: '' };
    } catch (err) {
      return { ok: false, meta: null, error: String(err?.message || err).slice(0, 300) };
    }
  }
  const res = await runAgentApi(['get-conversation-metadata', id]);
  if (!res.ok || !res.stdout.trim()) {
    return { ok: false, meta: null, error: (res.stderr || 'empty metadata').trim().slice(0, 300) };
  }
  try {
    return { ok: true, meta: JSON.parse(res.stdout), error: '' };
  } catch (err) {
    return { ok: false, meta: null, error: `invalid metadata json: ${err.message}` };
  }
}

function enqueueWrite(fn) {
  const next = writeChain.then(fn, fn);
  writeChain = next.catch(() => {});
  return next;
}

export async function resolveAgent(session, { app = null, force = false, dataDir = getDataDir() } = {}) {
  const id = safeSessionId(session);
  if (!id) return { ok: false, pojia: false, cached: false, error: 'no session' };
  const entry = readAgents(dataDir)[id];
  if (!force && isFreshAgentEntry(entry)) {
    return { ok: true, pojia: entry.pojia === true, cached: true, error: '' };
  }
  const fetched = await fetchMeta(id, app);
  if (!fetched.ok) {
    // 失败不写缓存，避免瞬时错误把有效 pojia 会话误锁成非 pojia 10 分钟。
    return { ok: false, pojia: entry?.pojia === true, cached: false, error: fetched.error };
  }
  const pojia = parsePojiaFromMeta(fetched.meta);
  await enqueueWrite(() => setAgentEntry(id, pojia, dataDir));
  return { ok: true, pojia, cached: false, error: '' };
}

export async function drainQueuedSessions(drainFn, { app = null, limit = 4, dataDir = getDataDir() } = {}) {
  if (draining) return 0;
  draining = true;
  try {
    const ids = drainFn(dataDir).slice(0, limit);
    for (const id of ids) {
      await resolveAgent(id, { app, dataDir });
    }
    return ids.length;
  } finally {
    draining = false;
  }
}

export async function conversationMeta(session, { app = null } = {}) {
  const id = safeSessionId(session);
  const env = {
    exe: Boolean(process.env.ANTIGRAVITY_AGENTAPI_EXE),
    hasAddress: Boolean(process.env.ANTIGRAVITY_LS_ADDRESS),
    hasCsrf: Boolean(process.env.ANTIGRAVITY_CSRF_TOKEN),
  };
  if (!id) return { ok: false, error: 'no session', env, meta: null };
  const fetched = await fetchMeta(id, app);
  return {
    ok: fetched.ok,
    env,
    pojia: fetched.ok ? parsePojiaFromMeta(fetched.meta) : false,
    error: fetched.error || undefined,
    meta: fetched.meta,
  };
}
