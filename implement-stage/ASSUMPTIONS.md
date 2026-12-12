# Assumption Ledger — Orch 0.3
<!-- ASK mode: never -->
| ID | Open decision | Chosen | Class | Source |
|---|---|---|---|---|
| A-001 | compatibility | Orch 0.2.0-dev.0, DSH >=0.3.0-rc.1 <0.4.0-0; verify rc.1 only, leave legacy on main | interface | default |
| A-002 | delivery | Local branch and package, no production profile mutation, ACP separate | interface | default |
| A-003 | chat | Keep orch_work as inline exchange identity, plain message handoff, separate persistent history; retain readonly/full | interface | default |
| A-004 | context | Shared bounded editing of completed history, protect user instructions and active calls, cache-aware metering, overflow fallback | interface | default |
| A-005 | card | Last 3 actions while live; fold on success, expand on failure; authenticated updates and archived trace scoped by session and call; no private reasoning | interface | default |
| A-006 | build | Upstream tracks only shipped client JS; use it as source, verify exact package contents instead of missing tsdown config | interface | default |
