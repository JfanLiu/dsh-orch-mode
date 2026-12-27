<div align="center">
  <img src="assets/icon-180.png" alt="dsh-orch-mode" width="108" />

  <h1>dsh-orch-mode</h1>

  <p><b>DeepSeek Harness 0.3 多执行者并行编排模式 × Freehand 上下文自管理</b><br/>强模型把关、弱模型干活，长程不漂移、缓存高命中，面向 AutoResearch 与通用长程任务</p>

  <p>
    <a href="#安装">快速安装</a> ·
    <a href="#为什么选-dsh-orch-mode">核心对比</a> ·
    <a href="#界面一览">界面演示</a> ·
    <a href="#典型实战场景">实战场景</a> ·
    <a href="#antigravity-acpdsh-antigravity-acp">Antigravity ACP</a>
  </p>

  <p><strong>简体中文</strong> | <a href="README_EN.md">English</a></p>

  <p>
    <a href="https://www.npmjs.com/package/dsh-orch-mode"><img alt="npm version" src="https://img.shields.io/npm/v/dsh-orch-mode?style=flat-square" /></a>
    <a href="https://www.npmjs.com/package/dsh-orch-mode"><img alt="npm downloads" src="https://img.shields.io/npm/dm/dsh-orch-mode?style=flat-square" /></a>
    <a href="https://github.com/JfanLiu/dsh-orch-mode/releases"><img alt="GitHub Release" src="https://img.shields.io/github/v/release/JfanLiu/dsh-orch-mode?style=flat-square" /></a>
    <a href="#安装"><img alt="DSH 0.3 / 0.4" src="https://img.shields.io/badge/DeepSeek%20Harness-0.3%20%7C%200.4-2563eb?style=flat-square" /></a>
    <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/License-MIT-16a34a?style=flat-square" /></a>
  </p>
</div>

---

## 简介

跑在 **DeepSeek Harness 0.3** 上的多执行者编排模式，**面向 AutoResearch 与长程复杂任务的利器**，同时附带官方 **Antigravity ACP** 适配器（`dsh-antigravity-acp`）。

核心就 5 件事：

1. **编排与执行分离**：编排用强模型把控方向，执行用轻量/便宜模型干活——省 Token，而且长程任务不漂移。
2. **Freehand 式上下文管理**：编排模型自行管理上下文，长会话不用担心丢失记忆。
3. **DSH + Freehand 高效缓存命中**：跨委派/跨进程稳住请求前缀，再也不用担心 Token 用完了——**用不完，根本用不完**。
4. **聊 idea、拉团队、异步解通用任务**：直接和编排者沟通想法，按需创建多个持久执行者并行干活、异步返回结果，面向各类通用长程任务。
5. **AutoResearch 实战利器**：为多线科研实验、代码迭代与长周期复杂推进打磨。

![执行者看板 · 卡片视图](docs/screenshots/orch-board-cards.png)

## 为什么选 dsh-orch-mode

| 维度 | 单模型硬扛 | 传统 1:1 阻塞编排 | `dsh-orch-mode` |
| --- | --- | --- | --- |
| **Token 成本** | 强模型包办所有读改写，贵且易撞额度 | 单执行者串行跑，频繁打碎缓存 | 实测长程 **44.8 亿 Token**：强模型编排仅占 **14%**（缓存命中 **97.7%**），8 名轻量执行者分担 **86%**（缓存命中 **95.8%**） |
| **并行与协作** | 单线程 | 1 对 1 阻塞等待 | 最多 **12 名持久并行执行者**，非阻塞派发 + 原生收件箱自动唤醒 |
| **中途介入** | 只能打断重来 | 锁死在审查循环里 | 运行中随时主会话**实时插话**，或直接点进**单个执行者私聊**并顶栏一键切人 |
| **上下文与记忆** | 越长越容易漂移/压缩失真 | 外挂重型状态机与口令门控 | **Freehand 式自管理**，跨委派复用工作集前缀，大小窗口平滑自举 |

## 组件入口

本仓库包含两个独立安装包，按需安装即可：

| 插件包 | 说明 | 是否必装 |
| --- | --- | --- |
| [`dsh-orch-mode`](packages/dsh-orch-mode) | 核心多执行者编排模式（看板、时间线、私聊、三菜单控制栏、Freehand 记忆管理） | **必装**（仅用 DSH 原生模型装这一个即可） |
| [`dsh-antigravity-acp`](packages/dsh-antigravity-acp) | 官方 Antigravity CLI（`agy`）统一路由适配器，自带分组额度与倒计时面板 | **可选**（想在普通对话或 Orch 中用 Antigravity 模型再装） |

## 安装

依赖 DeepSeek Harness **`>=0.3.0-rc.1 <0.5.0-0`**（已在 `0.3.0-rc.1` 与 `0.4.0-rc.1`、Node `>=24.22.3` 验证），不要在 `0.2.x` 上强行绕过版本检查。

### 命令行一键安装（推荐）

直接复制运行即可（Web 端用 `--profile web`，桌面端用 `--profile desktop`，桌面端需先完全退出再执行）：

```bash
# 1. 从 npm 安装 Orch 编排插件（仅用 DSH 原生模型装这一个即可）
dsh plugin --profile web add dsh-orch-mode

# 2. 可选：安装 Antigravity ACP 适配器（GitHub Release）
dsh plugin --profile web add https://github.com/JfanLiu/dsh-orch-mode/releases/download/v0.2.5/dsh-antigravity-acp-0.2.5.tgz
```

安装完成后重启 DSH，在会话模式选择器中切到 **Orchestrator** 即可使用。后续升级 `dsh-orch-mode` 直接运行：

