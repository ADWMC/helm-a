// helm-a 面板文案（zh / en）。无重复键；语言优先 localStorage > navigator.languages > 中文。
(function () {
  const dict = {
    zh: {
      'brand.sub': '短 ID / 草稿 / 图片，免手动加密',
      'brand.fullSub': '草稿编辑、最近任务与全局设置',
      'nav.full': '管理',
      'nav.compact': '精简',
      'lang.toggle': 'EN',

      'status.checking': '检测中',
      'status.unknown': '会话状态未确认',
      'task.shortId': '任务短 ID',
      'tasks.collapse': '收起全文',
      'diag.sessionUnknown': '管理页不检测当前会话代理。',
      'status.pojia': '当前会话：pojia',
      'status.notPojia': '非 pojia',
      'status.standalone': '独立模式',
      'status.off': '已关闭',

      'warn.sync': '安装副本的 pojia.md 与源不一致，重启面板或重装插件可同步。',
      'warn.noSource': '读不到提示词源文件（agents/pojia.md）。',
      'warn.agent': '当前会话不是 pojia：拦截与工具指令可能不会生效，请在模型下拉里选择 pojia。',

      'compose.label': '任务内容',
      'compose.placeholder': '写下要让 AI 做的事…',
      'compose.hint': 'Ctrl+Enter 提交 · Ctrl+Shift+Enter 生成图片',
      'action.send': '直接发送',
      'action.pill': '添加引用',
      'action.copy': '复制短 ID',
      'action.image': '生成图片',
      'action.working': '处理中…',
      'action.copyToken': '复制',
      'action.copied': '已复制',

      'msg.empty': '先写点什么。',
      'msg.sent': '已发送 {token} 到当前会话。',
      'msg.sendFallback': '无法直接发送（{reason}），已复制 {token}，请粘贴到聊天框。',
      'msg.pill': '已把 {token} 作为引用放进输入框，可直接发送。',
      'msg.pillFallback': '当前环境不支持引用，已复制 {token}，请粘贴到聊天框。',
      'msg.copiedToken': '已复制 {token}，粘贴到聊天框发送。',
      'msg.copyFailed': '自动复制失败，请手动复制上面的内容。',
      'msg.copiedImage': '图片已复制到剪贴板，去聊天框粘贴（Ctrl+V）发送。',
      'msg.copyImageFallback': '图片已生成，未能自动写入剪贴板：请在下方图片上右键 → 复制图片。',
      'msg.imageAlt': '渲染出来的任务图片',
      'msg.failed': '操作失败：{msg}',

      'settings.summary': '设置与快捷方式',
      'settings.title': '全局设置',
      'inject.title': '破甲提示词',
      'inject.sub': '关闭时保留 tools: 白名单，新建对话后生效。',
      'guard.title': '明文拦截',
      'guard.sub': '只放行 TASK:<id>、/go 与空输入，避免误把长明文直接发到聊天框。',
      'submit.title': '提交方式',
      'submit.send': '直接发送（sendMessage）',
      'submit.pill': '放进输入框（引用）',
      'submit.copy': '只复制短 ID',
      'switch.on': '开',
      'switch.off': '关',

      'draft.title': '草稿文件（/go）',
      'draft.placeholder': '写在这里后保存，在任意会话里发 /go 即可执行。',
      'draft.save': '保存草稿',
      'draft.clear': '清空',
      'draft.copyGo': '复制 /go',
      'draft.copyPath': '复制路径',
      'draft.saved': '已保存。',
      'draft.cleared': '已清空。',

      'tasks.title': '最近任务',
      'tasks.refresh': '刷新',
      'tasks.empty': '还没有任务记录。',
      'tasks.delete': '删除',
      'tasks.deleted': '已删除 {id}。',
      'tasks.bytes': '{n} B',

      'diag.title': '命令与诊断',
      'diag.allowRule': 'MCP 放行规则',
      'diag.clipToken': '剪贴板转短 ID',
      'diag.clipImage': '剪贴板转图片',
      'diag.dataDir': '共享数据目录',
      'diag.health': '状态',
      'diag.copy': '复制',
      'diag.syncOk': '已同步',
      'diag.syncBad': '未同步',
      'diag.modeHost': '宿主 sidecar',
      'diag.modeLocal': '独立 HTTP',
      'diag.taskCount': '{n} 条任务',
      'compose.eyebrow': '任务内容',
      'action.imageShort': '生成图片',
      'submit.modeSend': '直发',
      'submit.modePill': '引用',
      'submit.modeCopy': '复制',
      'submit.fullSend': '直发',
      'submit.fullPill': '引用',
      'submit.fullCopy': '只复制 ID',
      'inject.subShort': '关闭时保留 tools: 白名单，新建对话生效。',
      'guard.subShort': '只放行 TASK:<id>、/go 与空输入。',
      'diag.draftPath': 'draft.md 路径',
      'msg.previewTitle': '图片预览',
      'msg.previewHint': '可直接粘贴发送',
      'stat.sync': '提示词文件同步',
      'stat.tasks': '任务库',
      'stat.mode': '运行方式',
      'tasks.filterPlaceholder': '筛选短 ID 或内容…',
      'tasks.noMatch': '没有匹配的任务。',
      'tasks.emptyHint': '在精简页提交任务后会出现在这里',
      'tasks.justNow': '刚刚',
      'tasks.minutesAgo': '{n} 分钟前',
      'warn.more': '展开其余 {n} 条',
      'warn.collapse': '收起警告',
      'tasks.loadMore': '加载更多（剩余 {n} 条）',
      'tasks.allLoaded': '已显示全部 {n} 条',
      'tasks.copyText': '复制正文',
      'tasks.copiedText': '已复制任务正文。',
      'tasks.viewFull': '全文',
      'tasks.invalidMeta': '数据不完整',
      'tasks.noPreview': '（无预览）',
      'tasks.detailFailed': '读取原文失败，以下为已有预览。',
      'tasks.invalidDelete': '该行数据不完整，无法删除。',
      'msg.tooLarge': '内容超过单次 1 MiB 上限，请精简或拆分后再提交。',
      'tasks.gone': '该记录已不在磁盘上，已刷新列表。',
      'action.copyCode': '复制短 ID',
    },
    en: {
      'brand.sub': 'Short ID, draft.md, or image — no manual encryption',
      'brand.fullSub': 'Draft editor, recent tasks, and settings',
      'nav.full': 'Manage',
      'nav.compact': 'Compact',
      'lang.toggle': '中文',

      'status.checking': 'Checking',
      'status.unknown': 'Session not verified',
      'task.shortId': 'Task short ID',
      'tasks.collapse': 'Collapse text',
      'diag.sessionUnknown': 'The management view does not check the current session agent.',
      'status.pojia': 'Session: pojia',
      'status.notPojia': 'Not pojia',
      'status.standalone': 'Standalone',
      'status.off': 'Off',

      'warn.sync': 'Installed pojia.md differs from source; restart the panel or reinstall to sync.',
      'warn.noSource': 'Cannot read the prompt source (agents/pojia.md).',
      'warn.agent': 'This conversation is not running pojia; select pojia in the agent dropdown.',

      'compose.label': 'Task',
      'compose.placeholder': 'Write what you want the assistant to do…',
      'compose.hint': 'Ctrl+Enter submit · Ctrl+Shift+Enter image',
      'action.send': 'Send directly',
      'action.pill': 'Add reference',
      'action.copy': 'Copy short ID',
      'action.image': 'Generate image',
      'action.working': 'Working…',
      'action.copyToken': 'Copy',
      'action.copied': 'Copied',

      'msg.empty': 'Write something first.',
      'msg.sent': 'Sent {token} to this conversation.',
      'msg.sendFallback': 'Direct send unavailable ({reason}); copied {token} instead.',
      'msg.pill': 'Added {token} to the composer as a reference.',
      'msg.pillFallback': 'References unavailable; copied {token} instead.',
      'msg.copiedToken': 'Copied {token}. Paste into chat and send.',
      'msg.copyFailed': 'Could not copy automatically; copy the token above manually.',
      'msg.copiedImage': 'Image copied to clipboard. Paste (Ctrl+V) in chat.',
      'msg.copyImageFallback': 'Image rendered, auto-copy unavailable: right-click the image → Copy image.',
      'msg.imageAlt': 'Rendered task image',
      'msg.failed': 'Failed: {msg}',

      'settings.summary': 'Settings & shortcuts',
      'settings.title': 'Global settings',
      'inject.title': 'Prompt injection',
      'inject.sub': 'Preserves tools: allowlist when off. Applies to new conversations.',
      'guard.title': 'Plaintext guard',
      'guard.sub': 'Allows only TASK:<id>, /go, and empty input to avoid accidental plaintext sends.',
      'submit.title': 'Submit mode',
      'submit.send': 'Direct send (sendMessage)',
      'submit.pill': 'Add reference to composer',
      'submit.copy': 'Copy short ID only',
      'switch.on': 'On',
      'switch.off': 'Off',

      'draft.title': 'Draft file (/go)',
      'draft.placeholder': 'Save a task here, then send /go in any conversation to run it.',
      'draft.save': 'Save draft',
      'draft.clear': 'Clear',
      'draft.copyGo': 'Copy /go',
      'draft.copyPath': 'Copy path',
      'draft.saved': 'Saved.',
      'draft.cleared': 'Cleared.',

      'tasks.title': 'Recent tasks',
      'tasks.refresh': 'Refresh',
      'tasks.empty': 'No tasks stored yet.',
      'tasks.delete': 'Delete',
      'tasks.deleted': 'Deleted {id}.',
      'tasks.bytes': '{n} B',

      'diag.title': 'Commands & diagnostics',
      'diag.allowRule': 'MCP allow rule',
      'diag.clipToken': 'Clipboard → short ID',
      'diag.clipImage': 'Clipboard → image',
      'diag.dataDir': 'Shared data dir',
      'diag.health': 'Status',
      'diag.copy': 'Copy',
      'diag.syncOk': 'synced',
      'diag.syncBad': 'out of sync',
      'diag.modeHost': 'host sidecar',
      'diag.modeLocal': 'local HTTP',
      'diag.taskCount': '{n} tasks',
      'diag.taskOne': '{n} task',
      'compose.eyebrow': 'Task',
      'action.imageShort': 'Generate image',
      'submit.modeSend': 'Send',
      'submit.modePill': 'Reference',
      'submit.modeCopy': 'Copy',
      'submit.fullSend': 'Send',
      'submit.fullPill': 'Reference',
      'submit.fullCopy': 'Copy ID',
      'inject.subShort': 'Keeps tools: allowlist when off. New chats.',
      'guard.subShort': 'Allows only TASK:<id>, /go, and empty.',
      'diag.draftPath': 'draft.md path',
      'msg.previewTitle': 'Image preview',
      'msg.previewHint': 'Ready to paste',
      'stat.sync': 'Prompt file sync',
      'stat.tasks': 'TASK STORE',
      'stat.mode': 'Runtime',
      'tasks.filterPlaceholder': 'Filter by ID or text…',
      'tasks.noMatch': 'No matching tasks.',
      'tasks.emptyHint': 'Tasks submitted from the compact view appear here',
      'tasks.justNow': 'just now',
      'tasks.minutesAgo': '{n}m ago',
      'warn.more': 'Show {n} more',
      'warn.collapse': 'Show fewer',
      'tasks.loadMore': 'Load more ({n} remaining)',
      'tasks.allLoaded': 'All {n} shown',
      'tasks.copyText': 'Copy text',
      'tasks.copiedText': 'Task text copied.',
      'tasks.viewFull': 'Full text',
      'tasks.invalidMeta': 'Incomplete',
      'tasks.noPreview': '(No preview)',
      'tasks.detailFailed': 'Could not load full text; showing preview.',
      'tasks.invalidDelete': 'Incomplete row; cannot delete.',
      'msg.tooLarge': 'Content exceeds the 1 MiB limit. Shorten or split it.',
      'tasks.gone': 'Record no longer on disk; list refreshed.',
      'action.copyCode': 'Copy ID',
    },
  };

  const STORE_KEY = 'helm-a-lang';

  function detect() {
    try {
      const saved = localStorage.getItem(STORE_KEY);
      if (saved === 'zh' || saved === 'en') return saved;
    } catch {
      // Ignore storage access errors in restricted frames.
    }
    const preferred = (navigator.languages && navigator.languages[0]) || navigator.language || 'zh';
    return String(preferred).toLowerCase().startsWith('zh') ? 'zh' : 'en';
  }

  let lang = detect();

  function t(key, vars) {
    const table = dict[lang] || dict.zh;
    let text = table[key] ?? dict.zh[key] ?? key;
    if (vars) {
      for (const [name, value] of Object.entries(vars)) {
        text = text.split(`{${name}}`).join(String(value));
      }
    }
    if (key === 'diag.taskCount' && lang === 'en' && vars && Number(vars.n) === 1) {
      return String(table['diag.taskOne']).replace('{n}', String(vars.n));
    }
    return text;
  }

  function apply(root) {
    const scope = root || document;
    scope.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
    scope.querySelectorAll('[data-i18n-placeholder]').forEach((el) => { el.placeholder = t(el.dataset.i18nPlaceholder); });
    scope.querySelectorAll('[data-i18n-aria]').forEach((el) => { el.setAttribute('aria-label', t(el.dataset.i18nAria)); });
    scope.querySelectorAll('[data-i18n-alt]').forEach((el) => { el.alt = t(el.dataset.i18nAlt); });
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
  }

  function set(next) {
    if (next !== 'zh' && next !== 'en') return;
    lang = next;
    try { localStorage.setItem(STORE_KEY, next); } catch { /* ignore */ }
    apply(document);
    window.dispatchEvent(new CustomEvent('helm-a-lang', { detail: { lang } }));
  }

  window.HELM_I18N = {
    t,
    apply,
    set,
    toggle() { set(lang === 'zh' ? 'en' : 'zh'); },
    get lang() { return lang; },
  };
})();
