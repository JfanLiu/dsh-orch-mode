# dsh-orch-mode

[![Release](https://github.com/JfanLiu/dsh-orch-mode/actions/workflows/release.yml/badge.svg)](https://github.com/JfanLiu/dsh-orch-mode/actions/workflows/release.yml) [![GitHub Release](https://img.shields.io/github/v/release/JfanLiu/dsh-orch-mode)](https://github.com/JfanLiu/dsh-orch-mode/releases) [![DeepSeek Harness](https://img.shields.io/badge/DeepSeek%20Harness-0.3.0--rc.1-blue)](#兼容性) [![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

[English](README.md) | 简体中文

## 简介

面向 **DeepSeek Harness (DSH) 0.3** 原生 Agent Runtime 的 **主控（Planner）+ 多执行者（Executor）** 编排套件，同时配套官方 **Antigravity ACP** 统一路由适配器（`dsh-antigravity-acp`）。

由强模型担任 **Planner** 负责理解需求、拆解方案、调度分工与验收把关（默认只读），由一个或多个持久 **Executor** 并行执行命令、读写代码和跑测试——每个角色拥有独立的原生 DSH 会话，上下文互不污染。

## 界面演示

### 多执行者并行派发与内联执行卡

在模式选择器中切到 **Orchestrator**，即可 1:1 委派或用自然语言拉起命名团队并行干活，主对话内实时流式展示紧凑的执行卡片与分角色进度。

![多执行者并行运行命令与内联执行卡](docs/screenshots/orch-parallel-dispatch.png)

### 执行者看板、自定义彩色标签与事件时间线

切换到 **执行者** 页签（`对话 / 轨迹 / 执行者`），一眼查看每位成员的实时状态、当前公开任务、最多 4 个自定义彩色标签，以及支持按成员筛选的倒序活动时间线。

![执行者看板、彩色标签与活动时间线](docs/screenshots/orch-board-timeline.png)

### 执行者直接对话

点击任意已建会话的执行者卡片，直接进入其独立的原生持久会话单独沟通或微调，随时点「返回编排会话」回到主线程，不干扰 Planner 上下文。

![执行者独立持久会话直接对话](docs/screenshots/orch-direct-chat.png)

### 编排双模型控制面板与分角色用量

在输入框下方直接配置编排/执行模型、推理等级、模型池、编排工具权限（只读约束 / 自由模式），并实时查看分角色 Token 与缓存命中率。

![编排双模型控制面板与分角色用量](docs/screenshots/orch-mode-popover.png)

## 功能亮点

- **主控 + 并行多执行者团队。** 既可 1:1 极简委派，也可用自然语言创建命名团队（如架构分析 / 开发实现 / 测试审查），为每位成员独立指定模型与推理等级，并支持随时改名、回收与无损恢复。
- **执行者看板、标签与时间线。** 原生会话内提供「对话 / 轨迹 / 执行者」三页签，看板总览与「管理」设置解耦；支持每张卡片独立展示公开任务与最多 4 个自定义彩色标签、可搜索的模型/推理强度选择器，以及保留最近 1000 条记录的倒序事件时间线。
- **执行者直接对话。** 点击执行者卡片或内联卡入口即可直达该成员的原生持久会话单独微调，私聊笔记与委派任务严格隔离。
- **统一原生记忆 `mem` 与隐私边界隔离。** 编排端与执行端统一仅使用 `mem`（`save` / `load` / `recent` / `search` / `read`）读写持久工作笔记与分页检索历史（`p:N` 查自身会话事件，`x:N` 查委派证据）。Planner 只能只读查看成员委派步骤与任务笔记，无法修改、也看不到成员私聊笔记与隐藏推理。
- **缓存友好的本地工作集与小窗口自举。** 普通 API 按会话与角色持久化经校验的工作集前缀，跨委派/跨进程稳定复用来保上游 Prompt Cache；切入小窗口（如 131K ↔ 32K）时仅在预算压力下触发本地工作集重建，不靠全前缀盲总结，同时保留手动 `/compact`。
- **统一邮箱派发、软等待超时与轮次汇合。** `orch_work` 统一投递邮箱任务；`orch_wait` 支持 `any` / `all` / `target` / `poll` / `cancel` 与单调软截止时间 `timeout_ms`（默认 60s），未收齐的前台委派会在 Planner 轮次边界自动汇合。
- **安全的原生 Web 会话分叉（Fork）。** 分叉会话严格按工作区与不可变事件检查点继承团队配置、任务与已完成上下文，显式标注为历史结果，绝不拷贝活体进程、活跃任务、授权、通知队列或 ACP 续接键。
- **按需技能加载与运行中热切模型。** `skillMode: on-demand` 按需检索/读取技能，避免全量目录膨胀；原生模型可在运行中平滑切换并于下一安全步骤生效，不丢失历史记忆。
- **配套 Antigravity ACP 0.3 适配器。** `dsh-antigravity-acp` 将普通对话与 Orch 双角色收口到同一个 `antigravity-acp` 标准路由，支持有界热会话保活（`warmSessionMs`）、MCP 端点身份轮转、分叉历史分页读取（`acp_fork_history`）以及默认自动压缩守卫。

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

- **1:1 默认模式**：直接提需求即可。Planner 负责拆解与验收，通过 `orch_work` 派活、`orch_wait` 收结果。
- **自然语言组建团队**：
  > 创建三个执行者：架构分析、开发实现、测试审查。架构分析用 GPT-6.3，其余沿用当前执行模型。
- **让 Planner 动态维护看板标签**：
  > 从现在开始按实际进度维护每位执行者的标签：架构分析需要我拍板时标紫色「待拍板」，开发实现标当前模块，测试审查用橙色「回归 3/5」标明进度，结束后清除失效标签。
- **改名、回收与恢复成员**：
  > 把执行者 Blue 改名为 Sky / 回收执行者 Sky / 恢复执行者 Sky。
- **与执行者单独对话**：切到 **执行者** 页签点击成员卡片（或点击内联执行卡上的会话入口）即可进入该成员原生对话，随时返回编排会话。

### 原生 Orch 工具一览

| 工具 | 所属角色 | 作用 |
|---|---|---|
| `orch_work` | Planner | 向默认或指定执行者派发邮箱任务（`executor`、`instruction`、公开标题 `task`、可选 `background`） |
| `orch_wait` | Planner | 等待或查询任务结果（`any` / `all` / `target` / `poll` / `cancel`），支持软超时 `timeout_ms`（默认 `60000`，范围 `1–600000`） |
| `orch_manage` | Planner | 管理执行者团队（`list` 含 `archived: true`、`add`、`rename`、`remove`、`restore`）、切模型/推理等级、维护看板 `tag` 与 `task` |
| `mem` | Planner & Executor | 统一原生记忆：`save` / `load` 持久工作笔记（最多 3200 字），`recent` / `search` / `read` 查自身事件（`p:N`）与委派证据（`x:N`，Planner 传 `executor` 只读） |
| `acp_fork_history` | ACP 路由 | DSH Web 分叉后按 `index` 与 UTF-16 `offset` 只读分页回看继承的人机文本对话（需 DSH 放行） |

## 配置

### Orch 配置

编排/执行模型、推理等级、模型池、编排工具权限（只读约束 / 自由模式）以及团队成员均可直接在输入框下方的 **Orchestrator 面板** 或 **执行者 → 管理** 页中实时修改并自动生效。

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

2. 打开 **设置 → Antigravity ACP**，可核对实时运行版本、查看自动识别到的 CLI 路径（或手动保存 `agyPath`）、一键复制登录命令以及按需查询额度。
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

- **编排权限：** Planner 默认处于只读约束；在面板中切换为「自由模式」后，可在 DSH 自身沙箱与审批边界内直接使用 shell 与编辑工具。
- **隐私隔离：** 委派任务中写入的任务笔记对 Planner 只读可见，直接与执行者私聊写入的笔记保持私有隔离。请勿在命令或笔记中写入密钥。
- **ACP 登录态：** 切勿跨机器复制认证目录，请在每台宿主机上单独执行官方 CLI 登录。
- **上下文与压缩：** 普通 API 模型优先保持工作集前缀稳定并保留手动 `/compact`；ACP 路由由官方 CLI 自行管理上下文，插件会自动守卫宿主默认自动压缩避免误触发。

## 仓库结构与文档

| 路径 | 说明 |
|---|---|
| [`packages/dsh-orch-mode`](packages/dsh-orch-mode) | Orch 编排模式插件（宿主运行时、团队看板、统一 `mem`、Web 界面）—— [包说明](packages/dsh-orch-mode/README.md) |
| [`packages/dsh-antigravity-acp`](packages/dsh-antigravity-acp) | 官方 Antigravity ACP 0.3 会话适配器 —— [包说明](packages/dsh-antigravity-acp/README.md) |
| [`docs/releases`](docs/releases) | 各版本中文发布说明 |
| [`INSTALL.zh-CN.md`](INSTALL.zh-CN.md) | 详细中文安装与排障文档 |
| [`scripts/`](scripts) | 发布打包脚本（`pack-release.mjs`）与 Release Notes 生成脚本（`extract-release-notes.mjs`） |

## 开发与发布

依赖 Node `>=24.22.3` 与 DeepSeek Harness `0.3.0-rc.1` 开发依赖。

```bash
# 运行两个包的全量单元测试（238 项测试）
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
