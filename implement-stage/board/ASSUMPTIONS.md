# ASK=never
|ID|gap|choice|class|source|
|1|状态语义|系统按成员展示当前运行和上次结果，交接未读与人为标签独立，不把标签当作真实完成度。|semantic|default|
|2|标签|Planner 用 orch_manage 一次设置一个或多个成员的短标签列表；持久化到父会话成员记录，替换式，空数组清空。每位最多 4 枚、每枚 24 字，六色，未指定为蓝色；禁止 HTML、控制符，不注入系统前缀。orch/board 仅返回成员元数据，运行时不读对话、用量或证据。|interface|default|
|3|UI|优先顶部原生插槽与侧栏，紧凑概览，展开可直达原会话，默认未使用单人不加噪声，保留底部管理功能。|interface|default|
|4|创建|用户明确数量或名单才允许；仅本次明确指定的模型可覆盖默认值，Planner 自行推荐的型号不阻止建组；名字可含分析等动词；不自动修改已有队伍。|semantic|default|
