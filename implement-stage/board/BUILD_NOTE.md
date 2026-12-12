F0 baseline npm run test:integration; F1 创建回归 node --test tests/orch-team.test.mjs; F2 标签和状态 npm run test:integration; F3 真实 Chrome 交互和 npm test。无第三角色，不改原 Super Agent。

- F0：真实 DSH 0.3 集成基线通过。
- F1：原始工具结果确认「分析」误判；修复后截图原句、否定、数量、模型名和重复授权回归均通过。
- F2：新增 orch_manage action=tag，按执行者更新，orch/board 仅返回界面元数据。原生测试 ORCH_BOARD_OK，先收到一个完成，再停止另一个，人工标签独立。
- F3：Chrome 真实订阅，原句一次建组；Planner 给 3 人标注，蓝色「实现中」→ 绿色「已验证」，其余两人保持不变；刷新后重开，看板跳转到原生历史。单人未使用时不显示，桌面顶部直接显示标签，小屏点击展开。未修改用户原会话的名字或标签。
