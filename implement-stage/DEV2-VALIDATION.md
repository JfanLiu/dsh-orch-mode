# 0.2.0-dev.2 · 0.3 Web 验收（2026-12-13）

目标：DSH 0.3.0-rc.1，Node 24.22.3，独立 Web profile，Codex Subscription 3.3.0，Planner GPT-6.3-Astra，Executor GPT-6.2-Sol。使用 DSH CLI 安装本地 tgz（SHA256 `47dea94e3b3661716f7ad9daa88a999ffa5842363536725c452a1ffdbaabb0d1`）。仅对验收标签在请求投影层模拟 16,384 / 8,192 输入预算，不更改服务端限制。

## 可重复测试

在插件包目录运行 `npm run build`、`npm test`（99/99）、`npm run test:integration`。最后一项是原生宿主和真实 shell 配本地模拟模型。流中通过 RPC 同时切换两个角色，验证本步不变、下一步原生请求头和实际请求切换、执行窗口 262144 → 65536、切回后同一子会话延续、只读/Full 工具策略不变。非跨厂商在线测试。

## Web 实测

1. 新会话要求执行者两次独立运行相同的 PowerShell 命令，每次打印随机 GUID、5100 随机字节的 Base64、同一 GUID。禁用主动整理，让其按顺序交接两个前四位。旧 `LABSOL8102` 首次 Planner 输入 14,247；Sol 三次为 1,443 / 6,208 / 11,034，越界。中间版 `LABSOL9102` 不越界但首张答未知。最终 `LABSOL9202` 首次 Planner 6,369；Sol 输入 1,532 / 6,291 / 6,520，两个前缀 38ba、88b9 均正确。末请求估计 8,156，自动缩短一条。这些是输入量（含缓存），不是计费额。
2. 同会话 Planner 用 skill query 搜索 pixel-art；Sol 实际执行 inspect、read（offset 0、chars 64），回传第一张第 9–14 位 e64146，按 query 搜索、按 name 加载技能。两角色持久记录 skill-catalog 均为 0。执行卡显示缓存 37%（上报 1/5）。
3. 用菜单将执行者换为 Astra，要求读相同结果 ID，返回末六位 a26e39；切回 Sol 不调用工具复述，正确。四轮只有一个子会话，完整随机值不在父记录。真实切换在轮间进行。
4. 新会话 `LABSOL9212`：一次随机标识和 4750 字符填充，要求 inspect、shorten(160)、summary、交接前六位并询问选择。旧 `LABSOL8012` 同预算失败，Planner 8 次输入共 117,858。新版两次输入 6,418 / 6,756，返回 370568 和选择问题，原始标识核对一致。
5. 还原正常 Web 启动后从旧 `LABSOL8102` 会话继续，Sol 用 read 答出旧票据第 9–14 位 967044，没有重跑命令。真实窗口显示约 475K。未更改旧版 Desktop 或全局模型偏好。

## 限制

估算并非精确 tokenizer，极限条件仍由 DSH 原生压缩与错误处理兜底。read 限本角色当次历史中的已完成结果，不能找回宿主已移除的文本。只给 context 管理已完成工具结果，不开放任意改写用户指令。Skills 模式是 Orch 预设配置，不是全局 UI 开关。局域网 HTTP 下另一个插件的画板仍报告 crypto.randomUUID 不可用，不阻碍聊天与验收。
