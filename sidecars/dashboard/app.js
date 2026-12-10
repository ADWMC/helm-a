// helm-a 设置面板：选交付方式，回答显示在下方。
// 不存任务、不发消息、不做调试——那些是开发者的事。

const $ = (sel) => document.querySelector(sel);

const state = { mode: '', modes: [], session: '' };

const MODE_HINT = {
  chat: '回答直接显示在聊天里。最方便，但最容易被拦下。',
  file: '回答显示在这个面板里。不容易被拦。',
  coded: '回答编码后送到这个面板，最不容易被拦。面板会自动还原。',
};

// 面板只显示属于自己会话的交付物。没有会话 id（静态模式）时不显示任何
// 交付物——宁可看不到，不可显示另一个会话的回答。
function ownSession() {
  const bridge = window.sidecar;
  const id = bridge && typeof bridge.conversationId === 'string' ? bridge.conversationId : '';
  return id.trim();
}

// 宿主模式下 SDK 对非 GET 请求校验 token，裸 fetch 会 401。
// 必须走 window.sidecar.fetch（它带 X-Sidecar-Token）；静态模式没有这个桥，
// 退回普通 fetch。
async function call(path, body) {
  const bridge = window.sidecar;
  const fetchLike = bridge && typeof bridge.fetch === 'function'
    ? bridge.fetch.bind(bridge)
    : fetch;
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

function renderModes() {
  const box = $('#modes');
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
        showError(err.message);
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

function renderSync() {
  const el = $('#sync');
  el.hidden = state.synced;
  el.textContent = '设置没有同步到插件实际加载的位置，可能不生效。重新安装插件可以修复。';
}

function apply(data) {
  state.mode = data.mode;
  state.modes = data.modes;
  state.synced = data.synced;
  state.tokenize = Boolean(data.tokenize);
  renderModes();
  renderSync();
  renderTokenize();
  $('#answer-block').hidden = state.mode === 'chat';
}

function renderTokenize() {
  const box = $('#tokenize');
  const label = $('#tokenize-label');
  if (!box || !label) return;
  box.checked = state.tokenize;
  label.textContent = state.tokenize ? '已开启' : '已关闭';
  label.classList.toggle('on', state.tokenize);
}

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

    // 半成品：有工作记录但之后没有 deliver，说明这一轮被打断了。
    const cut = $('#work-cut');
    if (cut) {
      cut.hidden = data.state !== 'cut';
    }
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
    if (stale) stale.hidden = true;
    empty.hidden = false;
    empty.textContent = '这个面板没有会话信息，无法确认哪份回答属于这里。请在 Antigravity 的侧栏里打开本面板。';
    return;
  }

  try {
    const data = await call(`/api/output?session=${encodeURIComponent(state.session)}`);
    if (data.error) {
      out.hidden = true;
      if (stale) stale.hidden = true;
      empty.hidden = false;
      empty.textContent = data.error;
      return;
    }
    if (!data.exists || !data.text) {
      out.hidden = true;
      if (stale) stale.hidden = true;
      empty.hidden = false;
      empty.textContent = '这个会话还没有回答。在聊天框提个需求，回答会出现在这里。';
      return;
    }
    empty.hidden = true;
    out.textContent = data.text;
    out.hidden = false;
    // 交付验证：用户后来又提了需求，这份是上一轮的回答。
    if (stale) stale.hidden = !data.stale;
  } catch (err) {
    showError(`读取回答失败：${err.message}`);
  }
}

$('#refresh').addEventListener('click', () => {
  loadAnswer();
  loadWork();
});

const tokenizeBox = $('#tokenize');
if (tokenizeBox) {
  tokenizeBox.addEventListener('change', async () => {
    showError('');
    try {
      apply(await call('/api/tokenize', { enabled: tokenizeBox.checked }));
    } catch (err) {
      showError(`切换失败：${err.message}`);
      await load();
    }
  });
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
