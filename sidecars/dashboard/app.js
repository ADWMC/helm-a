// helm-a 面板：破甲提示词开关 + 回答去哪 + 手动加密器 + 状态。
// 不发消息、不存任务——输入面是官方聊天框，用户自己粘贴。
// 文案走 i18n.js（window.HELM_I18N），静态文案由 index.html 的 data-i18n 驱动。

const $ = (sel) => document.querySelector(sel);
const I18N = window.HELM_I18N;
const t = I18N.t;
const state = { inject: false, stopContinue: true, mode: 'file', modes: [], session: '', pojia: null };

function ownSession() {
  const bridge = window.sidecar;
  const id = bridge && typeof bridge.conversationId === 'string' ? bridge.conversationId : '';
  return id.trim();
}

// 宿主模式下 SDK 对非 GET 请求校验 token，裸 fetch 会 401。
// 必须走 window.sidecar.fetch（它带 X-Sidecar-Token）；静态模式退回普通 fetch。
async function call(path, body) {
  const bridge = window.sidecar;
  const fetchLike = bridge && typeof bridge.fetch === 'function' ? bridge.fetch.bind(bridge) : fetch;
  const res = await fetchLike(path, body === undefined ? undefined : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || t('error.requestFailed', { status: res.status }));
  return data;
}

function showError(message) {
  const el = $('#error');
  el.textContent = message || '';
  el.hidden = !message;
}

function setEncStatus(text, bad) {
  const el = $('#enc-status');
  el.hidden = !text;
  el.textContent = text || '';
  el.classList.toggle('cut', Boolean(bad));
}

function warningText(warning) {
  if (typeof warning === 'string') return warning;
  const key = 'warn.' + warning.code;
  const localized = t(key);
  return localized === key ? (warning.text || warning.code) : localized;
}

// ---------- 破甲提示词开关 ----------

function renderInject() {
  const box = $('#inject');
  const label = $('#inject-label');
  box.checked = state.inject;
  label.textContent = state.inject ? t('switch.on') : t('switch.off');
  label.classList.toggle('on', state.inject);
}

$('#inject').addEventListener('change', async () => {
  showError('');
  try {
    apply(await call('/api/inject', { enabled: $('#inject').checked }));
  } catch (err) {
    showError(t('error.switchFailed', { msg: err.message }));
    await load();
  }
});

// ---------- 被拦后自动继续开关 ----------

function renderStopContinue() {
  const box = $('#stop-continue');
  const label = $('#stop-continue-label');
  if (!box || !label) return;
  box.checked = state.stopContinue;
  label.textContent = state.stopContinue ? t('switch.on') : t('switch.off');
  label.classList.toggle('on', state.stopContinue);
}

$('#stop-continue').addEventListener('change', async () => {
  showError('');
  try {
    apply(await call('/api/stop-continue', { enabled: $('#stop-continue').checked }));
  } catch (err) {
    showError(t('error.switchFailed', { msg: err.message }));
    await load();
  }
});

// ---------- 手动加密器 ----------

function b64ToBlob(b64, type) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

async function encode(kind) {
  const text = $('#enc-text').value;
  const out = $('#enc-out');
  const img = $('#enc-img');
  out.hidden = true;
  img.hidden = true;
  if (!text.trim()) {
    setEncStatus(t('enc.empty'), true);
    return;
  }
  setEncStatus(t('enc.working'), false);
  showError('');
  try {
    const res = await call('/api/encode', { text, kind, session: state.session });
    if (!res.ok) {
      setEncStatus(res.error || t('enc.failed'), true);
      return;
    }
    if (res.kind === 'token') {
      out.textContent = res.token;
      out.hidden = false;
      try {
        await navigator.clipboard.writeText(res.token);
        setEncStatus(t('enc.copiedToken'), false);
      } catch {
        setEncStatus(t('enc.copyFailedToken'), true);
      }
      return;
    }
    img.src = `data:image/png;base64,${res.base64}`;
    img.hidden = false;
    try {
      const blob = b64ToBlob(res.base64, 'image/png');
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      setEncStatus(t('enc.copiedImage'), false);
    } catch {
      setEncStatus(t('enc.copyFailedImage'), true);
    }
  } catch (err) {
    setEncStatus(t('enc.failedWith', { msg: err.message }), true);
  }
}

$('#enc-token').addEventListener('click', () => encode('token'));
$('#enc-image').addEventListener('click', () => encode('image'));

// ---------- 回答去哪 ----------

