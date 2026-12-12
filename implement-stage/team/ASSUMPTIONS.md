# Executor chat + teams
<!-- ASK mode: never -->
| ID | Gap | Choice | Class | Source |
|---|---|---|---|---|
|1|Direct chat|Reuse the actual child, never fork a transcript. Use native session UI where writable; otherwise provide a plugin composer with native turn execution. Retain parent permission bounds, no new executor powers.|semantic|default|
|2|Concurrent input|Single owner per executor. No overlapping writes. Stop or finish the running task before a separate user turn. Send Planner an intervention signal, not raw private conversation.|semantic|default|
|3|Navigation|Provide return route; use the child id associated with the run, not the current selection. No shell patch.|interface|default|
|5|DSH 0.3 refuses ordinary subagent prompts|Use authenticated orch/chat RPC history/send/stop plus full-height overlay, fresh parent ToolStep, plain user text only, latest active child only for sending, read historical runs by validated ownership. Non-streaming tools and partial public text only. Parent interruption is not a direct chat request.|interface|default|
|4|Ladder|Default existing 1:1 stays, opt in to named slots, no separate planner or scheduler. Native routes only for new features.|interface|user|
