// 检查更新：本地 plugin.json 版本 vs GitHub 最新正式 Release。
// 主源走 github.com/.../releases/latest 的 302 跳转（Location 带 tag，不占 api.github.com 未认证限额）；
// 备源走 GitHub API（带 ETag，304 直接复用缓存）。结果缓存在数据目录（不污染插件源码目录），TTL 6 小时。
// 只提示 latest > current 的新版本；支持按版本「忽略此版本」。

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { atomicWriteText, readJson } from '../../../scripts/lib/store.mjs';
import { requestText } from './net.mjs';

const REPO = 'ADWMC/helm-a';
const RELEASES_URL = `https://github.com/${REPO}/releases/latest`;
const CHANGELOG_URL = `https://github.com/${REPO}/blob/main/CHANGELOG.md`;
export const UPDATE_TTL_MS = 6 * 60 * 60 * 1000;

export function normalizeVersion(value) {
  return typeof value === 'string' ? value.trim().replace(/^v/i, '') : '';
}

export function compareVersions(a, b) {
  const parse = (v) => normalizeVersion(v).split('.').map((n) => Number.parseInt(n, 10));
  const left = parse(a);
  const right = parse(b);
  if (left.length !== 3 || right.length !== 3) return 0;
  if (left.some((n) => !Number.isInteger(n) || n < 0) || right.some((n) => !Number.isInteger(n) || n < 0)) return 0;
  for (let i = 0; i < 3; i += 1) {
    if (left[i] > right[i]) return 1;
    if (left[i] < right[i]) return -1;
  }
  return 0;
}

