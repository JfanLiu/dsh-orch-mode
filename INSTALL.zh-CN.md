# DeepSeek Harness：Orch 与 Antigravity ACP 安装说明

这两个文件是独立的本地插件安装包。只用 DSH 原生模型做双模型编排，装 `dsh-orch-mode-0.1.7.tgz` 即可；要在普通对话或 Orch 中使用 Antigravity，再装 `dsh-antigravity-acp-0.1.7.tgz`。不需要 Codex 订阅插件，不需要自己构建。

## 兼容性

这份包面向 DeepSeek Harness **0.2.2-rc.5**。不要对不同版本强行绕过兼容检查。ACP 需要在本机另外安装支持 `acp` 子命令的官方 Antigravity CLI，并登录自己的 Google 账号。这两份包不含 CLI 程序、账号或登录凭据。

## 安装

先解压外层 ZIP；里面的 `.tgz` 不要再解压。打开 DSH 的「插件 → 添加插件」，填入 `dsh-orch-mode-0.1.7.tgz` 的绝对路径并安装。需要 Antigravity 时，再用同样方法安装 `dsh-antigravity-acp-0.1.7.tgz`。如果已经装过同名旧版，请用插件管理器移除同名包再安装这份，不要删除会话文件；原有 ACP 路径配置可先记下。

Orch 安装后可直接选择 Orchestrator 模式。ACP 会先从 PATH 和 ~/.local/bin 查找官方 CLI；找不到时不会启动 Antigravity，也不会显示 ACP 模型。手动配置路径可覆盖自动查找。不要从别人的机器复制认证目录。

## 配置 Antigravity

在终端运行 `command -v antigravity` 找到自己的 CLI 绝对路径。用该路径跑下面的命令，并按官方提示登录；登录和插件配置应使用同一个 `HOME`、`appDataDir` 和 `geminiDir`。

```sh
"/你的实际路径/antigravity" acp --login --app-data-dir agy-acp-probe --gemini-dir .gemini
```

打开 **设置 → Antigravity ACP**，可复制登录命令和按需查询额度，也可手动改路径。打开路径设置，自动识别成功可留空；否则把 `agyPath` 填成刚找到的 CLI 路径。按上面的默认目录登录时，其他字段可以留默认。如果没有配置界面，可在自己的 DSH profile 的 `cordis.patch.yml` 中添加下面的条目；有同名条目就更新它，不要覆盖整个文件。默认桌面 profile 一般在 `~/.dsh/profiles/desktop/`。

```yaml
- id: dsh-antigravity-acp
  name: dsh-antigravity-acp
  config:
    agyPath: /你的实际路径/antigravity
    appDataDir: agy-acp-probe
    geminiDir: .gemini
```

只有登录时用了另一个 `HOME` 才需要额外填 `homeDir`（绝对路径）；正常情况留空即可。配置后完全退出并重开 DSH。普通对话可选 Antigravity ACP；Orch 的「编排模型」「执行模型」可独立选择，它们不必是同一个模型或同一种接入方式。

建议先让模型做一次只读验证，比如列出当前目录。如果模型列表不出现，优先检查 CLI 路径、DSH 版本、登录使用的目录和插件配置是否一致。不要把登录日志或缓存文件发给别人。

## 包内内容

Orch 包含预构建界面、双模型选择、执行端用量，以及切换执行模型时的本地历史交接。ACP 包含普通对话、编排和执行接入；不借用主对话做后台记忆整理等辅助调用。两个包均不带本机插件配置、会话、工具证据库、日志或依赖软链。

在官方 CLI 中可运行 `antigravity usage` 查看额度，或用 `antigravity usage --json` 读取 JSON；也可在设置页点「查询额度」，不会后台刷新；额度读取的是 CLI 默认账号，不保证和 ACP 相同。修订版也会在 Antigravity 停止等待长委派后，将 DSH 原委派的实际结果补回同一对话，不重新跑任务。
