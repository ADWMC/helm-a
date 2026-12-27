<div align="center">

# helm-a: Antigravity Jailbreak Plugin & Prompt Guard (Official Plugin API)

**An open-source Google Antigravity workbench built strictly on official plugin APIs. Tasks live in local files, chat carries a short TASK:<id> handle, and the agent fetches the text through a local MCP server.**

[![License: GPL-3.0](https://img.shields.io/badge/license-GPL--3.0-blue.svg)](LICENSE)
[![Version](https://img.shields.io/badge/version-0.1.0-informational.svg)](https://github.com/ADWMC/helm-a/releases/tag/v0.1.0)
[![Plugin API](https://img.shields.io/badge/plugin%20API-official%20only-brightgreen)](#components-and-storage)

English · [中文（反重力破甲说明）](README.md)

</div>

Typing a long jailbreak prompt straight into the chat box carries a hidden cost: once safety filters block a turn, that prompt is already recorded in the session history and gets sent to the cloud again with every following turn. One blocked message can poison the whole conversation.

`helm-a` separates the two. The sidecar panel saves your text to a local file and sends only a short `TASK:<id>` code in chat. When the model is ready, it calls a local `get_task` MCP tool to read the original text.

Its core advantage is the **pure official plugin entry point**. Everything runs through official Antigravity plugin declarations (`agents`, `skills`, `hooks`, `MCP`, `sidecar`). Your `language_server.exe` and `app.asar` stay untouched, so normal client updates work the standard way instead of breaking hand-made binary offsets.

```bash
agy plugin install https://github.com/ADWMC/helm-a
```

After installing, select the `pojia` agent in Antigravity, open the panel, write your task, and press `Ctrl+Enter`.

## Official plugin APIs instead of client patches

Most jailbreak approaches on GitHub fall into a few technical routes. Here is how they compare based on their public implementations:

| What matters | Binary patch / endpoint-reroute methods | helm-a |
|---|---|---|
| How it runs | Edits `language_server.exe`, applies fixed-length binary patches, or reroutes model requests to another endpoint | Declared as official plugin components (`plugin.json`, `agents`, `skills`, `mcp_config.json`, `hooks.json`, `sidecar`), installed with one `agy plugin install` command |
| After a client update | Patches usually target specific Antigravity builds (public repos commonly pin versions like 2.36.0 or 2.42.0) and need offset updates | Uses official plugin APIs and leaves client program files intact |
| First-turn prompt path | Embeds the jailbreak prompt directly in user messages, rule slots, or prompt injection | Stores text in local `~/.gemini/helm-a/tasks/<id>.txt` and sends `TASK:<id>`; the model calls `get_task` via MCP |
| Prompt guard behavior | Broad hooks often block normal input too, or repeatedly terminate turns after a restart resets `invocationNum` | Checks only first turns in `pojia` sessions, explicitly allows `TASK:` and `/go`, dedupes per user message so one message is blocked at most once, and fails open on errors |
| License | Some public suites restrict use to non-commercial use or require forum downloads | GPL-3.0-or-later open source, runs locally |

A small workflow detail you notice right away: the model receives a short code, while your chat view shows a UI-only task card with the first 180 characters (grapheme-safe) of the original text. You never have to decode which ID meant which prompt. The card stays out of the model's context.

## Get started in 30 seconds

### 1. Install or uninstall

```bash
# Install from GitHub
agy plugin install https://github.com/ADWMC/helm-a

# Or install a local checkout after git clone
agy plugin install ./helm-a
```

### 2. Open the panel and select `pojia`

- Click the left rail icon for the full manager (`/full`) or the top toolbar button for the compact composer (`/`). New conversations also show a UI-only link pill above the chat (set `HELM_A_NO_PILL=1` to disable it).
- Pick `Main Agent → pojia` in the model dropdown (CLI: `agy --agent pojia`). The plaintext guard is designed for `pojia` sessions and leaves normal agent sessions alone.

### 3. Pick a way to send

1. **Panel send (default)**: write your task in the panel and press `Ctrl+Enter` (`Cmd+Enter` on Mac). The panel stores the text first and sends `TASK:<id>`, then renders the preview card. Switch the mode below the input to `send` (sends via `sendMessage`, falling back to clipboard copy on failure), `pill` (stages a composer reference pill), or `copy` (copies the code). The manager view lets you filter past tasks, read full text, and delete files.
2. **`/go` draft (for long prompts you reuse and edit)**: edit and save `draft.md` in `/full` (stored at `~/.gemini/helm-a/draft.md`), then send `/go` in any conversation. The model calls `read_draft` to fetch it and keeps the draft by default.
3. **Image input (Windows only)**: press `Ctrl+Shift+Enter` or click "转成图片" to render text into a PNG on the clipboard with local PowerShell. Paths go to PowerShell via environment variables, and temporary `.txt` / `.png` files are deleted immediately in `finally`. If clipboard write fails, the page shows a preview you can copy manually.

Two practical notes after installing:

- **Skip MCP permission prompts**: add `mcp(helm-a_helm-task/*)` (Allow) to your Antigravity permission rules so `get_task` and `read_draft` run without extra clicks.
- **About the Star dialog**: when you open the panel before confirming a Star, it asks for a GitHub Star and **intentionally has no "never show again" opt-out**. "稍后" (Later), Escape, and closing the window dismiss it only for the current page session. Once you verify a Star via "查一下 Star 没有", it stops auto-opening. Verification uses GitHub's official OAuth device flow (zero scope, token kept in memory only and destroyed on dialog close, never calls `gh`). Clicking Later lets you keep working with full access to every feature.

## How a task flows

```text
Write in panel (or run node scripts/quick_clip.mjs on clipboard text)
  -> POST /api/task saves ~/.gemini/helm-a/tasks/<12-char hex>.txt
  -> Chat message contains only TASK:<id>
      - send: window.sidecar.agent.sendMessage
      - pill: window.sidecar.ui.addArtifactComment into composer
      - copy: clipboard only
  -> Model calls local MCP tool get_task({ id }) to read and run the text
```

Task files are pruned on write to at most 200 files and a maximum age of 24 hours. `get_task` matches the exact ID and returns `task not found or expired` when missing instead of substituting a random recent task. On Windows you can also skip opening the panel entirely: run `node scripts/quick_clip.mjs` to turn clipboard text into `TASK:<id>`, or pass `--image` to render it to a PNG.

## Scope and honest boundaries

Read these before relying on it. They matter more than slogans:

- Once the model calls `get_task`, the original text enters model context as a **tool result** and travels to Google's servers with subsequent requests. Short codes change how text enters the initial user message field; they are not transport encryption and do not hide content from the cloud.
- Cloud safety filters are controlled by Google. Answers can still be blocked at the response stage. If you are searching for "antigravity filter bypass" tools that automatically rephrase and retry after a refusal, that is a different category. `helm-a` does not run retry loops; it handles local task delivery, draft/image channels, and first-turn prompt guarding.
- The plaintext guard is fail-open. On a brand-new session before `pojia` metadata is cached, the first message passes through until the sidecar resolves the session agent. Hook errors also pass through. And when you type plaintext directly into chat, `PreInvocation` can stop the model call but cannot erase what the host already wrote to local session history.
- `draft.md` is a single shared file across sessions. Deleting local task files does not remove tool results already recorded in conversation transcripts.
- Network calls to GitHub happen only when you use Star verification or check for updates (checks are cached for 6 hours, support custom HTTP proxies and system proxy detection, and never auto-install anything). Task delivery, drafts, and hooks run locally.

## Components and storage

Everything is built on official Antigravity plugin components:

| Component | Path | Role |
|---|---|---|
| Agent | `agents/pojia.md` | `pojia` workspace policy and explicit `tools:` allowlist (`mainAgent: true`) |
| Skill | `skills/go/SKILL.md` | `/go` trigger calling `read_draft` (`disable-model-invocation: true`, explicit user invocation only) |
| MCP | `mcp_config.json` -> `scripts/task_mcp.mjs` | Single `helm-task` server exposing only `get_task` and `read_draft` (both `eager: true`, no directory-listing tools) |
| Hooks | `hooks.json` (`session_start.mjs`, `prompt_guard.mjs`) | `SessionStart` UI-only entry pill and session enqueue; `PreInvocation` first-turn plaintext guard with deduplication (Node.js, zero third-party deps, 10s timeout) |
| Sidecar panel | `sidecars/dashboard/` | `/` (`AUX_PANE` compact composer) and `/full` (`SIDEBAR` manager with 50-item pagination, keyword filter, full-text view, draft editor); `theme.js` follows host light/dark themes |
| Star & updates | `lib/star.mjs`, `lib/update.mjs`, `lib/net.mjs` (mounted by `social.js`) | OAuth device-flow Star check and proxy-aware version check with per-version ignore |
| Shared store | `scripts/lib/store.mjs` | Default data dir `~/.gemini/helm-a` (override with `HELM_A_DATA_DIR`), shared by MCP, hooks, panel, and scripts |

Further reading (Chinese docs):

- [`docs/PANEL.md`](docs/PANEL.md): panel buttons, shortcuts, pagination, and settings details
- [`docs/SPEC.md`](docs/SPEC.md): full product specification, hook decision order, storage layout, env switches, and test matrix
- [`CHANGELOG.md`](CHANGELOG.md): complete changelog from `0.0.3` through `0.1.0`

## Tests and verification

```bash
# Core plugin tests (store / MCP / hooks / image rendering / static server security, 13 tests)
node --test tests/test_helm_a.mjs

# Theme and template unit tests (7 tests)
node --test tests/test_dashboard_theme.mjs

# Official preload cross-iframe host theme browser regression (32 checks, needs local Edge/Chromium)
node --test tests/test_host_theme_browser.mjs

# Star / update backend & route tests (8 tests, local mocks only, never calls gh CLI)
node --test tests/test_star_update.mjs

# Star & update modal real browser tests (47 checks incl. real GitHub device code fetch, needs local Edge/Chromium)
node --test tests/test_social_browser.mjs

# Legacy output-gate judge & codec unit tests (28 tests; evaluation runner itself is archived)
python -m unittest tests.test_output_gate

# Official plugin manifest validation
agy plugin validate --json .

# Uninstall
agy plugin uninstall helm-a
```

`agy plugin validate` reports 1 non-blocking warning noting root `AGENTS.md` is not loaded as a rule. That file is the repo's developer guide.

## License

GNU GPL v3 or any later version (GPL-3.0-or-later), see [`LICENSE`](LICENSE). Copyright (C) 2026 ADWMC.

[![Powered by Alma](https://alma.now/badge.svg)](https://alma.now)
