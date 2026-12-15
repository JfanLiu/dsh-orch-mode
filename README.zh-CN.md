# dsh-orch-mode

[![Release](https://github.com/JfanLiu/dsh-orch-mode/actions/workflows/release.yml/badge.svg)](https://github.com/JfanLiu/dsh-orch-mode/actions/workflows/release.yml) [![GitHub Release](https://img.shields.io/github/v/release/JfanLiu/dsh-orch-mode)](https://github.com/JfanLiu/dsh-orch-mode/releases) [![DeepSeek Harness](https://img.shields.io/badge/DeepSeek%20Harness-0.3.0--rc.1-blue)](#安装) [![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

[English](README.md) | 简体中文

## 简介

跑在 **DeepSeek Harness 0.3** 上的多执行者编排模式，**面向 AutoResearch 与长程复杂任务的利器**，同时附带官方 **Antigravity ACP** 适配器（`dsh-antigravity-acp`）。

核心就 5 件事：

1. **编排与执行分离**：编排用强模型把控方向，执行用轻量/便宜模型干活——省 Token，而且长程任务不漂移。
2. **Freehand 式上下文管理**：编排模型自行管理上下文，长会话不用担心丢失记忆。
3. **DSH + Freehand 高效缓存命中**：跨委派/跨进程稳住请求前缀，再也不用担心 Token 用完了——**用不完，根本用不完**。
4. **聊 idea、拉团队、异步解通用任务**：直接和编排者沟通想法，按需创建多个持久执行者并行干活、异步返回结果，面向各类通用长程任务。
5. **AutoResearch 实战利器**：为多线科研实验、代码迭代与长周期复杂推进打磨。

![执行者看板 · 卡片视图](docs/screenshots/orch-board-cards.png)

## 功能亮点

- **最多 12 名持久并行执行者。** 默认 1:1 开箱即用，也能用自然语言随时拉起命名团队；每位成员独立会话、独立模型与推理强度，支持随时改名、回收和恢复。
- **非阻塞派发与实时插话。** 派活立刻返回，执行者完成后通过原生收件箱自动唤醒空闲 Planner；运行中发消息直接切入下一步，只中断可选等待，不打断干活中的执行者。
- **独立私聊与同级切人。** 点击任意成员卡片即可进入其独立原生会话单独指导，顶栏下拉在全部同级执行者间一键切换；私聊笔记对 Planner 不可见，隐私边界清晰。
- **原生 DSH Web 界面。** 卡片/列表双视图看板与自动换行彩色标签、带删除线差异对比的时间线、三标签页内联执行卡（**交付结果 / 执行过程 / 派发指令**），以及底部解耦的「主控 / 执行者 / 设置与用量」三菜单。
- **大小窗口自举与安全分叉。** 跨委派复用已校验的工作集前缀，切入小窗口时按需局部自举而非盲目全量总结；Web 会话分叉只继承检查点历史，不迁移运行中任务。
- **自由混编与官方 ACP 适配。** 同一团队可混搭任意原生 API（运行中热切模型不丢历史），可选安装 `dsh-antigravity-acp` 统一接入官方 Antigravity CLI，自带分组额度与倒计时面板。

## 界面一览

### 底部三菜单：编排模型、执行者列表/模型与运行情况表

底部输入栏并排提供 **ACP 剩余额度（`5h / 7d`）** 与三个独立菜单——**编排模型选择**、**执行者列表与执行模型选择**、**运行情况表（分角色 Token 增长曲线、缓存命中率与工具统计）**。

| 编排模型选择 | 执行者列表 & 执行模型选择 | 运行情况表（用量与缓存曲线） |
| :---: | :---: | :---: |
| ![编排模型选择](docs/screenshots/orch-planner-menu.png) | ![执行者列表与执行模型选择](docs/screenshots/orch-team-menu.png) | ![运行情况表与分角色用量曲线](docs/screenshots/orch-settings-menu.png) |

### 三标签页内联执行卡

委派任务在主对话中流式呈现为紧凑执行卡，展开可看 **交付结果 / 执行过程 / 派发指令**。

![三标签页内联执行卡与底部三菜单栏](docs/screenshots/orch-inline-card.png)

### 执行者独立私聊与同级快速切换

点进任意成员的原生持久会话单独微调，顶栏面包屑可在全部同级执行者之间一键切换，无需退回主会话。

![执行者独立私聊与同级成员快速切换](docs/screenshots/orch-direct-switch.png)

<details>
<summary>更多界面截图：看板列表视图 / 时间线标签差异</summary>

<br>

**执行者看板 · 列表视图**

![执行者看板列表视图](docs/screenshots/orch-board-list.png)

**活动时间线与标签变更差异**

![活动时间线与历史标签差异对比](docs/screenshots/orch-timeline-diff.png)

</details>

## 安装

依赖 DeepSeek Harness **`>=0.3.0-rc.1 <0.4.0-0`**（已在 `0.3.0-rc.1`、Node `>=24.22.3` 验证），不要在 `0.2.x` 上强行绕过版本检查。

### 命令行一键安装（推荐）

直接复制运行即可（Web 端用 `--profile web`，桌面端用 `--profile desktop`，桌面端需先完全退出再执行）：

```bash
# 安装 Orch 编排插件（仅用 DSH 原生模型装这一个即可）
dsh plugin --profile web add https://github.com/JfanLiu/dsh-orch-mode/releases/download/v0.2.4/dsh-orch-mode-0.2.4.tgz

# 可选：安装 Antigravity ACP 适配器
dsh plugin --profile web add https://github.com/JfanLiu/dsh-orch-mode/releases/download/v0.2.4/dsh-antigravity-acp-0.2.4.tgz
```

安装完成后重启 DSH 即可使用。升级新版时，将 URL 中的 `v0.2.4` / `0.2.4` 换成 [GitHub Releases](https://github.com/JfanLiu/dsh-orch-mode/releases) 最新版本号重新执行即可（如遇旧版冲突先 `dsh plugin --profile <web|desktop> remove dsh-orch-mode` 再 `add`，不会删除会话文件）。

### 通过 DSH 界面 / 离线包安装

1. 前往 [GitHub Releases](https://github.com/JfanLiu/dsh-orch-mode/releases) 下载 `acp-orch-<版本号>.zip`，解压外层 ZIP（**不要**解压里面的 `.tgz`）。
2. 打开 DSH 的 **插件 → 添加插件**，填入 `dsh-orch-mode-<版本号>.tgz` 的绝对路径（或直接粘贴上方 `.tgz` 链接）并安装；需要 Antigravity ACP 时同法安装 `dsh-antigravity-acp-<版本号>.tgz`。

更详细的步骤与 SHA-256 校验见 [INSTALL.zh-CN.md](INSTALL.zh-CN.md)。

## 用法

在会话底部模式选择器中切到 **Orchestrator** 即可使用，`/plan`、`/goal`、`/compact` 等 DSH 标准模式均可原生配合。

- **默认 1:1**：直接说需求即可，Planner 自动拆解与委派。
- **自然语言拉团队**：
  > 创建三个执行者：架构分析、开发实现、测试审查。架构分析用 GPT-6.3，其余沿用当前执行模型。
- **动态维护看板标签**：
  > 按实际进度维护每位执行者的标签：架构分析待拍板标紫色，开发实现标当前模块，测试审查用橙色标明「回归 3/5」。
- **改名、回收与恢复**：
  > 把执行者 Blue 改名为 Sky / 回收执行者 Sky / 恢复执行者 Sky。
- **单独私聊与切人**：切到 **执行者** 页签（或点卡片上的 `私聊 ↗`）直达成员会话，顶部下拉切换同级成员。

## Antigravity ACP（`dsh-antigravity-acp`）

可选配套插件，将官方 Antigravity CLI（`agy`）统一暴露为单个 DSH 路由（`antigravity-acp`），普通对话与 Orch 双角色共用。

![Antigravity ACP 设置页](docs/screenshots/acp-settings.png)

1. 在 DSH 宿主机单独安装官方 `agy` CLI 并登录：

```sh
agy acp --login --app-data-dir agy-acp-probe --gemini-dir .gemini
```

2. 打开 **设置 → Antigravity ACP** 可查看运行版本、自动识别/手动设置 `agyPath`、复制登录命令，并查看 **Gemini** 与 **Claude / GPT** 分组剩余额度及本地重置倒计时；输入栏支持百分比（默认）、进度条或关闭（5 分钟按需缓存，不后台轮询）。
3. 图片附件按真实文件头魔数识别（支持 `WebP` / `PNG` / `JPEG` / `GIF` / `BMP`，兼容标为 PNG 的 WebP 截图）。

<details>
<summary>ACP 配置项与 YAML 示例</summary>

| 配置项 | 含义 | 默认值 |
|---|---|---|
| `agyPath` | `agy` 可执行文件绝对路径（留空则自动探测 `PATH` 与常见目录） | `""` |
| `appDataDir` | CLI 的 `--app-data-dir` 目录名 | `"agy-acp-probe"` |
| `geminiDir` | CLI 的 `--gemini-dir` 目录名 | `".gemini"` |
| `homeDir` | 仅当登录使用了不同 `HOME` 时填写绝对路径 | `""` |
| `warmSessionMs` | 释放后热保活时长（毫秒，`0–600000`，最多 4 个；`0` 关闭） | `180000` |
| `enableNormalMode` | 启用共享的 `antigravity-acp` 路由 | `true` |
| `normalModeTools` | 允许 ACP 调用 DSH 工具（Orch 委派需保持开启） | `true` |
| `contextWindow` | DSH 切模参考预算（不代表官方容量声明） | `131072` |

```yaml
- id: dsh-antigravity-acp
  name: dsh-antigravity-acp
  config:
    agyPath: /你的实际路径/agy
    appDataDir: agy-acp-probe
    geminiDir: .gemini
    warmSessionMs: 180000
```

</details>

## 配置与底层机制

模型、推理强度、模型池、Planner 工具权限（默认**只读**，可选**自由模式**）与团队成员均在 Web 界面直接调整并实时生效。

如需在 `cordis.patch.yml` 中修改技能加载模式 `skillMode`（`on-demand` | `native` | `off`，默认 `on-demand`）：

```yaml
- id: preset-orchestrator
  config:
    plugins:
      - id: orch-tools
        config:
          skillMode: on-demand
```

<details>
<summary>内部工具速查（供贡献者与进阶用户参考）</summary>

| 工具 | 角色 | 作用 |
|---|---|---|
| `orch_work` | Planner | 非阻塞派发邮箱任务（`executor`、`instruction`、公开标题 `task`、可选静默 `background`） |
| `orch_wait` | Planner | 显式等待、轮询、取消或收取未读结果（`any` / `all` / `target` / `poll` / `cancel`，软超时 `timeout_ms` 默认 `60000`） |
| `orch_manage` | Planner | 团队管理（`list` / `add` / `rename` / `remove` / `restore`）、切模型/推理等级、维护看板 `tag` / `task` |
| `mem` | 双角色 | 统一原生记忆（`save`/`load` 至多 3200 字笔记；`recent`/`search`/`read` 查自身 `p:N` 与只读委派证据 `x:N`） |
| `acp_fork_history` | ACP | DSH Web 分叉后只读分页回看继承的人机可见文本 |

</details>

## 说明

- **编排权限**：Planner 默认只读；切到「自由模式」后仍受 DSH 自身沙箱与审批策略约束。
- **隐私边界**：委派任务笔记对 Planner 只读可见，直接私聊笔记保持私有。请勿在命令或笔记中写入密钥。
- **ACP 登录态**：切勿跨机器复制认证目录，请在每台宿主机单独执行 CLI 登录。
- **上下文与压缩**：普通 API 采用本地工作集并保留 `/compact`；ACP 路由由官方 CLI 自管上下文，插件会守卫宿主默认自动压缩避免误触发。

## 仓库与开发

- [`packages/dsh-orch-mode`](packages/dsh-orch-mode) — Orch 编排插件（[包说明](packages/dsh-orch-mode/README.md)）
- [`packages/dsh-antigravity-acp`](packages/dsh-antigravity-acp) — Antigravity ACP 0.3 适配器（[包说明](packages/dsh-antigravity-acp/README.md)）
- [`docs/releases`](docs/releases) — 各版本发布说明

```bash
npm test                                               # 运行双包全量单元测试（256 项）
npm --prefix packages/dsh-orch-mode run build          # 客户端语法与 DSH 0.3 宿主兼容检查
npm --prefix packages/dsh-orch-mode run test:integration  # 隔离离线集成测试（无需 API Key）
npm run pack:release                                   # 打包双包 tgz 与 SHA256SUMS.txt
```

推送 `v*` 标签自动触发 [`.github/workflows/release.yml`](.github/workflows/release.yml) 校验版本一致性、打包 `acp-orch-<版本号>.zip` 并发布 GitHub Release。

## 开源协议

[MIT](LICENSE)