function renderModes() {
  const box = $('#modes');
  if (!box) return;
  box.textContent = '';
  for (const mode of state.modes) {
    const label = document.createElement('label');
    label.className = 'mode' + (mode.key === state.mode ? ' on' : '');

    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'mode';
    input.value = mode.key;
    input.checked = mode.key === state.mode;
    input.addEventListener('change', async () => {
      state.mode = mode.key;
      renderModes();
      showError('');
      try {
        apply(await call('/api/mode', { mode: mode.key }));
        loadAnswer();
      } catch (err) {
        showError(t('error.switchFailed', { msg: err.message }));
        await load();
      }
    });

    const name = document.createElement('span');
    name.className = 'mode-name';
    const nameKey = 'mode.' + mode.key;
    const localized = t(nameKey);
    name.textContent = localized === nameKey ? mode.label : localized;

    const hint = document.createElement('span');
    hint.className = 'mode-hint';
    const hintKey = nameKey + '.hint';
    const localizedHint = t(hintKey);
    hint.textContent = localizedHint === hintKey ? '' : localizedHint;

    label.append(input, name, hint);
    box.append(label);
  }
}

// ---------- 状态 ----------

function renderWorkList(el, title, items) {
  if (!items.length) {
    el.hidden = true;
    el.textContent = '';
    return;
  }
  el.hidden = false;
  el.textContent = '';
  const head = document.createElement('div');
  head.className = 'work-head';
  head.textContent = `${title} ${items.length}`;
  el.append(head);
  for (const item of items) {
    const row = document.createElement('div');
    row.className = 'work-row' + (item.ok ? '' : ' bad');
    const mark = document.createElement('span');
    mark.className = 'work-mark';
    mark.textContent = item.ok ? '✓' : '✗';
    const what = document.createElement('span');
    what.className = 'work-what';
    what.textContent = item.what;
    row.append(mark, what);
    if (!item.ok && item.error) {
      const err = document.createElement('span');
      err.className = 'work-err';
      err.textContent = item.error;
      row.append(err);
    }
    el.append(row);
  }
}

async function loadWork() {
  const block = $('#work-block');
  if (!state.session) {
    block.hidden = true;
    return;
  }
  try {
    const data = await call(`/api/work?session=${encodeURIComponent(state.session)}`);
    const files = data.files || [];
    const commands = data.commands || [];
    const failed = data.failed || 0;
    block.hidden = !files.length && !commands.length;

    renderWorkList($('#work-files'), t('work.files'), files);
    renderWorkList($('#work-commands'), t('work.commands'), commands);

    const badge = $('#work-failed');
    badge.hidden = !failed;
    badge.textContent = t('work.failed', { n: failed });

    $('#work-cut').hidden = data.state !== 'cut';
  } catch {
    block.hidden = true;
  }
}

async function loadAnswer() {
  if (state.mode === 'chat') return;
  const empty = $('#answer-empty');
  const out = $('#answer');
  const stale = $('#answer-stale');

  if (!state.session) {
    out.hidden = true;
    stale.hidden = true;
    empty.hidden = false;
    empty.textContent = t('answer.noSession');
    return;
  }

  try {
    const data = await call(`/api/output?session=${encodeURIComponent(state.session)}`);
    if (!data.exists || !data.text) {
      out.hidden = true;
      stale.hidden = true;
      empty.hidden = false;
      empty.textContent = t('answer.noDeliver');
      return;
    }
    empty.hidden = true;
    out.textContent = data.text;
    out.hidden = false;
    stale.hidden = !data.stale;
  } catch (err) {
    out.hidden = true;
    stale.hidden = true;
    empty.hidden = false;
    empty.textContent = t('answer.readFailed', { msg: err.message });
  }
}

$('#refresh').addEventListener('click', () => {
  loadAnswer();
  loadWork();
});

function apply(data) {
  state.inject = Boolean(data.inject);
  state.stopContinue = data.stopContinue !== false;
  state.modes = data.modes || [];
  state.mode = data.mode || 'file';
  renderInject();
  renderStopContinue();
  renderModes();
  // 「直接对话」下面板不会有交付物，整块收起来。
  const answerBlock = $('#answer-block');
  if (answerBlock) answerBlock.hidden = state.mode === 'chat';
  const sync = $('#sync');
  sync.hidden = state.inject ? Boolean(data.doctrineSynced) : true;
  sync.textContent = t('sync.mismatch');
  // 依赖缺失必须看得见：缺 python 时明文拦截静默失效。
  const deps = $('#deps-warning');
  if (deps) {
    const list = (data.warnings || []).map(warningText);
    deps.hidden = !list.length;
    deps.textContent = list.join(' / ');
  }
}

async function registerSession() {
  const id = ownSession();
  if (!id) {
    state.session = '';
    return;
  }
  try {
    const data = await call('/api/session', { conversationId: id });
    state.session = data.session || '';
    state.pojia = data.pojia === true;
    const warn = $('#agent-warning');
    if (warn) {
      const off = Boolean(state.session) && state.pojia === false;
      warn.hidden = !off;
      warn.textContent = off ? t('warn.agent') : '';
    }
  } catch {
    state.session = '';
  }
}

async function load() {
  try {
    apply(await call('/api/state'));
    showError('');
    await registerSession();
    loadAnswer();
    loadWork();
    loadUpdate();
    loadStar();
  } catch (err) {
    showError(t('error.loadFailed', { msg: err.message }));
  }
}

// ---------- 更新检查 / Star 校验 ----------

