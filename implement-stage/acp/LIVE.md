# 官方 ACP 实测 · 2026-12-13

Windows，Node 24.22.3，DSH 0.3.0-rc.1 headless，Orch 0.2.0-dev.3，官方 agy 1.5.30。使用已登录 CLI 的 ACP stdio。没有修改用户安装或登录配置。真实测试消耗额度，可能留下官方 CLI 的测试会话。建议使用 `dsh-antigravity-acp-0.2.0-dev.1.tgz`，SHA-256 `F98679FC752BE7FC32F9F88A755B321C7E9B275590FC554339C7DB339BE8031F`。

## 结果

| 场景 | 观测 |
|---|---|
| 普通聊天 | Neon → Carbon → Neon 沿用一个 ACP ID。Carbon 读回初始随机值；卸载绑定、注入本地中间轮后，Neon 同时读回两个随机值。|
| 取消 | 第二轮首个 agent 事件触发取消；第三轮同 ID 读回第一轮随机值，无后台新对话。|
| 长调用 | 人为等待 68 秒再提供随机回执；真实 Neon 仅发起一次测试工具请求，整轮约 81 秒，准确回显。不是对更长超时的保证。|
| 工具恢复 | dev.0 连续两次出现新端点收到 tools/list、实际工具请求未到达。一轮出现工具拒绝，一轮报告调用失败。新服务名对照通过。dev.1 每个监听器使用不同名称，声明旧名退役并仅允许当前名称；不改官方对话 ID。修正后先通过两轮，再独立验证首轮、释放重连、关闭整个 bridge 与 CLI 后新建 runner 从磁盘恢复，三次同 ID，每次恰好一个调用，三枚新随机回执全部正确。|
| Orch | 真实 DSH 父子会话，首末轮 Planner 和 Executor 都是 Neon，中间轮为确定性本地原生适配器。首轮后释放两端；末轮分别恢复两个原 ACP ID。A 为首轮值，B 只在执行端固定 echo 的工具结果中出现，C 为中间轮 Planner 决策。中间轮父历史不含 B，末轮明确要求取回，A/B/C 全部正确。3 次委派、1 次固定命令。|
| 离线回归 | ACP 57 + Orch 109 = 166/166；24 轮离线交叉切换仍是 2 个模拟身份、12 次恢复，单次执行断言通过。|

## 边界与复现

线上只放行 Planner 的 orch_work；Gemini 执行端不开放 shell，固定命令由本地测试适配器发出。没有实测第二个收费原生模型、Web 安装、长时间网络掉线、并发满负载或所有工具组合。不同服务名消除了本次症状，并不证明 CLI 内部缓存实现。普通聊天、取消和长等待在修补前运行，修补后复测了受影响的工具恢复和双角色接续。

以下命令在仓库根目录执行，每个都会使用真实额度；不包含在 npm test 中。只在 Windows 默认 CLI 位置和匹配的官方登录环境使用。

```text
node implement-stage/acp/live.mjs chat
node implement-stage/acp/live.mjs cancel
node implement-stage/acp/live.mjs long
node implement-stage/acp/live.mjs tools
node packages/dsh-orch-mode/tests/integration030/acp-runner.mjs --live-gemini
```
