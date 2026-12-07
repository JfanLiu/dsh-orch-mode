# Orch mode for DeepSeek Harness

A two-model conversation preset for DSH `0.2.2-rc.5`. Choose Orchestrator and then select a planner and an executor independently in the Orch model menu. The planner sets the goal and verifies the handoff; the executor chooses the approach and runs the admitted tools. The menu reports usage separately for each role.

Changing executors transfers a bounded selection of the current session's locally recorded delegation briefs, tool evidence and replies, not private model reasoning or provider replay state. Same-model continuation does not resend that history each turn. Missing usage data is shown as a dash.

DSH providers work without another bundle. To use Antigravity in either role, separately install and configure `dsh-antigravity-acp`. No Codex subscription plugin or local build is required.

Native DSH and ACP planners can call `read`, `glob`, and `grep` directly under normal DSH permissions. File edits, writes, and shell commands still go through `orch_work`.

## 0.1.3

默认回到同步委派：`orch_work` 在本次调用内返回结果。后台异步提交仍保留，需要时显式传 `async: true`。工作区工具准入不再因平台后端字段而误拒，Windows 上可正常使用 shell。
