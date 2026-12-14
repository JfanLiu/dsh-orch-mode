# dsh-orch-mode

[![Release](https://github.com/JfanLiu/dsh-orch-mode/actions/workflows/release.yml/badge.svg)](https://github.com/JfanLiu/dsh-orch-mode/actions/workflows/release.yml) [![GitHub Release](https://img.shields.io/github/v/release/JfanLiu/dsh-orch-mode)](https://github.com/JfanLiu/dsh-orch-mode/releases) [![DeepSeek Harness](https://img.shields.io/badge/DeepSeek%20Harness-0.3.0--rc.1-blue)](#compatibility) [![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

English | [简体中文](README.zh-CN.md)

## Intro

**Not another rigid `planner → executor` script — a Freehand-inspired, multi-agent engineering workspace built natively on DeepSeek Harness (DSH) 0.3**, paired with an official **Antigravity ACP** route adapter (`dsh-antigravity-acp`).

Most orchestrator plugins trap models inside brittle 1-to-1 blocking loops, heavy keyword gates, and bloated context ceremonies that kill prompt cache and freeze the conversation. **`dsh-orch-mode` flips that design**: keep the harness radically thin, and put all the power into persistent parallel specialists, zero-friction steering, and cache-stable memory:

- **Persistent parallel specialist teams (up to 12 executors), not disposable subagents.** Every executor runs in its own persistent native DSH session with its own model and reasoning effort (mix DeepSeek, GPT, Claude, Gemini, or Antigravity ACP freely in one team). Dispatch non-blockingly, let idle Planners wake automatically via native inbox when handoffs land, interrupt or redirect Planner live mid-turn, or **jump directly into any executor's private chat** — with one-click sibling switching across the whole team.
- **Freehand-inspired minimal harness & prompt-cache discipline.** Strip away rigid approval scripts and scattered pruning tools: both roles share a single quiet `mem` surface, Planner reads user intent and team authorization directly from conversation, and verified local working-set prefixes persist across resumes and restarts so upstream prompt caches stay warm — even across 131K ↔ 32K small-window switches without destructive whole-prefix summarization.
- **Mission-control visibility built right into DSH Web.** Monitor 7+ concurrent executors effortlessly with a Cards/List **Executors Board**, flexible auto-wrapping colored tags, a collapsible diff **Activity Timeline**, 3-tab **Inline Execution Cards**, a clean 3-menu bottom composer bar with live per-role Token & Cache curves, and safe checkpoint-based **Web Session Forking**.
- **First-class official Antigravity ACP 0.3 integration.** Unify normal chat and Orch roles under one `antigravity-acp` route with warm session parking, real WebP/image magic-byte detection, live Gemini / Claude·GPT quota & reset countdowns, and automatic compaction guards.

## Demo

### Executors Board — Cards View & List View

Switch to the **Executors** tab (`对话 / 轨迹 / 执行者`) to monitor an entire multi-executor team at a glance. Toggle between **Cards View** and **List View** (layout preference persists), complete with colored monogram avatars, shortened model badges, auto-wrapping normalized tags (shared 512-character budget per member), and one-click `私聊 ↗` direct chat buttons.

![Executors board in Cards View](docs/screenshots/orch-board-cards.png)

![Executors board in List View](docs/screenshots/orch-board-list.png)

### Activity Timeline with Collapsible Tag Diffs

Scroll below the board to inspect a reverse-chronological timeline (last 1,000 events) with per-executor filter pills and collapsible earlier tag diffs (`<del>` strikethrough comparison).

![Activity timeline with collapsible earlier tag diffs](docs/screenshots/orch-timeline-diff.png)

### 3-Tab Inline Execution Cards & 3-Menu Composer Bar

Inside the main conversation, delegated work streams into compact inline execution cards with colored avatars and a 3-tab detail view (**Deliverable / Steps / Dispatch**; auto-scrolls to the last failing step on errors). The bottom composer bar splits cleanly into three isolated triggers: **Planner Model**, **Executors Team**, and **Settings & Usage**.

![Redesigned 3-tab inline execution card and 3-menu composer bar](docs/screenshots/orch-inline-card.png)

### Direct Executor Chat & Sibling Switcher

Click any executor card or inline chat button to jump directly into its independent native persistent session. Use the top breadcrumb switcher to hop between all sibling executors in the team without leaving direct chat.

![Direct executor chat with sibling executor switcher](docs/screenshots/orch-direct-switch.png)

### Quick Team Roster Menu & Session Settings / Usage Curve

Open the **Executors** trigger for quick roster actions (open direct chat, stop running tasks, switch models, add members), or open the **Settings** trigger to configure model pools, Planner tool permission (**Read-Only** vs. **Full**), and live per-role Token & Cache growth charts.

![Quick team roster menu from the bottom composer bar](docs/screenshots/orch-team-menu.png)

![Session settings and live per-role token and cache usage curve](docs/screenshots/orch-settings-menu.png)

## Highlights

- **Freehand-inspired minimal harness & low management overhead.** Designed around the Bitter Lesson / Freehand philosophy: strip away brittle keyword gates, rigid multi-stage ceremonies, and bloated tool catalogs. Models use one unified `mem` tool (quiet until real budget pressure), interpret team authorization and user intent naturally from conversation, dispatch non-blockingly without mandatory joins, and switch native models on the fly with zero memory reset.
- **Planner + parallel multi-executor teams (up to 12 members).** Start 1:1 or spin up named teams in plain language, assign different models and reasoning efforts per member, and rename, retire, or restore slots at any time.
- **Redesigned Orch Web UI.** Three isolated composer menus (**Planner / Executors / Settings & Usage**), 3-tab inline execution cards (**Deliverable / Steps / Dispatch**), Cards/List board toggle with colored monogram avatars, filterable timeline with collapsible tag diffs, and a sibling executor switcher inside direct chat.
- **Non-blocking dispatch & automatic inbox wake-up.** `orch_work` returns immediately for both 1:1 and 1:N teams without forcing a full join. When executors finish, idle Planners are woken automatically through DSH's native inbox, while busy Planners receive batched ready handoffs at the next reasoning step. Auto-continuing Goals wait quietly at turn boundaries without burning model calls.
- **Live user followups & intent priority.** Sending a message while Planner is running injects into the next reasoning step natively and interrupts only optional `orch_wait` calls (`interrupted: true`) without cancelling running executors or in-flight LLM requests. Planner distinguishes questions, discussion, and course-corrections before delegating.
- **Flexible auto-wrapping board tags.** Each executor shares a 512-character tag display budget (no rigid 4-tag / 24-char limit), supporting comparison symbols, wrapping, whitespace normalization, and deduplication.
- **Direct executor chat with strict privacy isolation.** Jump straight into any executor's persistent native session for hands-on steering. Direct-chat private notes stay isolated from Planner, while delegated task notes and evidence remain read-only accessible to Planner.
- **Unified `mem` surface & prompt-cache-friendly working sets.** Both native roles share one `mem` tool (`save`, `load`, `recent`, `search`, `read`) for durable working notes and paged history lookup (`p:N` own events, `x:N` delegated evidence). Verified working-set prefixes persist across executor resumes and restarts, and small-window switches (e.g., 131K ↔ 32K) bootstrap locally under pressure instead of blindly summarizing the whole prefix.
- **Safe native Web session forking.** Forked sessions inherit team roster, tasks, and completed context at exact verified history checkpoints — never copying live processes, active jobs, approvals, notification queues, or ACP resume keys.
- **On-demand skills & live model switching.** `skillMode: on-demand` searches and loads skills only when needed; native models switch smoothly at safe step boundaries without resetting memory.
- **Companion Antigravity ACP 0.3 adapter (`dsh-antigravity-acp`).** Unifies normal chat and both Orch roles under a single `antigravity-acp` route with warm session parking (`warmSessionMs`), MCP listener identity rotation, fork history paging (`acp_fork_history`), and automatic compaction guards.

## Compatibility

- Targets DeepSeek Harness **`>=0.3.0-rc.1 <0.4.0-0`** (verified on `0.3.0-rc.1`, Node 24.22.3).
- Do **not** bypass version compatibility checks on DSH `0.2.x`.
- `dsh-antigravity-acp` requires the official Antigravity CLI (`agy`) installed and signed in separately on the host machine. Neither package bundles CLI binaries or credentials.

## Install

Download the latest release archive (`acp-orch-<version>.zip`) from [GitHub Releases](https://github.com/JfanLiu/dsh-orch-mode/releases) and extract the outer `.zip` (**do not** extract the inner `.tgz` packages).

### Via DSH UI (Recommended)

1. Open **Plugins → Add Plugin** in DeepSeek Harness.
2. Enter the absolute path to `dsh-orch-mode-<version>.tgz` and install. *(Sufficient for all native DSH models.)*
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

### Common Workflows

- **1:1 or async team dispatch:** Describe your goal — Planner delegates via `orch_work` (non-blocking), continues working or rests until executors finish, and automatically wakes via native inbox when handoffs arrive.
- **Spin up a team in plain language:**
  > Create three executors: Architect, Developer, and QA. Use GPT-6.3 for Architect and keep the current executor model for the others.
- **Track progress with board tags:**
  > Maintain each executor's tags as work progresses — mark Architect with purple "Needs Decision" when blocked on design, Developer with the active module, and QA with orange "Pass 3/5".
- **Rename, retire, or restore members:**
  > Rename executor Blue to Sky / Retire executor Sky / Restore executor Sky.
- **Direct chat & sibling switching:** Open the **Executors** tab (or click `私聊 ↗` on any card) to chat directly with an executor, and switch between sibling executors using the top breadcrumb dropdown.

### Native Orch Tools

| Tool | Role | Purpose |
|---|---|---|
| `orch_work` | Planner | Non-blocking dispatch to the default or a named executor (`executor`, `instruction`, public `task` title, optional silent `background`) |
| `orch_wait` | Planner | Explicitly wait, poll, cancel, or collect unread results (`any`, `all`, `target`, `poll`, `cancel`) with optional soft deadline `timeout_ms` (default `60000`, range `1–600000`; interrupts cleanly on live user input) |
| `orch_manage` | Planner | Manage team roster (`list` incl. `archived: true`, `add`, `rename`, `remove`, `restore`), switch member models/efforts, and update board `tag` / `task` annotations |
| `mem` | Planner & Executor | Unified native memory: `save` / `load` durable working note (up to 3,200 chars), `recent` / `search` / `read` visible session events (`p:N`) and delegated evidence (`x:N`, Planner read-only via `executor`) |
| `acp_fork_history` | ACP route | Read-only paged reader (`index`, UTF-16 `offset`) over inherited human/assistant text after a DSH Web fork (when admitted by DSH) |

## Configure

### Orch Configuration

Planner/Executor models, reasoning efforts, model pools, Planner tool permission (**Read-Only** vs. **Full**), and team roster are configured live from the three bottom composer menus or the **Executors → Manage** view.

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

1. Install the official Antigravity CLI (`agy`) and sign in on the DSH host using matching `HOME`, `appDataDir`, and `geminiDir`:

```sh
agy acp --login --app-data-dir agy-acp-probe --gemini-dir .gemini
```

2. Open **Settings → Antigravity ACP** to verify the live plugin version, inspect auto-discovered CLI path (or save a custom `agyPath`), copy the host-specific login command, and view remaining **Gemini** / **Claude & GPT** quotas with local reset countdowns. The composer bar can also show live quota percentages (default), bars, or stay hidden — click to refresh (on-demand 5-minute cache, zero background polling). Image attachments verify actual file magic bytes (`WebP`, `PNG`, `JPEG`, `GIF`, `BMP`), including WebP screenshots labeled PNG.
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

- **Planner permissions:** Planner is read-only by default. Switching to **Full** in the Settings menu enables shell and edit tools within DSH's own sandbox and approval rules.
- **Privacy boundaries:** Task notes saved during delegated work are readable by Planner; notes saved during direct human-executor chat stay private. Never embed secrets in shell commands or task notes.
- **ACP credentials:** Never copy CLI authentication directories between machines; sign in directly on each host.
- **Context & compaction:** Native ordinary API models use verified local working sets and keep `/compact` available. On ACP routes, the official CLI owns context management and stock automatic compaction is guarded from firing against ACP.

## Repository Structure & Docs

| Path | Description |
|---|---|
| [`packages/dsh-orch-mode`](packages/dsh-orch-mode) | Orchestrator mode plugin (host runtime, team board, unified `mem`, redesigned Web UI client) — [package README](packages/dsh-orch-mode/README.md) |
| [`packages/dsh-antigravity-acp`](packages/dsh-antigravity-acp) | Official Antigravity ACP 0.3 session adapter — [package README](packages/dsh-antigravity-acp/README.md) |
| [`docs/releases`](docs/releases) | Detailed release notes per version |
| [`INSTALL.zh-CN.md`](INSTALL.zh-CN.md) | Detailed Chinese installation & troubleshooting guide |
| [`scripts/`](scripts) | Release bundling (`pack-release.mjs`) and release-notes generator (`extract-release-notes.mjs`) |

## Development

Requires Node `>=24.22.3` and DeepSeek Harness `0.3.0-rc.1` dev dependencies.

```bash
# Run full unit test suite across both packages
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
