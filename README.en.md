# helm-a

[中文](README.md) · English

A local workbench plugin built strictly on official Antigravity plugin APIs (`agents`, `skills`, `mcp_config.json`, `hooks.json`, and `sidecar`). It replaces manual encryption and copy-paste with keyless local short IDs (`TASK:<id>`), a draft file (`/go`), and Windows image rendering.

> Scope note: this plugin only redirects the initial `USER_INPUT` path. It does not provide transport or cloud confidentiality (tool outputs still enter model context), and it never uses CDP injection or `app.asar` patching.

## Quick start

1. Install:

   ```bash
   agy plugin install https://github.com/ADWMC/helm-a
   # local checkout: agy plugin install ./helm-a
   ```

2. Open the UI:
   - Left rail icon opens the full manager view (`/full`, `SIDECAR_UI_ENTRYPOINT_SIDEBAR`).
   - Top toolbar icon opens the compact composer (`/`, `SIDECAR_UI_ENTRYPOINT_AUX_PANE`).
   - New conversations include a UI-only link pill to open the panel.

3. Select the agent: choose `Main Agent → pojia` in the model dropdown (CLI: `agy --agent pojia`).

4. Write a task in the panel and press `Ctrl+Enter`:
   - **Direct send** (default): calls host `sendMessage` with `TASK:<id>`.
   - **Stage as pill**: adds a pending composer pill.
   - **Copy short ID**: copies `TASK:<id>` to the clipboard.
   - **Render image** (`Ctrl+Shift+Enter`, Windows only): renders PNG directly to the clipboard and deletes temp files immediately.

5. Panel-free paths:
   - Edit and save `~/.gemini/helm-a/draft.md`, then send `/go` in any conversation.
   - Run `node scripts/quick_clip.mjs` (clipboard text → `TASK:<id>`) or `node scripts/quick_clip.mjs --image` (clipboard text → PNG).

6. Optional zero-prompt setup: add `mcp(helm-a_helm-task/*)` to your Antigravity Allow permission rules.

## Components

| Component | Path | Purpose |
|---|---|---|
| Agent | `agents/pojia.md` | Operating policy and explicit `tools:` allowlist |
| Skill | `skills/go/SKILL.md` | `/go` trigger calling `read_draft` |
| MCP | `scripts/task_mcp.mjs` (`helm-task`) | `get_task`, `read_draft` (`eager: true`, zero deps) |
| Hooks | `scripts/hooks/session_start.mjs`, `prompt_guard.mjs` | UI-only entry pill and first-turn plaintext guard (Node.js, fail-open) |
| Sidecar | `sidecars/dashboard/` | Compact composer (`/`) and full manager (`/full`) |
| Shared store | `scripts/lib/store.mjs` | Defaults to `~/.gemini/helm-a` (`HELM_A_DATA_DIR` override) |

## Verification & uninstall

```bash
node --test tests/test_helm_a.mjs
python -m unittest tests.test_output_gate
agy plugin validate --json .
agy plugin uninstall helm-a
```

## Documentation

- [`docs/PANEL.md`](docs/PANEL.md) — Panel views and submit modes
- [`docs/SPEC.md`](docs/SPEC.md) — Scope and boundaries
- [`docs/OUTPUT-GATE.md`](docs/OUTPUT-GATE.md) — Evaluation & output-gate tooling
- [`CHANGELOG.md`](CHANGELOG.md) — Release notes

## License

GNU GPL v3 or any later version. See [`LICENSE`](LICENSE). Copyright (C) 2026 ADWMC.
