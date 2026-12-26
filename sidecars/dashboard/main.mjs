// helm-a 面板后端：统一路由表，复用 SidecarApp 或独立安全 HTTP 服务。
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  deleteTask,
  drainSessionQueue,
  enqueueSession,
  getDataDir,
  getTask,
  getDraftPath,
  listTasks,
  readDraft,
  readSettings,
  saveSettings,
  storeTask,
  writeDraft,
} from '../../scripts/lib/store.mjs';
import { renderTextToPngBase64 } from '../../scripts/lib/image.mjs';
import { conversationMeta, drainQueuedSessions, resolveAgent } from './lib/agent_state.mjs';
import { getDependencyWarnings } from './lib/deps.mjs';
import { getDoctrineStatus, setInject, syncDoctrine } from './lib/doctrine.mjs';
import { createStarGate } from './lib/star.mjs';
import { createUpdateChecker } from './lib/update.mjs';
import { startStaticServer } from './lib/static_server.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = resolve(HERE, '..', '..');
const INSTALL_ROOT = join(homedir(), '.gemini', 'config', 'plugins', 'helm-a');
const DATA_DIR = getDataDir();
const NO_STORE = { 'Cache-Control': 'no-store, max-age=0' };

const DOCTRINE_OPTS = { pluginRoot: PLUGIN_ROOT, installRoot: INSTALL_ROOT, dataDir: DATA_DIR };

function buildState(hasSidecar) {
  const settings = readSettings(DATA_DIR);
  const doctrine = getDoctrineStatus(DOCTRINE_OPTS);
  const tasks = listTasks(200, DATA_DIR);
  return {
    inject: doctrine.inject,
    doctrineSynced: doctrine.doctrineSynced,
    hasDoctrineSource: doctrine.hasSource,
    guardEnabled: settings.guardEnabled,
    submitMode: settings.submitMode,
    proxy: settings.proxy || '',
    warnings: getDependencyWarnings(),
    dataDir: DATA_DIR,
    draftPath: getDraftPath(DATA_DIR),
    taskCount: tasks.length,
    hasSidecar,
  };
}