export function parseReleaseNotes(body) {
  if (typeof body !== 'string') return [];
  const lines = body.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const bullets = lines
    .filter((line) => /^[-*]\s+/.test(line))
    .map((line) => line.replace(/^[-*]\s+/, '').replace(/\*\*/g, '').replace(/`/g, '').slice(0, 180));
  const source = bullets.length > 0
    ? bullets
    : lines.filter((line) => !line.startsWith('#') && !line.startsWith('[![')).map((line) => line.slice(0, 180));
  return source.slice(0, 5);
}

export function currentVersion(pluginRoot) {
  try {
    const manifest = JSON.parse(readFileSync(join(pluginRoot, 'plugin.json'), 'utf8'));
    return normalizeVersion(manifest.version) || 'unknown';
  } catch {
    return 'unknown';
  }
}

async function latestFromRedirect(request, proxy) {
  // GitHub 的 /releases/latest 302 目标按精确 URL 缓存：刚替换/删除 tag 后不带参数的旧 URL 可能仍指向已删版本，
  // 加时间戳查询参数绕开这层缓存（实测 ?cb= 立即返回最新 tag，而裸 URL 仍指向已删 tag）。
  const bustUrl = `${RELEASES_URL}?t=${Date.now()}`;
  const response = await request(bustUrl, { method: 'GET', proxy, noRedirect: true, timeoutMs: 12_000 });
  if (response.status < 300 || response.status >= 400) throw new Error(`releases/latest HTTP ${response.status}`);
  const location = response.headers.location || '';
  const tag = /\/releases\/tag\/([^/?#]+)/.exec(location)?.[1];
  const version = normalizeVersion(tag ? decodeURIComponent(tag) : '');
  if (!version) throw new Error('releases/latest 未返回 tag');
  return { version, url: `https://github.com/${REPO}/releases/tag/${tag}`, notes: [] };
}

async function latestFromApi(request, proxy, etag) {
  const headers = { accept: 'application/vnd.github+json' };
  if (etag) headers['if-none-match'] = etag;
  const response = await request(`https://api.github.com/repos/${REPO}/releases/latest`, {
    method: 'GET', headers, proxy, timeoutMs: 12_000,
  });
  if (response.status === 304) return { notModified: true };
  if (response.status !== 200) throw new Error(`GitHub API HTTP ${response.status}`);
  const data = JSON.parse(response.text);
  const version = normalizeVersion(data.tag_name);
  if (!version) throw new Error('GitHub release 缺少 tag_name');
  return {
    version,
    url: typeof data.html_url === 'string' ? data.html_url : RELEASES_URL,
    notes: parseReleaseNotes(data.body),
    etag: response.headers.etag || null,
  };
}

/**
 * @param {{pluginRoot: string, cacheFile: string, proxy?: string, getProxy?: () => string, request?: Function, now?: () => number}} options
 */
export function createUpdateChecker({ pluginRoot, cacheFile, proxy, getProxy, request = requestText, now = () => Date.now() }) {
  function readCache() {
    return readJson(cacheFile, {});
  }

  function writeCache(obj) {
    mkdirSync(dirname(cacheFile), { recursive: true });
    atomicWriteText(cacheFile, JSON.stringify(obj, null, 2));
  }

  function viewFrom(cache, extraError) {
    const current = currentVersion(pluginRoot);
    const latest = typeof cache.latestVersion === 'string' && cache.latestVersion ? cache.latestVersion : null;
    const dismissedVersion = typeof cache.dismissedVersion === 'string' ? cache.dismissedVersion : '';
    const hasNewer = Boolean(latest) && compareVersions(latest, current) > 0;
    return {
      currentVersion: current,
      latestVersion: latest,
      updateAvailable: hasNewer && latest !== dismissedVersion,
      ignored: hasNewer && latest === dismissedVersion,
      releaseUrl: typeof cache.releaseUrl === 'string' && cache.releaseUrl ? cache.releaseUrl : RELEASES_URL,
      changelogUrl: CHANGELOG_URL,
      releaseNotes: Array.isArray(cache.releaseNotes) ? cache.releaseNotes : [],
      checkedAt: typeof cache.checkedAt === 'string' ? cache.checkedAt : undefined,
      source: typeof cache.source === 'string' ? cache.source : undefined,
      error: extraError || cache.error || undefined,
    };
  }

  return {
    status() {
      return viewFrom(readCache());
    },
    async check({ force = false } = {}) {
      const nowMs = now();
      const cached = readCache();
      if (!force && cached.checkedAtMs && nowMs - cached.checkedAtMs < UPDATE_TTL_MS) {
        return viewFrom(cached);
      }

      const proxyValue = (getProxy ? getProxy() : proxy) || undefined;
      let latest = null;
      let source = null;
      let error;
      let etag = cached.etag ?? null;

      try {
        latest = await latestFromRedirect(request, proxyValue);
        source = 'github-redirect';
      } catch (redirectError) {
        try {
          const api = await latestFromApi(request, proxyValue, etag);
          if (api.notModified && cached.latestVersion) {
            writeCache({ ...cached, checkedAtMs: nowMs, checkedAt: new Date(nowMs).toISOString(), error: undefined });
            return { ...viewFrom({ ...cached, checkedAtMs: nowMs, checkedAt: new Date(nowMs).toISOString() }), source: 'github-api-cache' };
          }
          latest = api;
          source = 'github-api';
          if (api.etag) etag = api.etag;
        } catch (apiError) {
          error = `${redirectError.message}; api: ${apiError.message}`;
        }
      }

      if (latest === null) {
        if (cached.latestVersion) {
          writeCache({ ...cached, error });
          return viewFrom({ ...cached, error });
        }
        return { ...viewFrom({}, error), error };
      }

      const next = {
        latestVersion: latest.version,
        releaseUrl: latest.url,
        releaseNotes: latest.notes || [],
        source,
        etag,
        checkedAt: new Date(nowMs).toISOString(),
        checkedAtMs: nowMs,
        dismissedVersion: cached.dismissedVersion || '',
      };
      writeCache(next);
      return viewFrom(next);
    },
    dismissVersion(version) {
      const target = normalizeVersion(version);
      const cached = readCache();
      if (target) writeCache({ ...cached, dismissedVersion: target });
      return viewFrom(readCache());
    },
  };
}
