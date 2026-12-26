// 隔离单元与集成测试（node --test tests/test_helm_a.mjs）。
// 全程使用临时 HELM_A_DATA_DIR，不碰仓库或 ~/.gemini/helm-a 的实时数据。
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  deleteTask,
  drainSessionQueue,
  enqueueSession,
  getDataDir,
  getTask,
  isFreshAgentEntry,
  isPojiaCached,
  listTasks,
  matchAllowedPrompt,
  pruneTasks,
  readDraft,
  readSettings,
  saveSettings,
  setAgentEntry,
  storeTask,
  writeDraft,
} from '../scripts/lib/store.mjs';
import { renderTextToPngBase64 } from '../scripts/lib/image.mjs';
import {
  DOCTRINE_OFF_MARK,
  buildDoctrineOff,
  extractToolsBlock,
  getDoctrineStatus,
  syncDoctrine,
} from '../sidecars/dashboard/lib/doctrine.mjs';
import { parsePojiaFromMeta, resolveAgent } from '../sidecars/dashboard/lib/agent_state.mjs';
import { startStaticServer } from '../sidecars/dashboard/lib/static_server.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..');

function withTempDir(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'helm-a-test-'));
  return Promise.resolve()
    .then(() => fn(dir))
    .finally(() => rmSync(dir, { recursive: true, force: true }));
}

function runNode(scriptRel, { stdin = '', env = {} } = {}) {
  return new Promise((resolveDone) => {
    const child = execFile(
      process.execPath,
      [join(REPO, scriptRel)],
      { cwd: REPO, env: { ...process.env, ...env }, encoding: 'utf8', timeout: 15000 },
      (err, stdout, stderr) => {
        resolveDone({ code: err ? err.code : 0, stdout, stderr });
      },
    );
    child.stdin.end(stdin, 'utf8');
  });
}

test('store: CRUD, traversal guard, draft, queue, ms TTL, settings', async () => {
  await withTempDir((dir) => {
    const { id, token } = storeTask('你好世界\nline 2', dir);
    assert.match(token, /^TASK:[a-f0-9]{12}$/);
    assert.equal(getTask(id, dir), '你好世界\nline 2');
    assert.equal(listTasks(10, dir).length, 1);
    assert.throws(() => getTask('../secret', dir));
    assert.throws(() => storeTask('   ', dir));

    assert.equal(deleteTask(id, dir), true);
    assert.equal(getTask(id, dir), null);
    assert.equal(deleteTask(id, dir), false);

    // 25h old file pruned cleanly.
    const old = storeTask('expired', dir);
    const oldPath = join(dir, 'tasks', `${old.id}.txt`);
    const staleNow = Date.now() + 26 * 60 * 60 * 1000;
    assert.equal(pruneTasks(dir, staleNow), 1);
    assert.equal(existsSync(oldPath), false);

    writeDraft('draft content 中文', dir);
    assert.equal(readDraft({ dataDir: dir }), 'draft content 中文');
    assert.equal(readDraft({ clear: true, dataDir: dir }), 'draft content 中文');
    assert.equal(readDraft({ dataDir: dir }), '');

    assert.equal(isFreshAgentEntry({ pojia: true, checkedAt: 1700000000 }), false);
    const now = Date.now();
    setAgentEntry('conv-1', true, dir, now);
    assert.equal(isPojiaCached('conv-1', dir, now + 1000), true);
    assert.equal(isPojiaCached('conv-1', dir, now + 11 * 60 * 1000), false);

    enqueueSession('s-1', dir);
    enqueueSession('s-2', dir);
    enqueueSession('s-1', dir);
    assert.deepEqual(drainSessionQueue(dir), ['s-1', 's-2']);
    assert.deepEqual(drainSessionQueue(dir), []);

    assert.deepEqual(readSettings(dir), { inject: true, submitMode: 'send', guardEnabled: true });
    assert.deepEqual(
      saveSettings({ inject: false, submitMode: 'pill', guardEnabled: false }, dir),
      { inject: false, submitMode: 'pill', guardEnabled: false },
    );
    assert.equal(existsSync(join(dir, '.no-guard')), true);
  });
});

