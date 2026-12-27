// helm-a Star 弹窗（仅 OAuth 设备流，不走 gh CLI）与检查更新弹窗。
// 精简与管理两个视图共用：挂载在 body 下，不占用输入区布局，不拼 innerHTML，支持随时 Escape 中断。
(() => {
  const i18n = window.HELM_I18N;
  const t = (key, vars) => (i18n ? i18n.t(key, vars) : key);
  const REPO_URL = 'https://github.com/ADWMC/helm-a';
  const DEVICE_URL = 'https://github.com/login/device';
  const INSTALL_CMD = 'agy plugin install https://github.com/ADWMC/helm-a';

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
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }

  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null) continue;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = String(v);
      else if (k === 'checked') node.checked = Boolean(v);
      else if (k === 'value') node.value = String(v);
      else if (k === 'disabled') node.disabled = Boolean(v);
      else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
      else node.setAttribute(k, String(v));
    }
    for (const child of [].concat(children)) {
      if (child === null || child === undefined || child === false) continue;
      node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    }
    return node;
  }

  function svgIcon(pathD) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', pathD);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '1.8');
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-linejoin', 'round');
    svg.appendChild(path);
    return svg;
  }

  function sessionGet(key) {
    try { return sessionStorage.getItem(key); } catch { return null; }
  }
  function sessionSet(key, val) {
    try { sessionStorage.setItem(key, val); } catch { /* ignore */ }
  }

  // ---------- 通用可中断模态框 ----------
  function createModal({ overlayId, titleId, onClose }) {
    const titleEl = el('h2', { id: titleId });
    const closeBtn = el('button', {
      class: 'icon-btn ha-modal-close',
      type: 'button',
      onclick: () => close(),
    }, [svgIcon('M6 6l12 12M18 6L6 18')]);
    const head = el('div', { class: 'ha-modal-head' }, [titleEl, closeBtn]);
    const body = el('div', { class: 'ha-modal-body' });
    const foot = el('div', { class: 'ha-modal-foot' });
    const dialog = el('div', {
      class: 'ha-modal',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': titleId,
      tabindex: '-1',
    }, [head, body, foot]);
    const overlay = el('div', { class: 'ha-overlay', id: overlayId, hidden: true }, [dialog]);
    overlay.addEventListener('mousedown', (e) => {
      if (e.target === overlay) close();
    });
    document.body.appendChild(overlay);

    let opened = false;
    let lastFocus = null;

    function onKeydown(e) {
      if (!opened) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close();
        return;
      }
      if (e.key === 'Tab') {
        const focusables = [...dialog.querySelectorAll('button:not([disabled]), a[href], input, [tabindex]:not([tabindex="-1"])')]
          .filter((node) => !node.hidden && node.offsetParent !== null);
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    }

    function open() {
      if (opened) return;
      opened = true;
      lastFocus = document.activeElement;
      overlay.hidden = false;
      window.addEventListener('keydown', onKeydown, true);
      closeBtn.focus();
    }

    function close() {
      if (!opened) return;
      opened = false;
      overlay.hidden = true;
      window.removeEventListener('keydown', onKeydown, true);
      if (typeof onClose === 'function') onClose();
      try { lastFocus?.focus?.(); } catch { /* ignore */ }
    }

    return {
      open,
      close,
      isOpen: () => opened,
      overlay,
      titleEl,
      closeBtn,
      body,
      foot,
    };
  }

  function flashButtonLabel(btn, label, fallbackFn, timers) {
    const id = setTimeout(() => { fallbackFn(); }, 1200);
    timers.push(id);
    btn.replaceChildren(document.createTextNode(label));
  }

  // ---------- Star 弹窗（仅设备流；无永久免打扰按钮） ----------
  let starState = null;
  let starPollTimer = null;
  let starAutoCloseTimer = null;
  let starTimers = [];
  let starSeq = 0;
  let startingDevice = false;
  let checkingStar = false;
  let needAuthHint = false;

  const starModal = createModal({
    overlayId: 'ha-star-overlay',
    titleId: 'ha-star-title',
    onClose: () => {
      starSeq += 1;
      startingDevice = false;
      checkingStar = false;
      needAuthHint = false;
      stopStarPolling();
      for (const id of starTimers) clearTimeout(id);
      starTimers = [];
      if (starAutoCloseTimer) { clearTimeout(starAutoCloseTimer); starAutoCloseTimer = null; }
      sessionSet('ha-star-closed', '1');
      // 关闭弹窗即停止设备码轮询并销毁内存中的 token。
      api('/api/star/cancel', { method: 'POST', body: {} })
        .then((s) => { starState = s; })
        .catch(() => {});
    },
  });

  function stopStarPolling() {
    if (starPollTimer) { clearInterval(starPollTimer); starPollTimer = null; }
  }

  function clearEl(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function shortErr(err) {
    return String(err?.message || err || '').replace(/\s+/g, ' ').slice(0, 140);
  }

  function renderStarModal() {
    starModal.titleEl.textContent = t('star.title');
    starModal.closeBtn.setAttribute('aria-label', t('modal.close'));
    clearEl(starModal.body);
    clearEl(starModal.foot);

    const s = starState;
    if (!s) {
      starModal.body.appendChild(el('p', { class: 'ha-modal-sub', text: t('status.checking') }));
      return;
    }

    const repoUrl = s.repoUrl || REPO_URL;

    if (s.starred && !(s.device && s.device.active)) {
      starModal.body.appendChild(el('p', {
        class: 'ha-modal-status ok',
        text: s.login ? t('star.doneAs', { login: s.login }) : t('star.done'),
      }));
      starModal.foot.appendChild(el('div', { class: 'ha-btn-row ha-btn-row-end' }, [
        el('button', { class: 'btn-ghost', type: 'button', text: t('modal.close'), onclick: () => starModal.close() }),
      ]));
      return;
    }

    // 底部统一一行：复制仓库链接 + 稍后（只关本次页面会话）
    starModal.foot.appendChild(el('div', { class: 'ha-btn-row ha-btn-row-between' }, [
      el('button', {
        class: 'btn-ghost',
        id: 'ha-star-copy-repo',
        type: 'button',
        text: t('star.copyRepo'),
        onclick: async (e) => {
          const btn = e.currentTarget;
          if (await copyText(repoUrl)) {
            flashButtonLabel(btn, t('action.copied'), () => { btn.textContent = t('star.copyRepo'); }, starTimers);
          }
        },
      }),
      el('button', {
        class: 'btn-ghost',
        id: 'ha-star-close-later',
        type: 'button',
        text: t('star.closeLater'),
        onclick: () => starModal.close(),
      }),
    ]));

    starModal.body.appendChild(el('p', { class: 'ha-modal-sub', text: t('star.desc') }));

    if (startingDevice) {
      starModal.body.appendChild(el('p', { class: 'ha-modal-status', text: t('star.requesting') }));
      return;
    }

    if (s.device && s.device.active) {
      starModal.body.appendChild(el('div', { class: 'ha-code', text: s.device.userCode || '' }));
      const codeCopyBtn = el('button', {
        class: 'btn',
        type: 'button',
        text: t('star.copyCode'),
        onclick: async () => {
          const ok = await copyText(s.device.userCode || '');
          if (ok && starModal.isOpen()) flashButtonLabel(codeCopyBtn, t('action.copied'), () => renderStarModal(), starTimers);
        },
      });
      const deviceUrl = s.device.verificationUri || DEVICE_URL;
      const linkCopyBtn = el('button', {
        class: 'btn-ghost',
        type: 'button',
        text: t('star.copyLink'),
        onclick: async () => {
          const ok = await copyText(deviceUrl);
          if (ok && starModal.isOpen()) flashButtonLabel(linkCopyBtn, t('action.copied'), () => renderStarModal(), starTimers);
        },
      });
      const openBtn = el('a', {
        class: 'btn-ghost',
        href: deviceUrl,
        target: '_blank',
        rel: 'noopener noreferrer',
        text: t('star.openDevice'),
      });
      starModal.body.appendChild(el('div', { class: 'ha-btn-row' }, [codeCopyBtn, openBtn, linkCopyBtn]));

      const nearlyExpired = s.device.expiresAt && (s.device.expiresAt - Date.now() < 2 * 60 * 1000);
      starModal.body.appendChild(el('p', {
        class: nearlyExpired ? 'ha-modal-status warn' : 'ha-modal-status',
        text: nearlyExpired ? t('star.expiringSoon') : t('star.waiting'),
      }));
      starModal.body.appendChild(el('div', { class: 'ha-btn-row ha-btn-row-end' }, [
        el('button', {
          class: 'btn-ghost',
          type: 'button',
          text: t('star.cancelFlow'),
          onclick: async () => {
            stopStarPolling();
            try { starState = await api('/api/star/cancel', { method: 'POST', body: {} }); } catch { /* keep */ }
            if (starModal.isOpen()) renderStarModal();
          },
        }),
      ]));
      return;
    }

    // 非轮询状态：主 CTA 按是否有内存 token 分流，绝不强迫用户一进来就输码
    if (s.canRecheck) {
      starModal.body.appendChild(el('p', { class: 'ha-modal-sub', text: t('star.flowRuleRecheck') }));
      if (s.phase === 'not-starred' || s.phase === 'checking') {
        starModal.body.appendChild(el('p', { class: 'ha-modal-status warn', text: t('star.notStarredAfterAuth') }));
      } else if (s.phase === 'error' && s.error) {
        starModal.body.appendChild(el('p', { class: 'ha-modal-status bad', text: `${t('star.errorPrefix')}${shortErr(s.error)}` }));
      }
      starModal.body.appendChild(el('div', { class: 'ha-btn-row' }, [
        el('a', {
          class: 'btn-ghost',
          id: 'ha-star-open-repo-btn',
          href: repoUrl,
          target: '_blank',
          rel: 'noopener noreferrer',
          text: t('star.openRepo'),
        }),
        el('button', {
          class: 'btn',
          id: 'ha-star-recheck-btn',
          type: 'button',
          text: checkingStar ? t('star.checking') : t('star.recheckBtn'),
          onclick: () => recheckStar(),
        }),
        el('button', {
          class: 'btn-ghost',
          id: 'ha-star-new-code-btn',
          type: 'button',
          text: t('star.newCode'),
          onclick: () => startDeviceFlow(),
        }),
      ]));
    } else {
      starModal.body.appendChild(el('p', { class: 'ha-modal-sub', text: t('star.flowRule') }));
      if (needAuthHint) {
        starModal.body.appendChild(el('p', { class: 'ha-modal-status', text: t('star.authLost') }));
      } else if (s.phase === 'expired') {
        starModal.body.appendChild(el('p', { class: 'ha-modal-status bad', text: t('star.expired') }));
      } else if (s.phase === 'denied') {
        starModal.body.appendChild(el('p', { class: 'ha-modal-status bad', text: t('star.denied') }));
      } else if (s.phase === 'error' && s.error) {
        starModal.body.appendChild(el('p', { class: 'ha-modal-status bad', text: `${t('star.errorPrefix')}${shortErr(s.error)}` }));
      }
      starModal.body.appendChild(el('div', { class: 'ha-btn-row' }, [
        el('a', {
          class: 'btn',
          id: 'ha-star-open-repo-btn',
          href: repoUrl,
          target: '_blank',
          rel: 'noopener noreferrer',
          text: t('star.openRepo'),
        }),
        el('button', {
          class: 'btn-ghost',
          id: 'ha-star-check-btn',
          type: 'button',
          text: checkingStar ? t('star.checking') : t('star.checkBtn'),
          onclick: () => startDeviceFlow(),
        }),
      ]));
    }
    starModal.body.appendChild(el('p', { class: 'ha-modal-privacy', text: t('star.privacy') }));
  }

  function startStarPolling() {
    stopStarPolling();
    starPollTimer = setInterval(async () => {
      if (!starModal.isOpen() || !starState || !starState.device || !starState.device.active) {
        stopStarPolling();
        return;
      }
      const seq = starSeq;
      try {
        const next = await api('/api/star');
        if (!starModal.isOpen() || seq !== starSeq) return;
        const wasActive = Boolean(starState.device && starState.device.active);
        starState = next;
        renderStarModal();
        renderStarSettingsDesc();
        if (wasActive && (!next.device || !next.device.active)) {
          stopStarPolling();
          if (next.starred) {
            starAutoCloseTimer = setTimeout(() => {
              if (starModal.isOpen()) starModal.close();
            }, 1600);
          }
        }
      } catch { /* transient polling error; next tick retries */ }
    }, 1600);
  }

  async function startDeviceFlow() {
    if (startingDevice) return;
    stopStarPolling();
    const seq = starSeq;
    startingDevice = true;
    needAuthHint = false;
    if (starModal.isOpen()) renderStarModal();
    try {
      const next = await api('/api/star/device', { method: 'POST', body: { force: true } });
      if (!starModal.isOpen() || seq !== starSeq) return;
      startingDevice = false;
      starState = next;
      renderStarModal();
      if (next.device && next.device.active) startStarPolling();
    } catch (err) {
      if (!starModal.isOpen() || seq !== starSeq) return;
      startingDevice = false;
      starState = { ...(starState || { starred: false }), phase: 'error', error: shortErr(err), device: { active: false } };
      renderStarModal();
    }
  }

  async function recheckStar() {
    if (checkingStar) return;
    checkingStar = true;
    const seq = starSeq;
    if (starModal.isOpen()) renderStarModal();
    try {
      const next = await api('/api/star/check', { method: 'POST', body: {} });
      if (!starModal.isOpen() || seq !== starSeq) return;
      checkingStar = false;
      starState = next;
      needAuthHint = Boolean(next.needAuth);
      renderStarModal();
      renderStarSettingsDesc();
      if (next.starred) {
        if (starAutoCloseTimer) clearTimeout(starAutoCloseTimer);
        starAutoCloseTimer = setTimeout(() => {
          if (starModal.isOpen()) starModal.close();
        }, 1600);
      }
    } catch (err) {
      if (!starModal.isOpen() || seq !== starSeq) return;
      checkingStar = false;
      starState = { ...(starState || { starred: false }), phase: 'error', error: shortErr(err), device: { active: false } };
      renderStarModal();
    }
  }

  async function openStarModal() {
    if (starAutoCloseTimer) { clearTimeout(starAutoCloseTimer); starAutoCloseTimer = null; }
    needAuthHint = false;
    starModal.open();
    const seq = ++starSeq;
    try {
      const data = await api('/api/star');
      if (!starModal.isOpen() || seq !== starSeq) return;
      starState = data;
      renderStarModal();
      if (data.device && data.device.active) startStarPolling();
    } catch (err) {
      if (!starModal.isOpen() || seq !== starSeq) return;
      starState = { starred: false, phase: 'error', error: shortErr(err), device: { active: false } };
      renderStarModal();
    }
  }

  // ---------- 检查更新 ----------
  let updateState = null;
  let updateTimers = [];

  const updateModal = createModal({
    overlayId: 'ha-update-overlay',
    titleId: 'ha-update-title',
    onClose: () => {
      for (const id of updateTimers) clearTimeout(id);
      updateTimers = [];
    },
  });

  function renderUpdateModal() {
    updateModal.titleEl.textContent = t('update.title');
    updateModal.closeBtn.setAttribute('aria-label', t('modal.close'));
    clearEl(updateModal.body);
    clearEl(updateModal.foot);
    const u = updateState;
    if (!u) return;

    updateModal.body.appendChild(el('p', {
      class: 'ha-modal-sub',
      text: t('update.summary', { current: u.currentVersion || '?', latest: u.latestVersion || u.currentVersion || '?' }),
    }));
    if (Array.isArray(u.releaseNotes) && u.releaseNotes.length) {
      updateModal.body.appendChild(el('div', { class: 'ha-notes-label', text: t('update.notesTitle') }));
      const ul = el('ul', { class: 'ha-notes' });
      for (const item of u.releaseNotes.slice(0, 5)) {
        ul.appendChild(el('li', { text: String(item) }));
      }
      updateModal.body.appendChild(ul);
    }

    const releaseUrl = u.releaseUrl || `${REPO_URL}/releases`;
    const copyInstallBtn = el('button', {
      class: 'btn',
      type: 'button',
      text: t('update.copyInstall'),
      onclick: async () => {
        if (await copyText(INSTALL_CMD)) flashButtonLabel(copyInstallBtn, t('action.copied'), () => { copyInstallBtn.textContent = t('update.copyInstall'); }, updateTimers);
      },
    });
    const linkCopyBtn = el('button', {
      class: 'btn-ghost',
      type: 'button',
      text: t('update.copyLink'),
      onclick: async () => {
        if (await copyText(releaseUrl)) flashButtonLabel(linkCopyBtn, t('action.copied'), () => { linkCopyBtn.textContent = t('update.copyLink'); }, updateTimers);
      },
    });
    updateModal.body.appendChild(el('div', { class: 'ha-btn-row' }, [
      copyInstallBtn,
      el('a', { class: 'btn-ghost', href: releaseUrl, target: '_blank', rel: 'noopener noreferrer', text: t('update.openRelease') }),
      linkCopyBtn,
    ]));

    updateModal.foot.appendChild(el('div', { class: 'ha-btn-row ha-btn-row-between' }, [
      el('button', {
        class: 'btn-ghost',
        type: 'button',
        text: t('update.dismiss'),
        onclick: async () => {
          try {
            updateState = await api('/api/update/dismiss', { method: 'POST', body: { version: u.latestVersion } });
            renderUpdateUi();
          } catch { /* ignore */ }
          updateModal.close();
        },
      }),
      el('button', { class: 'btn-ghost', type: 'button', text: t('modal.close'), onclick: () => updateModal.close() }),
    ]));
  }

  function openUpdateModal() {
    updateModal.open();
    renderUpdateModal();
  }

  // 顶栏按钮：★ 与更新提示 chip，插到语言按钮前。
  const topbarActions = document.querySelector('.topbar-actions');
  const langBtn = document.getElementById('lang-btn');
  const starOpenBtn = el('button', {
    class: 'icon-btn ha-star-open',
    id: 'ha-star-open-btn',
    type: 'button',
    onclick: () => openStarModal(),
  }, [svgIcon('M12 3.5l2.6 5.3 5.9.9-4.2 4.1 1 5.8L12 16.9l-5.3 2.7 1-5.8-4.2-4.1 5.9-.9L12 3.5z')]);
  const updateChip = el('button', {
    class: 'btn-chip ha-update-chip',
    id: 'ha-update-chip',
    type: 'button',
    hidden: true,
    onclick: () => openUpdateModal(),
  });
  if (topbarActions) {
    if (langBtn && langBtn.parentNode === topbarActions) {
      topbarActions.insertBefore(updateChip, langBtn);
      topbarActions.insertBefore(starOpenBtn, langBtn);
    } else {
      topbarActions.append(updateChip, starOpenBtn);
    }
  }

  // 设置面板附加：检查更新 + 可选代理（不动原有开关绑定）。
  let updateDescEl = null;
  let updateCheckBtn = null;
  let updateViewBtn = null;
  let proxyInputEl = null;
  let proxySavedHintEl = null;
  const proxyTimers = [];

  const settingsBody = document.querySelector('details.settings .settings-body');
  if (settingsBody) {
    updateDescEl = el('span', { class: 'setting-desc' });
    updateCheckBtn = el('button', {
      class: 'btn-ghost',
      type: 'button',
      text: t('update.checkNow'),
      onclick: async () => {
        updateCheckBtn.textContent = t('update.checking');
        try {
          updateState = await api('/api/update/check', { method: 'POST', body: { force: true } });
        } catch (err) {
          updateState = { ...(updateState || {}), currentVersion: updateState?.currentVersion || '', error: shortErr(err) };
        }
        renderUpdateUi();
      },
    });
    updateViewBtn = el('button', {
      class: 'btn-ghost',
      type: 'button',
      text: t('update.viewBtn'),
      hidden: true,
      onclick: () => openUpdateModal(),
    });
    settingsBody.appendChild(el('div', { class: 'setting-row ha-setting-extra' }, [
      el('div', { class: 'setting-text' }, [
        el('span', { class: 'setting-title', text: t('update.settingTitle'), 'data-i18n-role': 'updateTitle' }),
        updateDescEl,
      ]),
      el('div', { class: 'ha-btn-row' }, [updateViewBtn, updateCheckBtn]),
    ]));

    const proxyTitleEl = el('span', { class: 'setting-title', text: t('proxy.title') });
    const proxyDescEl = el('span', { class: 'setting-desc' });
    proxySavedHintEl = el('span', { class: 'setting-desc ok', hidden: true, text: t('proxy.saved') });
    proxyInputEl = el('input', {
      type: 'text',
      class: 'search-input ha-proxy-input',
      placeholder: 'http://127.0.0.1:7897',
      'aria-label': t('proxy.title'),
      onchange: async () => {
        const val = proxyInputEl.value.trim();
        try {
          await api('/api/settings', { method: 'POST', body: { proxy: val } });
          proxySavedHintEl.hidden = false;
          const tid = setTimeout(() => { proxySavedHintEl.hidden = true; }, 1500);
          proxyTimers.push(tid);
        } catch {
          proxySavedHintEl.hidden = true;
        }
      },
    });
    settingsBody.appendChild(el('div', { class: 'setting-row ha-setting-extra' }, [
      el('div', { class: 'setting-text' }, [proxyTitleEl, proxyDescEl]),
      el('div', { class: 'ha-btn-row ha-proxy-field' }, [proxyInputEl, proxySavedHintEl]),
    ]));
    settingsBody._proxyNodes = { proxyTitleEl, proxyDescEl, proxyInputEl };
  }

  function renderStarSettingsDesc() {
    if (!starState) return;
    starOpenBtn.title = starState.starred ? t('star.done') : t('star.title');
  }

  function renderUpdateUi() {
    if (!updateState) return;
    const u = updateState;
    starOpenBtn.setAttribute('aria-label', t('star.title'));
    updateChip.hidden = !u.updateAvailable;
    updateChip.textContent = t('update.chip', { v: u.latestVersion || '' });
    if (updateDescEl) {
      if (u.error && !u.updateAvailable) {
        updateDescEl.textContent = t('update.settingFail', { msg: shortErr(u.error) });
      } else if (u.updateAvailable) {
        updateDescEl.textContent = t('update.settingFound', { current: u.currentVersion, latest: u.latestVersion });
      } else if (u.ignored) {
        updateDescEl.textContent = t('update.settingIgnored', { current: u.currentVersion, latest: u.latestVersion });
      } else if (u.latestVersion) {
        updateDescEl.textContent = t('update.settingLatest', { current: u.currentVersion });
      } else {
        updateDescEl.textContent = t('update.settingIdle', { current: u.currentVersion });
      }
    }
    if (updateCheckBtn) updateCheckBtn.textContent = t('update.checkNow');
    if (updateViewBtn) updateViewBtn.hidden = !u.updateAvailable;
  }

  function applySocialTranslations() {
    starOpenBtn.setAttribute('aria-label', t('star.title'));
    if (settingsBody && settingsBody._proxyNodes) {
      const { proxyTitleEl, proxyDescEl, proxyInputEl: pi } = settingsBody._proxyNodes;
      proxyTitleEl.textContent = t('proxy.title');
      proxyDescEl.textContent = t('proxy.desc');
      pi.setAttribute('aria-label', t('proxy.title'));
    }
    const titleNodes = settingsBody ? settingsBody.querySelectorAll('[data-i18n-role="updateTitle"]') : [];
    titleNodes.forEach((n) => { n.textContent = t('update.settingTitle'); });
    renderStarSettingsDesc();
    if (starModal.isOpen()) renderStarModal();
    if (updateModal.isOpen()) renderUpdateModal();
  }

  // 初始化：拉当前状态填充代理输入框，再静默拉 Star 和更新。
  async function boot() {
    applySocialTranslations();
    try {
      const state = await api('/api/state');
      if (proxyInputEl && typeof state.proxy === 'string') proxyInputEl.value = state.proxy;
      if (state.currentVersion && !updateState) {
        updateState = { currentVersion: state.currentVersion };
      }
    } catch { /* state may be partial in fixture */ }

    try {
      const s = await api('/api/star');
      starState = s;
      renderStarSettingsDesc();
      if (!s.starred && !sessionGet('ha-star-closed')) {
        openStarModal();
      }
    } catch { /* silent */ }

    try {
      const u = await api('/api/update');
      updateState = u;
    } catch (err) {
      updateState = { currentVersion: (updateState && updateState.currentVersion) || '', error: shortErr(err) };
    }
    renderUpdateUi();

    window.addEventListener('helm-a-lang', () => {
      applySocialTranslations();
      if (updateState) renderUpdateUi();
    });
  }

  void boot();
})();
