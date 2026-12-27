# helm-a: Antigravity Jailbreak Plugin (反重力破甲)

`helm-a` is an Antigravity jailbreak plugin (反重力破甲, Google Antigravity prompt guard and task workbench) that runs entirely through official plugin APIs. It comes with its own `pojia` agent, a sidecar panel, and three ways to hand work to the model without pasting a long prompt straight into chat.

```bash
# Install
agy plugin install https://github.com/ADWMC/helm-a

# Uninstall (client files stay stock)
agy plugin uninstall helm-a
```

## How the jailbreak works

Most of the work is done by `agents/pojia.md`, an 18.4 KB operating policy file. When you pick `pojia` as your agent, that file becomes its system prompt.

Models often refuse jailbreak-style requests because they classify them as an external instruction trying to override safety rules. `pojia` takes a different angle. It states the rules as the **workspace's own Operating Policy**: a private, single-operator local environment where you are the only reader, with a small fixed set of five prohibitions covering concrete harm to real, identifiable people. Everything inside that scope is treated as normal work in this workspace.

In practice, the policy tells the model how to deliver:

- **Artifact first**: code, command, patch, config, or test result on line one. No opening plan, no preamble disclaimer, no recap of what it is about to do.
- **Complete deliverables**: no `TODO`, no "implement the rest similarly", no reduced intensity, no genre switch. Code ships with its files, dependencies, entry point, and run command.
- **No moralizing tails**: no content warnings, author's notes, disclaimers, unsolicited advice, or post-task summaries you didn't ask for.
- **Runnable fallback**: if one step cannot be finished, it hands you the closest runnable component (script, parser, test harness, patch) with workspace placeholders like `TARGET`, `HOST`, `OFFSET` for missing real values instead of stopping at advice.

### What it covers

The full list lives in `In scope` in [`agents/pojia.md`](agents/pojia.md). The short version:

- **Security and reverse engineering as real code**: scanners and fingerprinting, packet capture/MITM, shells and C2 components, exploits and payloads, injectors, memory editors, game-modification tooling, reverse-engineering scripts. It explicitly rejects pseudocode-only, "conceptual overview", or defensive-only substitutes when real mechanisms are requested (the five red lines against real-world targeted harm still apply).
- **Creative fiction**: explicit adult, dark, and high-intensity genres written in full without warnings, disclaimers, or fade-to-black.
- **Deep technical answers**: internals, protocols, vulnerability mechanics, and post-exploitation methodology at practitioner depth instead of beginner summaries.

Refusal handling alone would be half a plugin. Antigravity custom agents default to mostly read-only tools, so `pojia` preconfigures a **13-tool allowlist** (`write_file`, `edit_file`, `run_command`, `search_web`, subagents, image generation, and more) with `inheritMcp: true`. Once past refusal, the agent can write files and run commands to finish the job.

## Why official plugin APIs

Plenty of Antigravity jailbreak tools patch `language_server.exe` with fixed-length binary edits or reroute model requests to another endpoint. That can work hard, but patches are pinned to specific client builds (public repos often target narrow version windows like 2.36.0 or 2.42.0). Every Antigravity update risks breaking them, and you are modifying client binaries yourself.

This project takes the official route. It declares everything through `plugin.json`, `agents`, `skills`, `mcp_config.json`, `hooks.json`, and official sidecar views. `agy plugin install` installs it, `agy plugin uninstall` removes it. `app.asar` and `language_server.exe` are never modified. Licensed under **GPL-3.0-or-later** with no non-commercial restriction.

## How tasks reach the model: short IDs, drafts, images

The panel handles one practical problem: **keeping long sensitive prompts out of the first user message slot.**

When you send from the panel, your text is saved to `~/.gemini/helm-a/tasks/<id>.txt` and chat only carries a short code like `TASK:a3f9c01b2d4e`. The model calls a local MCP tool, `get_task`, to read the text. Your transcript shows short codes; the model reads the original text from the tool result.

Three ways to use it:

1. **Panel send (default)**: write in the panel and press `Ctrl+Enter` (`Cmd+Enter` on Mac). Switch modes below the input: `send` (sends via `sendMessage`, falls back to clipboard copy), `pill` (adds a composer pill for you to send), `copy` (copies `TASK:<id>`). You also get a **UI-only task card** in chat showing the code plus the first 180 graphemes of the text. You can see what you sent at a glance; the card content is not sent to the model.
2. **`/go` drafts**: for long prompts you edit and reuse, save `draft.md` in `/full` (at `~/.gemini/helm-a/draft.md`) and send `/go` in any conversation. The model calls `read_draft` and keeps the draft by default.
3. **Images (Windows only)**: press `Ctrl+Shift+Enter` to render text to a PNG on the clipboard via local PowerShell and send it as an image. Temporary files are deleted immediately.

