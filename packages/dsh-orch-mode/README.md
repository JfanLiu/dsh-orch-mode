# Orch mode for DeepSeek Harness

## 0.2.0-dev.27 · 先理解当前意图

即使正在推进已有目标，Planner 也应先判断用户是在询问、讨论、纠偏还是授权执行。询问优先用已知信息回答，必要时做最少查证，不把质疑自动当作修复指令；要求先汇报再继续时先汇报。明确要求行动时可直接做，不强制每条消息都回复确认。这是 Planner 指引，不以关键词拦截工具。

## 派发时维护看板

`orch_work` 可随派发提供公开标题 `task`（兼容 `title`，超过 48 字符显示省略号）和 `tags:[{text:'待验收',color:'amber'}]`。非空标签列表替换原标签；不传或 `[]` 均保留，清空请用 `orch_manage` 的 `tag`。看板不会从任务指令推断标题或进度。团队连续三次派发未更新标签时，在派发回执中提醒一次；上次任务失败、受限或中断可提前提醒。再次维护标签前不重复提醒，不额外唤醒模型。

## Planner 控制已派发的任务

- `orch_wait({mode:'steer',executor:'Red',instruction:'只核查，不推送'})` 仅给运行中的派发追加指令，下一步接收，不打断在途模型和工具。`queued` 不代表已经执行；核对交付。未就绪、已结束或私聊时拒绝，不另起任务。
- `orch_wait({mode:'cancel',task:'派发返回的 ID'})` 请求停止该任务，不撤销既有操作。等待约 1.5 秒仍未结束会返回 `stopping`，保留占用直到收到终态。已完成则返回实际结果，`idle` 表示没有待处理的派发。两种控制均可按名称或 ID，二者同时给出必须匹配；`action` 兼容 `mode`。

## 0.2.0-dev.26 · 主会话插话

运行中的 Orch Planner 收到普通真人消息时，按 Web 原生插话方式移入下一推理步，不再排到整个轮次结束。`orch_wait` 的 any/all/target 遇到新消息提前返回 `interrupted:true`，同时返回已完成结果和仍在运行的成员。不会取消执行者、打断已发出的模型请求或强停其他工具；`poll` 与 `cancel` 语义不变。此行为不适用于执行者私聊、普通模式、Goal 或工具通知。

## 0.2.0-dev.25 · 完成通知与自动唤醒

1:1 和 1:N 的普通 `orch_work` 都立即返回。Planner 可继续独立工作或结束本轮，不再强制等待全员。执行者完成后，空闲 Planner 由原生收件箱唤醒；忙碌时在下一推理步合并就绪的交付。结果写入会话后才标记已收。`orch_wait` 仍可用于明确同步、轮询、取消或恢复未读结果；已收取的结果不会重复通知。显式 `background:true` 仍是旧版静默后台例外。

普通会话空闲时仍可发消息，Web 输入栏显示执行中、待验收人数，菜单允许停止任务。启用自动续轮的 Goal 有待交付任务时，停在轮次边界等事件而不发模型请求；新消息、交付、停止或 Goal 变化会解除等待。不会跨主会话重新绑定，重启不重跑中断的动作。以下旧版本的等待说明已由本节取代。

## 0.2.0-dev.24 · 看板标签

标签不再限制每条 24 字、每人 4 条。看板按纯文本显示比较符和长词，自动换行；写入时折叠空白并合并重复标签。每人共享 512 字符展示预算（每个标签占用 16 字符布局开销），极端超长内容用省略号标明，回执返回实际保存结果。仅 `tags: []` 清空。

## 0.2.0-dev.23 · 跨委派复用和团队管理

- Planner 根据对话判断用户授权。`orch_manage` 不再用固定口令匹配最后一句；同一条指令可以先回收、再创建并指定原生模型。仍校验名称、成员数、模型、主位、在途任务和未读结果。不会自动重放升级前失败的操作。
- 普通 API 的工作集按会话和角色保存选取位置及当时的引导文字（含工作笔记），不复制工具结果。恢复时校验模型、工具、系统提示、预算和历史前缀；匹配才继续追加，否则重新评估。跨进程可恢复相同请求前缀，提供商是否保留缓存由上游决定。ACP 仍由 CLI 管理。

## 0.2.0-dev.22 · 执行者回收

`orch_manage` 在用户明确指定名称时支持 `rename`（`executor` + `new_name`）、`remove`（回收）和 `restore`（恢复）。例如“把执行者 Blue 改名为 Sky”、“回收执行者 Sky”、“恢复执行者 Sky”。使用 `list` 加 `archived:true` 查询可恢复名称和 ID。回收释放团队名额，不删除子会话、配置和笔记；同名冲突先改名。主位不能回收，运行中及未收取结果的成员须先完成并收取。升级前只保存匿名槽位 ID 的旧归档不能按名字恢复。

## 0.2.0-dev.21 · DSH 0.3

