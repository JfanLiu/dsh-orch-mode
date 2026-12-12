# ACP 0.3 assumptions
<!-- ASK mode: never -->
|ID|Gap|Choice|Class|Source|
|---|---|---|---|---|
|A1|Evidence|Real DSH runtime with fake ACP only; passing checks do not establish online Gemini continuity.|semantic|user|
|A2|Routing|One DSH llm adapter; CLI owns inference, DSH owns tool dispatch. Remove old external service and route files from the active path. Select routes again in DSH 0.3.|interface|default|
|A3|Identity|DSH session ID (native child distinct from parent), scoped to CLI configuration; SQLite metadata only. Reuse only matching history prefix and compatible tools. Rebind checks fail closed. Compaction or branch edits may require rebuilding.|interface|default|
|A4|Continuity|Forward bounded visible DSH text / receipts since the acknowledged prefix, omit reasoning and repeated ACP answer. A changed prefix is not a delta. Never retry ambiguous side effects automatically.|interface|default|
|A5|Failure|Classify quota warning, cancellation, empty output and unavailable models explicitly. Independent cancellation, only genuine progress extends timeouts. No silent alternate backend.|interface|default|
|A6|Discovery|Prefer official agy executable over desktop binary, retain explicit path. Keep demand-driven CLI catalog with bounded caching rather than probing every mount.|interface|default|
