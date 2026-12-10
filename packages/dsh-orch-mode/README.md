# Orch mode for DeepSeek Harness

A two-model conversation preset for DSH `0.2.2-rc.5`. Choose Orchestrator and then select a planner and an executor independently in the Orch model menu. The planner sets the goal and verifies the handoff; the executor chooses the approach and runs the admitted tools. The menu reports usage separately for each role.

Changing executors transfers a bounded selection of the current session's locally recorded delegation briefs, tool evidence and replies, not private model reasoning or provider replay state. Same-model continuation does not resend that history each turn. Missing usage data is shown as a dash.

DSH providers work without another bundle. To use Antigravity in either role, separately install and configure `dsh-antigravity-acp`. No Codex subscription plugin or local build is required.

Native DSH and ACP planners can call `read`, `glob`, and `grep` directly under normal DSH permissions. File edits, writes, and shell commands still go through `orch_work`.

## 0.1.9（Orch + Freehand 深度融合版）

- **Executor 外部 MCP 零 Schema 税按需懒加载（`mcp_gateway`）**：默认隐藏所有外部 `mcp__*` / `mcp:*` 大型工具 Schema，仅暴露一个约 70 词的按需网关 `mcp_gateway`（支持 `list` / `describe` / `call`，动态列出已挂载的 MCP Server 与工具数；显式列入 `tools` 白名单时仍支持直通），纯代码任务每轮立省数千至上万 Schema Token。
- **多模态 `read_image` 闭环与跨路由视觉救援**：Executor 保留 `read_image` 返回的 `{ type: "image" }` 内容块（即使与尾部 `[meter]` 同条消息也不丢失）；当编排端为纯文本模型（如 DeepSeek）而执行端支持视觉时自动绕过外层路由误拒完成图片读取；文本执行模型自动降级为文本提示，遇到 `IMAGE_OFFLOAD_REQUIRED` 时自动卸载旧图片块并无缝重试。
- **零拷贝影子 Git 快照、确定性变更清单（`changedFiles`）与防冲突一键回滚（`mode: "undo"`）**：在独立私有影子 Git 库中通过 `objects/info/alternates` 零拷贝借用项目对象库（绝不触碰项目自身 `.git/index`、分支或未提交脏文件，自动跳过 `>2MB` 大文件），每次工作区 `orch_work` 返回硬件级准确的 `checkpoint: "cp:N"` 与 `changedFiles` 增删改对账单；支持 `orch_work({ mode: "undo", checkpoint })` 与 `orch/undo` RPC 零 Token 秒级回滚（自动检测委派后人工修改冲突并把回滚记录同步注入下次 Executor 记忆）。
- **模型主动上下文折叠（`fold_context`）与双档提示词分流（The Bitter Lesson）**：新增 `fold_context` 算子允许模型在完成高噪音排查后主动折叠旧轮次并永久保留当前委派 Brief（设 6KB 最小回收门槛保护 Prompt Cache）；按模型能力自动切换系统提示词 —— 旗舰模型（GPT-5.4/6、Claude Opus、Gemini Pro/Carbon、DeepSeek Reasoner）采用 ~150 词极简自主契约，中轻量模型保留结构化步骤护栏。
- **长输出 `x:N` 精确偏移回查、增强版计费悬崖 `[meter]` 与命令耗时尾标**：超长工具输出先归档再做 UTF-16 安全首尾切分，嵌入精确到字符的 `orch_memory({ pages: [{ ref, offset }] })` 指针；前台 Shell 结果自动附带 `[exit rc, X.Xs]` / `[duration: X.Xs]` 耗时标签；每轮末尾只追加 `[meter]` 实时报告窗口占比、缓存命中率 `cache=%` 与 `200k/272k` 长上下文双倍计费悬崖预警（`NEAR_2X` / `OVER_2X`）。
- **Windows 自适应双引擎 POSIX `bash`、内层 `batch_ops` 批处理与受管后台任务**：Windows 下自动合成 `bash`（`danger-full-access` 走 Git Bash，`workspace-write` ACL 沙箱自动走纯匿名管道的 `busybox sh -c`，宿主缺 Python/Node 时自动把 DSH 内置运行时注入 `WindowsApps` 之前）；新增单轮最多 12 步读并发/改串行的 `batch_ops`；`autonomous` 模式开放受管 `run_in_background` + 归属受限 `job_kill` 并在委派结束时自动回收残留后台进程。
- **编排端压缩死锁修复**：`orch-compact` 改为容错引文归一化、允许子集 `x:` 引用、兼容 ```json 围栏与引导语，并在被拒时附具体原因重试一次。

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
