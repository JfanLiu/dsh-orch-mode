# ACP 0.3 assumptions
<!-- ASK mode: never -->
|ID|Gap|Choice|Class|Source|
|---|---|---|---|---|
|A1|Evidence|Real DSH runtime with fake ACP only; passing checks do not establish online Gemini continuity.|semantic|user|
|A2|Routing|One DSH llm adapter; CLI owns inference, DSH owns tool dispatch. Remove old external service and route files from the active path. Select routes again in DSH 0.3.|interface|default|
|A3|Identity|DSH session ID (native child distinct from parent), scoped to CLI configuration; SQLite metadata only. Reuse only matching history prefix and compatible tools. Rebind checks fail closed. Compaction or branch edits may require rebuilding.|interface|default|
|A4|Continuity|Forward bounded visible DSH text / receipts since the acknowledged prefix, omit reasoning and repeated ACP answer. A changed prefix is not a delta. Never retry ambiguous side effects automatically.|interface|default|
|A5|Failure|Classify quota warning, cancellation, empty output and unavailable models explicitly. Independent cancellation, only genuine progress extends timeouts. No silent alternate backend.|interface|default|
|A7|Capacity|DSH requires context.contextWindow for model switches. Use a configurable 131072-token DSH history budget (not an official limit) until a real capacity is supplied.|interface|default|
|A8|Rebinding|After disposal, request load with the new MCP endpoint; require a fresh authenticated list handshake. If unverified stop with an explicit error, not a new session. Never persist URLs, tokens or payloads.|interface|default|
|A9|Discovery lifetime|Use a 6-hour, configuration-scoped local model metadata cache; no token, endpoint, or user data; suppress repeated failed discovery for 60 seconds. CLI config validation is still authoritative at dispatch.|interface|default|
|A10|Terminal state|Quota warnings match the observed official prefix, not generic mentions. Keep one empty continuation only before tools. Verified missing remote ID allows rebuild on next explicit turn. Never auto-fallback on generic load denial.|interface|default|
|A11|CLI 1.5.30 rebind|A fresh tools/list is necessary but not sufficient: two live same-name restores lost the invocation. Give each loopback listener a unique server name, admit only it, retire earlier names in system updates. Test actual calls and receipts, not just discovery.|interface|live experiment|
|A12|Cache locality|Keep only completed idle non-ephemeral bindings warm after DSH handle release (180 seconds, max four, configurable to zero); clear MCP tool exposure immediately. Explicit disposal, active interruption, incompatible history and permission changes still release. No credentials on disk.|interface|measurement|
|A13|Prompt boundary|Hash stable DSH rules separately from current endpoint. Endpoint-only updates carry the new name, not the whole system. Policy changes send complete rules. Cache measurements weight reported input tokens, not bytes or average per-call ratios.|semantic|measurement|
|A6|Discovery|Prefer official agy executable over desktop binary, retain explicit path. Keep demand-driven CLI catalog with bounded caching rather than probing every mount.|interface|default|
