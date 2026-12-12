# Assumption Ledger — Orch 0.3
<!-- ASK mode: never -->

0.2.0-dev.3: Use a bounded in-process cache of hints (never tool payloads) across native handle disposal, only for the same route and budget. Prefer stable projections of already offloaded rows and avoid edits to small old results when one large cut suffices. Manual changes override hints. Count identical message prefixes separately from provider cache hits; never infer hits from missing usage.

0.2.0-dev.1–2: 紧急裁剪先尝试保留最近三条结果的首尾片段。 默认按需 Skills；按角色保留历史，切换仅在安全边界生效。以同路由真实用量校正估算，高密度内容额外计量；先削减旧工具，不改系统/用户约束；显式 read 分页直取当前会话的原始结果，restore 仅撤销编辑。若保护内容仍超预算，明确报错而非发送已知超限请求。缓存缺测需可辨识。复测仅限独立 60506，使用原验收方式和真实订阅。

| ID | Open decision | Chosen | Class | Source |
|---|---|---|---|---|
| A-001 | compatibility | Orch 0.2.0-dev.0, DSH >=0.3.0-rc.1 <0.4.0-0; verify rc.1 only, leave legacy on main | interface | default |
| A-002 | delivery | Local branch and package, no production profile mutation, ACP separate | interface | default |
| A-003 | chat | Keep orch_work as inline exchange identity, plain message handoff, separate persistent history; retain readonly/full | interface | default |
| A-004 | context | Shared bounded editing of completed history, protect user instructions and active calls, cache-aware metering, overflow fallback | interface | default |
| A-005 | card | Last 3 actions while live; fold on success, expand on failure; authenticated updates and archived trace scoped by session and call; no private reasoning | interface | default |
| A-007 | agent lifecycle | Native DSH agents.create/resume per parent; one serial exchange at a time, child emits decision requests as ordinary replies; release handle on idle, persist child id. Shell runs through admitted parent step and workspace, Windows prefers compatible POSIX else pwsh. Legacy ACP route remains separate and unverified. | interface | default |
| A-008 | test environment | Use isolated CLI fixture and simulated provider only. Inject test Windows runtime into detached admission so tests don't require a local BusyBox. | interface | default |
| A-006 | build | Upstream tracks only shipped client JS; use it as source, verify exact package contents instead of missing tsdown config | interface | default |