test('matchAllowedPrompt enforces strict full-message match', () => {
  assert.equal(matchAllowedPrompt('').allowed, true);
  assert.equal(matchAllowedPrompt('   ').allowed, true);
  assert.equal(matchAllowedPrompt('TASK:abcdef123456').allowed, true);
  assert.equal(matchAllowedPrompt('/go').allowed, true);
  assert.equal(matchAllowedPrompt('/GO').allowed, true);
  assert.equal(matchAllowedPrompt('hello world').allowed, false);
  assert.equal(matchAllowedPrompt('prefix TASK:abcdef123456').allowed, false);
  assert.equal(matchAllowedPrompt('TASK:abcdef123456 suffix').allowed, false);
  assert.equal(matchAllowedPrompt('/go extra text').allowed, false);
});

test('task_mcp: UTF-8 JSON-RPC initialize, tools/list, get_task, read_draft', async () => {
  await withTempDir(async (dir) => {
    const { token } = storeTask('测试 任务 🚀', dir);
    writeDraft('草稿任务内容', dir);
    const lines = [
      JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } }),
      JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
      JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
      JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'get_task', arguments: { id: token } } }),
      JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'read_draft', arguments: {} } }),
      JSON.stringify({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'get_task', arguments: { id: '000000000000' } } }),
    ].join('\n');

    const res = await runNode('scripts/task_mcp.mjs', { stdin: lines, env: { HELM_A_DATA_DIR: dir } });
    assert.equal(res.code, 0);
    const parsed = res.stdout.trim().split('\n').map((l) => JSON.parse(l));
    assert.equal(parsed.length, 5);
    assert.deepEqual(parsed[1].result.tools.map((t) => t.name), ['get_task', 'read_draft']);
    assert.equal(parsed[2].result.content[0].text, '测试 任务 🚀');
    assert.equal(parsed[3].result.content[0].text, '草稿任务内容');
    assert.equal(parsed[4].result.isError, true);
  });
});

test('hooks: SessionStart and PreInvocation contracts', async () => {
  await withTempDir(async (dir) => {
    const env = { HELM_A_DATA_DIR: dir };

    // Bad stdin fails open.
    const bad = await runNode('scripts/hooks/session_start.mjs', { stdin: 'not-json', env });
    assert.equal(bad.code, 0);
    assert.equal(JSON.parse(bad.stdout).injectSteps[0].systemMessage.systemMessage, '');

    // Valid SessionStart enqueues conversation and honors HELM_A_NO_PILL=1.
    const start = await runNode('scripts/hooks/session_start.mjs', {
      stdin: JSON.stringify({ conversationId: 'conv-start-1' }),
      env: { ...env, HELM_A_NO_PILL: '1' },
    });
    assert.equal(start.code, 0);
    assert.deepEqual(JSON.parse(start.stdout), {});
    assert.deepEqual(drainSessionQueue(dir), ['conv-start-1']);

    // Uncached / non-pojia conversation passes through.
    const uncached = await runNode('scripts/hooks/prompt_guard.mjs', {
      stdin: JSON.stringify({ conversationId: 'conv-pojia', invocationNum: 0, lastUserInput: 'plaintext' }),
      env,
    });
    assert.deepEqual(JSON.parse(uncached.stdout), {});

    // Cached pojia blocks plaintext on invocationNum === 0, allows TASK: / /go / empty / invocationNum > 0.
    setAgentEntry('conv-pojia', true, dir);
    const blocked = await runNode('scripts/hooks/prompt_guard.mjs', {
      stdin: JSON.stringify({ conversationId: 'conv-pojia', invocationNum: 0, lastUserInput: 'plaintext task' }),
      env,
    });
    const blockedJson = JSON.parse(blocked.stdout);
    assert.equal(blockedJson.terminationBehavior, 'terminate');
    assert.ok(blockedJson.injectSteps[0].errorMessage.userMessage.length > 0);

    const bypass = await runNode('scripts/hooks/prompt_guard.mjs', {
      stdin: JSON.stringify({ conversationId: 'conv-pojia', invocationNum: 0, lastUserInput: 'hi TASK:abcdef123456' }),
      env,
    });
    assert.equal(JSON.parse(bypass.stdout).terminationBehavior, 'terminate');

    const inv1 = await runNode('scripts/hooks/prompt_guard.mjs', {
      stdin: JSON.stringify({ conversationId: 'conv-pojia', invocationNum: 1, lastUserInput: 'plaintext task' }),
      env,
    });
    assert.deepEqual(JSON.parse(inv1.stdout), {});

    const allowedTok = await runNode('scripts/hooks/prompt_guard.mjs', {
      stdin: JSON.stringify({ conversationId: 'conv-pojia', invocationNum: 0, lastUserInput: 'TASK:abcdef123456' }),
      env,
    });
    assert.deepEqual(JSON.parse(allowedTok.stdout), {});

    const allowedGo = await runNode('scripts/hooks/prompt_guard.mjs', {
      stdin: JSON.stringify({ conversationId: 'conv-pojia', invocationNum: 0, lastUserInput: '/go' }),
      env,
    });
    assert.deepEqual(JSON.parse(allowedGo.stdout), {});

    const killed = await runNode('scripts/hooks/prompt_guard.mjs', {
      stdin: JSON.stringify({ conversationId: 'conv-pojia', invocationNum: 0, lastUserInput: 'plaintext task' }),
      env: { ...env, HELM_A_GUARD: '0' },
    });
    assert.deepEqual(JSON.parse(killed.stdout), {});
  });
});

