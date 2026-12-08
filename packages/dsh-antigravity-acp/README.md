# Antigravity ACP for DeepSeek Harness

For DeepSeek Harness `0.2.2-rc.5`. Install the official Antigravity CLI separately. The plugin looks for `antigravity` on the absolute entries of `PATH` and in `~/.local/bin` (or that subdirectory of the configured `homeDir`). For another location, set the absolute executable path in the `agyPath` plugin setting. An explicit path takes precedence. If no CLI is found, the plugin waits for setup and does not start a process.

Sign in with the official CLI in the terminal. With the plugin defaults, use:

```sh
antigravity acp --login --app-data-dir agy-acp-probe --gemini-dir .gemini
```

Open **Settings → Antigravity ACP** to see the detected path, save an explicit path, copy the sign-in command, or query quota on demand. Sign in on the DSH host with the configured executable and matching `HOME`, `appDataDir`, and `geminiDir`. The plugin neither stores Google credentials nor polls quota. The quota view runs `antigravity usage --json`: it reports the CLI’s default login, which may differ from the ACP account.

Ordinary chats and the optional Orch plugin can use ACP. The watchdog allows 90 seconds for the first model progress, then 180 seconds without model progress. Real streaming output renews the idle window; admitted DSH tool calls pause it until the last call returns. On timeout, the plugin cancels the active prompt; if Antigravity settles it, the session remains reusable.

When Antigravity stops waiting for a pending Orch delegation, the DSH operation stays in its existing turn and permission scope; its actual result is sent back instead of replaying the delegation. The plugin does not change the official client's per-request MCP deadline.

Version 0.1.9: version-aligned with dsh-orch-mode 0.1.9 for the shared release bundle; the ACP provider itself is unchanged.

Version 0.1.8: the planner system prompt is deduplicated at paragraph level before it is sent to Antigravity. DSH's one-shot system field and the history system messages usually differ only by a middle-inserted section (for example `## MCP resource servers`); shared paragraphs now collapse to a single copy, blank lines inside fenced code blocks never break a paragraph, and independent trailing notices (such as the read-only constraint) are preserved.

Version 0.1.7: when Antigravity finishes a turn (`stopReason=end_turn`) with an empty completion (no reasoning, text, or tool call), the turn runner automatically performs one silent continuation retry on the confirmed ACP session and merges any reported usage before returning.

Version 0.1.6: intermediate tool-call steps (both Orch Planner and Orch Executor, as well as Normal mode) stream live per-step token and cache-read usage incrementally from the active Antigravity session's local `transcript.jsonl`, preserving completed step usage across mid-turn cancellations or timeouts and reconciling exact remainder counts against `result.usage` when the turn finishes.

Version 0.1.3: the CLI child inherits the operating-system environment and keeps only `HOME` redirected, so Windows can start a shell. `.cmd`/`.bat` CLI shims are launched through `cmd.exe`, executable discovery checks the real Windows file names, and the quota command uses the same environment.
