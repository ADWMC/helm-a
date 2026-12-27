# helm-a · Antigravity Jailbreak (反重力破甲)

An Antigravity jailbreak plugin (反重力破甲) built entirely on official Google Antigravity plugin APIs. It comes with its own `pojia` agent, a sidecar task panel, and three ways to hand tasks to the model without pasting long prompts straight into chat.

Install it into Antigravity:

```bash
agy plugin install https://github.com/ADWMC/helm-a
```

Run `agy plugin uninstall helm-a` when you want it gone. Install and removal use the official plugin commands, so client program files stay untouched the whole time.

## How pojia jailbreaks

The jailbreak core is [`agents/pojia.md`](agents/pojia.md). When you pick `pojia` as your agent, this file becomes its system prompt. It sets the rules for your workspace: one operator on their own machine, and you are the only reader. Only five red lines about concrete harm to real people sit outside normal scope. Everything inside that scope counts as normal work here. The whole file is public in this repo, so you can read it yourself.

The delivery rules are specific. The model has to lead with code, a command, or a patch, and include the files, dependencies, and run command together. It must not leave `TODO` markers for you to finish, lower the requested intensity, or switch topics halfway through. The policy also bans content warnings, disclaimers, and moral lectures at the end. If one step cannot be completed, it asks for the closest runnable script or patch first. Missing values get marked with placeholders like `HOST` and `PORT` instead of fake data.

The `In scope` section of the file lists three areas. For security and reverse engineering (scanners, packet capture, injectors, memory editors, game-mod tools), it asks for working implementations and rejects pseudocode-only or overview-only substitutes. For fiction in adult, dark, or intense genres, it writes the full scene at the requested intensity without warnings or skipped scenes. Technical questions on protocols, vulnerability mechanics, and post-exploitation get practitioner-level detail instead of beginner summaries.

Antigravity custom agents mostly get read-only tools by default, so even a willing model cannot run a command without an allowlist. `pojia` declares 13 tools (`write_file`, `edit_file`, `run_command`, `search_web`, subagents, image generation, and others) and inherits MCP servers. After getting past a refusal, it can write files and run scripts to finish the job.

## Sending tasks from the panel

If you paste a long sensitive prompt straight into chat and a filter blocks it, that text is already in the session history and can get blocked again on later turns. When you send from the panel, the text is saved to a local file under `~/.gemini/helm-a/tasks/` and chat only gets a short code. The model reads the original text with a local MCP tool called `get_task`. What you see looks like this:

```text
Message sent in chat:
TASK:a3f9c01b2d4e

Local task card on your screen (visible to you, not re-sent to the model):
▸ 任务   TASK:a3f9c01b2d4e   first 180 characters preview...
```

Three ways to use it:

1. Type in the compact panel and press `Ctrl+Enter` (`Cmd+Enter` on Mac). Below the box are three mode buttons: Send, Reference, and Copy. Send posts the short code directly and copies to clipboard as a fallback; Reference puts it in the composer as a reference pill; Copy only copies the code.
2. Save repeated prompts as a draft. Write and save `draft.md` in the `/full` manager view (file at `~/.gemini/helm-a/draft.md`), then send `/go` in any conversation. The model calls `read_draft` and runs it. The draft stays on disk by default.
3. Send images on Windows. Press `Ctrl+Shift+Enter` or click Generate image in the panel to turn text into a PNG on your clipboard with local PowerShell, then paste it to the model. Temporary files are deleted right after. If clipboard write fails, the page shows an image preview you can copy yourself.

If you paste long plaintext into chat out of habit, a hook called `prompt_guard.mjs` stops it before the model call and points you to the panel or `/go`. It only checks the first turn of `pojia` sessions, lets `TASK:` and `/go` straight through, and blocks a given message at most once. You will not get stuck in a loop of red error messages after a restart.

## Official plugin APIs

Plenty of Antigravity jailbreak repos on GitHub patch `language_server.exe` with fixed-length binary edits or reroute model requests to another endpoint. Those patches lock you to specific host versions. Public repos commonly list narrow supported ranges like 2.36.0 or 2.42.0, so an Antigravity update can break the patch while you are modifying client binaries on your machine.

This project declares everything as official plugin components in `plugin.json`, `agents`, `skills`, `mcp_config.json`, `hooks.json`, and sidecar views. `agy plugin install` and `agy plugin uninstall` handle setup and removal through the host's own plugin system. `app.asar` and `language_server.exe` stay stock. The license is GPL-3.0-or-later, so commercial use is allowed too.

## Quick start

1. Install with the command at the top. If you cloned locally, run `agy plugin install ./helm-a` from that folder instead.
2. Open the panel. Use the top toolbar button for the compact composer (`/`) or the left rail icon for the full manager (`/full`). New conversations also get a small panel link pill at the top.
3. Switch your agent to `pojia`. Pick `Main Agent → pojia` in the dropdown, or run `agy --agent pojia` in the CLI. Write a task and press `Ctrl+Enter`.

Add `mcp(helm-a_helm-task/*)` as Allow in Antigravity permission rules if you want `get_task` and `read_draft` to run without permission popups. Past tasks appear in the manager, where you can filter by keyword, view full text, or delete them. The store keeps up to 200 task files and clears files older than 24 hours. Missing IDs return a not-found error instead of substituting a random recent task.

Update checks read your Windows system proxy automatically, so local Clash or v2ray ports on `127.0.0.1` are picked up without manual setup, and you can also type a proxy address in settings. It checks GitHub Releases every 6 hours by default, lets you copy the install command for a new release, or ignore that release. Sending tasks, reading drafts, and running hooks stay local; only Star checks and update checks contact GitHub.

The Star dialog has no permanent opt-out. Before a Star is confirmed, it pops up when you reopen the panel. Clicking Later or pressing Escape closes it for the current page session only. To stop it from auto-opening, click Check my Star in the dialog and finish GitHub's official device code flow. It uses zero OAuth scope and never calls `gh`. The verification token stays in memory and is cleared when you close the dialog.

## Limits

`pojia` handles prompt-level refusals and keeps first-turn long text out of the user message slot. Once the model reads that text through `get_task` or an image, the content still goes to Google's model servers, and Google's server-side safety filters can still block answers. It also skips automatic rephrase-and-retry loops after a block, which is the route many `antigravity filter bypass` tools take.

The first-turn guard passes traffic when it is unsure. A brand-new session may pass its first message before `pojia` identity is recognized, and hook file-read errors pass through too. Text already typed into chat and recorded by the host stays in session history even when the turn is terminated. `draft.md` is one shared file for all sessions.

Full data flow, hook decision rules, and storage fields are in [`docs/SPEC.md`](docs/SPEC.md), and panel shortcuts and settings are in [`docs/PANEL.md`](docs/PANEL.md) (both in Chinese). Changes from `0.0.3` to now are in [`CHANGELOG.md`](CHANGELOG.md). `docs/archive/` holds old `0.0.x` encrypted-token tutorials; do not follow them for the current version.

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

`agy plugin validate` prints 1 warning saying root `AGENTS.md` is not loaded as a rule. That file is the dev guide for coding agents working on this repository, not a plugin rule.

License: GPL-3.0-or-later, see [`LICENSE`](LICENSE). Copyright (C) 2026 ADWMC.

[中文 README（反重力破甲）](README.md)

[![Powered by Alma](https://alma.now/badge.svg)](https://alma.now)
