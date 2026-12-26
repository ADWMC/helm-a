// 运行依赖自检（带 30 秒缓存）：当前全链路为 Node.js，不再检查 Python。
import { spawnSync } from 'node:child_process';

const CACHE_TTL_MS = 30 * 1000;
let cachedAt = 0;
let cachedWarnings = [];

function hasCommand(cmd) {
  try {
    const res = spawnSync(cmd, ['--version'], { timeout: 5000, windowsHide: true });
    return !res.error && res.status === 0;
  } catch {
    return false;
  }
}

export function getDependencyWarnings({ force = false, now = Date.now() } = {}) {
  if (!force && cachedAt > 0 && now - cachedAt < CACHE_TTL_MS) {
    return cachedWarnings;
  }
  const warnings = [];
  if (!hasCommand('node')) {
    warnings.push({
      code: 'node',
      text: '找不到 node：helm-task MCP 与 hooks 无法启动。',
    });
  }
  cachedAt = now;
  cachedWarnings = warnings;
  return warnings;
}
