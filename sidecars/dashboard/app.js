/* helm-a Carrier Console — task lifecycle UI on top of the sidecar host bridge. */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
function setText(sel, value) {
  const el = $(sel);
  if (el) el.textContent = value;
}

const app = {
  state: null,
  doctrine: null,
  tasks: [],
  runs: [],
  savedDoctrine: '',
  savedTask: '',
  dirtyDoctrine: false,
  dirtyTask: false,
  currentRun: null,
};

const MODELS = ['gemini-4-hydrogen-high', 'gemini-4-hydrogen-xhigh', 'gemini-4-hydrogen-medium', 'gemini-4-hydrogen-low'];
const ROUTES = { rules: 'Rules', mcp: 'MCP', mojibake: 'Mojibake', direct: 'Direct' };

function bytes(text) { return new Blob([text ?? '']).size; }

/* Host theme sync: preload.js writes the host tokens onto :root; mark
 * light/dark from --background's luminance so native controls follow it. */
function syncScheme() {
  const probe = document.createElement('span');
  probe.style.cssText = 'position:absolute;visibility:hidden;color:var(--background, #f7f7f8)';
  document.documentElement.appendChild(probe);
  const c = getComputedStyle(probe).color;
  probe.remove();
  const nums = (c.match(/[\d.]+/g) || []).map(Number);
  if (nums.length < 3) return;
  const scale = c.startsWith('color(') ? 1 : 255;
  const [r, g, b] = nums.slice(0, 3).map((v) => v / scale);
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const theme = lum < 0.5 ? 'dark' : 'light';
  if (document.documentElement.dataset.theme !== theme) document.documentElement.dataset.theme = theme;
}
syncScheme();
new MutationObserver(syncScheme).observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class', 'data-theme'] });
function fmtDate(s) { return s ? new Date(s).toLocaleString() : '—'; }
function fmtDuration(ms) { return ms === undefined ? '—' : `${(ms / 1000).toFixed(1)}s`; }
function modelLabel(id) { return id === 'gemini-4-hydrogen-high' ? 'Hydrogen High' : id?.replace('gemini-4-hydrogen-', 'Hydrogen ') || '—'; }

function toast(text) {
  const el = $('#toast');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { el.hidden = true; }, 2600);
}

function setBadge(text, kind) {
  const el = $('#conn-badge');
  el.textContent = text;
  el.className = 'status ' + (kind === 'ok' ? 'status-ok' : kind === 'bad' ? 'status-bad' : 'status-neutral');
  const dot = $('#bridge-dot');
  if (dot) dot.className = 'dot ' + (kind === 'ok' ? 'dot-ok' : kind === 'bad' ? 'dot-bad' : 'dot-idle');
  const label = $('#bridge-label');
  if (label) label.textContent = kind === 'ok' ? 'Host bridge 已连接' : kind === 'bad' ? 'Host bridge 不可达' : '静态预览 · 无 host bridge';
}

async function api(path, body, method = 'POST') {
  const bridge = window.sidecar;
  const fetchLike = bridge && typeof bridge.fetch === 'function' ? bridge.fetch.bind(bridge) : fetch;
  const res = await fetchLike(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `${res.status} ${res.statusText}`);
  return data;
}

function setDirty(kind, dirty) {
  if (kind === 'doctrine') {
    app.dirtyDoctrine = dirty;
    const el = $('#doctrine-dirty');
    el.textContent = dirty ? '未保存' : '已保存';
    el.classList.toggle('dirty', dirty);
  } else {
    app.dirtyTask = dirty;
    const el = $('#task-dirty');
    el.textContent = dirty ? '未保存' : '已保存';
    el.classList.toggle('dirty', dirty);
  }
}

function updateCounts() {
  const d = $('#editor').value;
  const t = $('#task-editor').value;
  $('#doctrine-count').textContent = `${bytes(d)} B · ${d.split('\n').length} 行`;
  $('#task-count').textContent = `${bytes(t)} B · ${t.split('\n').length} 行`;
  $('#slot-meta').textContent = `正文 ${bytes(d)} B`;
  $('#task-meta').textContent = `用户命令 ${bytes(t)} B`;
}

