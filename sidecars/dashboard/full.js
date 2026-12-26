// helm-a SIDEBAR 管理视图：草稿文件编辑、最近任务筛选/全文/删除、全局设置与免弹窗/CLI 快捷复制。
(() => {
  const { t, apply } = window.HELM_I18N;
  const $ = (id) => document.getElementById(id);
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const PAGE_SIZE = 50;
  const BACKEND_MAX_TASKS = 200;

  let currentState = {
    inject: null,
    doctrineSynced: null,
    hasDoctrineSource: null,
    guardEnabled: true,
    submitMode: 'send',
    warnings: [],
    dataDir: '',
    draftPath: '',
    taskCount: null,
    hasSidecar: false,
  };
  let tasksCache = [];
  let loadedLimit = PAGE_SIZE;
  let bannersExpanded = false;
  let settingsSeq = 0;
  let tasksLoadSeq = 0;
  const fullTextCache = new Map();
  const expandedIds = new Set();

  function icon(name) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS(SVG_NS, 'use');
    use.setAttribute('href', `#${name}`);
    svg.appendChild(use);
    return svg;
  }

  function metaToken() {
    return document.querySelector('meta[name="helm-a-token"]')?.getAttribute('content') || '';
  }

  async function api(path, { method = 'GET', body } = {}) {
    const opts = { method };
    if (body !== undefined) opts.body = JSON.stringify(body);
    let res;
    if (window.sidecar && typeof window.sidecar.fetch === 'function') {
      res = await window.sidecar.fetch(path, opts);
    } else {
      const headers = { 'Content-Type': 'application/json' };
      const tok = metaToken();
      if (tok) headers['X-Sidecar-Token'] = tok;
      res = await fetch(path, { ...opts, headers });
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch { /* fallback */ }
    try {
      const el = document.createElement('textarea');
      el.value = text;
      el.style.position = 'fixed';
      el.style.opacity = '0';
      document.body.appendChild(el);
      el.select();
      const ok = document.execCommand('copy');
      el.remove();
      return ok;
    } catch {
      return false;
    }
  }

  function localeTag() {
    return window.HELM_I18N.lang === 'zh' ? 'zh-CN' : 'en-US';
  }

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes < 0) return '';
    const fmt = new Intl.NumberFormat(localeTag(), { maximumFractionDigits: 1 });
    if (bytes < 1024) return `${fmt.format(Math.round(bytes))} B`;
    if (bytes < 1024 * 1024) return `${fmt.format(bytes / 1024)} KB`;
    return `${fmt.format(bytes / (1024 * 1024))} MB`;
  }

  function formatTime(ms) {
    if (!Number.isFinite(ms) || ms <= 0) return '';
    const now = Date.now();
    const diff = now - Number(ms);
    if (diff >= 0 && diff < 60_000) return t('tasks.justNow');
    if (diff >= 0 && diff < 3_600_000) return t('tasks.minutesAgo', { n: Math.floor(diff / 60_000) });
    try {
      const d = new Date(ms);
      if (diff >= 0 && diff < 86_400_000) {
        return new Intl.DateTimeFormat(localeTag(), { hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
      }
      return new Intl.DateTimeFormat(localeTag(), { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
    } catch {
      return '';
    }
  }

  function clipMid(str, head, tail) {
    const chars = Array.from(str);
    if (chars.length <= head + tail + 1) return str;
    return chars.slice(0, head).join('') + '…' + chars.slice(-tail).join('');
  }

  function middleEllipsis(text) {
    const BS = String.fromCharCode(92);
    const s = String(text || '');
    const norm = s.split(BS).join('/');
    if (!norm.includes('/')) return clipMid(s, 24, 24);
    const parts = norm.split('/').filter(Boolean);
    if (parts.length >= 2) {
      const first = s.startsWith(BS) ? BS + parts[0] : parts[0];
      const file = parts[parts.length - 1];
      const combined = `${first}${BS}…${BS}${file}`;
      if (Array.from(combined).length <= 56) return combined;
      return `${first}${BS}…${BS}${clipMid(file, 22, 20)}`;
    }
    return clipMid(s, 24, 24);
  }

  function friendlyError(err) {
    const raw = String(err?.message || err || '');
    if (/payload too large|HTTP 413/i.test(raw)) return t('msg.tooLarge');
    return t('msg.failed', { msg: raw.replace(/\s+/g, ' ').slice(0, 120) });
  }

  function setLine(id, text, tone = '') {
    const el = $(id);
    el.hidden = !text;
    el.textContent = text;
    el.className = `status-line${tone ? ` ${tone}` : ''}`;
  }

  function isValidTaskId(id) {
    return typeof id === 'string' && /^[a-z0-9]{8,16}$/i.test(id);
  }

  function renderBanners() {
    const box = $('banners');
    box.textContent = '';
    const msgs = [];
    if (currentState.hasDoctrineSource === false) msgs.push(t('warn.noSource'));
    else if (currentState.doctrineSynced === false) msgs.push(t('warn.sync'));
    for (const w of currentState.warnings || []) {
      if (w && w.text) msgs.push(String(w.text));
    }
    box.hidden = msgs.length === 0;
    const shown = bannersExpanded ? msgs : msgs.slice(0, 1);
    for (const msg of shown) {
      const p = document.createElement('p');
      p.className = 'banner';
      const span = document.createElement('span');
      span.textContent = msg;
      p.append(icon('i-warn'), span);
      box.appendChild(p);
    }
    if (msgs.length > 1) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'banners-toggle';
      btn.textContent = bannersExpanded ? t('warn.collapse') : t('warn.more', { n: msgs.length - 1 });
      btn.addEventListener('click', () => {
        bannersExpanded = !bannersExpanded;
        renderBanners();
      });
      box.appendChild(btn);
    }
  }

  function renderState() {
    if (currentState.inject === null) return;
    const okSync = Boolean(currentState.doctrineSynced && currentState.hasDoctrineSource);
    $('stat-sync').className = okSync ? '' : 'bad';
    $('stat-sync-text').textContent = currentState.doctrineSynced === null ? t('status.checking') : okSync ? t('diag.syncOk') : t('diag.syncBad');
    $('stat-mode').textContent = currentState.hasSidecar ? t('diag.modeHost') : t('diag.modeLocal');

    $('inject-toggle').checked = Boolean(currentState.inject);
    $('guard-toggle').checked = Boolean(currentState.guardEnabled);
    const mode = currentState.submitMode || 'send';
    document.querySelectorAll('[data-submit-mode]').forEach((btn) => {
      const active = btn.dataset.submitMode === mode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    const draftPath = currentState.draftPath || '';
    $('draft-path').textContent = middleEllipsis(draftPath);
    $('draft-path').title = draftPath;
    $('data-dir').textContent = middleEllipsis(currentState.dataDir || '');
    $('data-dir').title = currentState.dataDir || '';

    $('health-line').textContent = t('diag.sessionUnknown');
    renderBanners();
  }

  function renderEmpty(list, titleKey, hintKey) {
    const box = document.createElement('div');
    box.className = 'empty-state';
    const title = document.createElement('p');
    title.textContent = t(titleKey);
    box.appendChild(icon('i-inbox'));
    box.appendChild(title);
    if (hintKey) {
      const hint = document.createElement('p');
      hint.className = 'sub';
      hint.textContent = t(hintKey);
      box.appendChild(hint);
    }
    list.appendChild(box);
  }

  function renderTaskCountBadge(query) {
    const total = currentState.taskCount ?? tasksCache.length;
    const el = $('task-count-badge');
    if (query) {
      el.textContent = `${tasksCache.length}`;
      el.title = t('diag.taskCount', { n: total });
    } else if (total > tasksCache.length) {
      el.textContent = `${tasksCache.length} / ${total}`;
      el.title = t('diag.taskCount', { n: total });
    } else {
      el.textContent = String(total);
      el.title = t('diag.taskCount', { n: total });
    }
  }

  function renderMoreRow(query) {
    const box = $('tasks-more');
    box.textContent = '';
    const total = Math.min(BACKEND_MAX_TASKS, currentState.taskCount || 0);
    const hasMore = !query && total > tasksCache.length;
    box.hidden = !hasMore;
    if (!hasMore) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-ghost';
    btn.textContent = t('tasks.loadMore', { n: total - tasksCache.length });
    btn.addEventListener('click', async () => {
      const prevLimit = loadedLimit;
      loadedLimit = Math.min(BACKEND_MAX_TASKS, loadedLimit + PAGE_SIZE);
      try {
        await loadTasks(loadedLimit);
      } catch (err) {
        loadedLimit = prevLimit;
        setLine('tasks-status', friendlyError(err), 'bad');
      }
    });
    box.appendChild(btn);
  }

  function renderTasks() {
    const list = $('tasks-list');
    list.textContent = '';
    const query = ($('tasks-filter').value || '').trim().toLowerCase();
    const filtered = query
      ? tasksCache.filter((item) =>
          String(item.token || '').toLowerCase().includes(query)
          || String(item.id || '').toLowerCase().includes(query)
          || String(item.preview || '').toLowerCase().includes(query))
      : tasksCache;

    renderTaskCountBadge(query);
    renderMoreRow(query);

    if (!filtered.length) {
      if (query) renderEmpty(list, 'tasks.noMatch', '');
      else renderEmpty(list, 'tasks.empty', 'tasks.emptyHint');
      return;
    }

    for (const item of filtered) {
      const validId = isValidTaskId(item.id);
      const row = document.createElement('article');
      row.className = 'task-item';

      const top = document.createElement('div');
      top.className = 'task-item-top';

      const tokenText = typeof item.token === 'string' && item.token ? item.token : (validId ? `TASK:${item.id}` : '');
      const code = document.createElement('code');
      code.className = 'task-token';
      if (tokenText) {
        code.textContent = tokenText;
        code.title = tokenText;
      } else {
        code.textContent = '—';
        code.title = t('tasks.invalidMeta');
      }

      const metaParts = [];
      const sizeStr = formatBytes(item.size);
      if (sizeStr) metaParts.push(sizeStr);
      const timeStr = formatTime(item.mtimeMs);
      if (timeStr) metaParts.push(timeStr);
      const meta = document.createElement('span');
      meta.className = 'task-meta';
      meta.textContent = metaParts.length ? metaParts.join(' · ') : t('tasks.invalidMeta');
      top.append(code, meta);

      const previewText = typeof item.preview === 'string' && item.preview ? item.preview : '';
      const preview = document.createElement('p');
      preview.className = `task-preview${previewText ? '' : ' is-empty'}`;
      preview.textContent = previewText || t('tasks.noPreview');
      preview.title = previewText || t('tasks.noPreview');

      const foot = document.createElement('div');
      foot.className = 'task-item-foot';
      const actions = document.createElement('div');
      actions.className = 'task-actions';

      const detailBox = document.createElement('div');
      detailBox.className = 'task-detail';
      const openDetail = (trackState = true) => {
        detailBox.hidden = false;
        row.classList.add('expanded');
        fullBtn.textContent = t('tasks.collapse');
        fullBtn.setAttribute('aria-expanded', 'true');
        if (trackState && item.id) expandedIds.add(item.id);
        detailBox.textContent = '';
        const textEl = document.createElement('div');
        textEl.className = 'task-detail-text';
        const cached = fullTextCache.get(item.id);
        textEl.textContent = cached?.text || previewText || t('tasks.noPreview');
        const bar = document.createElement('div');
        bar.className = 'row';
        const copyBody = document.createElement('button');
        copyBody.type = 'button';
        copyBody.className = 'btn-ghost btn-sm';
        copyBody.textContent = t('tasks.copyText');
        copyBody.disabled = !textEl.textContent;
        copyBody.addEventListener('click', async () => {
          const ok = await copyText(textEl.textContent);
          setLine('tasks-status', ok ? t('tasks.copiedText') : t('msg.copyFailed'), ok ? 'ok' : 'bad');
        });
        bar.appendChild(copyBody);
        detailBox.append(textEl, bar);
        if (validId && !fullTextCache.has(item.id)) {
          api(`/api/task?id=${encodeURIComponent(item.id)}`).then((res) => {
            if (res && res.ok && typeof res.text === 'string') {
              fullTextCache.set(item.id, res);
              if (detailBox.contains(textEl)) textEl.textContent = res.text || t('tasks.noPreview');
            } else {
              setLine('tasks-status', t('tasks.detailFailed'), 'bad');
            }
          }).catch(() => {
            setLine('tasks-status', t('tasks.detailFailed'), 'bad');
          });
        }
      };
      detailBox.hidden = true;
      const toggleDetail = () => {
        if (detailBox.hidden) openDetail(true);
        else {
          detailBox.hidden = true;
          row.classList.remove('expanded');
          fullBtn.textContent = t('tasks.viewFull');
          fullBtn.setAttribute('aria-expanded', 'false');
          expandedIds.delete(item.id);
        }
      };


      const fullBtn = document.createElement('button');
      fullBtn.type = 'button';
      fullBtn.className = 'btn-ghost btn-sm';
      fullBtn.textContent = t('tasks.viewFull');
      fullBtn.setAttribute('aria-expanded', 'false');
      fullBtn.addEventListener('click', toggleDetail);
      if (item.id && expandedIds.has(item.id)) openDetail(false);

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'btn-ghost btn-sm';
      copyBtn.textContent = t('action.copyCode');
      copyBtn.addEventListener('click', async () => {
        if (!tokenText) return setLine('tasks-status', t('tasks.invalidMeta'), 'bad');
        const ok = await copyText(tokenText);
        setLine('tasks-status', ok ? t('msg.copiedToken', { token: tokenText }) : t('msg.copyFailed'), ok ? 'ok' : 'bad');
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn-ghost btn-danger btn-sm';
      delBtn.textContent = t('tasks.delete');
      delBtn.disabled = !validId;
      if (!validId) delBtn.title = t('tasks.invalidMeta');
      delBtn.addEventListener('click', async () => {
        if (!validId) return setLine('tasks-status', t('tasks.invalidDelete'), 'bad');
        try {
          const res = await api('/api/task/delete', { method: 'POST', body: { id: item.id } });
          if (res && res.deleted === false) {
            setLine('tasks-status', t('tasks.gone'), '');
          } else {
            setLine('tasks-status', t('tasks.deleted', { id: item.id }), 'ok');
          }
          fullTextCache.delete(item.id);
          await Promise.all([loadTasks(loadedLimit), loadState()]);
        } catch (err) {
          setLine('tasks-status', friendlyError(err), 'bad');
        }
      });

      actions.append(fullBtn, copyBtn, delBtn);
      foot.append(actions);
      row.append(top, preview, foot, detailBox);
      list.appendChild(row);
    }
  }

  async function loadState() {
    currentState = await api('/api/state');
    renderState();
    renderTasks();
  }

  async function loadDraft() {
    const res = await api('/api/draft');
    $('draft-editor').value = res.text || '';
    if (res.path) {
      $('draft-path').textContent = middleEllipsis(res.path);
      $('draft-path').title = res.path;
    }
  }

  async function loadTasks(limit = loadedLimit) {
    const seq = ++tasksLoadSeq;
    const res = await api(`/api/tasks?limit=${Math.min(BACKEND_MAX_TASKS, Math.max(1, limit))}`);
    if (seq !== tasksLoadSeq) return;
    tasksCache = Array.isArray(res.items) ? res.items : [];
    renderTasks();
  }

  async function saveDraft(text, okKey) {
    try {
      await api('/api/draft', { method: 'POST', body: { text } });
      setLine('draft-status', t(okKey), 'ok');
    } catch (err) {
      setLine('draft-status', friendlyError(err), 'bad');
    }
  }

  async function updateSettings(patch) {
    const seq = ++settingsSeq;
    const prev = { ...currentState };
    currentState = { ...currentState, ...patch };
    renderState();
    try {
      const res = await api('/api/settings', { method: 'POST', body: patch });
      if (seq !== settingsSeq) return;
      currentState = res;
      renderState();
    } catch (err) {
      if (seq !== settingsSeq) return;
      currentState = prev;
      setLine('tasks-status', friendlyError(err), 'bad');
      renderState();
    }
  }

  async function bindCopy(btnId, textOrFn, statusId = 'tasks-status') {
    $(btnId).addEventListener('click', async () => {
      const val = typeof textOrFn === 'function' ? textOrFn() : textOrFn;
      if (val && await copyText(val)) setLine(statusId, t('action.copied'), 'ok');
    });
  }

  $('draft-save-btn').addEventListener('click', () => saveDraft($('draft-editor').value, 'draft.saved'));
  $('draft-clear-btn').addEventListener('click', () => {
    $('draft-editor').value = '';
    saveDraft('', 'draft.cleared');
  });
  $('draft-editor').addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      saveDraft($('draft-editor').value, 'draft.saved');
    }
  });
  $('tasks-refresh-btn').addEventListener('click', () => {
    Promise.all([loadTasks(loadedLimit), loadState()]).catch((err) => setLine('tasks-status', friendlyError(err), 'bad'));
  });
  let filterLoading = false;
  $('tasks-filter').addEventListener('input', () => {
    renderTasks();
    if (($('tasks-filter').value || '').trim() && tasksCache.length < Math.min(BACKEND_MAX_TASKS, currentState.taskCount || 0) && !filterLoading) {
      filterLoading = true;
      loadTasks(BACKEND_MAX_TASKS).finally(() => { filterLoading = false; });
    }
  });
  $('inject-toggle').addEventListener('change', (e) => updateSettings({ inject: e.target.checked }));
  $('guard-toggle').addEventListener('change', (e) => updateSettings({ guardEnabled: e.target.checked }));
  document.querySelectorAll('[data-submit-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.submitMode;
      if (next && next !== currentState.submitMode) updateSettings({ submitMode: next });
    });
  });
  bindCopy('copy-go-btn', '/go', 'draft-status');
  bindCopy('copy-draft-path', () => currentState.draftPath || '', 'draft-status');
  bindCopy('copy-allow-btn', 'mcp(helm-a_helm-task/*)');
  bindCopy('copy-clip-btn', 'node scripts/quick_clip.mjs');
  bindCopy('copy-clip-img-btn', 'node scripts/quick_clip.mjs --image');

  document.querySelectorAll('details.settings').forEach((details) => {
    details.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && details.open) {
        event.preventDefault();
        details.open = false;
        details.querySelector('summary')?.focus();
      }
    });
  });

  $('lang-btn').addEventListener('click', () => window.HELM_I18N.toggle());
  window.addEventListener('helm-a-lang', () => {
    apply(document);
    renderState();
    renderTasks();
  });

  async function boot() {
    apply(document);
    try {
      await Promise.all([loadState(), loadDraft(), loadTasks(PAGE_SIZE)]);
    } catch (err) {
      setLine('tasks-status', friendlyError(err), 'bad');
    }
  }

  boot();
})();
