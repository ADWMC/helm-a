#!/usr/bin/env node
// SessionStart hook：登记新会话供 sidecar 解析 agent，并在会话顶部放一个仅 UI 可见的面板入口胶囊。
import { readFileSync } from 'node:fs';
import { enqueueSession, getDataDir } from '../lib/store.mjs';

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

function main() {
  const event = readEvent();
  if (event?.conversationId) {
    try {
      enqueueSession(event.conversationId, getDataDir());
    } catch {
      // 入队失败不影响会话启动。
    }
  }
  if (process.env.HELM_A_NO_PILL === '1') {
    process.stdout.write('{}\n');
    return;
  }
  process.stdout.write(`${JSON.stringify({
    injectSteps: [
      {
        systemMessage: {
          systemMessage: '',
          metadata: {
            user_markdown: '[打开 helm-a 面板](sidecar://helm-a/dashboard/)',
          },
        },
      },
    ],
  })}\n`);
}

try {
  main();
} catch {
  process.stdout.write('{}\n');
}
