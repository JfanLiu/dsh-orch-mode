# dsh-orch-mode

**DeepSeek Harness 0.3 / 0.4 多执行者并行编排模式 × Freehand 上下文自管理**（[GitHub 主页与界面截图](https://github.com/JfanLiu/dsh-orch-mode) · [English README](https://github.com/JfanLiu/dsh-orch-mode/blob/main/README_EN.md)）

- **编排与执行分离**：强模型负责编排与把关，最多 12 名持久轻量执行者并行干活，省 Token 且长程不漂移。
- **Freehand 式上下文管理**：编排模型自行管理上下文，跨委派复用工作集前缀，实测缓存命中率可达 95%–98%。
- **完整 Web 界面**：执行者看板（卡片/列表双视图）、彩色标签、时间线差异对比、三标签内联执行卡、独立私聊与同级切人。

```bash
# DeepSeek Harness >= 0.3.0-rc.1 < 0.5.0-0（已实测 0.3.0-rc.1 – 0.4.0-rc.1）
dsh plugin --profile web add dsh-orch-mode
```

## 0.2.7 · DSH 0.3 / 0.4（执行者 `read_image` 跨模态校验兜底与 ACP 续传保图）

- **修复原生执行者 `read_image` 跨模态模型能力校验与安全兜底**（`src/orch-native.js`）：`readToolsFor(request, child)` 按执行者模型 `inputModalities` 判定图像能力——纯文本执行者直接拒绝读图；当纯文本规划器拒绝 `read_image` 而视觉执行者支持图像时，严格校验 `sandboxPolicy` 工作区边界、文件扩展名与 PNG/JPEG/WebP/GIF 魔数及 `attachments.imageLimits` 后安全兜底落盘并返回标准图文块。
- **配套 `dsh-antigravity-acp` 修复 `read_image` 续传保图与能力透传**（`src/turn-runner.mjs`）：`toolResultPayload` 透传 catalog `supportsImage` 并在不支持图像时优雅降级；`toolReceiptText` 遇到图片块输出 `[image attached]` 消除 `undefined`；detached 超时续传、停滞 retry 与空响应恢复均通过 `receiptImageBlocks` 保留 `{ type: 'image', data, mimeType }` 块。

## 0.2.6 · DSH 0.3 / 0.4（执行池白名单、委派预算控制与上下文/推理强度修复）

- **执行者候选池白名单约束与前端联动**（PR #3 + 完善）：执行池为空时保持全部模型可选；配置了非空执行池后，执行池即作为严格白名单约束 `orch_manage list/create`、`orch/select`、`orch/team`、派发与直聊，前端「切换执行者模型」与「团队成员选模型」下拉框同步按执行池过滤（执行池编辑弹窗仍保留全量目录以便增删），旧会话已保存的池外绑定在运行时安全回退至池内模型而不覆盖原存档（清空池后可自动还原）。
- **透出单次委派预算控制与交接预算明细**（PR #4）：`orch_work` 新增可选参数 `max_iterations`（1–120，默认 100）与 `max_tool_calls`（0–200，默认 120），各执行路径默认预算统一由 60/80 提升至 100/120；`[Orch join]` 交接结果新增 `budget` 字段（含 `reason`、`iterations`、`toolCalls`、`maxIterations`、`maxToolCalls`），方便 Planner 遇到 `limited` 时识别瓶颈并按需调大上限。
- **修复大输出上限模型上下文预算为负**（PR #1）：当模型目录配置 `maxTokens >= contextWindow`（如 `1048576 / 1048576`）时，将输出预留上限封顶在 `max(1, floor(window / 2))`、总预留封顶在 `window`，避免输入预算变负拦截最小请求。
- **修复 Planner 池未指定推理强度时触发 `INVALID_PREPARED_CALL`**（PR #2）：当 Planner 池候选省略 `reasoningEffort` 时清理从原始请求继承的推理强度，避免与 `prepareCall` 配置不一致被 DSH 校验拒绝。

感谢 [@pkzhou](https://github.com/pkzhou) 提交的 4 个高质量 PR！

## 0.2.5 · DSH 0.3 / 0.4（适配 DSH 0.4.0-rc.1、派发同步看板与运行中控制）

- **适配 DeepSeek Harness 0.4.0-rc.1**：放宽 `engines.dsh` 与 DSH `peerDependencies` 至 `>=0.3.0-rc.1 <0.5.0-0`（同时兼容 0.3.x 与 0.4.x）；按需技能查找（`orch-skills.js`）兼容 0.4 新增的 `execHostPolicy.canSwitchHosts` 与 `hostIsOnlyMachine` 接口，并在实机 `0.4.0-rc.1` Web 宿主中完成加载与会话实测验证。
- **派发同步维护看板与 `orch_wait` 实时控制**：`orch_work` 支持随派发直接附带公开任务标题 `task`（兼容 `title`）和彩色标签 `tags`；`orch_wait` 新增 `mode:'steer'`（向运行中执行者队列追加纠偏指令，不打断在途工具）与 `mode:'cancel'`（按名称或派发 ID 停止任务，慢停返回 `stopping`）。
- **增强原生执行者只读工具与 `mem` 笔记容量**：原生执行者支持并发安全的只读文件/搜索/读图代理；`mem({action:'save'})` 工作笔记上限提升至 8192 字符（压缩时自动预览首尾并提示新鲜度，`load` 读全文），`recent/search` 兼容 `before:0` 占位游标；同步包含 ACP 多阶段空回复自动恢复（`ACP_EMPTY_RESPONSE` 兜底）与 WebP 附件增强。

## 0.2.4 · DSH 0.3（修复多执行者用量曲线统计与私聊步数限制）

- **修复多执行者分角色用量曲线漏计非主槽位**：`orch/state` 生成 `usageSeries` 时汇总全部活跃团队成员的 Executor 采样（此前仅读取主执行者槽位，导致多执行者团队曲线上执行线低于编排线且纵轴上限与图例总数不一致），现曲线末点、纵轴上限与图例统计完全对齐。
- **执行者直接私聊不再受委派步数/调用次数上限拦截**：用户直接与执行者私聊（`request.direct`）豁免委派预算（默认 60 轮 / 80 次工具调用），仅在 Planner 委派任务时保留保护上限。

## 0.2.3 · DSH 0.3（全面 UI 升级、非阻塞唤醒与主会话插话）

- **全面 UI 重构**：底部编排输入栏拆分为 **Planner 模型 / 执行者团队 / 会话设置与用量** 三个独立菜单；内联执行卡升级为**派发 / 步骤 / 交接**三标签页视图（带彩色首字母头像、公开任务标题、失败自动定位与全文展开）；**执行者看板**支持卡片/列表双视图切换并记忆偏好，时间线支持折叠展示历史标签变更差异（`<del>` 删除线对比）与按成员筛选；**执行者私聊页**顶部新增同级成员快速切换器与型号状态展示。
- **非阻塞完成通知与空闲自动唤醒**：1:1 与 1:N 的普通 `orch_work` 均立即返回，不再强制等待全员；执行者完成后通过原生收件箱自动唤醒空闲 Planner，或在忙碌时于下一推理步批量合并就绪交付；支持启用自动续轮的 Goal 在轮次边界静默等待事件而不空耗模型请求；`orch_wait` 仍保留用于显式同步、轮询、取消或恢复未读结果。
- **主会话实时插话与意图优先**：运行中的 Orch Planner 收到普通真人消息时，按 Web 原生插话方式切入下一推理步；`orch_wait`（`any`/`all`/`target`）遇到新消息提前返回 `interrupted:true` 及已就绪结果，不取消执行者或打断在途模型请求；Planner 优先识别当前是提问、讨论、纠偏还是授权执行，不把质疑自动当作修改指令。
- **弹性看板标签**：取消单条 24 字、每人 4 条硬上限，改为每人共享 512 字符展示预算（支持比较符、长词自动换行、折叠空白与重复标签去重）。

## 0.2.2 · DSH 0.3（统一 `mem`、执行者回收与跨委派前缀复用）

- **跨委派工作集前缀复用与灵活团队授权**：Planner 根据对话上下文判断用户授权，`orch_manage` 不再依赖固定口令匹配最后一句，同一条指令即可完成先回收、再创建并指定原生模型（仍校验名称、成员数、模型、主位、在途任务与未读结果，不会自动重放升级前失败的操作）；普通 API 的工作集按会话和角色持久化选取位置及引导文字（含工作笔记），不复制工具原文，恢复时校验模型、工具、系统提示、预算与历史前缀，匹配才继续追加以跨委派/跨进程稳定请求前缀（提供商是否保留缓存由上游决定；ACP 仍由 CLI 管理）。
- **执行者改名、回收与恢复**：`orch_manage` 在用户明确指定名称时支持 `rename`（`executor` + `new_name`）、`remove`（回收）和 `restore`（恢复），`list` 传 `archived:true` 可查询可恢复名称与 ID；回收释放团队名额但不删除子会话、配置和笔记（同名冲突需先改名），主位不可回收，运行中或有未收取结果的成员须先完成并收取（升级前仅保存匿名槽位 ID 的旧归档不能按名字恢复）。
- **统一原生记忆接口 `mem` 与任务证据隔离**：原生 Planner 与 Executor 统一仅暴露 `mem`（`save` / `load` / `recent` / `search` / `read`，`save` 至多 3200 字符工作笔记，`p:N` 指向可见会话事件，`x:N` 指向委派证据）；Planner 可按执行者只读查看委派步骤、取证和读取任务笔记（`executor` 参数），不能跨成员修改，也不可读取私聊笔记与隐藏推理（旧版无来源区分的子笔记不向 Planner 公开）；普通 API 临近预算时才提示保存并按压力重建本地工作集，ACP 不按本地估算卸载日常结果或注入清理提示。

## 0.2.1 · DSH 0.3

- **小窗口本地工作集与持久工作笔记**：原生会话优先通过本地会话归档与有界工作笔记在目标路由窗口内自举（支持 131K ↔ 32K 切换与按事件号/检索翻阅历史），取代全前缀自动总结，保留手动 `/compact`；绝不发送不成对工具结果、不静默丢弃当前用户输入，提供商确认溢出时仅做一次有界重试且不重放工具动作。
- **原生 Orch 团队分支（Fork）继承与隔离**：Web 分支会话仅匹配工作区与不可变事件身份吻合的历史检查点，按记录归属与截断点分叉子会话数据，继承团队配置、已完成上下文与历史标注并显式标记为历史结果，绝不迁移活体进程、活跃任务、授权、通知队列、ACP 续接键或用量累计。
- **统一委派通道、软等待超时与有界进度暴露**：`orch_work` 统一投递到邮箱任务队列（单成员默认立即 `orch_wait`）；`orch_wait` 的 `any` / `all` / `target` 支持全调用单调软超时 `timeout_ms`（默认 60000 ms，范围 1–600000），超时返回已就绪结果并在工具结果落盘后签收，同时向活动视图暴露有界执行者进度且不泄露私有工具参数。

## 0.2.0 · DSH 0.3

- 支持多执行者团队与直接对话：可通过自然语言组建或调整命名执行者团队（未指定型号默认沿用当前执行模型）；支持并发派发与 `any` / `all` / `target` / `poll` / `cancel` 交接，原生 Planner 轮次边界自动汇合未收齐的前台委派结果；可在「对话 / 轨迹 / 执行者」页签中查看成员任务卡片、自定义彩色标签、倒序事件时间线，点击成员直达独立持久会话对话，并在「管理」页或快捷菜单中按供应商/模型名搜索并设置推理强度。
- 按当前活跃路由门控 Orch 压缩，并在从 ACP 切回原生模型时恢复原生摘要；Planner 主动汇报阶段性关键进展与待用户拍板事项。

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