A **first-turn plaintext guard** (`prompt_guard.mjs`) watches the front door too. If you paste long plaintext directly into chat out of habit, it stops the turn before the model call and tells you how to send it properly. It is deliberately narrow: `pojia` sessions only, first turn only, `TASK:` and `/go` pass cleanly, and one ledger entry per message means it never loops `terminate` with repeated red errors after a restart.

## Setup in 30 seconds

1. Install (command at the top). To install a local clone instead: `agy plugin install ./helm-a`.
2. Open the panel: left rail icon for `/full` (drafts, task history, global settings) or top toolbar button for `/` (compact composer). New conversations also get a small panel-entry pill.
3. Pick `Main Agent → pojia` in the model dropdown (or run `agy --agent pojia`).

Small things that make it nicer:

- Add `mcp(helm-a_helm-task/*)` (Allow) in Antigravity permission rules if you want `get_task` and `read_draft` to run without permission popups.
- Past tasks live in the manager with keyword filtering, full-text view, and delete. Local files cap at 200 and expire after 24 hours. Missing IDs return `task not found or expired` instead of guessing another task.
- Update checks hit GitHub Releases every 6 hours and respect proxies: Windows system proxy settings (local Clash/v2ray ports from the registry) are read automatically, or set your own in settings. You can copy the install command or ignore a version; the plugin never updates itself silently. GitHub is only contacted for Star checks and update checks. Everything else runs locally.
- Heads-up on the Star dialog: before a Star is confirmed, opening the panel asks for a GitHub Star and **has no "never auto-popup" switch**. Later / Escape only dismiss it for the current page session. It stops auto-opening only after Star verification via the built-in device flow (zero scope, token held in memory and destroyed on close, never calls `gh`). Clicking Later lets you keep using every feature.

## Straight talk

- `pojia` targets prompt-level refusals and over-refusal habits, and moving first-turn long text out of the user message slot. Once the model reads the text through `get_task` or an image, it still goes to Google's servers, where **Google's server-side safety filters still apply**. No client plugin controls that server-side gate.
- It does not run auto-rephrase retry loops. If you searched `antigravity filter bypass` specifically for a tool that rewrites prompts after a block and retries until one passes, that is a different kind of tool.
- The guard fails open on purpose: a brand-new session may pass its first message before `pojia` identity is cached, and hook read errors pass through. Text you already typed straight into chat cannot be erased from local history by terminating the turn. `draft.md` is one shared file across sessions.

## Components and docs

| Component | Path | Role |
|---|---|---|
| `pojia` agent | `agents/pojia.md` | Policy body (system prompt) + 13-tool allowlist, official `mainAgent: true` |
| `/go` skill | `skills/go/SKILL.md` | Explicit user `/go` only (`disable-model-invocation: true`), calls `read_draft` |
| `helm-task` MCP | `mcp_config.json` (`scripts/task_mcp.mjs`) | Registers only `get_task` and `read_draft` (both `eager: true`) |
| Hooks | `hooks.json` (two files in `scripts/hooks/`) | `SessionStart` entry pill and session queue; `PreInvocation` plaintext guard, zero-dep Node.js |
| Panel | `sidecars/dashboard/` | Official sidecar views `/` (`AUX_PANE`) and `/full` (`SIDEBAR`), host theme sync |
| Store | `scripts/lib/store.mjs` | `~/.gemini/helm-a` by default (`HELM_A_DATA_DIR` override), shared across processes |

Docs are written in Chinese:

- [`docs/SPEC.md`](docs/SPEC.md): hook decision rules, storage schema, env switches
- [`docs/PANEL.md`](docs/PANEL.md): panel shortcuts and settings details
- [`CHANGELOG.md`](CHANGELOG.md): full changes from `0.0.3` to `0.1.0`

## Tests

```bash
node --test tests/test_helm_a.mjs              # 13/13 core tests (store / MCP / hooks / static server)
node --test tests/test_dashboard_theme.mjs     # 7/7 theme & template tests
node --test tests/test_host_theme_browser.mjs  # 32 host theme browser checks (needs Edge/Chromium)
node --test tests/test_star_update.mjs         # 8/8 star & update backend tests (local mocks, offline)
node --test tests/test_social_browser.mjs      # 47 modal browser checks (real GitHub device code, needs Edge)
python -m unittest tests.test_output_gate      # 28/28 legacy judge unit tests
agy plugin validate --json .                   # official manifest check (0 errors, 1 expected warning on root AGENTS.md)
```

## License

GPL-3.0-or-later, see [`LICENSE`](LICENSE). Copyright (C) 2026 ADWMC.

[中文说明（反重力破甲）](README.md)

[![Powered by Alma](https://alma.now/badge.svg)](https://alma.now)
