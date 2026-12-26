#!/usr/bin/env node
// helm-task MCP server + CLI —— 零第三方依赖，无密钥本地任务引用。
//
// MCP tools（全部建议在 mcp_config.json 配 eager: true）：
//   - get_task({ id })       取回 TASK:<id> 对应的本地任务正文
//   - read_draft({ clear })  读取 ~/.gemini/helm-a/draft.md 草稿正文
//
// stdio JSON-RPC 2.0，全程 UTF-8；日志仅写 stderr。
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import {
  getDataDir,
  getDraftPath,
  getTask,
  listTasks,
  pruneTasks,
  readDraft,
  storeTask,
} from './lib/store.mjs';

const SERVER_INFO = { name: 'helm-task', version: '1.0.0' };

const TOOLS = [
  {
    name: 'get_task',
    description: 'Fetch the full task text for a local TASK:<id> token. Pass the id (or full TASK:<id>).',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: '12-char hex id or TASK:<id>' },
      },
      required: ['id'],
      additionalProperties: false,
    },
  },
  {
    name: 'read_draft',
    description: 'Read the current draft task from the local helm-a draft.md file (triggered by /go).',
    inputSchema: {
      type: 'object',
      properties: {
        clear: { type: 'boolean', description: 'Optional: clear draft.md after reading.' },
      },
      additionalProperties: false,
    },
  },
];

function normalizeId(raw) {
  const s = String(raw ?? '').trim();
  return s.toUpperCase().startsWith('TASK:') ? s.slice(5).trim() : s;
}

function toolResult(id, text, isError = false) {
  return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text }], isError } };
}

function handle(req) {
  const method = req?.method || '';
  const id = req?.id;

  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: req?.params?.protocolVersion || '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: SERVER_INFO,
      },
    };
  }
  if (method === 'notifications/initialized') return null;
  if (method === 'tools/list') return { jsonrpc: '2.0', id, result: { tools: TOOLS } };
  if (method === 'tools/call') {
    const name = req?.params?.name || '';
    const args = req?.params?.arguments || {};
    try {
      if (name === 'get_task') {
        const text = getTask(normalizeId(args.id));
        if (text === null) return toolResult(id, 'task not found or expired', true);
        return toolResult(id, text);
      }
      if (name === 'read_draft') {
        const text = readDraft({ clear: args.clear === true });
        if (!text.trim()) return toolResult(id, `draft is empty (${getDraftPath()})`, true);
        return toolResult(id, text);
      }
      return { jsonrpc: '2.0', id, error: { code: -32601, message: `unknown tool ${name}` } };
    } catch (err) {
      return toolResult(id, `task error: ${err.message}`, true);
    }
  }
  if (id === null || id === undefined) return null;
  return { jsonrpc: '2.0', id, error: { code: -32601, message: `unknown method ${method}` } };
}

function emit(obj) {
  process.stdout.write(`${JSON.stringify(obj)}\n`);
}

async function runServer() {
  pruneTasks();
  let buffer = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) {
    buffer += chunk;
    let idx;
    while ((idx = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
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
  const tail = buffer.trim();
  if (tail) {
    try {
      const resp = handle(JSON.parse(tail));
      if (resp !== null) emit(resp);
    } catch {
      emit({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } });
    }
  }
}

function runCli(argv) {
  const [, , cmd, ...rest] = argv;
  if (cmd === 'store') {
    const text = rest.includes('--stdin') || rest.length === 0 ? readFileSync(0, 'utf8') : rest.join(' ');
    const { token } = storeTask(text);
    process.stdout.write(`${token}\n`);
    return 0;
  }
  if (cmd === 'get') {
    const text = getTask(normalizeId(rest[0] || ''));
    if (text === null) {
      process.stderr.write('error: task not found\n');
      return 1;
    }
    process.stdout.write(text);
    return 0;
  }
  if (cmd === 'list') {
    process.stdout.write(`${JSON.stringify({ dataDir: getDataDir(), items: listTasks() }, null, 2)}\n`);
    return 0;
  }
  if (cmd === 'prune') {
    const removed = pruneTasks();
    process.stdout.write(`removed=${removed}\n`);
    return 0;
  }
  process.stderr.write('usage: node scripts/task_mcp.mjs [store [--stdin | TEXT] | get <ID> | list | prune]\n');
  return 2;
}

const isMain = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  if (process.argv.length <= 2) {
    await runServer();
  } else {
    try {
      process.exitCode = runCli(process.argv);
    } catch (err) {
      process.stderr.write(`error: ${err.message}\n`);
      process.exitCode = 1;
    }
  }
}
