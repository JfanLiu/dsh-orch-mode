# Antigravity ACP for DeepSeek Harness 0.3

Development build 0.2.0-dev.5. After CLI replacement, check the running version in Settings → Antigravity ACP, not just the package list. Restart an idle host if the settings version is missing or stale. Only DSH-attributed default persona replacements are folded into the active prefix; custom notices and other policy updates are preserved. Tested against DSH 0.3.0-rc.1, Node 24.22.3 and Antigravity CLI 1.5.30. Each fresh MCP endpoint uses a distinct name and only that name is admitted. Do not install on DSH 0.2. This is a route to the official Antigravity CLI's stateful ACP agent, not a Gemini API client or a proxy.

## Setup

Install the official CLI separately. Set `agyPath` to its absolute executable path, or let discovery prefer `agy` on PATH and in standard install locations. The desktop GUI is not a CLI. Sign in through the official terminal flow on the DSH host, matching the configured HOME, app data and Gemini directories. With default settings:

```sh
agy acp --login --app-data-dir agy-acp-probe --gemini-dir .gemini
```

Settings → Antigravity ACP shows the detected CLI, host-specific login command, remaining quota and local reset countdowns. The first CLI group is displayed as Gemini and the second as Claude / GPT. The CLI default account may differ from the ACP account. The composer can show percentages (default), bars, or nothing. Click to refresh. Opening settings or focusing an enabled ACP composer can fetch usage when the five-minute cache is stale. No background quota polling or Google credential collection. Image attachment headers take precedence over filename and MIME hints, including WebP screenshots labeled PNG.

## Routing and continuity

The official CLI manages ACP context. On DSH 0.3.0-rc.1 the adapter guards automatic pressure, model-switch and overflow compaction in stock BasicCompactionEngine instances. When switching away from ACP, automatic summaries that would otherwise call the last ACP answer use the selected API (explicit summary settings still win). This is a version-specific instance hook, removed on unload. Manual `/compact` is unchanged; do not direct background summaries to ACP. Custom Orch engines retain their own policy.

Select `antigravity-acp` and a CLI-advertised model in DSH. Normal chat and both Orch roles use the same adapter. Re-select any old external Orch routes. `enableNormalMode` now controls this shared registration, `enableOrchMode` no longer creates another route, and `normalModeTools: false` disables tool access on this route, including Orch. Leave tools enabled for delegation. Switch at completed step boundaries; an operation already admitted by DSH remains DSH's responsibility.

DSH owns conversation history, role separation, permissions, and tool dispatch. The adapter maintains separate CLI identities for the DSH parent and child. On return from another model it supplies bounded excerpts of intervening visible messages and receipts, not hidden reasoning or binary history. Forks, compaction and declaration changes may require a new session. Interrupted requests are not proof that the CLI completed an operation: check DSH results before repeating it. A changed MCP endpoint requires a fresh authenticated tools/list on load. Unsupported or ambiguous restores fail explicitly instead of creating a second chat. A confirmed missing session is forgotten for the next explicit request.

A seeded DSH fork starts its own ACP conversation with bounded excerpts of early human requests and recent progress. The adapter reads only the child's inherited prefix, never the source session. It does not reactivate tasks, transfer approvals, or replay inherited tool calls. When DSH admits `acp_fork_history`, the model can page through inherited human and assistant text (zero-based `index`, UTF-16 `offset`, follow `next`); no session selector, injected notices, attachments, tool output or private reasoning. DSH filters and `normalModeTools: false` can suppress the reader. The brief is sent on a fresh identity or rebuild, not on each resumed turn. Older fork checkpoints without the cut are rebuilt once.

Local SQLite state under the DSH state directory contains session IDs, hashed scope and history boundaries, and a restricted model catalog snapshot. It does not store message bodies or MCP credentials. The CLI manages its own transcript. Without a state directory the adapter falls back to memory. Catalog discovery can create a temporary CLI session; the cross-mount cache lasts six hours. The default `contextWindow` of 131072 is a configurable DSH switching budget, not an official model capacity.

Defaults: 300 seconds to first progress, 600 seconds idle. Usage heartbeats are not progress. Tool waits pause the model timer. Before tool dispatch, an empty or reasoning-only end_turn gets one continuation, then one new ACP session with rebuilt context. After DSH tool receipts, a missing answer gets one summary-only request with new MCP calls blocked, never an automatic rerun of the task. Quota warnings and cancellation bypass this recovery. Persistent empty replies fail with ACP_EMPTY_RESPONSE.

## Cache locality

Keep a task on one DSH conversation and use the same model for adjacent steps when practical. Role changes and model switches remain supported. The CLI controls its own token cache; this plugin does not cache generated answers or share history across identities.

After DSH releases a completed conversation handle, `warmSessionMs` retains the binding for 180000 ms by default (range 0–600000; 0 opts out). At most four released bindings are parked. MCP tools are detached while parked; the next request must supply its own declarations. Explicit close and plugin shutdown remain immediate. On reload only a transport update is sent when the policy is unchanged. A real policy change is sent in full. New endpoints still require fresh discovery. This does not override the official CLI's own retention limits.

## Offline validation

Run `npm test` here and `node tests/integration030/acp-runner.mjs` from the sibling Orch package with the 0.3 SDK available. A separate Windows-only `--live-gemini` flag on the Orch runner uses the signed-in official CLI and consumes quota. It tests real Gemini in both roles with a deterministic middle turn, not a second paid provider. It does not install the plugin or exercise the Web UI.