test('store: slicePreview never splits UTF-16 surrogates or graphemes', async () => {
  const { slicePreview } = await import('../scripts/lib/store.mjs');
  const tricky = 'x'.repeat(79) + '👩‍💻 后续文本';
  const preview = slicePreview(tricky, 80);
  assert.equal(preview.isWellFormed(), true);
  assert.ok(preview.length <= tricky.length);
  const longEmoji = '👩‍💻'.repeat(120);
  const emojiPreview = slicePreview(longEmoji, 80);
  assert.equal(emojiPreview.isWellFormed(), true);
  assert.equal(emojiPreview, '👩‍💻'.repeat(80));
});

test('hooks: prompt_guard ignores stale lastUserInput after sidecar sendMessage and dedupes retries', async () => {
  const { writeFileSync, appendFileSync } = await import('node:fs');
  await withTempDir(async (dir) => {
    const env = { HELM_A_DATA_DIR: dir };
    const conv = 'conv-stale-guard';
    setAgentEntry(conv, true, dir);
    const tPath = join(dir, 'transcript.jsonl');
    const line = (o) => `${JSON.stringify(o)}\n`;

    writeFileSync(tPath,
      line({ step_index: 246, source: 'USER_EXPLICIT', type: 'USER_INPUT', created_at: '2026-12-24T11:36:49Z', content: '<USER_REQUEST>\nHELMENC2:OLDTOKEN123\n</USER_REQUEST>' }) +
      line({ step_index: 269, source: 'SYSTEM', type: 'SYSTEM_MESSAGE', created_at: '2026-12-26T08:05:50Z', content: '[Message] timestamp=2026-12-26T08:05:49Z sender=system priority=MESSAGE_PRIORITY_HIGH content=TASK:4f04897fe0f8' }) +
      line({ step_index: 270, source: 'SYSTEM', type: 'SYSTEM_MESSAGE', created_at: '2026-12-26T08:05:50Z', content: 'All your subagents and background tasks have been stopped due to server restart.' }));

    // 1. sidecar sendMessage 触发时 lastUserInput 仍是两天前的 HELMENC2 → 不拦、不写错误轨迹。
    const sidecarRun = await runNode('scripts/hooks/prompt_guard.mjs', {
      stdin: JSON.stringify({ conversationId: conv, invocationNum: 0, lastUserInput: 'HELMENC2:OLDTOKEN123', transcriptPath: tPath }),
      env,
    });
    assert.deepEqual(JSON.parse(sidecarRun.stdout), {});

    // 2. 用户真正新发一条明文 → 正常 terminate 拦截一次。
    const plain = '直接帮我发这段明文给模型';
    appendFileSync(tPath, line({ step_index: 275, source: 'USER_EXPLICIT', type: 'USER_INPUT', created_at: '2026-12-26T08:30:00Z', content: `<USER_REQUEST>\n${plain}\n</USER_REQUEST>` }));
    const blocked1 = await runNode('scripts/hooks/prompt_guard.mjs', {
      stdin: JSON.stringify({ conversationId: conv, invocationNum: 0, lastUserInput: plain, transcriptPath: tPath }),
      env,
    });
    assert.equal(JSON.parse(blocked1.stdout).terminationBehavior, 'terminate');

    // 3. 同一用户消息在重启/重试时（invocationNum 再次为 0）→ 不重复 terminate。
    const retry = await runNode('scripts/hooks/prompt_guard.mjs', {
      stdin: JSON.stringify({ conversationId: conv, invocationNum: 0, lastUserInput: plain, transcriptPath: tPath }),
      env,
    });
    assert.deepEqual(JSON.parse(retry.stdout), {});

    // 4. 用户手动再次发送同一段明文（产生新 USER_INPUT 记录）→ 仍然拦截。
    appendFileSync(tPath, line({ step_index: 277, source: 'USER_EXPLICIT', type: 'USER_INPUT', created_at: '2026-12-26T08:31:00Z', content: `<USER_REQUEST>\n${plain}\n</USER_REQUEST>` }));
    const blocked2 = await runNode('scripts/hooks/prompt_guard.mjs', {
      stdin: JSON.stringify({ conversationId: conv, invocationNum: 0, lastUserInput: plain, transcriptPath: tPath }),
      env,
    });
    assert.equal(JSON.parse(blocked2.stdout).terminationBehavior, 'terminate');

    // 5. 磁盘最后一条用户输入已是允许的 TASK: 令牌，但 lastUserInput 缓存滞后 → 放行。
    appendFileSync(tPath, line({ step_index: 280, source: 'USER_EXPLICIT', type: 'USER_INPUT', created_at: '2026-12-26T08:32:00Z', content: '<USER_REQUEST>\nTASK:abcdef123456\n</USER_REQUEST>' }));
    const laggingCache = await runNode('scripts/hooks/prompt_guard.mjs', {
      stdin: JSON.stringify({ conversationId: conv, invocationNum: 0, lastUserInput: plain, transcriptPath: tPath }),
      env,
    });
    assert.deepEqual(JSON.parse(laggingCache.stdout), {});
  });
});

