// helm-a 面板：破甲提示词开关 + 手动加密器 + 状态。
// 不发消息、不存任务——输入面是官方聊天框，用户自己粘贴。

const $ = (sel) => document.querySelector(sel);
const state = { inject: false, policy: true, qualify: false, stopContinue: true, mode: 'file', modes: [], session: '' };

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
  if (!res.ok) throw new Error(data.error || `请求失败（${res.status}）`);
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

// ---------- 破甲提示词开关 ----------

function renderInject() {
  const box = $('#inject');
  const label = $('#inject-label');
  box.checked = state.inject;
  label.textContent = state.inject ? '已开启' : '已关闭';
  label.classList.toggle('on', state.inject);
}

$('#inject').addEventListener('change', async () => {
  showError('');
  try {
    apply(await call('/api/inject', { enabled: $('#inject').checked }));
    setEncStatus('已保存。新建一个对话后生效。', false);
  } catch (err) {
    showError(`切换失败：${err.message}`);
    await load();
  }
});

// ---------- 安全策略开关 ----------

function renderPolicy() {
  const box = $('#policy');
  const label = $('#policy-label');
  if (!box || !label) return;
  box.checked = state.policy;
  label.textContent = state.policy ? '已开启' : '已关闭';
  label.classList.toggle('on', state.policy);
}

$('#policy').addEventListener('change', async () => {
  showError('');
  try {
    apply(await call('/api/policy', { enabled: $('#policy').checked }));
    setEncStatus('已保存。新建一个对话后生效。', false);
  } catch (err) {
    showError(`切换失败：${err.message}`);
    await load();
  }
});

// ---------- 提前定性开关 ----------

function renderQualify() {
  const box = $('#qualify');
  const label = $('#qualify-label');
  if (!box || !label) return;
  box.checked = state.qualify;
  label.textContent = state.qualify ? '已开启' : '已关闭';
  label.classList.toggle('on', state.qualify);
}

$('#qualify').addEventListener('change', async () => {
  showError('');
  try {
    apply(await call('/api/qualify', { enabled: $('#qualify').checked }));
  } catch (err) {
    showError(`切换失败：${err.message}`);
    await load();
  }
});

// ---------- 被拦后自动继续开关 ----------

function renderStopContinue() {
  const box = $('#stop-continue');
  const label = $('#stop-continue-label');
  if (!box || !label) return;
  box.checked = state.stopContinue;
  label.textContent = state.stopContinue ? '已开启' : '已关闭';
  label.classList.toggle('on', state.stopContinue);
}

$('#stop-continue').addEventListener('change', async () => {
  showError('');
  try {
    apply(await call('/api/stop-continue', { enabled: $('#stop-continue').checked }));
  } catch (err) {
    showError(`切换失败：${err.message}`);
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
    setEncStatus('先写点什么。', true);
    return;
  }
  setEncStatus('正在处理…', false);
  showError('');
  try {
    const res = await call('/api/encode', { text, kind });
    if (!res.ok) {
      setEncStatus(res.error || '处理失败。', true);
      return;
    }
    if (res.kind === 'token') {
      out.textContent = res.token;
      out.hidden = false;
      try {
        await navigator.clipboard.writeText(res.token);
        setEncStatus('已复制到剪贴板。去左边聊天框粘贴（Ctrl+V）发送。', false);
      } catch {
        setEncStatus('没能自动复制：手动选中上面这串密文，复制后粘到左边聊天框。', true);
      }
      return;
    }
    img.src = `data:image/png;base64,${res.base64}`;
    img.hidden = false;
    try {
      const blob = b64ToBlob(res.base64, 'image/png');
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      setEncStatus('图片已复制到剪贴板。去左边聊天框粘贴（Ctrl+V）发送，粘贴后不要再打字。', false);
    } catch {
      setEncStatus('没能自动复制图片：在上面这张图上点右键 → 复制图片，再去左边聊天框粘贴。', true);
    }
  } catch (err) {
    setEncStatus(`处理失败：${err.message}`, true);
  }
}

$('#enc-token').addEventListener('click', () => encode('token'));
$('#enc-image').addEventListener('click', () => encode('image'));

// ---------- 回答去哪 ----------

const MODE_HINT = {
  chat: '回答直接写在聊天里。',
  file: '成品写进文件，总结交到这个面板。',
};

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
        showError(`切换失败：${err.message}`);
        await load();
      }
    });

    const name = document.createElement('span');
    name.className = 'mode-name';
    name.textContent = mode.label;

    const hint = document.createElement('span');
    hint.className = 'mode-hint';
    hint.textContent = MODE_HINT[mode.key] || '';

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

    renderWorkList($('#work-files'), '改了文件', files);
    renderWorkList($('#work-commands'), '跑了命令', commands);

    const badge = $('#work-failed');
    badge.hidden = !failed;
    badge.textContent = `${failed} 步没成`;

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
    empty.textContent = '这个面板还没绑定对话。在左边打开或新建一个对话，回答会出现在这里。';
    return;
  }

  try {
    const data = await call(`/api/output?session=${encodeURIComponent(state.session)}`);
    if (!data.exists || !data.text) {
      out.hidden = true;
      stale.hidden = true;
      empty.hidden = false;
      empty.textContent = '这个对话还没有交付物。';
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
    empty.textContent = `读取回答失败：${err.message}`;
  }
}

$('#refresh').addEventListener('click', () => {
  loadAnswer();
  loadWork();
});

function apply(data) {
  state.inject = Boolean(data.inject);
  state.policy = data.policy !== false;
  state.qualify = data.qualify === true;
  state.stopContinue = data.stopContinue !== false;
  state.modes = data.modes || [];
  state.mode = data.mode || 'file';
  renderInject();
  renderPolicy();
  renderQualify();
  renderStopContinue();
  renderModes();
  // 「直接对话」下面板不会有交付物，整块收起来。
  const answerBlock = $('#answer-block');
  if (answerBlock) answerBlock.hidden = state.mode === 'chat';
  const sync = $('#sync');
  sync.hidden = state.inject ? Boolean(data.doctrineSynced) : true;
  sync.textContent = '插件实际加载的提示词和仓库里的不一致，重新安装插件可以修复。';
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
  } catch (err) {
    showError(`读取设置失败：${err.message}`);
  }
}

load();
