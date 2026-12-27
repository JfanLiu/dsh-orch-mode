<div align="center">
  <img src="assets/icon-180.png" alt="dsh-orch-mode" width="108" />

  <h1>dsh-orch-mode</h1>

  <p><b>Multi-Executor Orchestration × Freehand Self-Managed Context for DeepSeek Harness 0.3</b><br/>Strong model plans, fast models execute — zero drift, massive cache hits, built for AutoResearch and long-horizon work</p>

  <p>
    <a href="#install">Quick Install</a> ·
    <a href="#why-dsh-orch-mode">Comparison</a> ·
    <a href="#ui-walkthrough">UI Walkthrough</a> ·
    <a href="#real-world-workflows">Workflows</a> ·
    <a href="#antigravity-acp-dsh-antigravity-acp">Antigravity ACP</a>
  </p>

  <p><a href="README.md">简体中文</a> | <strong>English</strong></p>

  <p>
    <a href="https://www.npmjs.com/package/dsh-orch-mode"><img alt="npm version" src="https://img.shields.io/npm/v/dsh-orch-mode?style=flat-square" /></a>
    <a href="https://www.npmjs.com/package/dsh-orch-mode"><img alt="npm downloads" src="https://img.shields.io/npm/dm/dsh-orch-mode?style=flat-square" /></a>
    <a href="https://github.com/JfanLiu/dsh-orch-mode/releases"><img alt="GitHub Release" src="https://img.shields.io/github/v/release/JfanLiu/dsh-orch-mode?style=flat-square" /></a>
    <a href="#install"><img alt="DSH 0.3 / 0.4" src="https://img.shields.io/badge/DeepSeek%20Harness-0.3%20%7C%200.4-2563eb?style=flat-square" /></a>
    <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/License-MIT-16a34a?style=flat-square" /></a>
  </p>
</div>

---

## Intro

A multi-executor orchestration mode for **DeepSeek Harness 0.3** — built as a workhorse for **AutoResearch** and long-horizon workflows — shipped alongside an official **Antigravity ACP** adapter (`dsh-antigravity-acp`).

Five things it is built around:

1. **Planner / Executor split:** Strong model on orchestration and judgment, fast/cheap model on execution — saves tokens and keeps long-horizon tasks from drifting.
2. **Freehand-style context management:** Inspired by Freehand — the orchestrator manages its own context, so long sessions never lose memory.
3. **High prompt-cache hit rates (DSH + Freehand):** Stable prefixes reused across delegations and restarts — stop worrying about burning through your quota; **you genuinely won't run out**.
4. **Brainstorm ideas, spin up executors, solve general tasks:** Talk naturally with the Planner, launch multiple persistent executors that run asynchronously and report back — built for general long-horizon work, not just coding.
5. **Built for AutoResearch:** Tailored for multi-track experiments, iterative engineering, and long-running research workloads.

![Executors board — Cards View](docs/screenshots/orch-board-cards.png)

## Why dsh-orch-mode

| Aspect | Single Model | Traditional 1:1 Blocking Loop | `dsh-orch-mode` |
| --- | --- | --- | --- |
| **Token Cost** | Expensive flagship model does every edit & command | Single worker serializes work and churns caches | Measured **4.48B-token** session: Planner took only **14%** (**97.7%** cache hit) while 8 lightweight executors carried **86%** (**95.8%** cache hit) |
| **Parallelism** | Single-threaded | 1-to-1 blocking waits | Up to **12 persistent parallel executors**, non-blocking dispatch + automatic native inbox wake-up |
| **Steering** | Interrupt and restart | Locked inside review cycles | **Live mid-turn followups** in Planner, or jump straight into **any executor's direct chat** with one-click sibling switching |
| **Memory & Context** | Drifts or loses fidelity on auto-summary | Heavy external state machines & keyword gates | **Freehand self-managed context**, verified working-set prefix reuse across resumes, graceful small-window bootstrap |

## Packages

This repository ships two independent plugin packages — install only what you need:

| Package | Description | Required? |
| --- | --- | --- |
| [`dsh-orch-mode`](packages/dsh-orch-mode) | Core multi-executor orchestration mode (team board, timeline, direct chat, 3-menu bar, Freehand memory) | **Yes** (sufficient for all native DSH models) |
| [`dsh-antigravity-acp`](packages/dsh-antigravity-acp) | Official Antigravity CLI (`agy`) unified route adapter with grouped quota & countdowns | **Optional** (add if you use Antigravity models) |

## Install

Requires DeepSeek Harness **`>=0.3.0-rc.1 <0.5.0-0`** (tested on `0.3.0-rc.1` and `0.4.0-rc.1`, Node `>=24.22.3`). Do not bypass compatibility checks on `0.2.x`.

### One-line CLI Install (Recommended)

Copy and run directly (use `--profile web` for Web, or `--profile desktop` for Desktop after fully quitting Desktop):

```bash
# 1. Install Orch mode from npm (sufficient for all native DSH models)
dsh plugin --profile web add dsh-orch-mode

# 2. Optional: Antigravity ACP adapter (GitHub Release)
dsh plugin --profile web add https://github.com/JfanLiu/dsh-orch-mode/releases/download/v0.2.5/dsh-antigravity-acp-0.2.5.tgz
```