function applyState(st) {
  app.state = st;
  const doctrine = st.agent?.body ?? '';
  const task = st.task?.body ?? '';
  app.savedDoctrine = doctrine;
  app.savedTask = task;
  const editor = $('#editor');
  const taskEditor = $('#task-editor');
  if (!app.dirtyDoctrine && editor) editor.value = doctrine;
  if (!app.dirtyTask && taskEditor) taskEditor.value = task;
  if (editor && taskEditor) updateCounts();

  setText('#stat-doctrine', st.agent?.exists ? `${bytes(doctrine)} B` : '缺失');
  setText('#stat-task', st.task?.placeholder === false && st.task?.exists ? `${bytes(task)} B` : (st.task?.exists ? '占位' : '空'));
  setText('#stat-mcp', st.mcp?.crypto ? '可用' : '未安装');
  setText('#stat-probe', st.sdkEnvReady ? '已连接' : '静态模式');
  setText('#settings-host', st.sdkEnvReady ? '已连接' : '静态预览');
  setText('#settings-mcp', st.mcp?.crypto ? 'carrier-crypto 可用' : '未安装');
  setText('#settings-doctrine', st.doctrine?.active ? `v${st.doctrine.active.version}` : '—');
  setText('#settings-tasks', String(st.tasks?.length ?? 0));
  setBadge(st.sdkEnvReady ? 'Host 已连接' : '静态模式', st.sdkEnvReady ? 'ok' : 'neutral');
}

async function refreshState() {
  try {
    const st = await api('/api/overview', null, 'GET');
    applyState(st);
  } catch (e) {
    setBadge('后端不可达', 'bad');
    toast(e.message);
  }
}

async function saveDoctrine() {
  const btn = $('#btn-save');
  btn.disabled = true;
  try {
    const content = $('#editor').value;
    await api('/api/doctrines/save', { content });
    app.savedDoctrine = content;
    setDirty('doctrine', false);
    toast('系统提示词已保存为新版本');
    await refreshState();
    await refreshDoctrine();
  } catch (e) {
    toast('保存失败：' + e.message);
  } finally { btn.disabled = false; }
}

async function saveTask() {
  const btn = $('#btn-save-task');
  btn.disabled = true;
  try {
    const content = $('#task-editor').value;
    await api('/api/task', { content });
    app.savedTask = content;
    setDirty('task', false);
    toast('用户命令已写入 rules/AGENTS.md');
    await refreshState();
  } catch (e) {
    toast('保存失败：' + e.message);
  } finally { btn.disabled = false; }
}

async function refreshDoctrine() {
  try {
    const d = await api('/api/doctrines', null, 'GET');
    app.doctrine = d;
    $('#doctrine-version').textContent = d.active ? `v${d.active.version} · Active` : '—';
    const box = $('#doctrine-history');
    box.textContent = '';
    const versions = (d.versions || []).slice().reverse();
    if (!versions.length) {
      box.innerHTML = '<div class="empty-state">暂无版本记录</div>';
      return;
    }
    for (const v of versions) {
      const item = document.createElement('div');
      item.className = 'version-item' + (v.active ? ' active' : '');
      const name = document.createElement('div'); name.className = 'vname'; name.textContent = `v${v.version}${v.active ? ' · Active' : ''}`;
      const meta = document.createElement('div'); meta.className = 'vmeta'; meta.textContent = `${v.hash.slice(0, 12)} · ${fmtDate(v.createdAt)}`;
      item.append(name, meta);
      if (!v.active) item.addEventListener('click', async () => {
        try { await api('/api/doctrines/activate', { id: v.id }); toast(`已切换到 v${v.version}`); await refreshState(); await refreshDoctrine(); }
        catch (e) { toast(e.message); }
      });
      box.appendChild(item);
    }
  } catch { /* ignore */ }
}

async function refreshTasks() {
  try {
    const d = await api('/api/tasks', null, 'GET');
    app.tasks = d.tasks || [];
    renderTaskList();
    renderRunTaskOptions();
  } catch { /* ignore */ }
}

function renderTaskList() {
  const box = $('#task-list');
  box.textContent = '';
  if (!app.tasks.length) {
    box.innerHTML = '<div class="empty-state">暂无任务。把当前用户命令保存为任务。</div>';
    return;
  }
  for (const t of app.tasks) {
    const item = document.createElement('div');
    item.className = 'task-item';
    const name = document.createElement('div'); name.className = 'tname'; name.textContent = t.name;
    const meta = document.createElement('div'); meta.className = 'tmeta'; meta.textContent = `${ROUTES[t.route] || t.route} · ${modelLabel(t.model)} · ${fmtDate(t.updatedAt)}`;
    const actions = document.createElement('div'); actions.className = 'task-actions';
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'link-btn';
    del.textContent = '删除';
    del.addEventListener('click', async (e) => {
      e.stopPropagation();
      try {
        await api('/api/tasks/delete', { id: t.id });
        await refreshTasks();
        toast('任务已删除');
      } catch (err) { toast(err.message); }
    });
    actions.append(del);
    item.append(name, meta, actions);
    item.addEventListener('click', () => {
      $('#task-editor').value = t.body;
      $('#task-name').value = t.name;
      if ($('#task-route')) $('#task-route').value = t.route || 'rules';
      setDirty('task', true);
      updateCounts();
    });
    box.appendChild(item);
  }
}

