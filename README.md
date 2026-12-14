# dsh-orch-mode

[![Release](https://github.com/JfanLiu/dsh-orch-mode/actions/workflows/release.yml/badge.svg)](https://github.com/JfanLiu/dsh-orch-mode/actions/workflows/release.yml) [![GitHub Release](https://img.shields.io/github/v/release/JfanLiu/dsh-orch-mode)](https://github.com/JfanLiu/dsh-orch-mode/releases) [![DeepSeek Harness](https://img.shields.io/badge/DeepSeek%20Harness-0.3.0--rc.1-blue)](#compatibility) [![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

English | [简体中文](README.zh-CN.md)

## Intro

A native **Planner + Multi-Executor** orchestration suite for **DeepSeek Harness (DSH) 0.3**, bundled with an optional official **Antigravity ACP** route adapter (`dsh-antigravity-acp`).

A strong **Planner** model understands intent, designs solutions, coordinates work, and reviews outcomes (read-only by default), while one or more persistent **Executors** run commands, edit files, and operate in parallel — each inside its own isolated native DSH session.

## Demo

### Parallel Multi-Executor Dispatch & Inline Execution Cards

Select **Orchestrator** in the mode bar to delegate tasks to a single executor or spin up a named team that runs commands in parallel, streaming compact inline execution cards directly inside the main thread.

![Parallel multi-executor dispatch and inline execution cards](docs/screenshots/orch-parallel-dispatch.png)

### Executors Board, Custom Colored Tags & Activity Timeline

Switch to the **Executors** tab (`对话 / 轨迹 / 执行者`) to inspect every member's live state, current public task, up to 4 custom colored tags, and a filterable reverse-chronological activity timeline.

![Executors board with custom colored tags and activity timeline](docs/screenshots/orch-board-timeline.png)

### Direct Executor Chat

Click any active executor card to jump straight into its persistent native session, give targeted follow-up instructions directly, and return to the orchestrator thread without polluting Planner context.

![Direct executor chat in an independent persistent session](docs/screenshots/orch-direct-chat.png)

### Dual-Model Control Popover & Per-Role Usage

Configure Planner and Executor models, reasoning efforts, model pools, Planner tool permissions (Read-Only vs. Full), and live per-role token & cache curves right from the composer bar.

![Orchestrator dual-model control popover and per-role usage](docs/screenshots/orch-mode-popover.png)

## Highlights

- **Planner + parallel multi-executor teams.** Start with a simple 1:1 setup or spin up named teams in plain language (e.g., *Architect*, *Developer*, *QA*). Assign independent models and reasoning efforts per member, and rename, retire, or restore slots at any time.
- **Live Executors board, tags & timeline.** Dedicated **Chat / Trace / Executors** tabs separate team overview from management settings, with per-member task tracking, custom colored tags, searchable model/effort pickers, and a filterable 1,000-event timeline.
- **Direct executor chat.** Open any executor's native persistent session directly from its board card or inline card for hands-on steering, while keeping direct-chat private notes isolated from Planner.
- **Unified `mem` surface & strict evidence isolation.** Both native roles share a single `mem` tool (`save`, `load`, `recent`, `search`, `read`) for durable working notes and paged history/evidence lookup (`p:N` for own session events, `x:N` for delegated steps). Planner has read-only access to delegated task evidence and task notes, never private direct-chat notes or hidden reasoning.
- **Prompt-cache-friendly working sets & small-window bootstrap.** Verified working-set prefixes persist across executor resumes and restarts to preserve upstream prompt cache. Under budget pressure (e.g., switching 131K ↔ 32K), Orch bootstraps a bounded local working set instead of blindly summarizing the entire prefix, while keeping manual `/compact` available.
- **Unified dispatch, soft wait deadlines & foreground join.** `orch_work` submits mailbox jobs uniformly; `orch_wait` supports `any`, `all`, `target`, `poll`, and `cancel` with a monotonic soft deadline (`timeout_ms`, default 60s), and unfinished foreground work automatically joins at the Planner turn boundary.
- **Safe native Web session forking.** Forked sessions inherit the configured team roster, tasks, and completed context at exact verified history checkpoints — never copying live processes, active jobs, approvals, notification queues, or ACP resume keys.
- **On-demand skills & live model switching.** `skillMode: on-demand` searches and loads skills only when needed instead of inflating every prompt; native models switch smoothly at safe step boundaries without resetting session memory.
- **Companion Antigravity ACP 0.3 adapter.** `dsh-antigravity-acp` exposes official Antigravity CLI models through a single unified DSH route for both normal chat and Orch roles, with warm session parking (`warmSessionMs`), MCP listener identity rotation, fork history paging (`acp_fork_history`), and automatic compaction guards.

## Compatibility

- Targets DeepSeek Harness **`>=0.3.0-rc.1 <0.4.0-0`** (verified on `0.3.0-rc.1`, Node 24.22.3).
- Do **not** bypass version compatibility checks on DSH `0.2.x`.
- `dsh-antigravity-acp` requires the official Antigravity CLI (`agy`) installed and signed in separately on the host machine. Neither package bundles CLI binaries or credentials.

## Install

Download the latest release archive (`acp-orch-<version>.zip`) from [GitHub Releases](https://github.com/JfanLiu/dsh-orch-mode/releases) and extract the outer `.zip` (**do not** extract the inner `.tgz` packages).

### Via DSH UI (Recommended)

1. Open **Plugins → Add Plugin** in DeepSeek Harness.
2. Enter the absolute path to `dsh-orch-mode-<version>.tgz` and install. *(This alone is sufficient for all native DSH models.)*
3. *(Optional)* To use Antigravity ACP models in normal chat or Orch, install `dsh-antigravity-acp-<version>.tgz` the same way.
4. When upgrading an existing installation, remove the previous version via Plugin Manager first (keep your session files), install the new `.tgz`, and restart DSH if the running version in settings looks stale.

### Via DSH CLI

```bash
dsh plugin --profile <web|desktop> add /absolute/path/to/dsh-orch-mode-<version>.tgz
# Optional: Antigravity ACP route
dsh plugin --profile <web|desktop> add /absolute/path/to/dsh-antigravity-acp-<version>.tgz
```

For detailed Chinese setup notes and SHA-256 verification, see [INSTALL.zh-CN.md](INSTALL.zh-CN.md).

## Usage

Pick **Orchestrator** from the session mode selector (next to Standard Mode). Standard DSH modes such as `/plan` and `/goal` work natively inside Orchestrator sessions.

### 1:1 or Multi-Executor Workflows

- **1:1 mode (default):** Just describe your task — Planner inspects or clarifies requirements, delegates implementation to the default Executor via `orch_work`, waits via `orch_wait`, and reviews the result.
- **Spin up a team in plain language:**
  > Create three executors: Architect, Developer, and QA. Use GPT-6.3 for Architect and keep the current executor model for the others.
- **Maintain board tags dynamically:**
  > Track each executor's progress with tags: mark Architect with a purple "Needs Decision" tag when blocked on design, Developer with the active module name, and QA with an orange "Pass 3/5" tag.
- **Rename, retire, or restore members:**
  > Rename executor Blue to Sky / Retire executor Sky / Restore executor Sky.
- **Direct chat:** Open the **Executors** tab (or click the open-chat button on an inline execution card) to talk directly to any executor with an active session.

### Native Orch Tools

| Tool | Role | Purpose |
|---|---|---|
| `orch_work` | Planner | Submit a delegated job to the default or a named executor (`executor`, `instruction`, `task` public title, optional `background`) |
| `orch_wait` | Planner | Wait for or inspect mailbox jobs (`any`, `all`, `target`, `poll`, `cancel`) with optional soft deadline `timeout_ms` (default `60000`, range `1–600000`) |
| `orch_manage` | Planner | Manage team roster (`list` incl. `archived: true`, `add`, `rename`, `remove`, `restore`), switch member models/efforts, and update board `tag` / `task` annotations |
| `mem` | Planner & Executor | Unified native memory: `save` / `load` durable working note (up to 3,200 chars), `recent` / `search` / `read` visible session events (`p:N`) and delegated evidence (`x:N`, Planner read-only via `executor`) |
| `acp_fork_history` | ACP route | Read-only paged reader (`index`, UTF-16 `offset`) over inherited human/assistant text after a DSH Web fork (when admitted by DSH) |

## Configure

### Orch Configuration

Most Orch settings (Planner/Executor models, reasoning efforts, model pools, Planner read-only vs. full tool permission, and team roster) are edited live from the bottom **Orchestrator** popover or the **Executors → Manage** view.

To customize `skillMode` (`on-demand` | `native` | `off`, default `on-demand`) in your profile's `cordis.patch.yml`:

```yaml
- id: preset-orchestrator
  config:
    plugins:
      - id: orch-tools
        config:
          skillMode: on-demand
```

### Antigravity ACP Setup (`dsh-antigravity-acp`)

![Antigravity ACP settings panel](docs/screenshots/acp-settings.png)

1. Install the official Antigravity CLI (`agy`) and sign in on the DSH host using the same `HOME`, `appDataDir`, and `geminiDir`:

```sh
agy acp --login --app-data-dir agy-acp-probe --gemini-dir .gemini
```

2. Open **Settings → Antigravity ACP** to verify the live plugin version, inspect auto-discovered CLI path (or save a custom `agyPath`), copy the login command, or query CLI usage on demand.
3. Select `antigravity-acp` and any CLI-advertised model in normal chat or either Orch role. Since `0.2.0`, normal chat and Orch share one unified route.

| Config Key | Meaning | Default |
|---|---|---|
| `agyPath` | Absolute path to `agy` executable (leave empty for auto-discovery on `PATH` and standard install dirs) | `""` |
| `appDataDir` | Antigravity CLI `--app-data-dir` name | `"agy-acp-probe"` |
| `geminiDir` | Antigravity CLI `--gemini-dir` name | `".gemini"` |
| `homeDir` | Override `HOME` only if CLI login used a different home directory | `""` |
| `warmSessionMs` | Keep up to 4 released ACP bindings warm (range `0–600000`; `0` disables) | `180000` |
| `enableNormalMode` | Enable the shared `antigravity-acp` route (normal chat & Orch) | `true` |
| `normalModeTools` | Allow DSH tool dispatch on the ACP route (must stay `true` for Orch delegation) | `true` |
| `contextWindow` | Configurable DSH switching budget for the ACP route (not an official model capacity claim) | `131072` |

YAML example (`cordis.patch.yml`):

```yaml
- id: dsh-antigravity-acp
  name: dsh-antigravity-acp
  config:
    agyPath: /absolute/path/to/agy
    appDataDir: agy-acp-probe
    geminiDir: .gemini
    warmSessionMs: 180000
```

## Notes

- **Planner permissions:** Planner is read-only by default. Switching to **Full** in the Orch popover enables shell and edit tools within DSH's own sandbox and approval rules.
- **Privacy boundaries:** Task notes saved during delegated work are readable by Planner; notes saved during direct human-executor chat stay private. Never embed secrets in shell commands or task notes.
- **ACP credentials:** Never copy CLI authentication directories between machines; sign in directly on each host.
- **Context & compaction:** Native ordinary API models use verified local working sets and keep `/compact` available. On ACP routes, the official CLI owns context management and stock automatic compaction is guarded from firing against ACP.

## Repository Structure & Docs

| Path | Description |
|---|---|
| [`packages/dsh-orch-mode`](packages/dsh-orch-mode) | Orchestrator mode plugin (host runtime, team board, unified `mem`, Web UI client) — [package README](packages/dsh-orch-mode/README.md) |
| [`packages/dsh-antigravity-acp`](packages/dsh-antigravity-acp) | Official Antigravity ACP 0.3 session adapter — [package README](packages/dsh-antigravity-acp/README.md) |
| [`docs/releases`](docs/releases) | Detailed release notes per version |
| [`INSTALL.zh-CN.md`](INSTALL.zh-CN.md) | Detailed Chinese installation & troubleshooting guide |
| [`scripts/`](scripts) | Release bundling (`pack-release.mjs`) and release-notes generator (`extract-release-notes.mjs`) |

## Development

Requires Node `>=24.22.3` and DeepSeek Harness `0.3.0-rc.1` dev dependencies.

```bash
# Run full unit test suite across both packages (238 tests)
npm test

# Syntax-check client bundle & run DSH 0.3 host compatibility check
npm --prefix packages/dsh-orch-mode run build

# Run isolated DSH 0.3 integration test (offline mock model + real shell, no API key needed)
npm --prefix packages/dsh-orch-mode run test:integration

# Pack matching release tarballs + SHA256SUMS.txt into release/acp-orch-<version>/
npm run pack:release
```

Pushing a `v*` tag triggers [`.github/workflows/release.yml`](.github/workflows/release.yml), which verifies version parity across both packages, packs `acp-orch-<version>.zip`, `.tgz` bundles, and `SHA256SUMS.txt`, builds Chinese release notes from `docs/releases/v<version>.md`, and publishes the GitHub Release.

## License

[MIT](LICENSE)
