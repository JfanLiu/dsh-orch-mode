# dsh-orch-mode

[![Release](https://github.com/JfanLiu/dsh-orch-mode/actions/workflows/release.yml/badge.svg)](https://github.com/JfanLiu/dsh-orch-mode/actions/workflows/release.yml) [![GitHub Release](https://img.shields.io/github/v/release/JfanLiu/dsh-orch-mode)](https://github.com/JfanLiu/dsh-orch-mode/releases) [![DeepSeek Harness](https://img.shields.io/badge/DeepSeek%20Harness-0.3.0--rc.1-blue)](#兼容性) [![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

[English](README.md) | 简体中文

## 简介

**不只是死板的“规划 → 执行”单线程循环，而是借鉴 Freehand 极简理念、深度构建于 DeepSeek Harness (DSH) 0.3 原生运行时之上的多执行者持久团队工作台**，同时配套官方 **Antigravity ACP** 统一路由适配器（`dsh-antigravity-acp`）。

传统编排插件往往把模型锁死在 1 对 1 串行阻塞、硬编码口令门控和层层冗余工具里——不仅交互卡顿，还动辄打碎 Prompt Cache。**`dsh-orch-mode` 反其道而行之：把编排框架做极薄，把并行协作、随时介入和缓存稳定性做到极致**：

- **真正的持久多执行者并行团队（最多 12 名常驻专家），而非一次性子代理。** 每个执行者都拥有独立的原生持久会话、独立模型与推理等级（可在同一团队中自由混编 DeepSeek、GPT、Claude、Gemini 与官方 Antigravity ACP）。`orch_work` 非阻塞派活、完成后自动经原生收件箱唤醒空闲主控；运行中**随时在主会话实时插话纠偏**，也可**直接点进任意成员的独立私聊单独指导**，并在顶栏一键切换全部同级成员。
- **借鉴 Freehand 思想，极大幅度降低编排与模型管理复杂度。** 去掉僵硬的口令门控和繁杂的上下文管理仪式：双角色统一收敛到单一静默记忆工具 `mem`，由主控直接从对话理解意图与授权；普通 API 持久化经校验的本地工作集前缀，**跨委派、跨进程重启都能稳住上游 Prompt Cache**，在 131K ↔ 32K 大小窗口切换时按需局部自举而非盲目全前缀总结，省 Token 且不丢真。
- **原生融入 DSH Web 的全局可视指挥台。** 卡片/列表双视图**执行者看板**、弹性自动换行彩色标签、带历史标签删除线对比的**活动时间线**、**三标签页内联执行卡**（交付结果 / 执行过程 / 派发指令）、底部三菜单解耦控制栏与实时分角色 Token/缓存曲线，再叠加基于校验检查点的**原生 Web 会话分叉（Fork）**——即便 7+ 人并行推进也一目了然。
- **满血配套官方 Antigravity ACP 0.3 适配器。** 普通对话与 Orch 双角色收口到同一路由，自带热会话保活、WebP/多图真实魔数识别、Gemini 与 Claude / GPT 分组剩余额度与重置倒计时，以及宿主默认自动压缩守卫。

## 界面演示

### 执行者看板：卡片视图 / 列表视图双布局

切换到 **执行者** 页签（`对话 / 轨迹 / 执行者`），一键在 **卡片视图** 与 **列表视图** 之间切换（自动记忆布局偏好）。每条记录配备彩色首字母头像、精简模型徽章、弹性自动换行标签（每人共享 512 字符预算），以及直达私聊的 `私聊 ↗` 按钮。

![执行者看板卡片视图](docs/screenshots/orch-board-cards.png)

![执行者看板列表视图](docs/screenshots/orch-board-list.png)

### 活动时间线与历史标签变更对比

看板下方展示倒序活动时间线（保留最近 1000 条），支持按执行者一键筛选，并可折叠展开每次标签更新前后的删除线对比（`<del>`）。

![活动时间线与历史标签差异对比](docs/screenshots/orch-timeline-diff.png)

### 三标签页内联执行卡与底部三菜单输入栏

主对话中实时流式呈现紧凑的内联执行卡，展开后提供 **交付结果 / 执行过程 / 派发指令** 三个标签页（任务失败时自动定位高亮最后一个失败步骤）。底部输入栏解耦为三个独立触发器：**Planner 模型**、**执行者团队** 与 **会话设置与用量**。

![三标签页内联执行卡与底部三菜单输入栏](docs/screenshots/orch-inline-card.png)

### 执行者独立私聊与同级成员快速切换

点击任意执行者卡片或内联卡上的私聊入口，直接进入该执行者的原生持久会话单独指导；顶部面包屑下拉菜单支持在全部同级执行者之间一键切换，无需反复退回主会话。

![执行者独立私聊与同级成员快速切换](docs/screenshots/orch-direct-switch.png)

### 执行者快捷团队菜单与分角色用量曲线

点开底部 **执行者** 触发器可快速管理团队成员（打开私聊、停止任务、切模型、添加成员）；点开 **设置** 触发器可配置编排/执行模型池、切换编排工具权限（只读约束 / 自由模式），并实时查看分角色 Token 与缓存增长曲线。

![底部执行者快捷团队菜单](docs/screenshots/orch-team-menu.png)

![会话设置面板与实时分角色 Token 和缓存用量曲线](docs/screenshots/orch-settings-menu.png)

## 功能亮点

- **借鉴 Freehand 思想，大幅降低编排与模型管理复杂度。** 遵循极简自主（Freehand / Bitter Lesson）理念，去除繁琐的固定口令门控、强同步仪式感与冗余工具噪音：双角色统一收敛到单一 `mem` 记忆入口（日常静默、仅在窗口压力下触发），由 Planner 直接从对话理解用户意图与团队授权，非阻塞派发并自动收件唤醒，原生模型与成员配置可随时搜索热切而不丢记忆，把控制权和上下文预算真正还给模型本身。
- **主控 + 并行多执行者团队（最多 12 人）。** 既可 1:1 极简委派，也可用自然语言创建命名团队，为每位成员独立指定模型与推理等级，并支持随时改名、回收与无损恢复。
- **全面重构的 Orch Web 界面。** 底部三菜单解耦输入栏（**Planner / 执行者团队 / 设置与用量**）、三标签页内联执行卡（**交付结果 / 执行过程 / 派发指令**）、卡片/列表双视图看板与彩色首字母头像、带历史标签差异对比的时间线，以及私聊页顶部同级成员快速切换器。
- **非阻塞派发与空闲自动唤醒。** 1:1 与 1:N 的普通 `orch_work` 均立即返回，不再强制等待全员；执行者完成后通过 DSH 原生收件箱自动唤醒空闲 Planner，或在忙碌时于下一推理步批量合并就绪交付。启用自动续轮的 Goal 有待交付任务时停在轮次边界静默等事件，不空耗模型请求。
- **主会话实时插话与意图优先。** Planner 运行中收到普通真人消息时按 Web 原生插话方式切入下一推理步，仅提前返回可选的 `orch_wait`（`interrupted: true`），不取消在途执行者或打断模型请求；Planner 先识别当前是提问、讨论、纠偏还是授权执行，不把质疑误当改代码指令。
- **弹性自动换行看板标签。** 取消单条 24 字、每人 4 条硬上限，改为每人共享 512 字符展示预算，支持比较符、长词自动换行、折叠空白与重复去重。
- **执行者独立私聊与严格隐私隔离。** 点进成员会话即可直接沟通微调；私聊写入的笔记保持私有，委派任务笔记与证据对 Planner 只读可见。
- **统一原生记忆 `mem` 与缓存友好的本地工作集。** 编排端与执行端统一仅使用 `mem`（`save` / `load` / `recent` / `search` / `read`）读写持久工作笔记与分页检索历史（`p:N` 查自身事件，`x:N` 查委派证据）。普通 API 持久化经校验的工作集前缀，跨委派/跨进程复用保缓存；切入小窗口（如 131K ↔ 32K）时仅在压力下本地重建工作集，保留手动 `/compact`。
- **安全的原生 Web 会话分叉（Fork）。** 分叉会话严格按工作区与不可变事件检查点继承团队配置、任务与已完成上下文，绝不拷贝活体进程、活跃任务、授权、通知队列或 ACP 续接键。
- **按需技能加载与运行中热切模型。** `skillMode: on-demand` 按需检索/读取技能，避免全量目录膨胀；原生模型在安全步骤边界平滑切换，不丢失历史记忆。
- **配套 Antigravity ACP 0.3 适配器（`dsh-antigravity-acp`）。** 将普通对话与 Orch 双角色收口到同一个 `antigravity-acp` 标准路由，支持有界热会话保活（`warmSessionMs`）、MCP 端点身份轮转、分叉历史分页读取（`acp_fork_history`）以及默认自动压缩守卫。

## 兼容性

- 面向 DeepSeek Harness **`>=0.3.0-rc.1 <0.4.0-0`**（已在 `0.3.0-rc.1`、Node 24.22.3 上验证）。
- **不要**在 DSH `0.2.x` 上强行绕过版本兼容检查。
- `dsh-antigravity-acp` 需要在本机另行安装并登录官方 Antigravity CLI（`agy`）；两个安装包均不包含 CLI 可执行文件或账号凭据。

## 安装

前往 [GitHub Releases](https://github.com/JfanLiu/dsh-orch-mode/releases) 下载最新版本的 `acp-orch-<版本号>.zip`，先解压外层 ZIP（**不要**再解压里面的 `.tgz` 文件）。

### 通过 DSH 界面安装（推荐）

1. 打开 DeepSeek Harness 的 **插件 → 添加插件**。
2. 填入 `dsh-orch-mode-<版本号>.tgz` 的绝对路径并安装。*（只用 DSH 原生模型做编排装这一个包即可。）*
3. *（可选）* 如需在普通对话或 Orch 中使用 Antigravity ACP 模型，用同样方式安装 `dsh-antigravity-acp-<版本号>.tgz`。
4. 升级旧版时，请先在插件管理器移除同名旧包（不要删除会话文件），再安装新包；若设置页仍显示旧版本号，重启空闲的 DSH 宿主即可。

### 通过 DSH CLI 安装

```bash
dsh plugin --profile <web|desktop> add /你的绝对路径/dsh-orch-mode-<版本号>.tgz
# 可选：安装 Antigravity ACP 路由
dsh plugin --profile <web|desktop> add /你的绝对路径/dsh-antigravity-acp-<版本号>.tgz
```

更详细的中文安装说明与 SHA-256 校验方法见 [INSTALL.zh-CN.md](INSTALL.zh-CN.md)。

## 用法

在会话底部模式选择器中切到 **Orchestrator** 即可使用；`/plan`、`/goal` 等 DSH 标准模式均可原生配合。

### 常用对话示例

- **1:1 或异步团队派发**：直接提需求即可。Planner 通过 `orch_work` 非阻塞派活后可继续工作或结束本轮，执行者完成后自动经原生收件箱唤醒汇总。
- **自然语言组建团队**：
  > 创建三个执行者：架构分析、开发实现、测试审查。架构分析用 GPT-6.3，其余沿用当前执行模型。
- **让 Planner 动态维护看板标签**：
  > 按实际进度维护每位执行者的标签：架构分析需要我拍板时标紫色「待拍板」，开发实现标当前模块，测试审查用橙色「回归 3/5」标明进度，结束后清除失效标签。
- **改名、回收与恢复成员**：
  > 把执行者 Blue 改名为 Sky / 回收执行者 Sky / 恢复执行者 Sky。
- **与执行者单独对话并切换成员**：切到 **执行者** 页签点击 `私聊 ↗`（或点击内联执行卡上的会话入口）进入该成员原生对话，使用顶部面包屑下拉即可在同级执行者之间一键切换。

### 原生 Orch 工具一览

| 工具 | 所属角色 | 作用 |
|---|---|---|
| `orch_work` | Planner | 非阻塞向默认或指定执行者派发邮箱任务（`executor`、`instruction`、公开标题 `task`、可选静默 `background`） |
| `orch_wait` | Planner | 显式等待、轮询、取消或收取未读结果（`any` / `all` / `target` / `poll` / `cancel`），支持软超时 `timeout_ms`（默认 `60000`，范围 `1–600000`；遇用户插话优雅返回） |
| `orch_manage` | Planner | 管理执行者团队（`list` 含 `archived: true`、`add`、`rename`、`remove`、`restore`）、切模型/推理等级、维护看板 `tag` 与 `task` |
| `mem` | Planner & Executor | 统一原生记忆：`save` / `load` 持久工作笔记（最多 3200 字），`recent` / `search` / `read` 查自身事件（`p:N`）与委派证据（`x:N`，Planner 传 `executor` 只读） |
| `acp_fork_history` | ACP 路由 | DSH Web 分叉后按 `index` 与 UTF-16 `offset` 只读分页回看继承的人机文本对话（需 DSH 放行） |

## 配置

### Orch 配置

编排/执行模型、推理等级、模型池、编排工具权限（只读约束 / 自由模式）以及团队成员均可直接在底部的三个 **Orchestrator 菜单** 或 **执行者 → 管理** 页中实时修改并自动生效。

如需调整技能加载模式 `skillMode`（`on-demand` | `native` | `off`，默认 `on-demand`），可在对应 profile 的 `cordis.patch.yml` 中配置：

```yaml
- id: preset-orchestrator
  config:
    plugins:
      - id: orch-tools
        config:
          skillMode: on-demand
```

### Antigravity ACP 配置（`dsh-antigravity-acp`）

![Antigravity ACP 设置页](docs/screenshots/acp-settings.png)

1. 在 DSH 所在机器安装官方 Antigravity CLI（`agy`）并登录（保持登录与插件配置使用相同的 `HOME`、`appDataDir` 和 `geminiDir`）：

```sh
agy acp --login --app-data-dir agy-acp-probe --gemini-dir .gemini
```

2. 打开 **设置 → Antigravity ACP**，可核对实时运行版本、查看自动识别到的 CLI 路径（或手动保存 `agyPath`）、一键复制登录命令，并查看 **Gemini** / **Claude & GPT** 分组剩余额度与本地重置倒计时；输入栏同样支持百分比（默认）、进度条或隐藏三种额度样式，点击刷新（5 分钟按需缓存，不后台轮询）。图片附件按真实文件头魔数识别（支持 `WebP` / `PNG` / `JPEG` / `GIF` / `BMP`，兼容标记为 PNG 的 WebP 截图）。
3. 在普通对话或 Orch 的编排/执行角色中直接选择 `antigravity-acp` 与 CLI 暴露的模型即可。自 `0.2.0` 起普通对话与 Orch 共享同一路由。

| 配置项 | 含义 | 默认值 |
|---|---|---|
| `agyPath` | `agy` 可执行文件绝对路径（留空则自动搜索 `PATH` 与常见安装目录） | `""` |
| `appDataDir` | Antigravity CLI 的 `--app-data-dir` 目录名 | `"agy-acp-probe"` |
| `geminiDir` | Antigravity CLI 的 `--gemini-dir` 目录名 | `".gemini"` |
| `homeDir` | 仅当登录时使用了其他 `HOME` 目录时填写绝对路径 | `""` |
| `warmSessionMs` | 会话释放后的热保活时长（毫秒，范围 `0–600000`，最多保活 4 个；`0` 关闭） | `180000` |
| `enableNormalMode` | 启用共享的 `antigravity-acp` 路由（普通对话与 Orch 共用） | `true` |
| `normalModeTools` | 是否允许该路由调用 DSH 工具（Orch 委派需保持开启） | `true` |
| `contextWindow` | DSH 切模参考预算（可配置，不代表官方模型真实容量声明） | `131072` |

YAML 配置示例（profile 的 `cordis.patch.yml`）：

```yaml
- id: dsh-antigravity-acp
  name: dsh-antigravity-acp
  config:
    agyPath: /你的实际路径/agy
    appDataDir: agy-acp-probe
    geminiDir: .gemini
    warmSessionMs: 180000
```

## 说明

- **编排权限：** Planner 默认处于只读约束；在设置菜单中切换为「自由模式」后，可在 DSH 自身沙箱与审批边界内直接使用 shell 与编辑工具。
- **隐私隔离：** 委派任务中写入的任务笔记对 Planner 只读可见，直接与执行者私聊写入的笔记保持私有隔离。请勿在命令或笔记中写入密钥。
- **ACP 登录态：** 切勿跨机器复制认证目录，请在每台宿主机上单独执行官方 CLI 登录。
- **上下文与压缩：** 普通 API 模型优先保持工作集前缀稳定并保留手动 `/compact`；ACP 路由由官方 CLI 自行管理上下文，插件会自动守卫宿主默认自动压缩避免误触发。

## 仓库结构与文档

| 路径 | 说明 |
|---|---|
| [`packages/dsh-orch-mode`](packages/dsh-orch-mode) | Orch 编排模式插件（宿主运行时、团队看板、统一 `mem`、重构版 Web 界面）—— [包说明](packages/dsh-orch-mode/README.md) |
| [`packages/dsh-antigravity-acp`](packages/dsh-antigravity-acp) | 官方 Antigravity ACP 0.3 会话适配器 —— [包说明](packages/dsh-antigravity-acp/README.md) |
| [`docs/releases`](docs/releases) | 各版本中文发布说明 |
| [`INSTALL.zh-CN.md`](INSTALL.zh-CN.md) | 详细中文安装与排障文档 |
| [`scripts/`](scripts) | 发布打包脚本（`pack-release.mjs`）与 Release Notes 生成脚本（`extract-release-notes.mjs`） |

## 开发与发布

依赖 Node `>=24.22.3` 与 DeepSeek Harness `0.3.0-rc.1` 开发依赖。

```bash
# 运行两个包的全量单元测试
npm test

# 语法校验客户端产物并运行 DSH 0.3 宿主兼容检查
npm --prefix packages/dsh-orch-mode run build

# 运行隔离的 DSH 0.3 集成测试（离线模拟模型 + 真实 shell，无需 API Key）
npm --prefix packages/dsh-orch-mode run test:integration

# 打包双包 tgz 与 SHA256SUMS.txt 到 release/acp-orch-<版本号>/
npm run pack:release
```

推送 `v*` 标签会自动触发 [`.github/workflows/release.yml`](.github/workflows/release.yml)：校验双包版本一致、打包 `acp-orch-<版本号>.zip` / `.tgz` / `SHA256SUMS.txt`、从 `docs/releases/v<版本号>.md` 生成三段式中文发布说明并自动发布到 GitHub Releases。

## 开源协议

[MIT](LICENSE)
