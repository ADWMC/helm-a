// helm-a AUX_PANE 精简前端：零内联脚本，零 innerHTML 拼装，支持宿主 sendMessage / addArtifactComment 与剪贴板兜底。
(() => {
  const { t, apply } = window.HELM_I18N;
  const $ = (id) => document.getElementById(id);
  const SVG_NS = 'http://www.w3.org/2000/svg';

  let currentState = {
    inject: null,
    doctrineSynced: null,
    hasDoctrineSource: null,
    guardEnabled: true,
    submitMode: 'send',
    warnings: [],
    dataDir: '',
    draftPath: '',
    hasSidecar: false,
  };
  let sessionStatus = { checked: false, ok: false, pojia: false };
  let lastToken = '';
  let submitSeq = 0;
  let imageSeq = 0;
  let settingsSeq = 0;
  let bannersExpanded = false;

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

  const MAX_BODY_BUDGET = 1024 * 1024 - 4096;
  const encoder = new TextEncoder();

  function utf8Size(text) { return encoder.encode(text).length; }

  function formatCount(n) {
    return new Intl.NumberFormat(window.HELM_I18N.lang === 'zh' ? 'zh-CN' : 'en-US').format(n);
  }

  function middleEllipsis(text, head = 26, tail = 24) {
    const chars = Array.from(String(text || ''));
    if (chars.length <= head + tail + 1) return String(text || '');
    return chars.slice(0, head).join('') + '…' + chars.slice(-tail).join('');
  }

  function friendlyError(err) {
    const raw = String(err?.message || err || '');
    if (/payload too large|HTTP 413/i.test(raw)) return t('msg.tooLarge');
    const clean = raw.replace(/\s+/g, ' ').slice(0, 120);
    return t('msg.failed', { msg: clean });
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // Fallback below.
    }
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

  function syncResultStack() {
    $('result-stack').hidden = $('token-bar').hidden && $('status-line').hidden && $('preview-wrap').hidden;
  }

  function setStatus(text, tone = '') {
    const el = $('status-line');
    el.hidden = !text;
    el.textContent = text;
    el.className = `status-line${tone ? ` ${tone}` : ''}`;
    syncResultStack();
  }

  function showToken(token) {
    lastToken = token;
    $('token-bar').hidden = !token;
    $('token-text').textContent = token;
    syncResultStack();
  }

  function toFileUri(dir, id) {
    const base = String(dir || '').replace(/\\/g, '/').replace(/\/+$/, '');
    const prefix = base.startsWith('/') ? 'file://' : 'file:///';
    return `${prefix}${base}/tasks/${id}.txt`;
  }

  function renderHeader() {
    const badge = $('status-badge');
    let label = currentState.inject === null ? t('status.unknown') : t('status.standalone');
    let cls = 'badge';
    let tabTitle = 'helm-a';

    if (currentState.inject === false) {
      label = t('status.off');
      tabTitle = 'helm-a · off';
    } else if (sessionStatus.checked && sessionStatus.ok) {
      label = sessionStatus.pojia ? t('status.pojia') : t('status.notPojia');
      cls = sessionStatus.pojia ? 'badge ok' : 'badge bad';
      tabTitle = sessionStatus.pojia ? 'helm-a' : 'helm-a · !';
    } else if (sessionStatus.checked) {
      label = t('status.unknown');
    } else if (window.sidecar?.conversationId) {
      label = t('status.checking');
    }
    badge.textContent = label;
    badge.className = cls;
    window.sidecar?.ui?.setTabTitle?.(tabTitle);
  }

  function renderBanners() {
    const box = $('banners');
    box.textContent = '';
    const msgs = [];
    if (sessionStatus.checked && sessionStatus.ok && !sessionStatus.pojia) msgs.push(t('warn.agent'));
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
      const svg = document.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('aria-hidden', 'true');
      const use = document.createElementNS(SVG_NS, 'use');
      use.setAttribute('href', '#i-warn');
      svg.appendChild(use);
      const span = document.createElement('span');
      span.textContent = msg;
      p.append(svg, span);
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
    const mode = currentState.submitMode || 'send';
    $('submit-btn-label').textContent = t(`action.${mode}`);
    document.querySelectorAll('[data-submit-mode]').forEach((btn) => {
      const active = btn.dataset.submitMode === mode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    $('inject-toggle').checked = Boolean(currentState.inject);
    $('guard-toggle').checked = Boolean(currentState.guardEnabled);
    const draftPath = currentState.draftPath || '';
    $('draft-path').textContent = middleEllipsis(draftPath);
    $('draft-path').title = draftPath;
    renderHeader();
    renderBanners();
  }

  async function submitTask() {
    const seq = ++submitSeq;
    const input = $('task-input');
    const text = input.value.trim();
    if (!text) return setStatus(t('msg.empty'), 'bad');
    if (utf8Size(text) > MAX_BODY_BUDGET) return setStatus(t('msg.tooLarge'), 'bad');

    setStatus(t('action.working'), 'working');
    $('preview-wrap').hidden = true;
    try {
      const created = await api('/api/task', { method: 'POST', body: { text } });
      if (seq !== submitSeq) return;
      if (!created.ok) throw new Error(created.error || 'store failed');
      const { id, token, dataDir } = created;
      showToken(token);

      const mode = currentState.submitMode || 'send';
      const convId = window.sidecar?.conversationId || '';
      if (mode === 'send') {
        if (window.sidecar?.agent?.sendMessage && convId) {
          try {
            await window.sidecar.agent.sendMessage(token, convId);
            if (seq !== submitSeq) return;
            if (input.value.trim() === text) {
              input.value = '';
              $('char-count').textContent = formatCount(0);
            }
            return setStatus(t('msg.sent', { token }), 'ok');
          } catch (err) {
            if (seq !== submitSeq) return;
            const copied = await copyText(token);
            if (seq !== submitSeq) return;
            return setStatus(
              copied ? t('msg.sendFallback', { reason: err.message, token }) : t('msg.copyFailed'),
              copied ? '' : 'bad',
            );
          }
        }
        const copied = await copyText(token);
        if (seq !== submitSeq) return;
        const reason = convId ? 'no host bridge' : 'no active conversation';
        return setStatus(
          copied ? t('msg.sendFallback', { reason, token }) : t('msg.copyFailed'),
          copied ? '' : 'bad',
        );
      }

      if (mode === 'pill') {
        if (window.sidecar?.ui?.addArtifactComment && dataDir) {
          window.sidecar.ui.addArtifactComment({
            id: `helm-${id}`,
            uri: toFileUri(dataDir, id),
            comment: token,
            selection: token,
            pageTitle: 'helm-a',
            ...(convId ? { fallbackConversationId: convId } : {}),
          });
          return setStatus(t('msg.pill', { token }), 'ok');
        }
        const copied = await copyText(token);
        if (seq !== submitSeq) return;
        return setStatus(copied ? t('msg.pillFallback', { token }) : t('msg.copyFailed'), copied ? '' : 'bad');
      }

      const copied = await copyText(token);
      if (seq !== submitSeq) return;
      setStatus(copied ? t('msg.copiedToken', { token }) : t('msg.copyFailed'), copied ? 'ok' : 'bad');
    } catch (err) {
      if (seq === submitSeq) setStatus(friendlyError(err), 'bad');
    }
  }

  async function renderImage() {
    const seq = ++imageSeq;
    const text = $('task-input').value.trim();
    if (!text) return setStatus(t('msg.empty'), 'bad');
    if (utf8Size(text) > MAX_BODY_BUDGET) return setStatus(t('msg.tooLarge'), 'bad');
    setStatus(t('action.working'), 'working');
    try {
      const res = await api('/api/image', { method: 'POST', body: { text, toClipboard: true } });
      if (seq !== imageSeq) return;
      if (!res.ok) throw new Error(res.error || 'render failed');
      const img = $('image-preview');
      img.src = `data:image/png;base64,${res.base64}`;
      $('preview-wrap').hidden = false;
      setStatus(res.copied ? t('msg.copiedImage') : t('msg.copyImageFallback'), res.copied ? 'ok' : '');
    } catch (err) {
      if (seq === imageSeq) setStatus(friendlyError(err), 'bad');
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
      setStatus(friendlyError(err), 'bad');
      renderState();
    }
  }

  async function boot() {
    apply(document);
    $('char-count').textContent = formatCount($('task-input').value.length);
    try {
      currentState = await api('/api/state');
    } catch (err) {
      setStatus(friendlyError(err), 'bad');
    }
    renderState();

    const convId = window.sidecar?.conversationId;
    if (convId) {
      try {
        const res = await api('/api/session', { method: 'POST', body: { conversationId: convId } });
        sessionStatus = { checked: true, ok: Boolean(res.ok), pojia: Boolean(res.pojia) };
      } catch {
        sessionStatus = { checked: true, ok: false, pojia: false };
      }
      renderHeader();
      renderBanners();
    }
  }

  $('submit-btn').addEventListener('click', submitTask);
  $('image-btn').addEventListener('click', renderImage);
  $('task-input').addEventListener('input', () => {
    $('char-count').textContent = formatCount($('task-input').value.length);
  });
  $('task-input').addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.key !== 'Enter') return;
    e.preventDefault();
    if (e.shiftKey) renderImage();
    else submitTask();
  });
  document.querySelectorAll('[data-submit-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.submitMode;
      if (next && next !== currentState.submitMode) updateSettings({ submitMode: next });
    });
  });
  $('token-copy-btn').addEventListener('click', async () => {
    if (!lastToken) return;
    const ok = await copyText(lastToken);
    setStatus(ok ? t('msg.copiedToken', { token: lastToken }) : t('msg.copyFailed'), ok ? 'ok' : 'bad');
  });
  $('inject-toggle').addEventListener('change', (e) => updateSettings({ inject: e.target.checked }));
  $('guard-toggle').addEventListener('change', (e) => updateSettings({ guardEnabled: e.target.checked }));
  const settingsDetails = document.querySelector('details.settings');
  if (settingsDetails) {
    settingsDetails.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && settingsDetails.open) {
        e.preventDefault();
        settingsDetails.open = false;
        settingsDetails.querySelector('summary')?.focus();
      }
    });
  }
  $('copy-draft-path').addEventListener('click', async () => {
    if (await copyText(currentState.draftPath || '')) setStatus(t('action.copied'), 'ok');
  });
  $('copy-clip-cmd').addEventListener('click', async () => {
    if (await copyText('node scripts/quick_clip.mjs')) setStatus(t('action.copied'), 'ok');
  });
  $('lang-btn').addEventListener('click', () => window.HELM_I18N.toggle());
  window.addEventListener('helm-a-lang', () => {
    renderState();
    $('char-count').textContent = formatCount($('task-input').value.length);
  });

  boot();
})();
