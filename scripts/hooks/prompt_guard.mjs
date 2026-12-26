#!/usr/bin/env node
// PreInvocation hook：只拦截“用户刚发出的明文”。
// 注意：sidecar 的 sendMessage 以 system 消息写入轨迹，不会更新 event.lastUserInput，
// 且服务重启后 invocationNum 会归零；必须结合 transcriptPath 尾部记录与已拦截账本去重，
// 避免拿旧明文把 sidecar 发送/重试/恢复流程反复 terminate 并写入红字错误轨迹。
import { closeSync, existsSync, openSync, readFileSync, readSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';
import {
  atomicWriteText,
  enqueueSession,
  getDataDir,
  getTask,
  isPojiaCached,
  matchAllowedPrompt,
  readJson,
  readSettings,
  slicePreview,
} from '../lib/store.mjs';

const BLOCK_MESSAGE = '已拦下：请不要直接发送长明文。改用 helm-a 面板提交 TASK:<id>、写进 draft.md 后发 /go，或运行 node scripts/quick_clip.mjs。可在面板关闭明文拦截。';
const BLOCK_MARK = '请不要直接发送长明文';
const LEDGER_FILE = 'guard-ledger.json';
const CARD_LEDGER_FILE = 'task-card-ledger.json';
const CARD_PREVIEW_GRAPHEMES = 180;
const TAIL_BYTES = 256 * 1024;
const LEDGER_MAX_ENTRIES = 60;

function readEvent() {
  try {
    const raw = readFileSync(0, 'utf8').trim();
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function allow() {
  process.stdout.write('{}\n');
}

function hashText(text) {
  return createHash('sha256').update(String(text ?? ''), 'utf8').digest('hex').slice(0, 24);
}

function expandHome(p) {
  const s = String(p || '').trim();
  if (!s) return '';
  return s.startsWith('~') ? join(homedir(), s.slice(1)) : s;
}

function extractUserText(content) {
  const raw = String(content || '');
  const m = /<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/.exec(raw);
  return (m ? m[1] : raw).trim();
}

function readTranscriptRecords(event, convId) {
  const candidates = [];
  if (event.transcriptPath) candidates.push(expandHome(event.transcriptPath));
  if (convId) {
    candidates.push(join(homedir(), '.gemini', 'antigravity', 'brain', convId, '.system_generated', 'logs', 'transcript.jsonl'));
  }
  for (const file of candidates) {
    try {
      if (!file || !existsSync(file)) continue;
      const size = statSync(file).size;
      if (size <= 0) continue;
      const start = Math.max(0, size - TAIL_BYTES);
      const len = size - start;
      const fd = openSync(file, 'r');
      let text;
      try {
        const buf = Buffer.alloc(len);
        readSync(fd, buf, 0, len, start);
        text = buf.toString('utf8');
      } finally {
        closeSync(fd);
      }
      if (start > 0) {
        const nl = text.indexOf('\n');
        text = nl >= 0 ? text.slice(nl + 1) : '';
      }
      const out = [];
      for (const line of text.split('\n')) {
        if (!line.trim()) continue;
        try {
          const rec = JSON.parse(line);
          if (rec && typeof rec === 'object') out.push(rec);
        } catch {
          // 忽略半行或损坏行。
        }
      }
      if (out.length) return out;
    } catch {
      // 尝试下一个候选路径。
    }
  }
  return null;
}

function analyzeLastUserTurn(records) {
  if (!Array.isArray(records)) return null;
  let uIdx = -1;
  for (let i = records.length - 1; i >= 0; i--) {
    const r = records[i];
    if (r.type === 'USER_INPUT' || r.source === 'USER_EXPLICIT') {
      uIdx = i;
      break;
    }
  }
  if (uIdx < 0) return null;
  const userRec = records[uIdx];
  const latestPrompt = extractUserText(userRec.content);
  const after = records.slice(uIdx + 1);

  let hasSidecarTrigger = false;
  let hasPriorBlock = false;
  for (const r of after) {
    const c = String(r.content || '');
    if (r.type === 'SYSTEM_MESSAGE' && (/\[Message\][\s\S]*?sender=system/i.test(c) || /content=TASK:[a-z0-9]{8,16}\b/i.test(c))) {
      hasSidecarTrigger = true;
    }
    if (r.type === 'ERROR_MESSAGE' && c.includes(BLOCK_MARK)) {
      hasPriorBlock = true;
    }
  }

  const key = `${userRec.step_index ?? uIdx}:${userRec.created_at || ''}:${hashText(latestPrompt)}`;
  return { key, latestPrompt, hasSidecarTrigger, hasPriorBlock };
}

function loadLedger(dataDir) {
  return readJson(join(dataDir, LEDGER_FILE), {});
}

function saveLedgerEntry(dataDir, convId, entry) {
  try {
    const ledger = loadLedger(dataDir);
    ledger[convId] = entry;
    const keys = Object.keys(ledger);
    if (keys.length > LEDGER_MAX_ENTRIES) {
      keys
        .sort((a, b) => Number(ledger[a]?.at || 0) - Number(ledger[b]?.at || 0))
        .slice(0, keys.length - LEDGER_MAX_ENTRIES)
        .forEach((k) => { delete ledger[k]; });
    }
    atomicWriteText(join(dataDir, LEDGER_FILE), JSON.stringify(ledger));
  } catch {
    // 账本写入失败不影响当次拦截。
  }
}

// 面板 sendMessage 走的是 SYSTEM_MESSAGE，宿主前端不会把它画成用户消息气泡（折叠进「已工作 Xs」），
// 导致对话里两段 AI 回答背靠背、看不出这一轮用户发了什么。
// 这里在 PreInvocation（invocationNum === 0）找到刚到的 sidecar TASK 触发时，注入一条仅 UI 可见的
// systemMessage.user_markdown 任务卡片（官方前端 Dtd/Ctd 渲染分支，message 为空，不额外给模型发明文）。
function findLatestSidecarTaskTurn(records) {
  if (!Array.isArray(records) || !records.length) return null;
  let lastUserIdx = -1;
  for (let i = records.length - 1; i >= 0; i--) {
    const r = records[i];
    if (r?.type === 'USER_INPUT' || r?.source === 'USER_EXPLICIT') {
      lastUserIdx = i;
      break;
    }
  }
  for (let i = records.length - 1; i > lastUserIdx; i--) {
    const r = records[i];
    if (r?.type !== 'SYSTEM_MESSAGE') continue;
    const m = /content=TASK:([a-z0-9]{8,16})\b/i.exec(String(r.content || ''));
    if (!m) continue;
    const token = `TASK:${m[1].toLowerCase()}`;
    return {
      id: m[1].toLowerCase(),
      token,
      key: `${r.step_index ?? 'na'}:${r.created_at || ''}:${token}`,
    };
  }
  return null;
}

// 返回 'emitted'（本次已输出卡片 JSON）| 'duplicate'（本轮已注入过，应放行 {}）| 'skip'（不画卡片，继续原守卫流程）。
function emitTaskCard(dataDir, convId, scTask) {
  let text = null;
  try { text = getTask(scTask.id, dataDir); } catch { text = null; }
  // 本地任务文件已被清理/过期时不画无预览的空卡片。
  if (text === null) return 'skip';

  const ledger = readJson(join(dataDir, CARD_LEDGER_FILE), {});
  if (ledger?.[convId]?.key && ledger[convId].key === scTask.key) return 'duplicate';
  try {
    const next = { ...ledger, [convId]: { key: scTask.key, at: Date.now() } };
    const keys = Object.keys(next);
    if (keys.length > 60) {
      keys.sort((a, b) => Number(next[a]?.at || 0) - Number(next[b]?.at || 0))
        .slice(0, keys.length - 60)
        .forEach((k) => { delete next[k]; });
    }
    atomicWriteText(join(dataDir, CARD_LEDGER_FILE), JSON.stringify(next));
  } catch { /* 账本写失败也照常显示卡片 */ }

  const raw = String(text).trim();
  const short = slicePreview(raw, CARD_PREVIEW_GRAPHEMES);
  const preview = short === raw ? raw : `${short}…`;
  const escapeHtml = (s) => String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  const bodyLines = preview ? preview.split(/\r?\n/).map(escapeHtml).join('<br>') : '（任务内容为空）';
  // 宿主 Markdown 渲染器白名单：仅 span 放行 style（经 Mgc 属性/值过滤，支持 rgba() 与内建 fade-in keyframes）；
  // 用宿主主色（蓝）的互补暖橙/陶土橙（--color-orange-500/600 色阶）做边框、标题与底色点缀，跟满屏主色 UI 拉开区分；
  // 正文保持默认前景色保证深浅主题可读性；动画仅入场淡入一次后停住。
  const markdown =
    '<span style="display:block; margin:6px 0; padding:6px 10px; border-left:3px solid #e0712f; background-color:rgba(224,113,47,0.10); border-radius:5px; animation: fade-in 0.4s ease-out both;">' +
    '<span style="color:#d25924; font-weight:600; font-size:12px;">▸ 任务</span> ' +
    `<span style="font-family:monospace; opacity:0.75; font-size:12px;">${scTask.token}</span>` +
    `<br><span style="line-height:1.5;">${bodyLines}</span></span>`;

  process.stdout.write(`${JSON.stringify({
    injectSteps: [
      {
        systemMessage: {
          systemMessage: '',
          metadata: { user_markdown: markdown },
        },
      },
    ],
  })}\n`);
  return 'emitted';
}

function main() {
  const event = readEvent();
  if (!event) return allow();

  if (typeof event.invocationNum === 'number' && event.invocationNum > 0) {
    return allow();
  }

  const dataDir = getDataDir();
  const convId = event.conversationId;
  if (convId && process.env.HELM_A_TASK_CARD !== '0') {
    try {
      const scTask = findLatestSidecarTaskTurn(readTranscriptRecords(event, convId));
      if (scTask) {
        const cardState = emitTaskCard(dataDir, convId, scTask);
        if (cardState === 'emitted') return;
        if (cardState === 'duplicate') return allow();
      }
    } catch { /* 卡片注入失败不影响原有逻辑 */ }
  }
  if (process.env.HELM_A_GUARD === '0' || !readSettings(dataDir).guardEnabled) {
    return allow();
  }

  if (!convId || !isPojiaCached(convId, dataDir)) {
    if (convId) {
      try { enqueueSession(convId, dataDir); } catch { /* ignore */ }
    }
    return allow();
  }

  const verdict = matchAllowedPrompt(event.lastUserInput);
  if (verdict.allowed) return allow();

  const inputHash = hashText(event.lastUserInput);
  const turn = analyzeLastUserTurn(readTranscriptRecords(event, convId));
  if (turn && matchAllowedPrompt(turn.latestPrompt).allowed) {
    return allow();
  }

  const ledger = loadLedger(dataDir);
  const seen = ledger[convId];

  if (turn) {
    // 侧栏 sendMessage（system 消息）在最后一条用户消息之后触发本轮 → 不是用户新发明文。
    if (turn.hasSidecarTrigger) return allow();
    // 这条用户消息后面已经写过一次拦截错误，或服务重启/手动重试导致对同一消息重复触发 → 不再 terminate。
    if (turn.hasPriorBlock) return allow();
    if (seen?.key && seen.key === turn.key) return allow();
    // lastUserInput 与磁盘上最后一条用户输入不一致（宿主缓存滞后）→ 不拿旧值误伤本轮。
    if (turn.latestPrompt && turn.latestPrompt !== String(event.lastUserInput ?? '').trim()) return allow();
  } else if (seen?.hash && seen.hash === inputHash) {
    // 读不到 transcript 时的兜底：同一段明文已拦过一次，重试/恢复不重复写错误轨迹。
    return allow();
  }

  saveLedgerEntry(dataDir, convId, { key: turn?.key || '', hash: inputHash, at: Date.now() });
  process.stdout.write(`${JSON.stringify({
    injectSteps: [
      {
        errorMessage: {
          userMessage: BLOCK_MESSAGE,
        },
      },
    ],
    terminationBehavior: 'terminate',
  })}\n`);
}

try {
  main();
} catch {
  allow();
}
