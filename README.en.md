# helm-a

[中文](README.md) · English

A local workbench plugin built strictly on official Antigravity plugin APIs (`agents`, `skills`, `mcp_config.json`, `hooks.json`, and `sidecar`). It replaces manual encryption and copy-paste with keyless local short IDs (`TASK:<id>`), a draft file (`/go`), and Windows image rendering.

> Scope note: this plugin only redirects the initial `USER_INPUT` path. It does not provide transport or cloud confidentiality: once the model calls `get_task`, the plaintext tool result enters model context and subsequent requests sent to the cloud. It never uses CDP injection or `app.asar` patching.

## Quick start

1. Install:

   ```bash
   agy plugin install https://github.com/ADWMC/helm-a
   # local checkout: agy plugin install ./helm-a
   ```

2. Open the UI:
   - Left rail icon opens the full manager view (`/full`, `SIDECAR_UI_ENTRYPOINT_SIDEBAR`).
   - Top toolbar icon opens the compact composer (`/`, `SIDECAR_UI_ENTRYPOINT_AUX_PANE`).
   - New conversations include a UI-only link pill to open the panel (disable with `HELM_A_NO_PILL=1`).

3. Select the agent: choose `Main Agent → pojia` in the model dropdown (CLI: `agy --agent pojia`).

4. Write a task in the panel and press `Ctrl+Enter` (or `Cmd+Enter`):
   - **Direct send** (default): calls host `sendMessage` with `TASK:<id>` (falls back to copying to clipboard if unavailable or on failure).
   - **Stage as pill**: adds a pending composer pill via `addArtifactComment` (falls back to copying).
   - **Copy short ID**: copies `TASK:<id>` to the clipboard.
   - **Render image** (`Ctrl+Shift+Enter`, **Windows only**): renders PNG directly to the clipboard and deletes temp files immediately.

5. Panel-free paths (**both** `quick_clip.mjs` modes are **Windows-only** because clipboard read/write uses PowerShell):
   - Edit and save `~/.gemini/helm-a/draft.md`, then send `/go` in any conversation.
   - Run `node scripts/quick_clip.mjs` (clipboard text → `TASK:<id>`) or `node scripts/quick_clip.mjs --image` (clipboard text → PNG).

6. Optional zero-prompt setup: add `mcp(helm-a_helm-task/*)` to your Antigravity Allow permission rules.

## Components

| Component | Path | Purpose |
|---|---|---|
| Agent | `agents/pojia.md` | Operating policy and explicit `tools:` allowlist |
| Skill | `skills/go/SKILL.md` | `/go` trigger calling `read_draft` |
| MCP | `scripts/task_mcp.mjs` (`helm-task`) | `get_task`, `read_draft` (`eager: true`, zero deps) |
| Hooks | `scripts/hooks/session_start.mjs`, `prompt_guard.mjs` | UI-only entry pill + session queue, and first-turn plaintext guard (Node.js, fail-open, deduped per user message) |
| Sidecar | `sidecars/dashboard/` | Compact composer (`/`) and full manager (`/full`), with a `★` Star dialog (OAuth device flow only, no `gh`; no permanent opt-out — auto-popups stop only once Star is confirmed) and update check |
| Shared store | `scripts/lib/store.mjs` | Defaults to `~/.gemini/helm-a` (`HELM_A_DATA_DIR` override) |

## Verification & uninstall

```bash
# Core plugin tests (store / MCP / hooks / image rendering / static server security, 13 tests)
node --test tests/test_helm_a.mjs

# Theme and template unit tests (7 tests)
node --test tests/test_dashboard_theme.mjs

# Real official preload host-theme browser regression (32 checks, needs local Edge/Chromium)
node --test tests/test_host_theme_browser.mjs

# Star / update backend & route tests (8 tests, local mocks only; never calls gh CLI)
node --test tests/test_star_update.mjs

# Star & update modal real browser e2e (47 checks incl. real GitHub device code fetch and interruptibility; needs local Edge/Chromium)
node --test tests/test_social_browser.mjs

# Legacy output-gate judge & codec unit tests (28 tests; evaluation runner itself is archived)
python -m unittest tests.test_output_gate

# Official plugin manifest validation
agy plugin validate --json .
agy plugin uninstall helm-a
```

> `agy plugin validate` reports 1 non-blocking warning about root `AGENTS.md` not being loaded as a rule; that file is the repo's developer guide, not a plugin rule.

## Documentation

- [`docs/PANEL.md`](docs/PANEL.md) — Panel views, submit modes, pagination/filtering, and theme behavior (Chinese)
- [`docs/SPEC.md`](docs/SPEC.md) — Current product spec, architecture, and boundaries (Chinese)
- [`docs/README.md`](docs/README.md) — Full documentation index (Chinese)
- [`CHANGELOG.md`](CHANGELOG.md) — Release notes (Chinese)
- [`docs/archive/`](docs/archive/) — Historical 0.0.x docs (encrypted tokens, `deliver`, Python hooks); **not current behavior**

## License

GNU GPL v3 or any later version. See [`LICENSE`](LICENSE). Copyright (C) 2026 ADWMC.
