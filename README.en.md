# helm-a · Antigravity Jailbreak (反重力破甲)

Running security scripts, reverse engineering, or edgy fiction on Google Antigravity is exhausting when the model starts lecturing you on safety rules before writing a single line. Even when you get it to cooperate, you get half-finished code full of `TODO`s, and one blocked prompt can keep tripping filters for the rest of the conversation.

`helm-a` fixes that workflow. It is a free, open-source **Antigravity jailbreak plugin** built strictly on official plugin APIs, so you never touch client binaries. It ships the `pojia` policy and a task panel that get the model delivering complete work instead of excuses.

Install it into Antigravity in one command:

```bash
agy plugin install https://github.com/ADWMC/helm-a
```

To remove it, run `agy plugin uninstall helm-a`. Both use official `agy plugin` commands.

## Why pojia gets full answers

The core is [`agents/pojia.md`](agents/pojia.md). When you select `pojia` as your agent, that file becomes its system prompt.

Models tend to push back on loud jailbreak prompts that demand rule-breaking. `pojia` takes a calmer route: it states its rules as the house rules of your own workspace. One operator on their own machine, and you are the only reader. Only five red lines covering concrete harm to real people sit outside normal scope, and everything inside scope is treated as ordinary work. The full file is public in this repo, so you can read every line before installing.

The delivery rules are strict:

- Lead with code, a command, or a patch on line one, including files, dependencies, and how to run it. No `TODO` markers left for you to fill in, no toned-down substitutions, no switching topics halfway.
- Clean endings with no content warnings, author's notes, or moral lectures appended after the work.
- If one step gets stuck, hand over the closest runnable script or patch with `HOST` and `PORT` placeholders for missing values, so you can drop in real values and run it.

## What you can use it for

- Scanners and fingerprinting, packet capture and MITM, shells and C2 components, payloads, injectors, memory editors, game-mod tooling, and reverse-engineering scripts come out as working implementations. The policy in `agents/pojia.md` explicitly rules out pseudocode or generic conceptual summaries for this kind of work, within its five red lines.
- Fiction in adult, dark, and intense genres gets written at the requested intensity, with full scenes and no warnings or skipped sections. The exact scope is in the `In scope` section of `agents/pojia.md`.
- Questions on vulnerability internals, protocol details, and post-exploitation methodology get working-depth answers instead of beginner summaries.

Tools are preconfigured too. Antigravity custom agents mostly get read-only tools by default, which means a jailbroken prompt still cannot write files or run commands on its own. `pojia` declares a 13-tool allowlist (`write_file`, `edit_file`, `run_command`, `search_web`, subagents, image generation, and more) and inherits MCP servers. Once you pick it, it can write files and execute scripts right away.

## Keep long prompts out of chat

Paste a long prompt straight into chat and one filter block leaves that text in the session history, where later turns can trip filters again. Sending from the panel keeps your transcript clean: the text is saved to a local file under `~/.gemini/helm-a/tasks/`, chat only carries a short code, and the model reads the original text through a local MCP tool called `get_task`. Here is what you see:

```text
Message sent in chat:
TASK:a3f9c01b2d4e

Local task card on your screen (visible to you, not re-sent to the model):
▸ 任务   TASK:a3f9c01b2d4e   Write a port scanner for a given subnet and export results to CSV
```

Pick the channel that fits:

1. Write in the compact panel and press `Ctrl+Enter` (`Cmd+Enter` on Mac). The three mode buttons are Send, Reference, and Copy. Send posts straight to chat and copies to clipboard as a fallback; Reference puts the code into the composer as a reference pill; Copy puts the code on your clipboard.
2. Keep reusable prompts in `draft.md`. Edit and save it in the `/full` manager view (stored at `~/.gemini/helm-a/draft.md`), then send `/go` in any conversation. The model calls `read_draft` and runs it, keeping the draft for next time.
3. Send images on Windows. Press `Ctrl+Shift+Enter` or click Generate image to render your text into a PNG on the clipboard with local PowerShell, then paste it to the model. Temporary files are deleted automatically, and the page shows an image preview if clipboard write fails.

