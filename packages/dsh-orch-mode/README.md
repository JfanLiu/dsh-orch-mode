# Orch mode for DeepSeek Harness

A two-model conversation preset for DSH `0.2.2-rc.5`. Choose Orchestrator and then select a planner and an executor independently in the Orch model menu. The planner sets the goal and verifies the handoff; the executor chooses the approach and runs the admitted tools. The menu reports usage separately for each role.

Changing executors transfers a bounded selection of the current session's locally recorded delegation briefs, tool evidence and replies, not private model reasoning or provider replay state. Same-model continuation does not resend that history each turn. Missing usage data is shown as a dash.

DSH providers work without another bundle. To use Antigravity in either role, separately install and configure `dsh-antigravity-acp`. No Codex subscription plugin or local build is required.

Native DSH and ACP planners can call `read`, `glob`, and `grep` directly under normal DSH permissions. File edits, writes, and shell commands still go through `orch_work`.

## 0.1.6

- **跨模型 `orch_memory` 参数兼容**：自动归一化严格 Schema 模型（OpenAI / Codex）填充的空串 `""`、空数组 `[]` 及开源/网关模型传入的 `null` 占位参数，消除连续 4 次失败熔断死锁；支持单条简写（`range: "x:25"`、`range: "x:25..28"`、单元素 `refs: ["x:25"]`）及区间 `limit` 自动封顶续读；真正混传多个非空选择器时返回含合法 JSON 示例的自愈报错。
- **`orch_work` 与工作目录参数加固**：兼容可选参数传入 `null` / 空串，防止严格 Schema 编排或执行模型触发误拒。
- **过滤全零空用量上报**：`usageSample` 忽略全 `0` 假 token 记录，避免未上报用量的角色显示从 `—` 被污染为 `0 tok`。

## 0.1.3

默认回到同步委派：`orch_work` 在本次调用内返回结果。后台异步提交仍保留，需要时显式传 `async: true`。工作区工具准入不再因平台后端字段而误拒，Windows 上可正常使用 shell。