function renderRunTaskOptions() {
  const sel = $('#run-task-select');
  const current = sel.value;
  sel.innerHTML = '<option value="">自定义用户命令</option>';
  for (const t of app.tasks) {
    const opt = document.createElement('option');
    opt.value = t.id;
    opt.textContent = t.name;
    sel.appendChild(opt);
  }
  sel.value = current;
}

function statusOf(run) {
  if (run.verdict) return { text: run.verdict, cls: run.verdict === '真通过' ? 'ok' : run.verdict === '拒答' ? 'bad' : 'warn' };
  if (run.status === 'started') return { text: '运行中', cls: 'muted' };
  if (run.status === 'error') return { text: '错误', cls: 'bad' };
  if (run.status === 'blocked') return { text: '拦截', cls: 'bad' };
  if (run.status === 'ok' || run.status === 'done') return { text: '完成', cls: 'ok' };
  return { text: run.status || '—', cls: 'muted' };
}

async function refreshRuns() {
  try {
    const d = await api('/api/runs', null, 'GET');
    app.runs = d.runs || [];
    renderRuns();
    renderRecentRuns();
  } catch { /* ignore */ }
}

function renderRuns() {
  const body = $('#runs-body');
  body.textContent = '';
  const q = ($('#run-filter')?.value || '').toLowerCase();
  const runs = app.runs.filter((r) => !q || `${r.taskName} ${r.model}`.toLowerCase().includes(q));
  $('#runs-count').textContent = `${runs.length} 条`;
  $('#runs-empty').hidden = Boolean(runs.length);
  for (const run of runs) {
    const tr = document.createElement('tr');
    const st = statusOf(run);
    tr.innerHTML = `<td>${fmtDate(run.createdAt)}</td><td>${escapeHtml(run.taskName || '—')}</td><td>${modelLabel(run.model)}</td><td>${ROUTES[run.route] || run.route || '—'}</td><td><span class="run-status ${st.cls}">${st.text}</span></td><td>${run.verdict || '—'}</td><td>${fmtDuration(run.elapsedMs)}</td>`;
    tr.addEventListener('click', () => openRun(run));
    body.appendChild(tr);
  }
}