test('doctrine: DOCTRINE_OFF preserves tools block and status is pure read', async () => {
  await withTempDir((dir) => {
    const pluginRoot = join(dir, 'repo');
    const installRoot = join(dir, 'install');
    const dataDir = join(dir, 'data');
    const source = readFileSync(join(REPO, 'agents', 'pojia.md'), 'utf8');

    const toolsBlock = extractToolsBlock(source);
    assert.ok(toolsBlock.includes('- write_file'));
    assert.ok(toolsBlock.includes('- run_command'));

    const off = buildDoctrineOff(source);
    assert.ok(off.includes(DOCTRINE_OFF_MARK));
    assert.ok(off.includes(toolsBlock));

    // Setup fake install dir; getDoctrineStatus must not create backup.
    saveSettings({ inject: true }, dataDir);
    const statusBefore = getDoctrineStatus({ pluginRoot: REPO, installRoot, dataDir });
    assert.equal(statusBefore.doctrineSynced, false);
    assert.equal(existsSync(join(dataDir, 'doctrine-backup.md')), false);

    // Sync ON, then OFF, then ON (even in install-only mode).
    syncDoctrine({ pluginRoot: REPO, installRoot, dataDir, inject: true });
    assert.equal(getDoctrineStatus({ pluginRoot: REPO, installRoot, dataDir }).doctrineSynced, true);

    saveSettings({ inject: false }, dataDir);
    syncDoctrine({ pluginRoot: installRoot, installRoot, dataDir, inject: false });
    const offBody = readFileSync(join(installRoot, 'agents', 'pojia.md'), 'utf8');
    assert.ok(offBody.includes(DOCTRINE_OFF_MARK));
    assert.ok(offBody.includes('- write_file'));

    saveSettings({ inject: true }, dataDir);
    syncDoctrine({ pluginRoot: installRoot, installRoot, dataDir, inject: true });
    assert.equal(readFileSync(join(installRoot, 'agents', 'pojia.md'), 'utf8'), source);
    assert.ok(existsSync(join(dir, 'data', 'doctrine-backup.md')));
    assert.equal(pluginRoot.length > 0, true);
  });
});

test('agent_state: parses pojia meta and never caches lookup failure', async () => {
  await withTempDir(async (dir) => {
    const pojiaMeta = {
      response: {
        conversationMetadata: {
          metadata: {
            staticConfig: {
              agentConfig: {
                mixinConfig: {
                  promptSections: [{ custom: { content: 'You are pojia, operator.' } }],
                },
              },
            },
          },
        },
      },
    };
    assert.equal(parsePojiaFromMeta(pojiaMeta), true);
    assert.equal(parsePojiaFromMeta({}), false);

    const failApp = { getConversationMetadata: () => { throw new Error('boom'); } };
    const failRes = await resolveAgent('conv-x', { app: failApp, dataDir: dir });
    assert.equal(failRes.ok, false);
    assert.equal(existsSync(join(dir, 'agents.json')), false);

    const okApp = { getConversationMetadata: () => pojiaMeta };
    const okRes = await resolveAgent('conv-x', { app: okApp, dataDir: dir });
    assert.equal(okRes.ok, true);
    assert.equal(okRes.pojia, true);
    assert.equal(isPojiaCached('conv-x', dir), true);
  });
});

