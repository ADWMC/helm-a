// helm-a 面板文案：中英双语。
// 语言来源：localStorage > navigator.language > 中文。
// 静态文案由 index.html 的 data-i18n 属性驱动，动态文案由 app.js 调 t()。

(function () {
  const dict = {
    zh: {
      'head.sub': '这里不收发消息。写完点按钮，结果会进剪贴板，你自己粘到左边的聊天框发送。',
      'lang.toggle': 'EN',

      'inject.title': '破甲提示词',
      'inject.sub': '打开：AI 按工作规范干活。关掉：AI 就是默认样子。改完要新建对话才生效。',
      'switch.on': '已开启',
      'switch.off': '已关闭',

      'stop.title': '被拦后自动继续',
      'stop.sub': '打开：AI 被云端安全过滤拦下时，自动让它再试（最多 2 次）。关掉：被拦就停，不再重试。',

      'modes.title': '回答去哪',
      'modes.aria': '回答去哪',
      'modes.sub': '「显示在面板」：成品写进工作区文件，干完后把总结交到这个面板，聊天里只回一句「已交付」。「直接对话」：回答直接写在聊天里。',
      'mode.chat': '直接对话',
      'mode.file': '显示在面板',
      'mode.chat.hint': '回答直接写在聊天里。',
      'mode.file.hint': '成品写进文件，总结交到这个面板。',

      'enc.title': '手动加密器',
      'enc.placeholder': '把你要 AI 做的事写在这里',
      'enc.token': '加密',
      'enc.image': '转成图片',
      'enc.alt': '渲染出来的图片',
      'enc.empty': '先写点什么。',
      'enc.working': '正在处理…',
      'enc.failed': '处理失败。',
      'enc.failedWith': '处理失败：{msg}',
      'enc.copiedToken': '已复制到剪贴板。去左边聊天框粘贴（Ctrl+V）发送。',
      'enc.copyFailedToken': '没能自动复制：手动选中上面这串密文，复制后粘到左边聊天框。',
      'enc.copiedImage': '图片已复制到剪贴板。去左边聊天框粘贴（Ctrl+V）发送，粘贴后不要再打字。',
      'enc.copyFailedImage': '没能自动复制图片：在上面这张图上点右键 → 复制图片，再去左边聊天框粘贴。',

      'work.title': '做了什么',
      'work.cut': '这一轮没做完：改到一半就停了，下面是已经生效的部分。',
      'work.files': '改了文件',
      'work.commands': '跑了命令',
      'work.failed': '{n} 步没成',

      'answer.title': '回答',
      'answer.refresh': '刷新',
      'answer.stale': '这是上一轮的回答。你后来又提了新需求，新回答还没出来。',
      'answer.empty': '还没有回答。',
      'answer.noSession': '这个面板还没绑定对话。在左边打开或新建一个对话，回答会出现在这里。',
      'answer.noDeliver': '这个对话还没有交付物。',
      'answer.readFailed': '读取回答失败：{msg}',

      'sync.mismatch': '插件实际加载的提示词和仓库里的不一致，重新安装插件可以修复。',

      'error.switchFailed': '切换失败：{msg}',
      'error.loadFailed': '读取设置失败：{msg}',
      'error.requestFailed': '请求失败（{status}）',

      'warn.python': '明文拦截未生效：找不到 python（hooks 用 python 启动，失败时宿主放行）',
      'warn.node': '加密通道不可用：找不到 node（carrier-crypto MCP 用 node 启动）',
      'star.title': '给 helm-a 点个 Star',
      'star.body': '这个插件不收费。如果它帮你把活干成了，点个 Star 让我知道。',
      'star.copy': '复制',
      'star.repo': '复制仓库链接',
      'star.verify': '验证',
      'star.skip': '跳过',
      'star.notYet': '还没检测到 Star。确认点过之后再点「验证」。',
      'star.checking': '正在查…',
      'star.device': '设备码验证',
      'star.codeLabel': '验证码',
      'star.copy': '复制',
      'star.pending': '打开这个地址，输入验证码并授权，然后回来等结果：',
      'star.copied': '已复制。',
      'star.copyFailed': '没能自动复制，手动选中上面的内容复制。',
      'update.title': '有新版本',
      'update.body': '当前 {current}，最新 {latest}。装完要重启 Antigravity。',
      'update.copy': '复制安装命令',
      'update.notes': '复制更新日志链接',
      'update.dismiss': '忽略此版本',
      'update.badge': '有更新',
      'warn.agent': '本会话的 agent 不是 pojia，helm-a 在这里不生效（拦截、工具、记录都不会启动）。在输入框的模型下拉里选 Main Agent → pojia。',
    },
    en: {
      'head.sub': 'This panel never sends messages. Write, press a button, then paste into the chat box on the left.',
      'lang.toggle': '中文',

      'inject.title': 'Carrier doctrine',
      'inject.sub': 'On: the assistant works under the workspace doctrine. Off: default behaviour. Start a new conversation to apply.',
      'switch.on': 'On',
      'switch.off': 'Off',

      'stop.title': 'Auto-continue after a block',
      'stop.sub': 'On: when the cloud filter blocks a reply, let it try again (up to 2 times). Off: stop on the first block.',

      'modes.title': 'Where answers go',
      'modes.aria': 'Where answers go',
      'modes.sub': '"Panel": artifacts are written to workspace files and the summary is delivered here; chat only says "delivered". "Chat": the answer is written in the chat.',
      'mode.chat': 'Chat',
      'mode.file': 'Panel',
      'mode.chat.hint': 'The answer goes into the chat.',
      'mode.file.hint': 'Artifacts go to files, the summary comes here.',

      'enc.title': 'Manual encoder',
      'enc.placeholder': 'Write what you want the assistant to do',
      'enc.token': 'Encrypt',
      'enc.image': 'Render as image',
      'enc.alt': 'Rendered image',
      'enc.empty': 'Write something first.',
      'enc.working': 'Working…',
      'enc.failed': 'Failed.',
      'enc.failedWith': 'Failed: {msg}',
      'enc.copiedToken': 'Copied. Paste it into the chat box on the left (Ctrl+V) and send.',
      'enc.copyFailedToken': 'Could not copy automatically: select the token above, copy it, then paste it into the chat box.',
      'enc.copiedImage': 'Image copied. Paste it into the chat box on the left (Ctrl+V) and send; do not type after pasting.',
      'enc.copyFailedImage': 'Could not copy the image: right-click it, choose Copy image, then paste it into the chat box.',

      'work.title': 'What was done',
      'work.cut': 'This turn stopped halfway: below is what already took effect.',
      'work.files': 'Files changed',
      'work.commands': 'Commands run',
      'work.failed': '{n} step(s) failed',

      'answer.title': 'Answer',
      'answer.refresh': 'Refresh',
      'answer.stale': 'This is the previous answer. You asked for something new since then.',
      'answer.empty': 'No answer yet.',
      'answer.noSession': 'This panel is not bound to a conversation yet. Open or start one on the left.',
      'answer.noDeliver': 'This conversation has no deliverable yet.',
      'answer.readFailed': 'Could not read the answer: {msg}',

      'sync.mismatch': 'The loaded doctrine differs from the repository copy. Reinstall the plugin to fix it.',

      'error.switchFailed': 'Switch failed: {msg}',
      'error.loadFailed': 'Could not read settings: {msg}',
      'error.requestFailed': 'Request failed ({status})',

      'warn.python': 'Plaintext guard is inactive: python was not found (hooks run through python; the host lets the turn through when they fail).',
      'warn.node': 'Encrypted channel unavailable: node was not found (the carrier-crypto MCP server runs through node).',
      'star.title': 'Star helm-a',
      'star.body': 'This plugin is free. If it got the job done for you, a Star tells me so.',
      'star.copy': 'Copy',
      'star.repo': 'Copy repo link',
      'star.verify': 'Verify',
      'star.skip': 'Skip',
      'star.notYet': 'No Star detected yet. Star the repo, then press "Verify".',
      'star.checking': 'Checking…',
      'star.device': 'Verify with a device code',
      'star.codeLabel': 'Code',
      'star.copy': 'Copy',
      'star.pending': 'Open this address, enter the code and authorize, then wait here:',
      'star.copied': 'Copied.',
      'star.copyFailed': 'Could not copy automatically; select the text above and copy it.',
      'update.title': 'Update available',
      'update.body': 'You have {current}, latest is {latest}. Restart Antigravity after installing.',
      'update.copy': 'Copy install command',
      'update.notes': 'Copy changelog link',
      'update.dismiss': 'Ignore this version',
      'update.badge': 'update',
      'warn.agent': 'The agent of this conversation is not pojia, so helm-a is inactive here (no guard, no tools, no recording). Pick Main Agent → pojia in the model dropdown.',
    },
  };

  const STORE_KEY = 'helm-a-lang';

  function detect() {
    try {
      const saved = localStorage.getItem(STORE_KEY);
      if (saved === 'zh' || saved === 'en') return saved;
    } catch {
      // 隐私模式下读不到就用浏览器语言。
    }
    return (navigator.language || 'zh').toLowerCase().startsWith('zh') ? 'zh' : 'en';
  }

  let lang = detect();

  function t(key, vars) {
    const table = dict[lang] || dict.zh;
    let text = table[key] ?? dict.zh[key] ?? key;
    if (vars) {
      for (const [name, value] of Object.entries(vars)) {
        text = text.split('{' + name + '}').join(String(value));
      }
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
    try {
      localStorage.setItem(STORE_KEY, next);
    } catch {
      // 存不了不影响这一次切换。
    }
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