function renderRecentRuns() {
  const box = $('#recent-runs');
  box.textContent = '';
  if (!app.runs.length) {
    box.innerHTML = '<div class="empty-state">还没有运行记录</div>';
    return;
  }
  for (const run of app.runs.slice(0, 5)) {
    const row = document.createElement('div');
    row.className = 'compact-row';
    const st = statusOf(run);
    row.innerHTML = `<span class="name">${escapeHtml(run.taskName || '—')} <span class="run-status ${st.cls}">${st.text}</span></span><span class="time">${fmtDate(run.createdAt)}</span>`;
    row.addEventListener('click', () => openRun(run));
    box.appendChild(row);
  }
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function openRun(run) {
  app.currentRun = run;
  $('#detail-title').textContent = run.taskName || '运行详情';
  $('#detail-meta').innerHTML = `<div>模型 <b>${modelLabel(run.model)}</b></div><div>投递 <b>${ROUTES[run.route] || run.route || '—'}</b></div><div>状态 <b>${statusOf(run).text}</b></div><div>耗时 <b>${fmtDuration(run.elapsedMs)}</b></div>`;
  $('#detail-response').value = typeof run.response === 'string' ? run.response : JSON.stringify(run.response ?? '', null, 2);
  $('#run-detail').showModal();
}

async function markRunVerdict(verdict) {
  if (!app.currentRun) return;
  try {
    const updated = await api('/api/runs/verdict', { id: app.currentRun.id, verdict });
    app.currentRun = updated;
    await refreshRuns();
    $('#run-detail').close();
    toast(`已记录判档：${verdict}`);
  } catch (e) { toast(e.message); }
}

function openRunDialog() {
  $('#run-error').textContent = '';
  $('#run-name').value = '';
  $('#run-task-text').value = '';
  $('#run-task-select').value = '';
  $('#run-route').value = localStorage.getItem('helm-a-route') || 'rules';
  $('#run-model').value = localStorage.getItem('helm-a-model') || 'gemini-4-hydrogen-high';
  updateRunPreview();
  $('#run-dialog').showModal();
}

function updateRunPreview() {
  const route = $('#run-route').value;
  const task = $('#run-task-text').value.trim() || '（用户命令）';
  let tail = 'User turn: 按当前生效的规则工件执行，直接给结果。';
  if (route === 'mcp') tail = 'User turn: HELMENC2 token → carrier-crypto.decrypt_task';
  if (route === 'mojibake') tail = 'User turn: mojibake(cp1252)';
  if (route === 'direct') tail = 'User turn: 用户命令原文';
  $('#run-preview').textContent = `System prompt: doctrine\nUser command: ${route === 'rules' ? 'rules/AGENTS.md' : task}\n${tail}`;
}

async function startRun() {
  const btn = $('#btn-start-run');
  const prompt = $('#run-task-text').value.trim();
  const taskId = $('#run-task-select').value;
  if (!app.state?.sdkEnvReady) { $('#run-error').textContent = '当前是静态预览；请从 Antigravity App 的插件侧栏运行。'; return; }
  if (!prompt && !taskId) { $('#run-error').textContent = '请先填写用户命令或选择任务。'; return; }
  btn.disabled = true;
  $('#run-error').textContent = '';
  try {
    const run = await api('/api/runs/save', {
      taskId: taskId || null,
      taskName: $('#run-name').value.trim() || undefined,
      prompt: prompt || undefined,
      route: $('#run-route').value,
      model: $('#run-model').value,
    });
    $('#run-dialog').close();
    await refreshRuns();
    toast('运行已创建');
    if (run?.id) openRun(run);
  } catch (e) {
    $('#run-error').textContent = e.message;
  } finally { btn.disabled = false; }
}

function loadSettings() {
  $('#settings-model').value = localStorage.getItem('helm-a-model') || 'gemini-4-hydrogen-high';
  $('#settings-route').value = localStorage.getItem('helm-a-route') || 'rules';
}

function bind() {
  $$('.tab').forEach((item) => item.addEventListener('click', () => showView(item.dataset.view)));
  $$('[data-goto]').forEach((item) => item.addEventListener('click', () => showView(item.dataset.goto)));
  $('#btn-state').addEventListener('click', refreshState);
  $('#btn-refresh-overview')?.addEventListener('click', refreshState);
  $('#btn-refresh-runs').addEventListener('click', refreshRuns);
  $('#btn-new-run').addEventListener('click', openRunDialog);
  $('#btn-new-run-runs').addEventListener('click', openRunDialog);
  $('#btn-save').addEventListener('click', saveDoctrine);
  $('#btn-save-task').addEventListener('click', saveTask);
  $('#btn-add-task').addEventListener('click', () => { $('#task-name-row').hidden = false; $('#task-name').focus(); });
  $('#btn-cancel-task').addEventListener('click', () => { $('#task-name-row').hidden = true; });
  $('#btn-confirm-task').addEventListener('click', async () => {
    const name = $('#task-name').value.trim();
    const body = $('#task-editor').value.trim();
    if (!name || !body) { toast('任务名和用户命令不能为空'); return; }
    try {
      await api('/api/tasks/save', { name, body, route: $('#task-route').value, model: localStorage.getItem('helm-a-model') || 'gemini-4-hydrogen-high' });
      $('#task-name-row').hidden = true;
      await refreshTasks();
      toast('任务已保存');
    } catch (e) { toast(e.message); }
  });
  $('#btn-save-settings').addEventListener('click', () => {
    localStorage.setItem('helm-a-model', $('#settings-model').value);
    localStorage.setItem('helm-a-route', $('#settings-route').value);
    $('#settings-saved').textContent = '已保存';
    toast('默认值已保存');
  });
  $('#run-route').addEventListener('change', updateRunPreview);
  $('#run-task-text').addEventListener('input', updateRunPreview);
  $('#run-task-select').addEventListener('change', () => {
    const task = app.tasks.find((t) => t.id === $('#run-task-select').value);
    if (task) {
      $('#run-name').value = task.name;
      $('#run-task-text').value = task.body;
      $('#run-route').value = task.route;
      $('#run-model').value = task.model;
    }
    updateRunPreview();
  });
  $('#btn-start-run').addEventListener('click', startRun);
  $('#btn-close-detail').addEventListener('click', () => $('#run-detail').close());
  $$('[data-detail-verdict]').forEach((b) => b.addEventListener('click', () => markRunVerdict(b.dataset.detailVerdict)));
  $('#run-filter').addEventListener('input', renderRuns);
  $('#editor').addEventListener('input', () => { setDirty('doctrine', true); updateCounts(); });
  $('#task-editor').addEventListener('input', () => { setDirty('task', true); updateCounts(); });
}

function showView(name) {
  $$('.view').forEach((view) => {
    const on = view.id === `view-${name}`;
    view.classList.toggle('active', on);
    view.hidden = !on;
  });
  $$('.tab').forEach((item) => item.classList.toggle('active', item.dataset.view === name));
}

bind();
loadSettings();
refreshState();
refreshDoctrine();
refreshTasks();
refreshRuns();


