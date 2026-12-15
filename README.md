# dsh-orch-mode

[![Release](https://github.com/JfanLiu/dsh-orch-mode/actions/workflows/release.yml/badge.svg)](https://github.com/JfanLiu/dsh-orch-mode/actions/workflows/release.yml) [![GitHub Release](https://img.shields.io/github/v/release/JfanLiu/dsh-orch-mode)](https://github.com/JfanLiu/dsh-orch-mode/releases) [![DeepSeek Harness](https://img.shields.io/badge/DeepSeek%20Harness-0.3.0--rc.1-blue)](#install) [![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

English | [简体中文](README.zh-CN.md)

## Intro

A multi-executor orchestration mode for **DeepSeek Harness 0.3** — built as a workhorse for **AutoResearch** and long-horizon workflows — shipped alongside an official **Antigravity ACP** adapter (`dsh-antigravity-acp`).

Five things it is built around:

1. **Planner / Executor split:** Strong model on orchestration and judgment, fast/cheap model on execution — saves tokens and keeps long-horizon tasks from drifting.
2. **Freehand-style context management:** Inspired by Freehand — the orchestrator manages its own context, so long sessions never lose memory.
3. **High prompt-cache hit rates (DSH + Freehand):** Stable prefixes reused across delegations and restarts — stop worrying about burning through your quota; **you genuinely won't run out**.
4. **Brainstorm ideas, spin up executors, solve general tasks:** Talk naturally with the Planner, launch multiple persistent executors that run asynchronously and report back — built for general long-horizon work, not just coding.
5. **Built for AutoResearch:** Tailored for multi-track experiments, iterative engineering, and long-running research workloads.

![Executors board — Cards View](docs/screenshots/orch-board-cards.png)

## Highlights

- **Up to 12 persistent parallel executors.** Works 1:1 out of the box, or spin up named teams in plain language. Each member keeps its own persistent native session, model, and reasoning effort, and can be renamed, retired, or restored anytime.
- **Non-blocking dispatch & live steering.** Delegation returns immediately; finished executors wake an idle Planner via DSH's native inbox. Messaging a running Planner cuts into the next step and interrupts only optional waits — never killing in-flight workers.
- **Direct chat & sibling switching.** Click any executor card to steer its independent session directly, and hop across all sibling executors from the header dropdown. Direct-chat notes stay private from Planner.
- **Native DSH Web UI.** Cards/List board toggle with auto-wrapping colored tags, a collapsible diff timeline, 3-tab inline execution cards (**Deliverable / Steps / Dispatch**), and three isolated bottom menus (**Planner / Executors / Settings & Usage**).
- **Small-window bootstrap & safe forking.** Verified working-set prefixes persist across resumes and bootstrap locally on small-window switches without blind whole-prefix summarization; Web forks inherit verified history checkpoints without copying live jobs.
- **Multi-model mixing & official ACP.** Mix any native DSH APIs (switch live at step boundaries without losing history), and optionally install `dsh-antigravity-acp` for a unified Antigravity CLI route with grouped quota and reset countdowns.

## UI Walkthrough

### Bottom 3-Menu Bar: Planner Model, Executors & Runtime Stats

Right above the composer bar sit the live **Antigravity ACP quota (`5h / 7d`)** and three focused popovers: **Planner Model**, **Executors Roster & Model Picker**, and **Runtime Stats** (per-role cumulative token curve, cache hit rates, and tool split).

| Planner Model Picker | Executors Roster & Model Picker | Runtime Stats (Token & Cache Curve) |
| :---: | :---: | :---: |
| ![Planner model picker](docs/screenshots/orch-planner-menu.png) | ![Executors roster and model picker](docs/screenshots/orch-team-menu.png) | ![Runtime stats and per-role usage curve](docs/screenshots/orch-settings-menu.png) |

### 3-Tab Inline Execution Cards

Delegated work streams into compact cards inside the main chat, expanding into **Deliverable / Steps / Dispatch** tabs.

![Inline execution card and 3-menu bar](docs/screenshots/orch-inline-card.png)

### Direct Executor Chat & Sibling Switcher

Jump straight into any member's native session and switch between sibling executors from the header without returning to the main thread.

![Direct executor chat with sibling switcher](docs/screenshots/orch-direct-switch.png)

<details>
<summary>More screenshots: Board List View & Timeline Tag Diffs</summary>

<br>

**Executors Board — List View**

![Executors board — List View](docs/screenshots/orch-board-list.png)

**Activity Timeline with Tag Diffs**

![Activity timeline with tag diffs](docs/screenshots/orch-timeline-diff.png)

</details>

## Install

Requires DeepSeek Harness **`>=0.3.0-rc.1 <0.4.0-0`** (tested on `0.3.0-rc.1`, Node `>=24.22.3`). Do not bypass compatibility checks on `0.2.x`.

### One-line CLI Install (Recommended)

Copy and run directly (use `--profile web` for Web, or `--profile desktop` for Desktop after fully quitting Desktop):

```bash
# Install Orch mode (sufficient for all native DSH models)
dsh plugin --profile web add https://github.com/JfanLiu/dsh-orch-mode/releases/download/v0.2.4/dsh-orch-mode-0.2.4.tgz

# Optional: Antigravity ACP adapter
dsh plugin --profile web add https://github.com/JfanLiu/dsh-orch-mode/releases/download/v0.2.4/dsh-antigravity-acp-0.2.4.tgz
```

Restart DSH after installing. To upgrade later, replace `v0.2.4` / `0.2.4` with the latest tag from [GitHub Releases](https://github.com/JfanLiu/dsh-orch-mode/releases) (if replacing an older version conflicts, run `dsh plugin --profile <web|desktop> remove dsh-orch-mode` first — sessions are preserved).

### Via DSH UI / Offline Archive

1. Download `acp-orch-<version>.zip` from [GitHub Releases](https://github.com/JfanLiu/dsh-orch-mode/releases) and unzip the outer `.zip` (**do not** unzip the inner `.tgz` files).
2. In DSH, open **Plugins → Add Plugin** and install `dsh-orch-mode-<version>.tgz` (or paste the `.tgz` URL above); install `dsh-antigravity-acp-<version>.tgz` the same way if needed.

See [INSTALL.zh-CN.md](INSTALL.zh-CN.md) for detailed Chinese instructions and SHA-256 verification.

## Usage

Select **Orchestrator** in the session mode selector. Standard DSH modes (`/plan`, `/goal`, `/compact`) work natively alongside it.

- **Default 1:1:** Just describe your task — Planner coordinates and delegates automatically.
- **Create a named team:**
  > Create three executors: Architect, Developer, and QA. Use GPT-6.3 for Architect and keep the current executor model for the others.
- **Track status with board tags:**
  > Maintain tags on the board as work progresses: mark Architect with purple "Needs Decision" when blocked, Developer with the current module, and QA with orange "Pass 3/5".
- **Manage members:**
  > Rename executor Blue to Sky / Retire executor Sky / Restore executor Sky.
- **Steer directly:** Open **Executors** (or click `私聊 ↗` on any card) to chat directly with a member, and use the header dropdown to switch between siblings.

## Antigravity ACP (`dsh-antigravity-acp`)

Optional companion package that exposes the official Antigravity CLI (`agy`) as a single unified DSH route (`antigravity-acp`) shared by normal chat and Orch roles.

![Antigravity ACP settings panel](docs/screenshots/acp-settings.png)

1. Install the official `agy` CLI separately on the DSH host and sign in:

```sh
agy acp --login --app-data-dir agy-acp-probe --gemini-dir .gemini
```

2. Open **Settings → Antigravity ACP** to verify the live version, inspect/override `agyPath`, copy the host login command, and view **Gemini** / **Claude & GPT** remaining quotas with local reset countdowns. The composer can display quota as percentages (default), bars, or hidden (5-minute on-demand cache, no background polling).
3. Image attachments detect real file magic bytes (`WebP`, `PNG`, `JPEG`, `GIF`, `BMP`), including WebP screenshots labeled PNG.

<details>
<summary>ACP configuration keys & YAML example</summary>

| Key | Meaning | Default |
|---|---|---|
| `agyPath` | Absolute path to `agy` (empty = auto-discover on `PATH` and standard install dirs) | `""` |
| `appDataDir` | CLI `--app-data-dir` name | `"agy-acp-probe"` |
| `geminiDir` | CLI `--gemini-dir` name | `".gemini"` |
| `homeDir` | Override `HOME` only if CLI login used another directory | `""` |
| `warmSessionMs` | Keep up to 4 released ACP bindings warm (`0–600000`; `0` disables) | `180000` |
| `enableNormalMode` | Enable the shared `antigravity-acp` route | `true` |
| `normalModeTools` | Allow DSH tool dispatch on ACP (keep `true` for Orch) | `true` |
| `contextWindow` | Configurable DSH switching budget (not an official capacity claim) | `131072` |

```yaml
- id: dsh-antigravity-acp
  name: dsh-antigravity-acp
  config:
    agyPath: /absolute/path/to/agy
    appDataDir: agy-acp-probe
    geminiDir: .gemini
    warmSessionMs: 180000
```

</details>

## Configuration & Internals

Models, reasoning efforts, model pools, Planner permissions (**Read-Only** by default, optional **Full**), and team members are all edited directly in the Web UI.

To change Orch's skill loading mode (`on-demand` | `native` | `off`, default `on-demand`) in `cordis.patch.yml`:

```yaml
- id: preset-orchestrator
  config:
    plugins:
      - id: orch-tools
        config:
          skillMode: on-demand
```

<details>
<summary>Internal tools reference (for contributors & power users)</summary>

| Tool | Role | Purpose |
|---|---|---|
| `orch_work` | Planner | Non-blocking dispatch (`executor`, `instruction`, public `task`, optional silent `background`) |
| `orch_wait` | Planner | Explicit wait / poll / cancel / drain unread results (`any`, `all`, `target`, `poll`, `cancel`, soft `timeout_ms` default `60000`) |
| `orch_manage` | Planner | Roster management (`list`, `add`, `rename`, `remove`, `restore`), model/effort switch, and board `tag`/`task` updates |
| `mem` | Both | Unified native memory (`save`/`load` 3,200-char note; `recent`/`search`/`read` own `p:N` events and read-only delegated `x:N` evidence) |
| `acp_fork_history` | ACP | Read-only paged reader over inherited visible text after a DSH Web fork |

</details>

## Notes

- **Planner permissions:** Read-only by default; switching to **Full** stays within DSH's own sandbox and approval policy.
- **Privacy isolation:** Delegated task notes are read-only visible to Planner; direct-chat notes remain private. Never put secrets in commands or notes.
- **ACP login:** Never copy CLI auth directories between machines; sign in directly on each host.
- **Context & compaction:** Ordinary APIs use local working sets and keep `/compact`; on ACP routes, the official CLI owns context and stock automatic compaction is guarded from firing against ACP.

## Repository & Development

- [`packages/dsh-orch-mode`](packages/dsh-orch-mode) — Orchestrator plugin ([README](packages/dsh-orch-mode/README.md))
- [`packages/dsh-antigravity-acp`](packages/dsh-antigravity-acp) — Antigravity ACP 0.3 adapter ([README](packages/dsh-antigravity-acp/README.md))
- [`docs/releases`](docs/releases) — Per-version release notes

```bash
npm test                                               # full unit suite across both packages (256 tests)
npm --prefix packages/dsh-orch-mode run build          # client syntax + DSH 0.3 host check
npm --prefix packages/dsh-orch-mode run test:integration  # isolated offline DSH 0.3 integration test
npm run pack:release                                   # build tarballs + SHA256SUMS.txt
```

Pushing a `v*` tag runs [`.github/workflows/release.yml`](.github/workflows/release.yml) to verify version parity, pack `acp-orch-<version>.zip`, and publish the GitHub Release.

## License

[MIT](LICENSE)
