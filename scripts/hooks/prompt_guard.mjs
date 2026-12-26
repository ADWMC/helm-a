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
  isPojiaCached,
  matchAllowedPrompt,
  readJson,
  readSettings,
} from '../lib/store.mjs';

const BLOCK_MESSAGE = '已拦下：请不要直接发送长明文。改用 helm-a 面板提交 TASK:<id>、写进 draft.md 后发 /go，或运行 node scripts/quick_clip.mjs。可在面板关闭明文拦截。';
const BLOCK_MARK = '请不要直接发送长明文';
const LEDGER_FILE = 'guard-ledger.json';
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

function main() {
  const event = readEvent();
  if (!event) return allow();

  if (typeof event.invocationNum === 'number' && event.invocationNum > 0) {
    return allow();
  }

  const dataDir = getDataDir();
  if (process.env.HELM_A_GUARD === '0' || !readSettings(dataDir).guardEnabled) {
    return allow();
  }

  const convId = event.conversationId;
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