- 原生 Planner 和 Executor 只使用 `mem`。`save` 用 `text` 替换工作笔记，建议不超过 3200 字符；最长 8192 字符，长笔记压缩时仅预览首尾，`load` 读取全文。`recent/search` 的 `before:0` 从最新记录开始，单页最多 12 条。日常不需要逐条清理。`recent` 返回索引，`search` 以 `query` 检索，`read` 使用 `ref` 或 `range` 读取，长文本用 `offset` 续读。自己的 `p:N` 指向可见会话事件。
- Planner 可用 `mem({action:'recent',executor:'Blue'})` 查看委派步骤，`mem({action:'read',executor:'Blue',ref:'x:42'})` 取证，`mem({action:'load',executor:'Blue'})` 只读任务笔记。不能跨成员修改，不能查询私聊笔记和隐藏推理。任务与私聊仍由同一个持久 Executor 处理；不要在任务笔记里写入私人内容。旧版无来源区分的子笔记不向 Planner 公开。
- 普通 API 临近预算时才提示保存，压力重建采用本地工作集；ACP 不按本地估算卸载日常结果或注入清理提示。原始记录不重写。`orch_work` 只派发，`orch_wait` 等待并收取，`timeout_ms` 到期不取消任务。以下为旧版记录，旧工具名不再作为原生入口。

## 0.2.0-dev.3 · DSH 0.3

- 只读权限提示固定在系统前缀，权限守卫仍在工具入口强制执行。相同路由、相同预算下，复用已裁剪结果的长度，避免反复卸载/回填和破坏缓存。可主动 `read` 局部回查；指定 `restore` 或放宽预算会重新评估。执行句柄释放后，进程内最多保留 64 个角色会话的提示（各至多 256 个裁剪长度、256 条状态和校准摘要，不保留工具原文）。重启后仍保留显式编辑，不承诺供应商缓存持续存在。
- `node tests/cache-replay.mjs [旧版本的 orch-context.js 路径]` 回放固定输入，对比消息前缀与证据可见性。这不是供应商缓存命中率。

- Orch 的 `orch-tools.config.skillMode` 默认 `on-demand`，不发布全量目录。两角色均可 `skill({query:'keyword'})` 搜索或 `skill({name:'exact-name'})` 读取。`native` 恢复 Planner 原生目录，`off` 关闭技能工具；不改标准预设。该适配器基于 0.3.0-rc.1 的技能注册方式，升级宿主时应复跑集成测试。
- 原生模型可在请求运行中切换，不打断当前操作，下一安全步骤（必要时下一次委派）生效。切换后按目标路由重新估算，不继承另一模型的用量校准；不用重新开始记忆。活动卡优先展示供应商实际输入，缓存字段缺失时标注样本覆盖率。
- 已卸载的工具输出可用 `context({action:'read', ids:['r:…'], offset:0, chars:512})` 读取局部文本，跟随 `nextOffset` 翻页。`restore` 只撤销手动编辑，不强制回填。原始结果仅限当前角色仍在 DSH 请求历史中的记录。
- 预留输出空间、参考真实输入并单独估算长编码串。只有接近窗口极限才自动削减，优先保留最新交接和读取结果。若仍放不下，则返回 DSH 原生窗口错误供宿主恢复，不丢弃用户消息。估算不等于提供商精确计数。

面向 DSH `>=0.3.0-rc.1 <0.4.0-0`，在 `0.3.0-rc.1`、Node 24.22.3 上验证。使用独立测试 profile 安装本地 tgz，选择 Orchestrator。不要在 0.2.x 上豁免版本检查。以下说明适用于原生 DSH 模型，不包含旧版 ACP 扩展。

- Planner 负责用户意图、决策、验收和最终回复。默认只读；全局或会话设为 Full 后，可在 DSH 本身允许的范围内使用 shell 和编辑工具。
- `orch_work({instruction: '…'})` 向固定 Executor 发送任务或答复。两者共用原生 Agent Runtime，但各自有独立持久会话。Executor 收到新增用户原文和本次指令，保留自己的工具历史，不接收整份 Planner 记录。切换原生模型仍沿用同一子会话；重置会解绑它，不会抹除本地历史证据。
- Executor 默认可用前台 shell、`context` 和按需 `skill`。通过当前 DSH 步骤执行，Windows 在允许时选 Git Bash 或 BusyBox，否则用 PowerShell。命令输入输出可能持久保存在本机，请勿在命令中嵌入密钥。
- 执行卡默认显示最近三步，展开可查看历史、命令和输出，成功后自动收拢。Planner 用 `orch_memory` 按需回查证据，不自动接收工具日志。
- `context` 支持 inspect、shorten、drop、summary、restore，目标仅限本角色已完成的工具返回。改变早期内容可能使前缀缓存失效。上下文水位是估算；临界时缩减工具结果，保留 DSH 原生压缩兜底。原生压缩后已移出请求的记录不保证可通过 restore 复原。

开发验证：在包目录执行 `npm run build`、`npm test`、`npm run test:integration`。集成测试隔离用户目录，模拟模型、运行真实 shell，不需要 API key。

---

以下是旧分支历史记录；多模式委派、批处理、外部 MCP 与旧压缩器不是本版原生执行接口。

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
