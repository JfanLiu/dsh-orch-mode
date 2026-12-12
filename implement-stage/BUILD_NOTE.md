# Orch 0.3 · Build

Windows, Node 24.22.3, DSH 0.3.0-rc.1. Paths below are relative to packages/dsh-orch-mode.

| Rung | Check | Status |
|---|---|---|
| F0 Host | `npm run build` (client syntax and host manifest/entry test) | PASS |
| F1 Runtime + policy | `npm run test:integration` | PASS, readonly → full, two turns |
| F2 Context | `npm test` | PASS, independent scopes, history projection, fallback |
| F3 Inline history | `npm test` and integration RPC | PASS, browser visual check pending |
| F4 Distribution | `npm pack` then entry and integration tests against extracted artifact | PASS |

## Run record

- 87 tests passed; none skipped. Original Windows detached-shell test accidentally probed the host for BusyBox instead of using its injected runtime. Its synthetic runtime is now used for admission too.
- Integration runs the actual DSH CLI with a temporary isolated headless composition, Orchestrator preset, offline adapter and a real foreground shell. Four planner requests, three executor requests, same child after disposal/resume. Only the child retains the echoed marker. Activity reports shell success and 1640 simulated tokens. The 0.3 loader rejected the old office plugin; replaced by tool-document. Using createUserMessage fixed durable replay validation.
- Artifact `dsh-orch-mode-0.2.0-dev.0.tgz`, SHA256 `b7e3ecc81ee5034eaa40ddc16de43f52e87002033661aa9b4ba0ad0919753d9f`. The old native execution loop is kept in source for regression tests but excluded from the archive.
- Not tested: live Web rendering, live providers, ACP, final 0.3.0 or other operating systems. Context projection estimates room; DSH native compaction can trigger before it. Older edits may invalidate caches. Shell actions are executed by the parent DSH tool registry, not by spawning a process from plugin code.