function createRoutes({ app }) {
  const hasSidecar = Boolean(app);
  const loadPage = (file, contentType) => () => ({
    body: readFileSync(join(HERE, file), 'utf8'),
    contentType,
  });

  const pages = new Map([
    ['/', loadPage('index.html', 'text/html; charset=utf-8')],
    ['/full', loadPage('full.html', 'text/html; charset=utf-8')],
    ['/app.js', loadPage('app.js', 'application/javascript; charset=utf-8')],
    ['/full.js', loadPage('full.js', 'application/javascript; charset=utf-8')],
    ['/i18n.js', loadPage('i18n.js', 'application/javascript; charset=utf-8')],
    ['/theme.js', loadPage('theme.js', 'application/javascript; charset=utf-8')],
    ['/social.js', loadPage('social.js', 'application/javascript; charset=utf-8')],
    ['/styles.css', loadPage('styles.css', 'text/css; charset=utf-8')],
  ]);

  const apis = new Map();
  const api = (path, method, handler) => {
    if (!apis.has(path)) apis.set(path, new Map());
    apis.get(path).set(method, handler);
  };

  const getProxySetting = () => readSettings(DATA_DIR).proxy || undefined;
  const starGate = createStarGate({
    stateFile: join(DATA_DIR, 'star.json'),
    getProxy: getProxySetting,
  });
  const updateChecker = createUpdateChecker({
    pluginRoot: PLUGIN_ROOT,
    cacheFile: join(DATA_DIR, 'update-cache.json'),
    getProxy: getProxySetting,
  });

  api('/api/state', 'GET', () => buildState(hasSidecar));
  api('/api/settings', 'POST', (data) => {
    if (typeof data.inject === 'boolean') setInject(data.inject, DOCTRINE_OPTS);
    saveSettings({ guardEnabled: data.guardEnabled, submitMode: data.submitMode, proxy: data.proxy }, DATA_DIR);
    return buildState(hasSidecar);
  });
  api('/api/star', 'GET', () => starGate.status());
  api('/api/star/device', 'POST', (data) => starGate.startDevice({ force: data?.force === true }));
  api('/api/star/cancel', 'POST', () => starGate.cancel());
  api('/api/star/dismiss', 'POST', () => starGate.dismiss());
  api('/api/star/undismiss', 'POST', () => starGate.resetDismiss());
  api('/api/update', 'GET', () => updateChecker.check({ force: false }));
  api('/api/update/check', 'POST', (data) => updateChecker.check({ force: data?.force !== false }));
  api('/api/update/dismiss', 'POST', (data) => updateChecker.dismissVersion(String(data?.version || '')));
  api('/api/session', 'POST', async (data) => {
    const id = String(data?.conversationId || '').trim();
    if (id) enqueueSession(id, DATA_DIR);
    const agent = await resolveAgent(id, { app, dataDir: DATA_DIR });
    return { session: id, pojia: agent.pojia, ok: agent.ok, error: agent.error || undefined };
  });
  api('/api/task', 'GET', (data) => {
    const id = String(data?.id || '').trim().toLowerCase();
    const text = getTask(id, DATA_DIR);
    if (text == null) return { ok: false, error: 'task not found' };
    return { ok: true, id, token: `TASK:${id}`, text, size: Buffer.byteLength(text, 'utf8') };
  });
  api('/api/task', 'POST', (data) => {
    const text = String(data?.text ?? '');
    if (!text.trim()) return { ok: false, error: '先写点什么。' };
    const { id, token } = storeTask(text, DATA_DIR);
    return { ok: true, id, token, dataDir: DATA_DIR };
  });
  api('/api/tasks', 'GET', (data) => {
    const limit = Math.min(200, Math.max(1, Number.parseInt(data?.limit, 10) || 20));
    return { ok: true, dataDir: DATA_DIR, items: listTasks(limit, DATA_DIR) };
  });
  api('/api/task/delete', 'POST', (data) => {
    const deleted = deleteTask(String(data?.id || ''), DATA_DIR);
    return { ok: true, deleted };
  });
  api('/api/draft', 'GET', () => ({ ok: true, path: getDraftPath(DATA_DIR), text: readDraft({ dataDir: DATA_DIR }) }));
  api('/api/draft', 'POST', (data) => ({ ok: true, path: writeDraft(String(data?.text ?? ''), DATA_DIR) }));
  api('/api/image', 'POST', async (data) => {
    const toClipboard = data?.toClipboard === true;
    const base64 = await renderTextToPngBase64(String(data?.text ?? ''), { toClipboard });
    return { ok: true, base64, copied: toClipboard };
  });
  api('/api/meta', 'GET', (data) => conversationMeta(data?.session, { app }));

  return { pages, apis };
}

async function loadSidecarApp() {
  if (!process.env.ANTIGRAVITY_SIDECAR_WEB_PORT) return { app: null, SdkResponse: null };
  try {
    const sdk = await import('sidecar_sdk');
    return { app: new sdk.SidecarApp(), SdkResponse: sdk.Response };
  } catch (err) {
    if (err?.code !== 'ERR_MODULE_NOT_FOUND') {
      console.error('[helm-a] failed to load sidecar_sdk:', err);
    }
    return { app: null, SdkResponse: null };
  }
}

async function main() {
  try {
    syncDoctrine(DOCTRINE_OPTS);
  } catch (err) {
    console.error('[helm-a] doctrine sync warning:', err.message);
  }

  const { app, SdkResponse } = await loadSidecarApp();
  const { pages, apis } = createRoutes({ app });

  if (app) {
    for (const [path, loader] of pages.entries()) {
      app.page(path, () => {
        const { body, contentType } = loader();
        return new SdkResponse(body, { contentType, headers: NO_STORE });
      });
    }
    for (const [path, methodMap] of apis.entries()) {
      for (const [method, handler] of methodMap.entries()) {
        app.api(path, handler, method);
      }
    }
    await app.run();
    const timer = setInterval(() => {
      drainQueuedSessions(drainSessionQueue, { app, dataDir: DATA_DIR }).catch((err) => {
        console.error('[helm-a] queue drain error:', err.message);
      });
    }, 3000);
    timer.unref?.();
    return;
  }

  const port = Number.parseInt(process.argv[2] || process.env.PORT || '8765', 10);
  await startStaticServer({ port, pages, apis });
}

main().catch((err) => {
  console.error('[helm-a] fatal:', err);
  process.exit(1);
});