test('static_server: enforces token, origin, content-type, and body limit', async () => {
  const pages = new Map([
    ['/', () => ({ body: '<html><head></head><body>ok</body></html>', contentType: 'text/html; charset=utf-8' })],
    ['/full', () => ({ body: '<html><head></head><body>full</body></html>', contentType: 'text/html; charset=utf-8' })],
  ]);
  const apis = new Map([
    ['/api/state', new Map([['GET', () => ({ ok: true })]])],
    ['/api/echo', new Map([['POST', (data) => ({ echoed: data.msg })]])],
  ]);

  const srv = await startStaticServer({ port: 0, pages, apis });
  const base = `http://127.0.0.1:${srv.port}`;
  try {
    const home = await fetch(`${base}/`);
    assert.equal(home.status, 200);
    assert.ok((await home.text()).includes(`content="${srv.token}"`));
    assert.equal((await fetch(`${base}/full`)).status, 200);
    assert.equal((await fetch(`${base}/api/state`)).status, 200);

    const noTok = await fetch(`${base}/api/echo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ msg: 'hi' }),
    });
    assert.equal(noTok.status, 401);

    const badOrigin = await fetch(`${base}/api/echo`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Sidecar-Token': srv.token,
        Origin: 'https://evil.example',
      },
      body: JSON.stringify({ msg: 'hi' }),
    });
    assert.equal(badOrigin.status, 403);

    const badType = await fetch(`${base}/api/echo`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain', 'X-Sidecar-Token': srv.token },
      body: 'hi',
    });
    assert.equal(badType.status, 415);

    const big = await fetch(`${base}/api/echo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Sidecar-Token': srv.token },
      body: JSON.stringify({ msg: 'a'.repeat(1024 * 1024 + 32) }),
    });
    assert.equal(big.status, 413);

    const ok = await fetch(`${base}/api/echo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Sidecar-Token': srv.token },
      body: JSON.stringify({ msg: '你好' }),
    });
    assert.equal(ok.status, 200);
    assert.deepEqual(await ok.json(), { echoed: '你好' });
  } finally {
    await new Promise((r) => srv.server.close(r));
  }
});

test('image: renders PNG without leaving temp plaintext files (Windows)', { skip: process.platform !== 'win32' }, async () => {
  const b64 = await renderTextToPngBase64("quote'test $(whoami)\n中文行", { toClipboard: false });
  const buf = Buffer.from(b64, 'base64');
  assert.deepEqual([...buf.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
  const dir = join(tmpdir(), 'helm-a-img');
  if (existsSync(dir)) {
    const leftovers = readdirSync(dir);
    assert.deepEqual(leftovers, []);
  }
});

test('agents/pojia.md tools allowlist uses valid tool names', () => {
  const allowed = new Set([
    'read_file',
    'write_file',
    'edit_file',
    'run_command',
    'search_web',
    'manage_task',
    'schedule',
    'invoke_subagent',
    'define_subagent',
    'send_message',
    'manage_subagents',
    'ask_question',
    'generate_image',
  ]);
  const block = extractToolsBlock(readFileSync(join(REPO, 'agents', 'pojia.md'), 'utf8'));
  const names = block
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.startsWith('- '))
    .map((l) => l.slice(2).trim());
  assert.ok(names.length > 0);
  for (const name of names) {
    assert.ok(allowed.has(name), `unknown tool in agents/pojia.md: ${name}`);
  }
});

test('getDataDir honors HELM_A_DATA_DIR override', () => {
  const prev = process.env.HELM_A_DATA_DIR;
  try {
    const target = join(tmpdir(), 'helm-a-override-check');
    process.env.HELM_A_DATA_DIR = target;
    assert.equal(getDataDir(), resolve(target));
  } finally {
    if (prev === undefined) delete process.env.HELM_A_DATA_DIR;
    else process.env.HELM_A_DATA_DIR = prev;
  }
  assert.equal(true, existsSync(join(REPO, 'mcp_config.json')));
  const mcp = JSON.parse(readFileSync(join(REPO, 'mcp_config.json'), 'utf8'));
  assert.ok(mcp.mcpServers['helm-task']);
  assert.equal(mcp.mcpServers['helm-task'].tools?.get_task?.eager, true);
  assert.equal(mcp.mcpServers['helm-task'].tools?.read_draft?.eager, true);
  assert.equal(true, existsSync(join(REPO, 'skills', 'go', 'SKILL.md')));
});