```bash
dsh plugin --profile web add dsh-orch-mode@latest
```

### 通过 DSH 界面 / 离线包安装

1. 打开 DSH 的 **插件 → 添加插件**，直接输入 `dsh-orch-mode`（或粘贴 [GitHub Releases](https://github.com/JfanLiu/dsh-orch-mode/releases) 的 `.tgz` 链接）即可安装；
2. 离线环境可从 [GitHub Releases](https://github.com/JfanLiu/dsh-orch-mode/releases) 下载 `acp-orch-<版本号>.zip`，解压外层 ZIP（**不要**解压里面的 `.tgz`），填入 `.tgz` 的绝对路径安装。

更详细的步骤与 SHA-256 校验见 [INSTALL.zh-CN.md](INSTALL.zh-CN.md)。

## 界面一览

### 底部三菜单：编排模型、执行者列表/模型与运行情况表

底部输入栏并排集成 **ACP 剩余额度（`5h / 7d`）** 与三个独立菜单——**编排模型选择**、**执行者列表与执行模型选择**、**运行情况表（分角色 Token 增长曲线、缓存命中率与工具统计）**。

| 编排模型选择 | 执行者列表 & 执行模型选择 | 运行情况表（用量与缓存曲线） |
| :---: | :---: | :---: |
| ![编排模型选择](docs/screenshots/orch-planner-menu.png) | ![执行者列表与执行模型选择](docs/screenshots/orch-team-menu.png) | ![运行情况表与分角色用量曲线](docs/screenshots/orch-settings-menu.png) |

### 三标签页内联执行卡

委派任务在主对话中流式呈现为紧凑执行卡，展开可看 **交付结果 / 执行过程 / 派发指令**（失败时自动定位最后一个失败步骤）。

![三标签页内联执行卡](docs/screenshots/orch-inline-card.png)

### 执行者独立私聊与同级快速切换

点进任意成员的原生持久会话单独微调，顶栏面包屑可在全部同级执行者之间一键切换，无需退回主会话；私聊笔记对主控不可见。

![执行者独立私聊与同级成员快速切换](docs/screenshots/orch-direct-switch.png)

<details>
<summary>更多界面截图：看板列表视图 / 活动时间线与标签变更对比</summary>

<br>

**执行者看板 · 列表视图**

![执行者看板列表视图](docs/screenshots/orch-board-list.png)

**活动时间线与标签变更差异**

![活动时间线与历史标签差异对比](docs/screenshots/orch-timeline-diff.png)

</details>

## 典型实战场景

在会话底部模式选择器切到 **Orchestrator**（兼容 `/plan`、`/goal`、`/compact`），直接用自然语言指挥即可：

### 1. AutoResearch 多方向并行实验
> 创建三个执行者：`baseline`、`ablation`、`analysis`，都用便宜快模型。`baseline` 复现基线，`ablation` 跑消融实验，`analysis` 监控日志并整理对比表，各自用看板标签实时更新当前指标与状态，完成后汇总给我。

### 2. 复杂工程拆分协作
> 创建三个执行者：架构分析、开发实现、测试审查。架构分析用强推理模型，其余沿用当前执行模型；架构分析需要我拍板时标紫色「待拍板」，开发实现标当前模块，测试审查用橙色标明「回归 3/5」。

### 3. 运行中随时插话 & 单点私聊接管
- 主控推进中途直接发消息即可切入下一步纠偏，不会杀死正在干活的执行者；
- 某个执行者卡住时，点看板或执行卡上的 `私聊 ↗` 进入它的独立会话直接指导（私聊不受委派步数限制），调完随时切回主会话；
- 随时调整团队：`把执行者 Blue 改名为 Sky` / `回收执行者 Sky` / `恢复执行者 Sky`。

## Antigravity ACP（`dsh-antigravity-acp`）

可选配套插件，将官方 Antigravity CLI（`agy`）统一暴露为单个 DSH 路由（`antigravity-acp`），普通对话与 Orch 双角色共用。

![Antigravity ACP 设置页](docs/screenshots/acp-settings.png)

1. 在 DSH 宿主机单独安装官方 `agy` CLI 并登录：

```sh
agy acp --login --app-data-dir agy-acp-probe --gemini-dir .gemini
```

2. 打开 **设置 → Antigravity ACP** 可核对运行版本、自动识别/设置 `agyPath`、一键复制登录命令，并查看 **Gemini** 与 **Claude / GPT** 分组剩余额度及本地重置倒计时；输入栏支持百分比（默认）、进度条或关闭（5 分钟按需缓存，不后台轮询）。
3. 图片附件按真实文件头魔数识别（支持 `WebP` / `PNG` / `JPEG` / `GIF` / `BMP`，兼容标为 PNG 的 WebP 截图）。

<details>
<summary>ACP 配置项与 YAML 示例</summary>

| 配置项 | 含义 | 默认值 |
| --- | --- | --- |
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
| --- | --- | --- |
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
npm test                                               # 运行双包全量单元测试（258 项）
npm --prefix packages/dsh-orch-mode run build          # 客户端语法与 DSH 0.3 宿主兼容检查
npm --prefix packages/dsh-orch-mode run test:integration  # 隔离离线集成测试（无需 API Key）
npm run pack:release                                   # 打包双包 tgz 与 SHA256SUMS.txt
```

推送 `v*` 标签自动触发 [`.github/workflows/release.yml`](.github/workflows/release.yml) 校验版本一致性、打包 `acp-orch-<版本号>.zip` 并发布 GitHub Release。

## 开源协议

[MIT](LICENSE)