const INSTALL_COMMAND = 'agy plugin install https://github.com/ADWMC/helm-a';
let starData = null;
let updateData = null;
let starTimer = null;

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function setTabTitle() {
  const ui = window.sidecar && window.sidecar.ui;
  if (!ui || typeof ui.setTabTitle !== 'function') return;
  let title = 'helm-a';
  if (updateData && updateData.updateAvailable && !updateData.dismissed) title = `helm-a · ${t('update.badge')}`;
  else if (starData && !starData.starred && !starData.dismissed) title = 'helm-a ★';
  ui.setTabTitle(title);
}

function renderUpdate(data) {
  updateData = data;
  const card = $('#update-card');
  if (!card) return;
  const show = Boolean(data && data.updateAvailable && !data.dismissed);
  card.hidden = !show;
  if (show) {
    $('#update-body').textContent = t('update.body', { current: data.currentVersion, latest: data.latestVersion });
  }
  setTabTitle();
}

function renderStar(data) {
  starData = data;
  const card = $('#star-card');
  if (!card) return;
  const done = Boolean(data && (data.starred || data.dismissed));
  card.hidden = done;
  if (done) {
    setTabTitle();
    return;
  }
  const note = $('#star-note');
  const codeRow = $('#star-code-row');
  const device = data.device && data.device.active ? data.device : null;
  codeRow.hidden = !device;
  if (device) $('#star-code').textContent = device.userCode;
  $('#star-device').hidden = Boolean(device);

  let text = '';
  if (data.error) text = data.error;
  else if (device) text = `${t('star.pending')} ${device.verificationUri}`;
  else if (data.checkedAt && !data.starred) text = t('star.notYet');
  note.hidden = !text;
  note.textContent = text;
  setTabTitle();
}

async function loadUpdate() {
  try {
    renderUpdate(await call('/api/update'));
  } catch {
    // 查不到就不显示，不打扰。
  }
}

async function loadStar() {
  try {
    const data = await call('/api/star');
    renderStar(data);
    if (starTimer) {
      clearInterval(starTimer);
      starTimer = null;
    }
    // 只有设备流在跑的时候才轮询。
    if (data && data.device && data.device.active) starTimer = setInterval(loadStar, 5000);
  } catch {
    // 查不到就不显示，不打扰。
  }
}

async function starAction(path) {
  try {
    renderStar(await call(path, {}));
    await loadStar();
  } catch (err) {
    showError(t('error.switchFailed', { msg: err.message }));
  }
}

$('#star-device').addEventListener('click', () => starAction('/api/star/device'));

$('#star-copy-code').addEventListener('click', async () => {
  const code = (starData && starData.device && starData.device.userCode) || '';
  if (!code) return;
  const ok = await copyText(code);
  const note = $('#star-note');
  note.hidden = false;
  note.textContent = ok ? t('star.copied') : `${t('star.copyFailed')} ${code}`;
});

$('#star-repo').addEventListener('click', async () => {
  const url = (starData && starData.repoUrl) || 'https://github.com/ADWMC/helm-a';
  const ok = await copyText(url);
  const note = $('#star-note');
  note.hidden = false;
  note.textContent = ok ? `${t('star.copied')} ${url}` : `${t('star.copyFailed')} ${url}`;
});

$('#star-verify').addEventListener('click', async () => {
  const button = $('#star-verify');
  button.disabled = true;
  const note = $('#star-note');
  note.hidden = false;
  note.textContent = t('star.checking');
  await starAction('/api/star/verify');
  button.disabled = false;
});
$('#star-skip').addEventListener('click', () => starAction('/api/star/dismiss'));

$('#update-copy').addEventListener('click', async () => {
  const ok = await copyText(INSTALL_COMMAND);
  const body = $('#update-body');
  body.textContent = ok ? `${t('star.copied')} ${INSTALL_COMMAND}` : `${t('star.copyFailed')} ${INSTALL_COMMAND}`;
});

$('#update-notes').addEventListener('click', async () => {
  const url = (updateData && updateData.changelogUrl) || 'https://github.com/ADWMC/helm-a/blob/main/CHANGELOG.md';
  const ok = await copyText(url);
  const body = $('#update-body');
  body.textContent = ok ? `${t('star.copied')} ${url}` : `${t('star.copyFailed')} ${url}`;
});

$('#update-dismiss').addEventListener('click', async () => {
  try {
    renderUpdate(await call('/api/update/dismiss', { version: updateData ? updateData.latestVersion : '' }));
  } catch (err) {
    showError(t('error.switchFailed', { msg: err.message }));
  }
});

// ---------- 语言 ----------

const langToggle = $('#lang-toggle');
if (langToggle) langToggle.addEventListener('click', () => I18N.toggle());

window.addEventListener('helm-a-lang', () => {
  if (updateData) renderUpdate(updateData);
  if (starData) renderStar(starData);
  renderInject();
  renderStopContinue();
  renderModes();
  loadAnswer();
  loadWork();
});

I18N.apply(document);
load();