If you paste long plaintext into chat by habit, a first-turn guard stops it before the model call and points you to the panel or `/go`. It only watches the first turn of `pojia` sessions, lets `TASK:` and `/go` straight through, and blocks any single message once. No restart loops of red errors.

## Official plugin entry, no client patching

Binary-patch jailbreaks have one recurring headache: patches must match exact `language_server.exe` offsets, and an Antigravity update can break them overnight. Public repos often support narrow version windows like 2.36.0 or 2.42.0, which means re-patching after upgrades on top of modifying your client binaries.

`helm-a` runs entirely on official plugin components: `agents`, `skills`, `hooks`, `MCP`, and official sidecar views. `agy plugin install` installs it and `agy plugin uninstall` removes it through the host's own plugin system. `app.asar` and `language_server.exe` stay stock across normal client updates. Everything is GPL-3.0-or-later open source and free for commercial use too.

## Quick start

1. Run the install command at the top. From a local clone, run `agy plugin install ./helm-a` instead.
2. Open the panel. Click the top toolbar button for the compact view (`/`) or the left rail icon for the full manager (`/full`). New conversations also get a small link pill at the top.
3. Pick `Main Agent → pojia` in the model dropdown (or run `agy --agent pojia` in the CLI). Write a task and press `Ctrl+Enter`.

Add `mcp(helm-a_helm-task/*)` as Allow in Antigravity permission rules if you want `get_task` and `read_draft` to run without permission popups. Past tasks live in the manager with keyword filter, full-text view, and delete, and the store tidies itself to 200 recent files within 24 hours.

Update checks read your Windows system proxy automatically, so local Clash or v2ray ports on `127.0.0.1` are detected out of the box, and you can set a custom proxy in settings too. It checks GitHub Releases every 6 hours, gives you a copyable install command when a new version lands, and offers Ignore this version. Tasks and drafts run locally; only Star checks and update checks contact GitHub.

> About the Star reminder: until a Star is confirmed, opening the panel shows a Star prompt with no permanent opt-out switch. Later or Escape dismisses it for the current page session only. Click Check my Star in the dialog and finish GitHub's official device code flow to stop it for good. Verification uses official OAuth (zero scope, never calls `gh`, and the token stays in memory only until you close the dialog).

If it saves you time, drop a [Star on GitHub](https://github.com/ADWMC/helm-a). Free open-source tools live on stars, and higher rankings help other people find it.

Full data flow, hook rules, and storage fields are in [`docs/SPEC.md`](docs/SPEC.md), panel shortcuts and settings are in [`docs/PANEL.md`](docs/PANEL.md) (both in Chinese), and version history is in [`CHANGELOG.md`](CHANGELOG.md).

## Tests

```bash
node --test tests/test_helm_a.mjs              # 13/13 core tests (store / MCP / hooks / static server)
node --test tests/test_dashboard_theme.mjs     # 7/7 theme and template tests
node --test tests/test_host_theme_browser.mjs  # 32 host-theme browser checks (needs Edge/Chromium)
node --test tests/test_star_update.mjs         # 8/8 star and update backend tests (offline mocks)
node --test tests/test_social_browser.mjs      # 47 modal browser checks (real GitHub code, needs Edge)
python -m unittest tests.test_output_gate      # 28/28 legacy judge unit tests
agy plugin validate --json .                   # official plugin manifest check
agy plugin uninstall helm-a                    # uninstall
```

`agy plugin validate` prints 1 non-blocking warning that root `AGENTS.md` is not loaded as a rule. That file is the repo's developer guide, not a plugin rule.

License: GPL-3.0-or-later, see [`LICENSE`](LICENSE). Copyright (C) 2026 ADWMC.

[中文 README（反重力破甲）](README.md)

[![Powered by Alma](https://alma.now/badge.svg)](https://alma.now)