Restart DSH after installing and pick **Orchestrator** in the mode bar. To upgrade `dsh-orch-mode` later:

```bash
dsh plugin --profile web add dsh-orch-mode@latest
```

### Via DSH UI / Offline Archive

1. Open **Plugins → Add Plugin** in DSH and enter `dsh-orch-mode` (or paste a `.tgz` URL from [GitHub Releases](https://github.com/JfanLiu/dsh-orch-mode/releases));
2. For offline installs, download `acp-orch-<version>.zip` from [GitHub Releases](https://github.com/JfanLiu/dsh-orch-mode/releases), extract the outer `.zip` (**do not** extract the inner `.tgz`), and install via its absolute path.

See [INSTALL.zh-CN.md](INSTALL.zh-CN.md) for detailed Chinese instructions and SHA-256 verification.

## UI Walkthrough

### Bottom 3-Menu Bar: Planner Model, Executors & Runtime Stats

Right above the composer bar sit the live **Antigravity ACP quota (`5h / 7d`)** and three focused popovers: **Planner Model**, **Executors Roster & Model Picker**, and **Runtime Stats** (per-role cumulative token curve, cache hit rates, and tool split).

| Planner Model Picker | Executors Roster & Model Picker | Runtime Stats (Token & Cache Curve) |
| :---: | :---: | :---: |
| ![Planner model picker](docs/screenshots/orch-planner-menu.png) | ![Executors roster and model picker](docs/screenshots/orch-team-menu.png) | ![Runtime stats and per-role usage curve](docs/screenshots/orch-settings-menu.png) |

### 3-Tab Inline Execution Cards

Delegated work streams into compact cards inside the main chat, expanding into **Deliverable / Steps / Dispatch** tabs (auto-scrolls to the last failing step on errors).

![Inline execution card](docs/screenshots/orch-inline-card.png)

### Direct Executor Chat & Sibling Switcher

Jump straight into any member's native session and switch between sibling executors from the header without returning to the main thread. Direct-chat notes stay private from Planner.

![Direct executor chat with sibling switcher](docs/screenshots/orch-direct-switch.png)

<details>
<summary>More screenshots: Board List View & Timeline Tag Diffs</summary>

<br>

**Executors Board — List View**

![Executors board — List View](docs/screenshots/orch-board-list.png)

**Activity Timeline with Tag Diffs**

![Activity timeline with tag diffs](docs/screenshots/orch-timeline-diff.png)

</details>

## Real-World Workflows

Pick **Orchestrator** in the mode bar (works natively with `/plan`, `/goal`, `/compact`) and steer everything in plain language:

### 1. Parallel AutoResearch Experiments
> Create three executors: `baseline`, `ablation`, and `analysis`, all on a fast model. Have `baseline` reproduce the reference run, `ablation` run the parameter sweep, and `analysis` watch logs and build a comparison table. Keep board tags updated with each track's latest metric and summarize once ready.

### 2. Multi-Track Engineering
> Create three executors: Architect, Developer, and QA. Use a strong reasoning model for Architect and keep the current executor model for the others. Mark Architect with purple "Needs Decision" when blocked on design, Developer with the active module, and QA with orange "Pass 3/5".

### 3. Live Mid-Turn Steering & Direct Takeover
- Send a message while Planner is working to redirect the next step without cancelling running workers.
- Click `私聊 ↗` on any card to open that executor's independent session directly (direct chat is exempt from delegation step caps), then hop back anytime.
- Adjust the roster naturally: `Rename executor Blue to Sky` / `Retire executor Sky` / `Restore executor Sky`.

## Antigravity ACP (`dsh-antigravity-acp`)

Optional companion package that exposes the official Antigravity CLI (`agy`) as a single unified DSH route (`antigravity-acp`) shared by normal chat and Orch roles.

![Antigravity ACP settings panel](docs/screenshots/acp-settings.png)

1. Install the official `agy` CLI separately on the DSH host and sign in:

```sh
agy acp --login --app-data-dir agy-acp-probe --gemini-dir .gemini
```

2. Open **Settings → Antigravity ACP** to verify the live version, inspect/override `agyPath`, copy the host login command, and view **Gemini** / **Claude & GPT** remaining quotas with local reset countdowns. The composer can display quota as percentages (default), bars, or hidden (5-minute on-demand cache, no background polling).
3. Image attachments verify actual file magic bytes (`WebP`, `PNG`, `JPEG`, `GIF`, `BMP`), including WebP screenshots labeled PNG.

<details>
<summary>ACP configuration keys & YAML example</summary>

| Key | Meaning | Default |
| --- | --- | --- |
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
| --- | --- | --- |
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
npm test                                               # full unit suite across both packages (258 tests)
npm --prefix packages/dsh-orch-mode run build          # client syntax + DSH 0.3 host check
npm --prefix packages/dsh-orch-mode run test:integration  # isolated offline DSH 0.3 integration test
npm run pack:release                                   # build tarballs + SHA256SUMS.txt
```

Pushing a `v*` tag runs [`.github/workflows/release.yml`](.github/workflows/release.yml) to verify version parity, pack `acp-orch-<version>.zip`, and publish the GitHub Release.

## License

[MIT](LICENSE)
