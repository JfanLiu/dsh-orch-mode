# Orch mode for DeepSeek Harness

A two-model conversation preset for DSH `0.2.2-rc.5`. Choose Orchestrator and then select a planner and an executor independently in the Orch model menu. The planner sets the goal and verifies the handoff; the executor chooses the approach and runs the admitted tools. The menu reports usage separately for each role.

Changing executors transfers a bounded selection of the current session's locally recorded delegation briefs, tool evidence and replies, not private model reasoning or provider replay state. Same-model continuation does not resend that history each turn. Missing usage data is shown as a dash.

DSH providers work without another bundle. To use Antigravity in either role, separately install and configure `dsh-antigravity-acp`. No Codex subscription plugin or local build is required.

Native DSH and ACP planners can call `read`, `glob`, and `grep` directly under normal DSH permissions. File edits, writes, and shell commands still go through `orch_work`.

## 0.1.9

- **压缩死锁修复**：编排端压缩（`orch-compact`）的校验改为容错 —— 引文比较忽略空白与 Unicode 组合差异，引不上的单条引文直接丢弃而不再整单失败；handoff 不再要求保留档案里出现的每一个 `x:` 证据引用（编造引用仍然拒绝）；允许首个 `##` 标题前有一段说明；抽取结果兼容 ```json 围栏与首尾花括号截取；extract / verify 任一被拒时带失败原因重跑一次。解决长会话压缩长期 100% 失败、上下文持续超窗、每步只够跑一个工具调用的死循环。
- 其余判定与流转保持原样：7 个 `##` 小节与顺序、空段检查、编造 `x:` 引用拒绝、图片 offload 与中止传播均未改动。

## 0.1.8

- **Planner 只读策略与分工统计**：编排模型默认只读硬约束 —— 保留 `orch_work`、`orch_memory` 与只读工具，写入类工具（文件编辑/写入、shell）与外部 MCP 工具一律交由执行端经 `orch_work` 代跑；执行端统计细分 `plannerRead` / `plannerWrite` / `plannerBlocked` 并在状态卡展示。
- **冻结请求与中止修复**：不再对 DSH 冻结（`Object.freeze`）的 planner 请求做原地字段改写，修复 `Cannot assign to read only property` 崩溃；中止/超时原因统一归一化。
- **`orch_work` 载荷瘦身**：执行报告与正文重复的段落自动折叠为引用，连续证据引用压缩为 `refsRange` 区间（如 `x:209..x:241`，`orch_memory` 可原样读取），工作卡同步渲染区间。
- **自动化发布**：新增 `.github/workflows/release.yml`，推送 `v*` 标签自动校验版本一致性、打包、生成 ZIP 并发布 GitHub Release（含 SHA256SUMS）。

## 0.1.7

- **原生执行模型输出预算修复**：仅在委派 `maxTokens`（`outputCap`）或模型 `defaultMaxTokens` 为明确正整数时配置输出预算；仅有 `contextWindow`（如 800,000）不再合成并下发 `maxTokens`，由模型提供方处理默认值。已配置预算与摘要压缩显式请求的 16,384 token 仍受 `max(1, floor(contextWindow / 2))` 上限约束；未配置预算时保留独立的压缩预留空间。

- **Executor 同轮只读工具并发**：同一轮内连续发出的无副作用只读工具（`read`、`read_image`、`glob`、`grep`、`orch_memory`，单批上限 8）并发执行，回写对话历史、`x:<id>` 证据归档与界面实时动作流严格保持原始调用顺序（不破坏 Prompt Cache），遇到 `edit` / `write` / `pwsh` / `bash` / `report_to_planner` 等工具自动作为严格串行屏障。
- **Codex / GPT 真实 Token 锚定压缩与多轮溢出自愈**：对 Codex / OpenAI GPT 与 o 系列路由使用模型真实上报的 `TokenUsage`（持久化跨委派 `tokenAnchor`）锚定上下文水位，达到窗口 80%（且不超过 `context - reserveOutput`）才触发约 80% 历史摘要压缩，避免 ~40% 水位过早自压缩击穿 Prompt Cache；非 Codex/GPT 模型保留原字节启发式；支持长委派中多轮 `CONTEXT_WINDOW_EXCEEDED` 自动强制压缩恢复。
- **同工具同参原地死锁熔断**：移除任意连续 4 次工具报错一刀切误杀逻辑，仅在「同一工具 + 规范化参数连续失败 3 次」的原地死循环时熔断（保留权限/沙箱拒绝立即中止），不再打断正常的 TDD 测试与多步排障。
- **独立诊断日志**：`dsh-orch-mode` 诊断日志独立写入 `<stateDir>/dsh-orch-mode/diag.log`（前缀 `[ORCH-DIAG]`），不再混入 `antigravity-acp/diag.log`。

## 0.1.6

- **跨模型 `orch_memory` 参数兼容**：自动归一化严格 Schema 模型（OpenAI / Codex）填充的空串 `""`、空数组 `[]` 及开源/网关模型传入的 `null` 占位参数，消除连续 4 次失败熔断死锁；支持单条简写（`range: "x:25"`、`range: "x:25..28"`、单元素 `refs: ["x:25"]`）及区间 `limit` 自动封顶续读；真正混传多个非空选择器时返回含合法 JSON 示例的自愈报错。
- **`orch_work` 与工作目录参数加固**：兼容可选参数传入 `null` / 空串，防止严格 Schema 编排或执行模型触发误拒。
- **过滤全零空用量上报**：`usageSample` 忽略全 `0` 假 token 记录，避免未上报用量的角色显示从 `—` 被污染为 `0 tok`。

## 0.1.3

默认回到同步委派：`orch_work` 在本次调用内返回结果。后台异步提交仍保留，需要时显式传 `async: true`。工作区工具准入不再因平台后端字段而误拒，Windows 上可正常使用 shell。
