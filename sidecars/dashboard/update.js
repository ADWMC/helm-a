// 检查更新：本地 plugin.json 的版本 vs GitHub 上最新 release。
//
// 主源走 github.com/…/releases/latest 的 302 重定向（Location 里带 tag），
// 不占 api.github.com 的未认证额度（60 次/小时，共享出口 IP 很容易被吃光）。
// 备源才是 API，并且带 ETag。
//
// 结果缓存 6 小时写进 data/update.json；失败只写进 error 字段，面板不弹任何东西。

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { requestText } from './net.js';

const REPO = 'ADWMC/helm-a';
const RELEASES_URL = `https://github.com/${REPO}/releases/latest`;
const CHANGELOG_URL = `https://github.com/${REPO}/blob/main/CHANGELOG.md`;
export const UPDATE_TTL_MS = 6 * 60 * 60 * 1000;

export function normalizeVersion(value) {
  return typeof value === 'string' ? value.trim().replace(/^v/i, '') : '';
}

/** x.y.z 数值比较；解析不出来的一律返回 0（不声称谁新）。 */
export function compareVersions(a, b) {
  const parse = (v) => normalizeVersion(v).split('.').map((n) => Number.parseInt(n, 10));
  const left = parse(a);
  const right = parse(b);
  if (left.length !== 3 || right.length !== 3) return 0;
  if (left.some((n) => !Number.isFinite(n)) || right.some((n) => !Number.isFinite(n))) return 0;
  for (let i = 0; i < 3; i += 1) {
    if (left[i] > right[i]) return 1;
    if (left[i] < right[i]) return -1;
  }
  return 0;
}

/** 从 release body 里挑要点：优先 bullet，最多 6 条，每条 180 字。 */
export function parseReleaseNotes(body) {
  if (typeof body !== 'string') return [];
  const lines = body.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const bullets = lines
    .filter((line) => /^[-*]\s+/.test(line))
    .map((line) => line.replace(/^[-*]\s+/, '').replace(/\*\*/g, '').replace(/`/g, '').slice(0, 180));
  const source = bullets.length > 0 ? bullets : lines.filter((line) => !line.startsWith('#')).map((line) => line.slice(0, 180));
  return source.slice(0, 6);
}

export function currentVersion(pluginRoot) {
  try {
    const manifest = JSON.parse(readFileSync(join(pluginRoot, 'plugin.json'), 'utf8'));
    return normalizeVersion(manifest.version) || 'unknown';
  } catch {
    return 'unknown';
  }
}

async function latestFromRedirect(proxy) {
  const response = await requestText(RELEASES_URL, { method: 'GET', proxy, noRedirect: true });
  if (response.status < 300 || response.status >= 400) throw new Error(`releases/latest HTTP ${response.status}`);
  const location = response.headers.location || '';
  const tag = /\/releases\/tag\/([^/?#]+)/.exec(location)?.[1];
  const version = normalizeVersion(tag);
  if (version === '') throw new Error('releases/latest 没有给出 tag');
  return { version, url: `https://github.com/${REPO}/releases/tag/${encodeURIComponent(tag)}`, notes: [] };
}

async function latestFromApi(proxy, etag) {
  const headers = { accept: 'application/vnd.github+json' };
  if (etag) headers['if-none-match'] = etag;
  const response = await requestText(`https://api.github.com/repos/${REPO}/releases/latest`, { method: 'GET', headers, proxy });
  if (response.status === 304) return { notModified: true };
  if (response.status !== 200) throw new Error(`GitHub API HTTP ${response.status}`);
  const data = JSON.parse(response.text);
  const version = normalizeVersion(data.tag_name);
  if (version === '') throw new Error('GitHub release 没有 tag_name');
  return {
    version,
    url: typeof data.html_url === 'string' ? data.html_url : RELEASES_URL,
    notes: parseReleaseNotes(data.body),
    etag: response.headers.etag || null,
  };
}

/**
 * @param {{pluginRoot: string, cacheFile: string, proxy?: string, force?: boolean, now?: number}} options
 */
export async function checkForUpdate(options) {
  const { pluginRoot, cacheFile, proxy, force = false } = options;
  const now = options.now ?? Date.now();
  const current = currentVersion(pluginRoot);
  const base = {
    currentVersion: current,
    latestVersion: null,
    updateAvailable: false,
    releaseUrl: RELEASES_URL,
    changelogUrl: CHANGELOG_URL,
    releaseNotes: [],
    checkedAt: new Date(now).toISOString(),
    source: null,
    error: undefined,
  };

  let cached = null;
  try {
    cached = JSON.parse(readFileSync(cacheFile, 'utf8'));
  } catch {
    cached = null;
  }
  if (!force && cached && typeof cached.checkedAtMs === 'number' && now - cached.checkedAtMs < UPDATE_TTL_MS) {
    return { ...cached, currentVersion: current };
  }

  let latest = null;
  let source = null;
  let error;
  let etag = cached?.etag ?? null;

  try {
    latest = await latestFromRedirect(proxy);
    source = 'github-redirect';
  } catch (redirectError) {
    try {
      const api = await latestFromApi(proxy, etag);
      if (api.notModified && cached?.latestVersion) {
        return { ...cached, currentVersion: current };
      }
      latest = api;
      source = 'github-api';
      if (api.etag) etag = api.etag;
    } catch (apiError) {
      error = `${redirectError.message}; api: ${apiError.message}`;
    }
  }

  if (latest === null) {
    // 拿不到就沿用旧缓存（如果有），不制造「有更新」的假象。
    if (cached?.latestVersion) return { ...cached, currentVersion: current, error };
    return { ...base, error };
  }

  return {
    ...base,
    latestVersion: latest.version,
    updateAvailable: compareVersions(latest.version, current) > 0,
    releaseUrl: latest.url,
    releaseNotes: latest.notes,
    source,
    etag,
    checkedAtMs: now,
  };
}
