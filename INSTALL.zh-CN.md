# DeepSeek Harness：Orch 与 Antigravity ACP 安装说明

这两个文件是独立的本地插件安装包。只用 DSH 原生模型做编排与多执行者协作，装 `dsh-orch-mode-0.2.7.tgz` 即可；要在普通对话或 Orch 中使用 Antigravity，再装 `dsh-antigravity-acp-0.2.7.tgz`。不需要 Codex 订阅插件，不需要自己构建。

## 兼容性

这份包面向 DeepSeek Harness **0.3 / 0.4**（`>=0.3.0-rc.1 <0.5.0-0`，已在 `0.3.0-rc.1` 与 `0.4.0-rc.1` 验证）。不要在 0.2.x 上强行绕过兼容检查。ACP 需要在本机另外安装支持 `acp` 子命令的官方 Antigravity CLI（如 `agy`），并登录自己的 Google 账号。这两份包不含 CLI 程序、账号或登录凭据。

## 安装

先解压外层 ZIP；里面的 `.tgz` 不要再解压。打开 DSH 的「插件 → 添加插件」，填入 `dsh-orch-mode-0.2.7.tgz` 的绝对路径并安装。需要 Antigravity 时，再用同样方法安装 `dsh-antigravity-acp-0.2.7.tgz`。如果已经装过同名旧版，请用插件管理器移除同名包再安装这份，不要删除会话文件；原有 ACP 路径配置可先记下。升级完成后，可在「设置 → Antigravity ACP」核对当前运行版本号，若显示旧版本请重启空闲的 DSH 宿主。

Orch 安装后可直接选择 Orchestrator 模式。ACP 会优先从 PATH 和常见安装目录查找官方 CLI（优先 `agy`）；找不到时不会启动 Antigravity，也不会显示 ACP 模型。手动配置路径可覆盖自动查找。不要从别人的机器复制认证目录。

## 配置 Antigravity

在终端运行 `command -v agy`（Windows 下 `where agy`）找到自己的 CLI 绝对路径。用该路径跑下面的命令，并按官方提示登录；登录和插件配置应使用同一个 `HOME`、`appDataDir` 和 `geminiDir`。

```sh
"/你的实际路径/agy" acp --login --app-data-dir agy-acp-probe --gemini-dir .gemini
```

打开 **设置 → Antigravity ACP**，可查看运行版本、复制登录命令和按需查询额度，也可手动改路径。自动识别成功可留空；否则把 `agyPath` 填成刚找到的 CLI 路径。按上面的默认目录登录时，其他字段可以留默认。如果没有配置界面，可在自己的 DSH profile 的 `cordis.patch.yml` 中添加下面的条目；有同名条目就更新它，不要覆盖整个文件。默认桌面 profile 一般在 `~/.dsh/profiles/desktop/`。

```yaml
- id: dsh-antigravity-acp
  name: dsh-antigravity-acp
  config:
    agyPath: /你的实际路径/agy
    appDataDir: agy-acp-probe
    geminiDir: .gemini
```

只有登录时用了另一个 `HOME` 才需要额外填 `homeDir`（绝对路径）；正常情况留空即可。配置后完全退出并重开 DSH。自 `0.2.0` 起，普通对话与 Orch 的编排/执行角色共享同一个 `antigravity-acp` 模型路由（不再注册独立的旧版外部 Orch 路由）；如果此前选过旧外部路由，请重新选择模型。`enableNormalMode` 控制该共享入口，Orch 委派需保持 `normalModeTools` 为启用状态。

建议先让模型做一次只读验证，比如列出当前目录。如果模型列表不出现，优先检查 CLI 路径、DSH 版本、登录使用的目录和插件配置是否一致。不要把登录日志或缓存文件发给别人。

## 包内内容

Orch 包含面向 DSH 0.3 原生 Agent Runtime 重构的预构建 Web 界面、多执行者团队管理与直接对话、执行者看板/标签/时间线、可搜索模型与推理强度选择器、按需技能加载与角色隔离的上下文投影。ACP 包含统一的官方 CLI 会话适配器、热会话保活、跨路由增量交接、MCP 端点身份轮转与本地 SQLite 检查点。两个包均不带本机插件配置、会话、工具证据库、日志或依赖软链。

在官方 CLI 中可运行 `agy usage` 查看额度，或用 `agy usage --json` 读取 JSON；也可在设置页点「查询额度」，不会后台刷新；额度读取的是 CLI 默认账号，不保证和 ACP 相同。
