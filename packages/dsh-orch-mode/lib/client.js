window.__ModuleLoader__.load({
	id: "dsh-orch-mode",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let react = require("react");
		let react_jsx_runtime = require("react/jsx-runtime");
		//#region src/client/copy.js
		const fill = (text, values) => String(text).replace(/\{(\w+)\}/g, (match, key) => Object.hasOwn(values, key) ? String(values[key]) : match);
		const dictionaries = {
			en: {
				orchRoleSettings: "Orchestrator models",
				orchTeamCount: "{n} executors",
				orchCardsView: 'Switch to cards', orchRowsView: 'Switch to list',
				orchStatusUpdated: 'Status / Updated', orchMemberModel: 'Executor / Model', orchTaskTags: 'Latest task and tags',
				orchEarlier: 'Show previous values', orchHideEarlier: 'Hide previous values', orchOldTask: 'Previous task', orchOldTags: 'Previous tags',
				orchDmLabel: 'Private chat', orchDmNote: 'Sent only to this executor, not the planner', orchDmPrompt: 'Message {name} directly…',
				orchTeamAdd: "Add executor",
				orchTeamMain: "Primary",
				orchTeamName: "Name",
				orchTeamDuty: "Responsibility (optional)",
				orchTeamIdle: "Idle",
				orchBoard: "Executors",
				orchBoardHint: "Open an Orchestrator session to see its executors.",
				orchBoardLoading: "Loading executors…",
				orchLatest: 'Latest task', orchCurrent: 'Current task', orchTimeline: 'Timeline', orchAllMembers: 'All', orchMoreEvents: 'Show earlier events',
				orchNoEvents: 'Task and label changes will appear here.', orchStarted: 'Started', orchRetitled: 'Task updated', orchRelabeled: 'Labels changed', orchCleared: 'Cleared', orchAgain: 'Retry',
				orchInterrupted: "Interrupted",
				orchUnread: "Awaiting planner review",
				orchWorkingCount: "Working: {n}",
				orchReviewCount: "Awaiting review: {n}",
				orchWorkingSolo: "Executor working",
				orchReviewSolo: "Awaiting review",
				orchWorkHint: "You can keep messaging the planner. Open this menu to stop a running executor.",
				orchSeatSettings: 'Orchestration settings', orchSeatMembers: 'Executors', orchSeatPrimary: 'Primary', orchSeatManage: 'Manage team', orchSeatBack: 'Back to executors',
				orchSeatUsage: 'Total usage', orchSeatActions: 'Actions', orchSeatChat: 'Chat', orchSeatModel: 'Model', orchSeatCurrent: 'Current model', orchSeatOthers: 'Other models', orchSeatNext: 'Applies next step', orchSeatSession: 'This session', orchSeatAll: 'All models', orchSeatStats: 'Usage by role',
				orchIntervened: "User intervened",
				orchNoChat: "No conversation yet",
				orchManage: "Manage",
				orchTeamModel: "Change model",
				orchTeamRename: "Rename",
				orchTeamRemove: "Remove",
				orchTeamConfirm: "Remove {name} from this session?",
				orchTeamApply: "Save",
				orchTeamCancel: "Cancel",
				orchTeamInherit: "Use primary model",
				orchTeamOpen: "Open {name}’s conversation",
				orchPlannerLabel: "Planner model",
				orchPlannerEffort: "Planner · Reasoning",
				orchExecutorLabel: "Executor model",
				orchExecutorEffort: "Executor · Reasoning",
				orchPlannerSummary: "Plan: {model}",
				orchExecutorSummary: "Exec: {model}",
				orchChoosePlanner: "Choose planner",
				orchChooseExecutor: "Choose executor",
				orchPickRoute: "Choose a model",
				orchInherit: "Provider default",
				orchInherited: "Default: {value}",
				orchSettingFailed: "Setting not saved. Try again.",
				orchSettingsBusy: "This role is busy. Try again when it finishes.",
				orchSelectFailed: "Could not switch the model. Try again.",
				orchReadFailed: "Could not read this session’s Orchestrator models.",
				orchRestart: "Reset executor memory",
				orchRestartHint: "Start a fresh executor memory for {model}? The conversation and its usage history are kept.",
				orchResetChanged: "Session changed. Choose the model again.",
				orchSwitchHint: "Native model changes retain history. Planner: next step. Executor: next safe step or next delegation. In-flight work continues.",
				orchSwitchStep: "Executor selection saved for the next safe step.",
				orchSwitchLater: "Executor selection saved for the next delegation.",
				orchCacheCoverage: "{value} (reported {samples}/{calls})",
				orchControlsLoading: "Checking model options…",
				orchExecutorUnavailable: "The selected executor is unavailable. Select another model to continue.",
				orchExchangeTitle: "Planner and executor exchange",
				orchCardCalls: "{n} calls",
				orchCardContext: "Context {used}/{window}",
				orchCardCache: "Cache {n}",
				orchCardArchive: "Show saved output",
				orchCardRetry: "Retry loading output",
				orchCardMore: "Read more",
				orchCardOffline: "Reconnecting…",
				orchChatOpen: "Open executor conversation",
				orchChatTitle: "Executor conversation",
				orchOverview: "Overview", orchChatBack: "Back to planner",
				orchChatUser: "You",
				orchChatTool: "Tool",
				orchChatEarlier: "Load earlier messages",
				orchChatInput: "Message the executor directly…",
				orchChatHelp: "Enter to send · Shift+Enter for a new line",
				orchChatSend: "Send",
				orchChatStop: "Stop executor",
				orchChatBusy: "Wait for this executor to finish or stop it before sending.",
				orchChatLoading: "Loading messages…",
				orchChatEmpty: "No messages yet.",
				orchChatArchived: "Archived executor · read only",
				orchChatLong: "Use at most 64,000 characters per message.",
				orchChatFailed: "Cannot load the executor conversation.",
				orchChatUnconfirmed: "Action not confirmed. Check the conversation before trying again.",
				orchChatRefresh: "Refresh",
				orchExchangeBrief: "Planner → Executor",
				orchExchangeReply: "Executor → Planner",
				orchExchangeProcess: "Execution steps",
				orchCardDelivery: "Handoff",
				orchCardRequest: "Assignment",
				orchCardFull: "Read full handoff",
				orchCardLess: "Show less",
				orchCardNoSteps: "No recorded steps",
				orchCardAwaiting: "Waiting for handoff…",
				orchStatusProposed: "Proposal ready",
				orchExchangePending: "Sending…",
				orchExchangeRunning: "Running…",
				orchExchangeEmpty: "(no text)",
				orchExchangeRefs: "Evidence {refs}",
				orchExchangeRounds: "{n} turns",
				orchModeConsult: "Discuss",
				orchModeStep: "One step",
				orchModePropose: "Propose",
				orchModeAutonomous: "Autonomous",
				orchAccessReadOnly: "Read-only",
				orchAccessWorkspace: "Session permissions",
				orchStatusCompleted: "Done",
				orchStatusLimited: "Limit reached",
				orchStatusAborted: "Stopped",
				orchStatusYielded: "Handed back",
				orchStatusError: "Failed",
				orchActRunning: "Running",
				orchActLast: "Last run · {n} steps",
				orchActStarted: "Start",
				orchActSucceeded: "Done",
				orchActFailed: "Failed",
				orchActCompacted: "Compacted {n} earlier messages",
				orchActFinished: "Run finished",
				orchActTitle: "Executor activity",
				orchPlanner: "Planner",
				orchExecutor: "Executor",
				orchUsageTitle: "Model usage in this session",
				orchPolicyTitle: "Planner tool policy",
				orchPolicyReadonly: "Read-only (Recommended)",
				orchPolicyFull: "Free (All tools)",
				orchPolicyHint: "Read-only blocks planner direct file writes and shell commands so edits/tests go through orch_work.",
				orchDivisionDirect: "Planner direct",
				orchDivisionRead: "Read",
				orchDivisionWrite: "Write/Cmd",
				orchDivisionBlocked: "Blocked",
				orchDivisionDelegated: "Delegated",
				orchDivisionExecTools: "exec tools",
				orchUsageCompact: "{role} cache {cache} · {total} tok",
				orchCalls: "Calls",
				orchCacheSamples: "Calls reporting cache data",
				orchReported: "Calls reporting usage",
				orchUncached: "Uncached input",
				orchRead: "Cache reads",
				orchWrite: "Cache writes",
				orchOutput: "Output",
				orchUsageHint: "Totals include only tokens each role reported. Cache hit rates are weighted by input with cache data. A dash means not reported, not zero.",
				cancel: "Cancel",
				back: "Back",
				modelSearch: "Search models",
				modelNoMatch: "No matching models.",
				modelsLoading: "Loading models…",
				modelsEmpty: "No models available. Configure a provider in DeepSeek Harness, then retry.",
				modelRetry: "Retry",
				close: "Close",
				catalogSlow: "The provider is taking longer than usual.",
				orchToolInput: "Input",
				orchToolOutput: "Output",
				orchActive: "Active",
				orchPlannerSpeed: "Planner · Speed",
				orchExecutorSpeed: "Executor · Speed",
				orchSpeedStandard: "Standard",
				orchSpeedFast: "Fast",
				orchSpeedUltrafast: "Ultrafast",
				orchPlannerPool: "Planner pool",
				orchExecutorPool: "Executor pool",
				orchPoolCount: "{n} models",
				orchPoolEmpty: "Not configured",
				orchPoolGlobal: "Global",
				orchPoolSession: "This session",
				orchPoolUseGlobal: "Use global",
				orchPoolAdd: "+ Add fallback model",
				orchPoolMoveUp: "Move up",
				orchPoolMoveDown: "Move down",
				orchPoolRemove: "Remove",
				orchPoolRestore: "Reset health & restore #1",
				orchPoolHealthCooldown: "Cooldown",
				orchPoolHealthBlocked: "Blocked",
				orchPoolHealthDisabled: "Disabled",
				orchPoolFailoverNote: "Switched: {from} → {to} ({reason})",
				orchPoolExhaustedNote: "All pool routes failed ({reason})",
				orchPoolActiveTag: "Active",
				orchUsageTotal: "Total",
				orchUsageCurveEmpty: "Token curve will appear after the first model call."
			},
			zh: {
				orchRoleSettings: "编排模型设置",
				orchTeamCount: "{n} 个执行者",
				orchCardsView: '切换为卡片', orchRowsView: '切换为列表',
				orchStatusUpdated: '状态 / 更新', orchMemberModel: '执行者 / 模型', orchTaskTags: '最近任务与标签',
				orchEarlier: '查看旧值', orchHideEarlier: '收起旧值', orchOldTask: '原任务', orchOldTags: '原标签',
				orchDmLabel: '私聊', orchDmNote: '仅发送给此执行者，不同步给 Planner', orchDmPrompt: '直接问 {name}…',
				orchTeamAdd: "添加执行者",
				orchTeamMain: "主执行者",
				orchTeamName: "名称",
				orchTeamDuty: "职责（选填）",
				orchTeamIdle: "空闲",
				orchBoard: "执行者",
				orchBoardHint: "请在编排模式的主会话中查看执行者。",
				orchBoardLoading: "正在读取执行者…",
				orchLatest: '最近任务', orchCurrent: '当前任务', orchTimeline: '执行时间线', orchAllMembers: '全部', orchMoreEvents: '查看更早记录',
				orchNoEvents: '暂无记录。派发任务或修改标签后，变化会显示在这里。', orchStarted: '开始', orchRetitled: '任务更新', orchRelabeled: '标签变更', orchCleared: '已清空', orchAgain: '重试',
				orchInterrupted: "已中断",
				orchUnread: "待编排验收",
				orchWorkingCount: "工作中 {n}",
				orchReviewCount: "待验收 {n}",
				orchWorkingSolo: "执行者工作中",
				orchReviewSolo: "待验收",
				orchWorkHint: "可以继续给编排模型发消息。展开菜单可停止正在工作的执行者。",
				orchSeatSettings: '编排设置', orchSeatMembers: '执行者', orchSeatPrimary: '主', orchSeatManage: '管理团队', orchSeatBack: '返回执行者',
				orchSeatUsage: '累计用量', orchSeatActions: '操作', orchSeatChat: '私聊', orchSeatModel: '执行模型', orchSeatCurrent: '当前模型', orchSeatOthers: '其他模型', orchSeatNext: '下个推理步骤生效', orchSeatSession: '当前会话', orchSeatAll: '全部模型', orchSeatStats: '分角色用量',
				orchIntervened: "已介入",
				orchNoChat: "尚无会话",
				orchManage: "管理",
				orchTeamModel: "切换模型",
				orchTeamRename: "改名",
				orchTeamRemove: "移除",
				orchTeamConfirm: "确认从当前会话移除 {name}？",
				orchTeamApply: "保存",
				orchTeamCancel: "取消",
				orchTeamInherit: "沿用主执行者模型",
				orchTeamOpen: "打开 {name} 的会话",
				orchPlannerLabel: "编排模型",
				orchPlannerEffort: "编排 · 推理等级",
				orchExecutorLabel: "执行模型",
				orchExecutorEffort: "执行 · 推理等级",
				orchPlannerSummary: "编排：{model}",
				orchExecutorSummary: "执行：{model}",
				orchChoosePlanner: "选择编排模型",
				orchChooseExecutor: "选择执行模型",
				orchPickRoute: "请选择可用模型",
				orchInherit: "跟随默认",
				orchInherited: "跟随默认：{value}",
				orchSettingFailed: "设置未保存，请重试。",
				orchSettingsBusy: "当前角色正在工作，请稍后再试。",
				orchSelectFailed: "未能切换模型，请重试。",
				orchReadFailed: "未能读取本会话的编排模型配置。",
				orchRestart: "重新开始执行记忆",
				orchRestartHint: "为 {model} 重新开始本会话的执行记忆？已有对话和用量记录都会保留。",
				orchResetChanged: "会话已变化，请重新选择模型。",
				orchSwitchHint: "原生模型切换保留历史，不中断当前操作。编排从下一步生效；执行从下一安全步骤或下一次委派生效。",
				orchSwitchStep: "执行模型已保存，从下一安全步骤生效。",
				orchSwitchLater: "执行模型已保存，从下一次委派生效。",
				orchCacheCoverage: "{value}（上报 {samples}/{calls}）",
				orchControlsLoading: "正在读取模型支持的选项…",
				orchExecutorUnavailable: "已选执行模型当前不可用，请选择其他模型继续。",
				orchExchangeTitle: "编排与执行的往返",
				orchCardCalls: "{n} 次调用",
				orchCardContext: "上下文 {used}/{window}",
				orchCardCache: "缓存命中 {n}",
				orchCardArchive: "查看归档输出",
				orchCardRetry: "重新加载输出",
				orchCardMore: "继续读取",
				orchCardOffline: "正在重连…",
				orchChatOpen: "打开执行者会话",
				orchChatTitle: "执行者会话",
				orchOverview: "概览", orchChatBack: "返回编排会话",
				orchChatUser: "你",
				orchChatTool: "工具",
				orchChatEarlier: "加载更早的消息",
				orchChatInput: "直接给执行者发消息…",
				orchChatHelp: "Enter 发送 · Shift+Enter 换行",
				orchChatSend: "发送",
				orchChatStop: "停止执行者",
				orchChatBusy: "执行者正在工作，完成或停止后即可发送。",
				orchChatLoading: "正在加载消息…",
				orchChatEmpty: "暂无消息。",
				orchChatArchived: "已归档的执行者 · 仅可查看",
				orchChatLong: "每条消息最多 64,000 个字符。",
				orchChatFailed: "无法加载执行者会话。",
				orchChatUnconfirmed: "尚未确认操作结果，请先刷新会话核对后再试。",
				orchChatRefresh: "刷新",
				orchExchangeBrief: "编排 → 执行",
				orchExchangeReply: "执行 → 编排",
				orchExchangeProcess: "执行过程",
				orchCardDelivery: "交付结果",
				orchCardRequest: "派发指令",
				orchCardFull: "阅读完整交付",
				orchCardLess: "收起全文",
				orchCardNoSteps: "暂无执行记录",
				orchCardAwaiting: "等待执行者交付…",
				orchStatusProposed: "已提出方案",
				orchExchangePending: "正在发送…",
				orchExchangeRunning: "执行中…",
				orchExchangeEmpty: "（没有文字内容）",
				orchExchangeRefs: "证据 {refs}",
				orchExchangeRounds: "{n} 轮",
				orchModeConsult: "讨论",
				orchModeStep: "单步",
				orchModePropose: "提案",
				orchModeAutonomous: "自主",
				orchAccessReadOnly: "只读",
				orchAccessWorkspace: "沿用会话权限",
				orchStatusCompleted: "完成",
				orchStatusLimited: "到上限",
				orchStatusAborted: "已中止",
				orchStatusYielded: "已交还",
				orchStatusError: "失败",
				orchActRunning: "执行中",
				orchActLast: "上次执行 · {n} 步",
				orchActStarted: "开始",
				orchActSucceeded: "完成",
				orchActFailed: "失败",
				orchActCompacted: "压缩了 {n} 条早期消息",
				orchActFinished: "执行结束",
				orchActTitle: "执行端的动作",
				orchPlanner: "编排",
				orchExecutor: "执行",
				orchUsageTitle: "本会话的分角色用量",
				orchPolicyTitle: "编排工具权限",
				orchPolicyReadonly: "只读约束（推荐）",
				orchPolicyFull: "自由模式",
				orchPolicyHint: "只读约束下，编排端禁止直接写文件和执行命令，所有改动与测试必须通过 orch_work 委派给执行端。",
				orchDivisionDirect: "编排直调",
				orchDivisionRead: "只读",
				orchDivisionWrite: "写/命令",
				orchDivisionBlocked: "已拦截",
				orchDivisionDelegated: "委派执行",
				orchDivisionExecTools: "内部工具",
				orchUsageCompact: "{role} 缓存 {cache} · {total} tok",
				orchCalls: "调用数",
				orchCacheSamples: "提供缓存数据的调用",
				orchReported: "已上报用量的调用",
				orchUncached: "未缓存输入",
				orchRead: "缓存读取",
				orchWrite: "缓存写入",
				orchOutput: "输出",
				orchUsageHint: "仅统计各角色已上报的词元；命中率按有缓存数据的输入量加权。— 表示未上报，不是零。",
				cancel: "取消",
				back: "返回",
				modelSearch: "搜索模型",
				modelNoMatch: "没有匹配的模型。",
				modelsLoading: "正在读取模型…",
				modelsEmpty: "没有可用模型。请先在 DSH 配置模型服务商，再回来重试。",
				modelRetry: "重试",
				close: "关闭",
				catalogSlow: "此服务商的模型列表加载较慢。",
				orchToolInput: "输入",
				orchToolOutput: "输出",
				orchActive: "运行中",
				orchPlannerSpeed: "编排 · 速度档位",
				orchExecutorSpeed: "执行 · 速度档位",
				orchSpeedStandard: "标准",
				orchSpeedFast: "Fast",
				orchSpeedUltrafast: "Ultrafast",
				orchPlannerPool: "编排模型池",
				orchExecutorPool: "执行模型池",
				orchPoolCount: "{n} 个候选",
				orchPoolEmpty: "未配置",
				orchPoolGlobal: "全局默认",
				orchPoolSession: "仅本会话",
				orchPoolUseGlobal: "恢复全局",
				orchPoolAdd: "+ 添加备选模型",
				orchPoolMoveUp: "上移",
				orchPoolMoveDown: "下移",
				orchPoolRemove: "移除",
				orchPoolRestore: "重置状态并切回首选",
				orchPoolHealthCooldown: "冷却中",
				orchPoolHealthBlocked: "已封锁",
				orchPoolHealthDisabled: "已禁用",
				orchPoolFailoverNote: "已自动切主：{from} → {to}（{reason}）",
				orchPoolExhaustedNote: "模型池候选已全部不可用（{reason}）",
				orchPoolActiveTag: "当前",
				orchUsageTotal: "合计",
				orchUsageCurveEmpty: "首次模型调用后将实时绘制 Token 增长曲线。"
			}
		};
		//#endregion
		//#region src/client/model-directory.js
		const EMPTY$1 = Object.freeze({});
		const noop$1 = () => {};
		function findModelDirectory(resolver, sessionId) {
			if (!sessionId) return void 0;
			try {
				return resolver?.directoryFor(sessionId);
			} catch {
				return;
			}
		}
		function bindModelDirectory(directory) {
			const store = directory?.store;
			return {
				subscribe: (listener) => store?.subscribe(listener) ?? noop$1,
				getSnapshot: () => store?.getSnapshot() ?? EMPTY$1,
				getServerSnapshot: () => EMPTY$1,
				async load() {
					try {
						await directory?.load();
					} catch {}
				}
			};
		}
		//#endregion
		//#region src/orch-executor.js
		const emptyRoute = () => ({
			provider: null,
			model: null
		});
		const executorId = (provider, model) => `llm:${encodeURIComponent(provider)}/${model}`;
		function executorRoute(id) {
			if (typeof id !== "string" || !id.startsWith("llm:")) return emptyRoute();
			const slash = id.indexOf("/", 4);
			if (slash <= 4 || slash === id.length - 1) return emptyRoute();
			try {
				return {
					provider: decodeURIComponent(id.slice(4, slash)),
					model: id.slice(slash + 1)
				};
			} catch {
				return emptyRoute();
			}
		}
		//#endregion
		//#region src/client/state.js
		const ORCH_PRESET = "orchestrator";
		const ORCH_RPC = Object.freeze({
			state: "orch/state",
			select: "orch/select",
			configure: "orch/configure",
			pools: "orch/pools",
			policy: "orch/policy"
		});
		const EMPTY = Object.freeze({
			enabled: false,
			planner: null,
			plannerRoute: null,
			executor: null,
			executorRoute: null,
			selectionSaved: false,
			models: [],
			controls: {},
			pools: {
				planner: { entries: [], scope: "global" },
				executor: { entries: [], scope: "global" }
			},
			globalPools: {
				version: 1,
				planner: [],
				executor: []
			},
			routeHealth: {
				planner: {},
				executor: {}
			},
			failover: {
				planner: null,
				executor: null
			},
			usage: null,
			usageSeries: [],
			plannerPolicy: {
				mode: "readonly",
				scope: "global",
				defaultMode: "readonly",
				sessionMode: null
			},
			toolStats: {
				plannerRead: 0,
				plannerWrite: 0,
				plannerBlocked: 0,
				delegations: 0,
				executorTools: 0
			},
			hasExecution: false,
			activeRole: null,
			catalogStatus: [],
			catalogLoading: false,
			controlsLoading: false,
			saving: false,
			error: false
		});
		const noop = () => {};
		const refuse = async () => "unavailable";
		const unavailable = {
			getSnapshot: () => EMPTY,
			subscribe: () => noop,
			refresh: noop,
			select: refuse,
			selectPlanner: refuse,
			configure: refuse,
			savePool: refuse,
			resetPoolHealth: refuse,
			setPolicy: refuse
		};
		const text = (value) => typeof value === "string" && value.trim() !== "";
		const ids = (list) => Array.isArray(list) ? [...new Set(list.filter(text))] : [];
		const sameOrchRoute = (a, b) => !!a && !!b && text(a.provider) && text(a.model) && a.provider === b.provider && a.model === b.model;
		function readControls(value) {
			const controls = {};
			const routes = {
				planner: value.planner,
				executor: value.executorRoute
			};
			for (const role of ["planner", "executor"]) {
				const entry = value.controls?.[role];
				if (!sameOrchRoute(entry, routes[role]) || !Array.isArray(entry.efforts) || !(entry.reasoningEffort === null || text(entry.reasoningEffort)) || !(entry.defaultEffort === null || text(entry.defaultEffort))) continue;
				const efforts = ids(entry.efforts);
				const speedModes = ids(entry.speedModes);
				controls[role] = {
					provider: entry.provider,
					model: entry.model,
					efforts,
					reasoningEffort: entry.reasoningEffort,
					defaultEffort: entry.defaultEffort,
					effortNames: Object.fromEntries(efforts.filter((id) => text(entry.effortNames?.[id])).map((id) => [id, entry.effortNames[id]])),
					speedModes,
					speedMode: text(entry.speedMode) && speedModes.includes(entry.speedMode) ? entry.speedMode : null
				};
			}
			return controls;
		}
		function readPlannerRoute(value) {
			if (!value || typeof value !== "object") return null;
			const efforts = (Array.isArray(value.efforts) ? value.efforts : []).filter((level) => text(level?.id)).map((level) => ({
				id: level.id,
				label: text(level.label) ? level.label : level.id
			}));
			const models = (Array.isArray(value.models) ? value.models : []).filter((entry) => text(entry?.id)).map((entry) => ({
				id: entry.id,
				label: text(entry.label) ? entry.label : entry.id
			}));
			return {
				available: value.available === true,
				enabled: value.enabled === true,
				busy: value.busy === true,
				model: value.enabled === true && text(value.model) ? value.model : null,
				thoughtLevel: text(value.thoughtLevel) ? value.thoughtLevel : null,
				efforts,
				models
			};
		}
		function createOrchComposer(rpc, sessions, connection) {
			const stores = /* @__PURE__ */ new WeakMap();
			return { forSession(id) {
				const binding = id ? sessions.binding(id) : void 0;
				if (!binding || sessions.subagentAddress(id) !== void 0) return unavailable;
				if (!stores.has(binding)) stores.set(binding, createOrchSession(rpc, binding, connection?.generation));
				return stores.get(binding);
			} };
		}
		const memberStates = {
			idle: ['orchTeamIdle', 'gray'], running: ['orchActRunning', 'blue'], completed: ['orchStatusCompleted', 'green'],
			aborted: ['orchStatusAborted', 'gray'], error: ['orchStatusError', 'red'], interrupted: ['orchInterrupted', 'amber'], limited: ['orchStatusLimited', 'amber']
		};
		const tagColors = ['blue', 'green', 'amber', 'red', 'purple', 'gray'];
		function readMembers(raw) {
			if (!Array.isArray(raw)) return [];
			return raw.filter(m => text(m?.id) && text(m.name)).map(m => ({
				...m, childId: text(m.childId) ? m.childId : null, duty: text(m.duty) ? m.duty : '', model: text(m.model) ? m.model : '',
				status: m.busy ? 'running' : text(m.status) && Object.hasOwn(memberStates, m.status) ? m.status : 'idle',
				tags: Array.isArray(m.tags) ? m.tags.filter(tag => text(tag?.text)).map(tag => ({
					text: tag.text, color: tagColors.includes(tag.color) ? tag.color : 'gray'
				})) : []
			}));
		}
		// Executor view and open roster share a single lightweight reader, independent of model catalogs.
		function createBoard(rpc, sessionId, session, preset, generation, page, onChange) {
			const listeners = new Set();
			let members = [], stale = false, view = { members, stale }, timer, request, offs, running;
			const visible = () => listeners.size && page?.visibilityState !== 'hidden' && (!generation || generation.getSnapshot())
				&& !session.getSnapshot().removed && preset.getSnapshot() === ORCH_PRESET;
			function publish(next, offline, version=view.version) {
				if (offline === stale && version === view.version && JSON.stringify(next) === JSON.stringify(members)) return;
				members = next;
				stale = offline;
				view = { members, stale, version };
				for (const fn of listeners) fn();
			}
			function cancel() {
				clearTimeout(timer);
				request?.abort();
				request = undefined;
			}
			async function poll() {
				if (!visible() || request) return;
				clearTimeout(timer);
				const current = request = new AbortController();
				try {
					const result = await rpc('orch/board', { sessionId }, current.signal);
					if (request !== current || !visible()) return;
					if (!result?.ok || !Array.isArray(result.value?.executors)) throw Error('board');
					const next = result.value.enabled ? readMembers(result.value.executors) : [];
					publish(next, false, result.value.version);
					if (result.value.enabled) onChange(next);
				} catch {
					if (request === current) publish(members, true);
				} finally {
					if (request === current) {
						request = undefined;
						if (visible()) timer = setTimeout(poll, stale ? 5000 : running || members.some(m => m.status === 'running') ? 1500 : 4500);
					}
				}
			}
			function sync() {
				cancel();
				running = !!session.getSnapshot().running;
				if (visible()) void poll();
				else publish([], false);
			}
			return {
				getSnapshot: () => view,
				async timeline(executor,before,signal) {
					const result=await rpc('orch/board',{sessionId,action:'timeline',...(executor && {executor}),...(before && {before})},signal);
					if (!result?.ok || !Array.isArray(result.value?.items)) throw Error('timeline');
					return result.value;
				},
				adopt(next) {
					if (!visible()) return;
					cancel();
					publish(next, false);
					void poll();
				},
				subscribe(fn) {
					listeners.add(fn);
					if (listeners.size === 1) {
						offs = [preset.subscribe(sync), generation?.subscribe(sync), session.subscribe(() => {
							const snapshot = session.getSnapshot();
							if (snapshot.removed) sync();
							else if (running !== !!snapshot.running) { running = !!snapshot.running; void poll(); }
						})];
						page?.addEventListener('visibilitychange', sync);
						sync();
					}
					return () => {
						listeners.delete(fn);
						if (listeners.size) return;
						cancel();
						for (const off of offs) off?.();
						page?.removeEventListener('visibilitychange', sync);
						publish([], false);
					};
				}
			};
		}
		function createOrchSession(rpc, { sessionId, session }, generation, page = globalThis.document) {
			const listeners = /* @__PURE__ */ new Set(), preset = session.projections.faceOf("agentPreset");
			let snapshot = EMPTY, read, write, dirty = false, catalogTimer, offs = [];
			let reading = Promise.resolve();
			let running = false;
			const eligible = () => listeners.size > 0 && preset.getSnapshot() === "orchestrator" && !session.getSnapshot().removed && (!generation || !!generation.getSnapshot()) && page?.visibilityState !== "hidden";
			const publish = (next) => {
				snapshot = next;
				for (const fn of listeners) fn();
			};
			const board = createBoard(rpc, sessionId, session, preset, generation, page, members => {
				if (!snapshot.enabled || write || !eligible()) return;
				const executors = members.map(m => {
					const previous = snapshot.executors.find(item => item.id === m.id);
					return { usage: previous?.usage, options: previous?.selection === m.selection ? previous?.options : undefined, ...m };
				});
				if (JSON.stringify(executors) !== JSON.stringify(snapshot.executors)) publish({ ...snapshot, executors });
			});
			const adopt = (value) => {
				if (value?.enabled !== true) return {
					...EMPTY,
					error: true
				};
				const seen = /* @__PURE__ */ new Set();
				const models = (Array.isArray(value.models) ? value.models : []).filter((model) => {
					if (!model || typeof model.id !== "string" || !model.id.trim() || seen.has(model.id)) return false;
					seen.add(model.id);
					return true;
				}).map(({ id, name, provider, providerName, model, external, llmNative, roles, reasoning }) => ({
					id,
					name: text(name) ? name : id,
					...text(provider) && text(model) ? {
						provider,
						providerName: text(providerName) ? providerName : provider,
						model
					} : {},
					...external === true ? { external: true } : {},
					...llmNative === true ? { llmNative: true } : {},
					roles: Array.isArray(roles) && roles.length ? ids(roles) : ["executor"],
					...Array.isArray(reasoning?.efforts) && reasoning.efforts.length ? { reasoning } : {}
				}));
				const planner = text(value.planner?.provider) && text(value.planner?.model) ? {
					provider: value.planner.provider,
					model: value.planner.model,
					...text(value.planner.reasoningEffort) ? { reasoningEffort: value.planner.reasoningEffort } : {}
				} : null;
				const plannerRoute = readPlannerRoute(value.plannerRoute);
				const executorRoute = text(value.executorRoute?.provider) && text(value.executorRoute?.model) ? {
					provider: value.executorRoute.provider,
					model: value.executorRoute.model
				} : null;
				const executor = text(value.executor) ? value.executor : null;
				const catalogStatus = Array.isArray(value.catalogStatus) ? value.catalogStatus.filter((item) => text(item?.id) && text(item.name) && [
					"loading",
					"slow",
					"failed"
				].includes(item.status)) : [];
				const readPoolEntries = (entries) => Array.isArray(entries) ? entries.filter((item) => text(item?.id)).map((item) => ({
					id: item.id,
					...item.reasoningEffort === null ? { reasoningEffort: null } : text(item.reasoningEffort) ? { reasoningEffort: item.reasoningEffort } : {},
					...item.speedMode === null ? { speedMode: null } : text(item.speedMode) ? { speedMode: item.speedMode } : {}
				})) : [];
				const readPool = (raw) => ({
					entries: readPoolEntries(raw?.entries),
					scope: raw?.scope === "session" ? "session" : "global"
				});
				const pools = {
					planner: readPool(value.pools?.planner),
					executor: readPool(value.pools?.executor)
				};
				const globalPools = {
					version: 1,
					planner: readPoolEntries(value.globalPools?.planner),
					executor: readPoolEntries(value.globalPools?.executor)
				};
				const routeHealth = {
					planner: value.routeHealth?.planner && typeof value.routeHealth.planner === "object" ? value.routeHealth.planner : {},
					executor: value.routeHealth?.executor && typeof value.routeHealth.executor === "object" ? value.routeHealth.executor : {}
				};
				const failover = {
					planner: value.failover?.planner && typeof value.failover.planner === "object" ? value.failover.planner : null,
					executor: value.failover?.executor && typeof value.failover.executor === "object" ? value.failover.executor : null
				};
				const usageSeries = Array.isArray(value.usageSeries) ? value.usageSeries.filter((p) => p && Number.isFinite(p.planner) && Number.isFinite(p.executor)).map((p) => ({
					at: Number.isSafeInteger(p.at) ? p.at : 0,
					planner: p.planner,
					executor: p.executor,
					total: Number.isFinite(p.total) ? p.total : p.planner + p.executor
				})) : [];
				const rawPolicy = value.plannerPolicy && typeof value.plannerPolicy === "object" ? value.plannerPolicy : null;
				const plannerPolicy = {
					mode: rawPolicy?.mode === "full" ? "full" : "readonly",
					scope: rawPolicy?.scope === "session" ? "session" : "global",
					defaultMode: rawPolicy?.defaultMode === "full" ? "full" : "readonly",
					sessionMode: rawPolicy?.sessionMode === "full" || rawPolicy?.sessionMode === "readonly" ? rawPolicy.sessionMode : null
				};
				const rawStats = value.toolStats && typeof value.toolStats === "object" ? value.toolStats : null;
				const statCount = (k) => Number.isSafeInteger(rawStats?.[k]) && rawStats[k] > 0 ? rawStats[k] : 0;
				const toolStats = {
					plannerRead: statCount("plannerRead"),
					plannerWrite: statCount("plannerWrite"),
					plannerBlocked: statCount("plannerBlocked"),
					delegations: statCount("delegations"),
					executorTools: statCount("executorTools")
				};
				return {
					enabled: true,
					planner,
					plannerRoute,
					models,
					executorRoute,
					childId: text(value.childId) ? value.childId : null,
					executors: readMembers(value.executors),
					executorSwitch: value.executorSwitch,
					catalogStatus,
					catalogLoading: value.catalogLoading === true || catalogStatus.some((item) => item.status === "loading"),
					controlsLoading: value.controlsLoading === true,
					controls: readControls({
						planner,
						executorRoute,
						controls: value.controls
					}),
					pools,
					globalPools,
					routeHealth,
					failover,
					usage: value.usage ?? null,
					usageSeries,
					plannerPolicy,
					toolStats,
					hasExecution: value.hasExecution === true,
					executor,
					selectionSaved: value.selectionSaved === true,
					activeRole: running && (value.activeRole === "planner" || value.activeRole === "executor") ? value.activeRole : null,
					saving: false,
					error: false
				};
			};
			const invalidate = () => {
				read?.abort();
				write?.abort();
				read = write = void 0;
				dirty = false;
				clearTimeout(catalogTimer);
				catalogTimer = void 0;
			};
			const refresh = (force = false, retryCatalog = false) => {
				if (!eligible()) return;
				if (write || read && force !== true) {
					dirty = true;
					return reading;
				}
				read?.abort();
				dirty = false;
				return reading = readState(read = new AbortController(), retryCatalog);
			};
			async function readState(request, retryCatalog) {
				try {
					const response = await rpc(ORCH_RPC.state, {
						sessionId,
						...retryCatalog ? { retryCatalog: true } : {}
					}, request.signal);
					if (!response?.ok) throw Error("state");
					if (read === request && eligible()) {
						const next = adopt(response.value);
						publish(next);
						clearTimeout(catalogTimer);
						catalogTimer = (next.catalogLoading || next.controlsLoading) && !running ? setTimeout(refresh, 750) : void 0;
					}
				} catch {
					if (read === request && eligible()) publish({
						...snapshot,
						activeRole: null,
						error: true
					});
				} finally {
					if (read === request) {
						read = void 0;
						if (dirty) {
							dirty = false;
							refresh();
						}
					}
				}
			}
			const resync = () => {
				invalidate();
				running = session.getSnapshot().running === true;
				if (!eligible()) {
					publish(EMPTY);
					return;
				}
				publish({
					...snapshot,
					saving: false,
					activeRole: null
				});
				refresh();
			};
			const onRun = () => {
				const view = session.getSnapshot();
				if (running !== (view.running === true) || view.removed) {
					running = view.running === true;
					if (!eligible()) {
						invalidate();
						publish(EMPTY);
						return;
					}
					if (!running && snapshot.activeRole) publish({
						...snapshot,
						activeRole: null
					});
					refresh();
				}
			};
			const commit = async (endpoint, payload, accepted) => {
				read?.abort();
				read = void 0;
				dirty = false;
				const request = write = new AbortController();
				publish({
					...snapshot,
					saving: true
				});
				try {
					const response = await rpc(endpoint, {
						sessionId,
						...payload
					}, request.signal);
					if (write !== request || !eligible()) return "stale";
					if (!response?.ok && endpoint === 'orch/team' && text(response?.error?.message)) return { error: response.error.message };
					if (!response?.ok) return {
						"orch-busy": "busy"
					}[response?.error?.code] ?? "failed";
					const next = adopt(response.value);
					publish(next);
					if (next.enabled) board.adopt(next.executors);
					if (next.controlsLoading || next.catalogLoading) dirty = true;
					return next.enabled && accepted(next) ? "ok" : "failed";
				} catch {
					return write !== request ? "stale" : "failed";
				} finally {
					if (write === request) {
						write = void 0;
						if (snapshot.saving) publish({
							...snapshot,
							saving: false
						});
						if (dirty) {
							dirty = false;
							refresh();
						}
					}
				}
			};
			const select = async (model) => {
				if (!eligible() || write || !snapshot.enabled || snapshot.error) return "unavailable";
				const candidate = snapshot.models.find((item) => item.id === model);
				if (!candidate || !(candidate.roles ?? ["executor"]).includes("executor")) return "unavailable";
				if (model === snapshot.executor && snapshot.selectionSaved) return "ok";
				return commit(ORCH_RPC.select, { model }, (next) => next.executor === model && next.selectionSaved);
			};
			const selectPlanner = async (payload) => {
				if (!eligible() || write || !snapshot.enabled || snapshot.error) return "unavailable";
				const patch = payload && typeof payload === "object" ? payload : {};
				const external = patch.enabled === true;
				if (external && text(patch.model) && !snapshot.models.some((item) => item.id === patch.model && item.external && item.roles.includes("planner"))) return "unavailable";
				const nativeRoute = !external && (patch.model?.startsWith?.("llm:") ? executorRoute(patch.model) : text(patch.provider) && text(patch.nativeModel) ? {
					provider: patch.provider,
					model: patch.nativeModel
				} : null);
				if (!external && !(text(nativeRoute?.provider) && text(nativeRoute?.model)) && patch.model !== "dsh") return "unavailable";
				return commit(ORCH_RPC.select, {
					role: "planner",
					...patch
				}, (next) => external ? next.plannerRoute?.enabled === true && (!text(patch.model) || next.plannerRoute.model === patch.model) : next.plannerRoute?.enabled !== true && (!nativeRoute || sameOrchRoute(next.planner, nativeRoute)));
			};
			const configure = async (role, route, field, value) => {
				if (!eligible() || write || !snapshot.enabled || snapshot.error) return "unavailable";
				if (role !== "executor" && !(role === "planner" && field === "speedMode")) return "unavailable";
				const entry = snapshot.controls[role];
				if (!sameOrchRoute(route, entry)) return "unavailable";
				const choices = field === "reasoningEffort" ? entry.efforts : field === "speedMode" ? entry.speedModes : void 0;
				if (!choices?.length || value !== null && !choices.includes(value)) return "unavailable";
				if (entry[field] === value) return "ok";
				const { provider, model } = route;
				return commit(ORCH_RPC.configure, {
					role,
					provider,
					model,
					[field]: value
				}, (next) => sameOrchRoute(route, next.controls[role]) && next.controls[role][field] === value);
			};
			const savePool = async (role, scope, entries) => {
				if (!eligible() || write || !snapshot.enabled || snapshot.error) return "unavailable";
				if (role !== "planner" && role !== "executor") return "unavailable";
				if (scope !== "global" && scope !== "session") return "unavailable";
				return commit(ORCH_RPC.pools, {
					action: "save",
					role,
					scope,
					entries
				}, () => true);
			};
			const resetPoolHealth = async (role, options = {}) => {
				if (!eligible() || write || !snapshot.enabled || snapshot.error) return "unavailable";
				if (role !== "planner" && role !== "executor") return "unavailable";
				return commit(ORCH_RPC.pools, {
					action: "reset-health",
					role,
					...text(options?.id) ? { id: options.id } : {},
					...options?.restorePrimary === true ? { restorePrimary: true } : {}
				}, () => true);
			};
			const setPolicy = async (mode, scope = "session") => {
				if (!eligible() || write || !snapshot.enabled || snapshot.error) return "unavailable";
				if (mode !== "readonly" && mode !== "full" && mode !== null) return "unavailable";
				if (scope !== "global" && scope !== "session") return "unavailable";
				return commit(ORCH_RPC.policy, { mode, scope }, () => true);
			};
			return {
				getSnapshot: () => snapshot,
				generation,
				board,
				activity: (payload, signal) => rpc('orch/activity', { ...payload, sessionId }, signal),
				async team(payload) {
					if (!eligible() || write || !snapshot.enabled || snapshot.error) return 'unavailable';
					const { action, executor, childId } = payload;
					const member = snapshot.executors.find(m => m.id === executor);
					if (!member && action !== 'add') return 'stale';
					if (action === 'stop') {
						const latest = board.getSnapshot();
						if (latest.stale || !member.busy || !childId || member.childId !== childId) return 'stale';
						if (latest.members.length && !latest.members.some(m => m.id === executor && m.childId === childId && m.busy)) return 'stale';
						try {
							const result = await rpc('orch/chat', { sessionId, childId, action });
							return result?.ok ? 'ok' : { error: result?.error?.message };
						} catch { return 'failed'; } finally { void refresh(true); }
					}
					if (action === 'remove' && (member.id === 'main' || member.busy)) return 'busy';
					return commit('orch/team', payload, next => {
						if (action === 'add') return next.executors.some(m => m.name === payload.name);
						const changed = next.executors.find(m => m.id === executor);
						if (action === 'remove') return !changed;
						return action === 'rename' ? changed?.name === payload.name : changed?.selection === payload.model;
					});
				},
				refresh,
				select,
				selectPlanner,
				configure,
				savePool,
				resetPoolHealth,
				setPolicy,
				subscribe(fn) {
					listeners.add(fn);
					if (listeners.size === 1) {
						offs = [
							preset.subscribe(resync),
							session.subscribe(onRun),
							session.projections.faceOf("modelSelection").subscribe(refresh),
							session.projections.faceOf("tokenUsage").subscribe(refresh),
							generation?.subscribe(resync)
						];
						page?.addEventListener("visibilitychange", resync);
						resync();
					}
					return () => {
						listeners.delete(fn);
						if (listeners.size) return;
						for (const off of offs) off?.();
						offs = [];
						page?.removeEventListener("visibilitychange", resync);
						invalidate();
						snapshot = EMPTY;
					};
				}
			};
		}
		const count = (x) => Number.isSafeInteger(x) && x >= 0;
		function cacheCoverage(value, samples, calls, t) {
			return count(calls) && calls > 0 && count(samples) && samples < calls
				? fill(t("orchCacheCoverage"), { value, samples, calls }) : value;
		}
		function orchUsageReading(usage, locale) {
			const full = new Intl.NumberFormat(locale), compact = new Intl.NumberFormat(locale, {
				notation: "compact",
				maximumFractionDigits: 1
			});
			const number = (value) => count(value) ? full.format(value) : "—";
			const reported = usage?.reported > 0, cached = reported && usage.cacheSamples > 0, written = reported && usage.writeSamples > 0;
			const fields = reported && count(usage.uncachedInput) && count(usage.output) ? [
				usage.uncachedInput,
				usage.output,
				...cached && count(usage.cacheRead) ? [usage.cacheRead] : [],
				...written && count(usage.cacheWrite) ? [usage.cacheWrite] : []
			] : [];
			const total = fields.length ? fields.reduce((sum, n) => sum + n, 0) : null;
			return {
				calls: number(usage?.calls),
				reported: number(usage?.reported),
				cacheSamples: number(usage?.cacheSamples),
				total: count(total) ? compact.format(total) : "—",
				cache: cached && Number.isFinite(usage.cacheRatio) && usage.cacheRatio >= 0 && usage.cacheRatio <= 1 ? new Intl.NumberFormat(locale, {
					style: "percent",
					maximumFractionDigits: 1
				}).format(usage.cacheRatio) : "—",
				uncachedInput: number(reported ? usage.uncachedInput : null),
				cacheRead: number(cached ? usage.cacheRead : null),
				cacheWrite: number(written ? usage.cacheWrite : null),
				output: number(reported ? usage.output : null)
			};
		}
		//#endregion
		//#region src/client/role-rows.js
		/** Pure Orch capsule menu row builder (no JSX, no DOM) for deterministic UI & testing. */
		function speedModeLabel(mode, t) {
			if (mode === "fast") return t("orchSpeedFast");
			if (mode === "ultrafast") return t("orchSpeedUltrafast");
			return t("orchSpeedStandard");
		}
		function buildSpeedItems(modes, t) {
			if (!Array.isArray(modes) || !modes.length) return [];
			return [{
				id: null,
				label: t("orchSpeedStandard")
			}, ...modes.map((id) => ({
				id,
				label: speedModeLabel(id, t)
			}))];
		}
		function activePlannerInfo(orchState, directoryState, t) {
			const route = orchState?.plannerRoute;
			if (route?.enabled === true) {
				const hit = (Array.isArray(orchState.models) ? orchState.models.filter((m) => m.external && (m.roles ?? ["executor"]).includes("planner")) : []).find((m) => m.id === route.model);
				const label = hit?.name ?? route.models?.find((m) => m.id === route.model)?.label ?? t("orchPickRoute");
				const efforts = Array.isArray(route.efforts) ? route.efforts : [];
				const selectedEffort = route.thoughtLevel ?? efforts[0]?.id ?? null;
				const effortLabel = efforts.find((e) => e.id === selectedEffort)?.label ?? null;
				return {
					external: true,
					id: route.model ?? hit?.id ?? null,
					label,
					provider: hit?.provider ?? null,
					model: hit?.model ?? null,
					route: null,
					efforts,
					selectedEffort,
					effortLabel,
					speedModes: [],
					speedMode: null,
					speedLabel: null,
					busy: route.busy === true || orchState?.saving === true
				};
			}
			const hostPlanner = orchState?.planner;
			const current = hostPlanner?.provider && hostPlanner?.model ? hostPlanner : directoryState?.current;
			const currentId = current?.provider && current?.model ? executorId(current.provider, current.model) : null;
			const groups = Array.isArray(directoryState?.groups) ? directoryState.groups : [];
			const modelEntry = (current ? groups.find((g) => g.id === current.provider) : null)?.models?.find((m) => m.id === current?.model);
			const shownModel = orchState?.models?.find((m) => m.id === currentId && (!m.external || m.llmNative));
			const fallbackControl = orchState?.controls?.planner;
			const matchingControls = fallbackControl?.provider === current?.provider && fallbackControl?.model === current?.model;
			const reasoning = modelEntry?.reasoning ?? (matchingControls && fallbackControl?.efforts?.length ? {
				efforts: fallbackControl.efforts.map((id) => ({
					id,
					name: fallbackControl.effortNames?.[id] ?? id
				})),
				...fallbackControl.defaultEffort ? { defaultEffort: fallbackControl.defaultEffort } : {}
			} : void 0);
			const rawEfforts = Array.isArray(reasoning?.efforts) ? reasoning.efforts : [];
			const efforts = rawEfforts.length ? [...reasoning.defaultEffort === void 0 ? [{
				id: null,
				label: t("orchInherit")
			}] : [], ...rawEfforts.map((e) => ({
				id: e.id,
				label: e.name ?? e.id
			}))] : [];
			const selectedEffort = current?.reasoningEffort ?? reasoning?.defaultEffort ?? null;
			const effortLabel = efforts.find((e) => e.id === selectedEffort)?.label ?? null;
			const speedModes = matchingControls && Array.isArray(fallbackControl?.speedModes) ? fallbackControl.speedModes : [];
			const speedMode = matchingControls ? fallbackControl?.speedMode ?? null : null;
			return {
				external: false,
				id: currentId,
				label: modelEntry?.name ?? shownModel?.name ?? current?.model ?? t("orchPickRoute"),
				provider: current?.provider ?? null,
				model: current?.model ?? null,
				route: current?.provider && current?.model ? {
					provider: current.provider,
					model: current.model
				} : null,
				efforts,
				selectedEffort,
				effortLabel,
				speedModes,
				speedMode,
				speedLabel: speedMode ? speedModeLabel(speedMode, t) : null,
				busy: orchState?.saving === true || Boolean(directoryState?.pending)
			};
		}
		function activeExecutorInfo(orchState, t) {
			const hit = (Array.isArray(orchState?.models) ? orchState.models : []).find((m) => m.id === orchState?.executor);
			const label = hit?.name ?? orchState?.executorRoute?.model ?? t("orchChooseExecutor");
			const ctrl = orchState?.controls?.executor;
			const efforts = Array.isArray(ctrl?.efforts) && ctrl.efforts.length ? [...ctrl.defaultEffort == null && !hit?.external ? [{
				id: null,
				label: t("orchInherit")
			}] : [], ...ctrl.efforts.map((id) => ({
				id,
				label: ctrl.effortNames?.[id] ?? id
			}))] : [];
			const selectedEffort = ctrl?.reasoningEffort ?? ctrl?.defaultEffort ?? null;
			const effortLabel = efforts.find((e) => e.id === selectedEffort)?.label ?? null;
			const speedModes = Array.isArray(ctrl?.speedModes) ? ctrl.speedModes : [];
			const speedMode = ctrl?.speedMode ?? null;
			return {
				id: orchState?.executor ?? null,
				label,
				route: ctrl?.provider && ctrl?.model ? {
					provider: ctrl.provider,
					model: ctrl.model
				} : orchState?.executorRoute,
				efforts,
				selectedEffort,
				effortLabel,
				speedModes,
				speedMode,
				speedLabel: speedMode ? speedModeLabel(speedMode, t) : null,
				hasExecution: orchState?.hasExecution === true
			};
		}
		function buildOrchRoleRows({ orchState, directoryState, t }) {
			if (!orchState?.enabled) return [];
			const planner = activePlannerInfo(orchState, directoryState, t);
			const executor = activeExecutorInfo(orchState, t);
			const models = Array.isArray(orchState.models) ? orchState.models : [];
			const groups = Array.isArray(directoryState?.groups) ? directoryState.groups : [];
			const plannerItems = [];
			const seenPlanner = /* @__PURE__ */ new Set();
			for (const m of models) {
				if (!m.external || !(m.roles ?? ["executor"]).includes("planner")) continue;
				seenPlanner.add(m.id);
				plannerItems.push({
					id: m.id,
					label: m.name,
					kind: "external",
					provider: m.provider,
					providerName: m.providerName ?? m.provider,
					model: m.model
				});
			}
			if (groups.length) for (const group of groups) for (const m of group.models ?? []) {
				const id = executorId(group.id, m.id);
				if (seenPlanner.has(id)) continue;
				seenPlanner.add(id);
				plannerItems.push({
					id,
					label: m.name ?? m.id,
					kind: "native",
					provider: group.id,
					providerName: group.name ?? group.id,
					model: m.id,
					...m.reasoning?.defaultEffort ? { defaultEffort: m.reasoning.defaultEffort } : {}
				});
			}
			else for (const m of models) {
				if (m.external && !m.llmNative || seenPlanner.has(m.id)) continue;
				seenPlanner.add(m.id);
				plannerItems.push({
					id: m.id,
					label: m.name,
					kind: "native",
					provider: m.provider,
					providerName: m.providerName ?? m.provider,
					model: m.model
				});
			}
			const allExecutorItems = models.filter((m) => (m.roles ?? ["executor"]).includes("executor")).map((m) => ({
				id: m.id,
				label: m.name,
				kind: m.external ? "external" : "native",
				provider: m.provider,
				providerName: m.providerName ?? m.provider,
				model: m.model
			}));
			const executorPoolEntries = Array.isArray(orchState.pools?.executor?.entries) ? orchState.pools.executor.entries : [];
			const executorById = new Map(allExecutorItems.map((m) => [m.id, m]));
			const executorItems = executorPoolEntries.length ? executorPoolEntries.map((entry) => executorById.get(entry.id)).filter(Boolean) : allExecutorItems;
			const formatRoleValue = (info) => [info.label, info.effortLabel, info.speedLabel ? `⚡${info.speedLabel}` : null].filter(Boolean).join(" · ");
			const rows = [{
				id: "planner-model",
				label: t("orchPlannerLabel"),
				value: formatRoleValue(planner),
				items: plannerItems,
				selected: plannerItems.some((item) => item.id === planner.id && item.kind === (planner.external ? "external" : "native")) ? planner.id : null,
				disabled: planner.busy,
				searchable: plannerItems.length >= 8
			}];
			if (planner.efforts.length) rows.push({
				id: "planner-effort",
				label: t("orchPlannerEffort"),
				value: planner.effortLabel ?? planner.efforts[0].label,
				items: planner.efforts,
				selected: planner.selectedEffort,
				disabled: planner.busy,
				searchable: false
			});
			if (planner.speedModes.length) rows.push({
				id: "planner-speed",
				label: t("orchPlannerSpeed"),
				value: speedModeLabel(planner.speedMode, t),
				items: buildSpeedItems(planner.speedModes, t),
				selected: planner.speedMode,
				disabled: planner.busy,
				searchable: false
			});
			rows.push({
				id: "executor-model",
				label: t("orchExecutorLabel"),
				value: formatRoleValue(executor),
				items: executorItems,
				allItems: allExecutorItems,
				selected: executor.id,
				disabled: orchState.saving === true,
				searchable: executorItems.length >= 8
			});
			if (executor.efforts.length) rows.push({
				id: "executor-effort",
				label: t("orchExecutorEffort"),
				value: executor.effortLabel ?? executor.efforts[0].label,
				items: executor.efforts,
				selected: executor.selectedEffort,
				disabled: orchState.saving === true,
				searchable: false
			});
			if (executor.speedModes.length) rows.push({
				id: "executor-speed",
				label: t("orchExecutorSpeed"),
				value: speedModeLabel(executor.speedMode, t),
				items: buildSpeedItems(executor.speedModes, t),
				selected: executor.speedMode,
				disabled: orchState.saving === true,
				searchable: false
			});
			return rows;
		}
		function showTeam(members = []) {
			return members.length > 1 || members.length === 1 && (members[0].id !== 'main' || members[0].name !== '默认' || text(members[0].duty) || !!members[0].tags?.length);
		}
		function capsuleTriggerText({ orchState, directoryState, t }) {
			const planner = activePlannerInfo(orchState, directoryState, t);
			const executor = activeExecutorInfo(orchState, t);
			const pName = planner.speedLabel ? `${planner.label} ⚡${planner.speedLabel}` : planner.label;
			const members = orchState.executors;
			const eName = showTeam(members) ? members.length > 1 ? fill(t('orchTeamCount'), { n: members.length }) : members[0].name
				: executor.speedLabel ? `${executor.label} ⚡${executor.speedLabel}` : executor.label;
			return `${fill(t("orchPlannerSummary"), { model: pName })} · ${fill(t("orchExecutorSummary"), { model: eName })}`;
		}
		function formatClock(ms) {
			if (!Number.isSafeInteger(ms) || ms <= 0) return "";
			try {
				const d = new Date(ms);
				return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:${String(d.getSeconds()).padStart(2, "0")}`;
			} catch {
				return "";
			}
		}
		function OrchTokenChart({ series, plannerTotal, executorTotal, t }) {
			const pts = Array.isArray(series) ? series : [];
			const compact = new Intl.NumberFormat(void 0, { notation: "compact", maximumFractionDigits: 1 });
			const full = new Intl.NumberFormat();
			const combined = (plannerTotal ?? 0) + (executorTotal ?? 0);
			const fmtCompact = (n) => Number.isFinite(n) && n > 0 ? compact.format(n) : "0";
			const fmtFull = (n) => Number.isFinite(n) ? full.format(Math.round(n)) : "0";
			if (!pts.length) {
				return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: "dshOrchChartEmpty",
					children: t("orchUsageCurveEmpty")
				});
			}
			const W = 280, H = 84, padL = 6, padR = 6, padT = 10, padB = 16;
			const plotW = W - padL - padR, plotH = H - padT - padB;
			const maxVal = Math.max(1, ...pts.map((p) => Math.max(p.planner, p.executor, p.total ?? 0)));
			const normalized = pts.length === 1 ? [{ at: pts[0].at, planner: 0, executor: 0, total: 0 }, pts[0]] : pts;
			const xAt = (i) => padL + (normalized.length > 1 ? i / (normalized.length - 1) * plotW : plotW);
			const yAt = (v) => padT + plotH - Math.max(0, Math.min(1, v / maxVal)) * plotH;
			const lineFor = (key) => normalized.map((p, i) => `${xAt(i).toFixed(1)},${yAt(p[key]).toFixed(1)}`).join(" ");
			const areaFor = (key) => `${padL},${(padT + plotH).toFixed(1)} ${lineFor(key)} ${xAt(normalized.length - 1).toFixed(1)},${(padT + plotH).toFixed(1)}`;
			const last = normalized[normalized.length - 1];
			const startClock = formatClock(pts[0]?.at);
			const endClock = formatClock(pts[pts.length - 1]?.at);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "dshOrchChartBox",
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "dshOrchChartLegend",
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
								className: "dshOrchChartLegendItem",
								title: `${t("orchUsageTotal")}: ${fmtFull(combined)}`,
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: "dshOrchChartDot dshOrchDotTotal" }), `${t("orchUsageTotal")} ${fmtCompact(combined)}`]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
								className: "dshOrchChartLegendItem",
								title: `${t("orchPlanner")}: ${fmtFull(plannerTotal ?? 0)}`,
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: "dshOrchChartDot dshOrchDotPlanner" }), `${t("orchPlanner")} ${fmtCompact(plannerTotal ?? 0)}`]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
								className: "dshOrchChartLegendItem",
								title: `${t("orchExecutor")}: ${fmtFull(executorTotal ?? 0)}`,
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: "dshOrchChartDot dshOrchDotExecutor" }), `${t("orchExecutor")} ${fmtCompact(executorTotal ?? 0)}`]
							})
						]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("svg", {
						className: "dshOrchChartSvg",
						viewBox: `0 0 ${W} ${H}`,
						role: "img",
						"aria-label": t("orchUsageTitle"),
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("line", { x1: padL, y1: padT, x2: W - padR, y2: padT, className: "dshOrchChartGrid" }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("line", { x1: padL, y1: padT + plotH / 2, x2: W - padR, y2: padT + plotH / 2, className: "dshOrchChartGrid" }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("line", { x1: padL, y1: padT + plotH, x2: W - padR, y2: padT + plotH, className: "dshOrchChartAxis" }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("polygon", { points: areaFor("planner"), className: "dshOrchChartAreaPlanner" }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("polygon", { points: areaFor("executor"), className: "dshOrchChartAreaExecutor" }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("polyline", { points: lineFor("total"), className: "dshOrchChartLineTotal" }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("polyline", { points: lineFor("planner"), className: "dshOrchChartLinePlanner" }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("polyline", { points: lineFor("executor"), className: "dshOrchChartLineExecutor" }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("circle", { cx: xAt(normalized.length - 1), cy: yAt(last.planner), r: 2.6, className: "dshOrchChartPointPlanner" }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("circle", { cx: xAt(normalized.length - 1), cy: yAt(last.executor), r: 2.6, className: "dshOrchChartPointExecutor" }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("text", { x: padL + 2, y: padT + 9, className: "dshOrchChartTick", children: fmtCompact(maxVal) }),
							startClock && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("text", { x: padL, y: H - 2, className: "dshOrchChartTick", children: startClock }),
							endClock && endClock !== startClock && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("text", { x: W - padR, y: H - 2, textAnchor: "end", className: "dshOrchChartTick", children: endClock })
						]
					})
				]
			});
		}
		function OrchPoolEditor({ role, state, availableItems, activeId, disabled, expanded, onToggle, onSave, onReset, t }) {
			const poolState = state.pools?.[role] ?? { entries: [], scope: "global" };
			const globalEntries = state.globalPools?.[role] ?? [];
			const healthMap = state.routeHealth?.[role] ?? {};
			const failover = state.failover?.[role] ?? null;
			const [editScope, setEditScope] = (0, react.useState)(poolState.scope);
			const [adding, setAdding] = (0, react.useState)(false);
			const [addQuery, setAddQuery] = (0, react.useState)("");
			(0, react.useEffect)(() => {
				setEditScope(poolState.scope);
			}, [poolState.scope]);
			const entries = editScope === "global" ? globalEntries : poolState.scope === "session" ? poolState.entries : globalEntries;
			const labelOf = (id) => availableItems.find((item) => item.id === id)?.label ?? executorRoute(id).model ?? id;
			const now = Date.now();
			const healthBadge = (id) => {
				const h = healthMap[id];
				if (!h) return null;
				if (h.status === "blocked") return { text: t("orchPoolHealthBlocked"), tone: "error" };
				if (h.status === "disabled") return { text: t("orchPoolHealthDisabled"), tone: "error" };
				if (h.status === "cooldown" && h.until > now) return { text: t("orchPoolHealthCooldown"), tone: "warn" };
				return null;
			};
			const hasIssues = Boolean(failover) || Object.keys(healthMap).some((id) => healthBadge(id) !== null);
			const countText = poolState.entries.length ? fill(t("orchPoolCount"), { n: poolState.entries.length }) : t("orchPoolEmpty");
			const summaryValue = `${countText}${hasIssues ? " ⚠" : ""}`;
			const candidatesToAdd = availableItems.filter((item) => !entries.some((e) => e.id === item.id));
			const q = addQuery.trim().toLowerCase();
			const filteredAdd = q ? candidatesToAdd.filter((it) => `${it.label} ${it.providerName ?? ""} ${it.id}`.toLowerCase().includes(q)) : candidatesToAdd;
			const move = (index, delta) => {
				const target = index + delta;
				if (target < 0 || target >= entries.length) return;
				const next = [...entries];
				const [moved] = next.splice(index, 1);
				next.splice(target, 0, moved);
				onSave(role, editScope, next);
			};
			const remove = (index) => {
				const next = entries.filter((_, i) => i !== index);
				onSave(role, editScope, next);
			};
			const append = (id) => {
				const next = [...entries, { id }];
				setAdding(false);
				setAddQuery("");
				onSave(role, editScope, next);
			};
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "dshOrchSeatGroup",
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
						type: "button",
						className: "dshOrchSeatRow",
						disabled,
						"aria-expanded": expanded,
						"data-active": expanded ? "" : void 0,
						onClick: onToggle,
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: "dshOrchSeatRowLabel", children: role === "planner" ? t("orchPlannerPool") : t("orchExecutorPool") }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: "dshOrchSeatRowValue", children: summaryValue }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: "dshOrchSeatRowArrow", "aria-hidden": "true", children: expanded ? "▴" : "▾" })
						]
					}),
					expanded && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: "dshOrchPoolBody",
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "dshOrchPoolScopeRow",
								children: [
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
										type: "button",
										className: "dshOrchPoolChip",
										"data-active": editScope === "global" ? "" : void 0,
										disabled,
										onClick: () => setEditScope("global"),
										children: t("orchPoolGlobal")
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
										type: "button",
										className: "dshOrchPoolChip",
										"data-active": editScope === "session" ? "" : void 0,
										disabled,
										onClick: () => setEditScope("session"),
										children: t("orchPoolSession")
									}),
									poolState.scope === "session" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
										type: "button",
										className: "dshOrchPoolChip",
										disabled,
										onClick: () => onSave(role, "session", null),
										children: t("orchPoolUseGlobal")
									})
								]
							}),
							failover && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
								className: "dshOrchPoolBanner",
								children: failover.to ? fill(t("orchPoolFailoverNote"), {
									from: labelOf(failover.from),
									to: labelOf(failover.to),
									reason: failover.failureKind ?? "error"
								}) : fill(t("orchPoolExhaustedNote"), { reason: failover.failureKind ?? "pool_exhausted" })
							}),
							entries.map((entry, idx) => {
								const badge = healthBadge(entry.id);
								const isCurrent = entry.id === activeId;
								return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
									className: "dshOrchPoolItem",
									children: [
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: "dshOrchPoolIndex", children: `${idx + 1}.` }),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: "dshOrchPoolName", title: entry.id, children: labelOf(entry.id) }),
										isCurrent && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: "dshOrchPoolTag", "data-tone": "ok", children: t("orchPoolActiveTag") }),
										badge && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: "dshOrchPoolTag", "data-tone": badge.tone, children: badge.text }),
										/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
											className: "dshOrchPoolBtns",
											children: [
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", { type: "button", className: "dshOrchPoolMiniBtn", disabled: disabled || idx === 0, title: t("orchPoolMoveUp"), onClick: () => move(idx, -1), children: "↑" }),
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", { type: "button", className: "dshOrchPoolMiniBtn", disabled: disabled || idx === entries.length - 1, title: t("orchPoolMoveDown"), onClick: () => move(idx, 1), children: "↓" }),
												/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", { type: "button", className: "dshOrchPoolMiniBtn", disabled, title: t("orchPoolRemove"), onClick: () => remove(idx), children: "×" })
											]
										})
									]
								}, entry.id);
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "dshOrchPoolFooter",
								children: [
									candidatesToAdd.length > 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
										type: "button",
										className: "dshOrchPoolChip",
										disabled,
										onClick: () => {
											setAdding((v) => !v);
											setAddQuery("");
										},
										children: t("orchPoolAdd")
									}),
									hasIssues && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
										type: "button",
										className: "dshOrchPoolChip",
										disabled,
										onClick: () => onReset(role, { restorePrimary: true }),
										children: t("orchPoolRestore")
									})
								]
							}),
							adding && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "dshOrchSeatOptions",
								children: [
									candidatesToAdd.length > 6 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("input", {
										className: "dshOrchSeatSearch",
										type: "search",
										value: addQuery,
										onChange: (e) => setAddQuery(e.target.value),
										placeholder: t("modelSearch")
									}),
									filteredAdd.map((item) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
										type: "button",
										className: "dshOrchSeatOption",
										disabled,
										onClick: () => append(item.id),
										children: [
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: "dshOrchSeatOptionName", children: item.label }),
											item.providerName && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: "dshOrchSeatOptionMeta", children: item.providerName })
										]
									}, item.id))
								]
							})
						]
					})
				]
			});
		}
		//#endregion
		//#region src/client/executor-roster.jsx
		function teamPayload(action, member, fields = {}) {
			const name = fields.name?.trim(), duty = fields.duty?.trim();
			if (action === 'add') return { action, name, ...(duty ? { duty } : {}), ...(fields.model ? { model: fields.model } : {}),
				...(fields.effort ? { reasoningEffort: fields.effort } : {}) };
			const target = { action, executor: member.id };
			if (action === 'stop') return { ...target, childId: member.childId };
			if (action === 'rename') return { ...target, name };
			if (action === 'select') return { ...target, model: fields.model, ...(fields.effort !== undefined ? { reasoningEffort: fields.effort || null } : {}) };
			return target;
		}
		function teamEfforts(model, groups, controls) {
			if (!model) return [];
			const directory = groups?.find(g => g.id === model.provider)?.models?.find(m => m.id === model.model);
			const active = controls?.provider === model.provider && controls?.model === model.model ? controls : null;
			const efforts = model.reasoning?.efforts ?? directory?.reasoning?.efforts ?? active?.efforts ?? [];
			return efforts.map(e => typeof e === 'string' ? { id: e, name: active?.effortNames?.[e] ?? e } : e).filter(e => text(e?.id));
		}
		// Same expandable seat rows as 1:1, but choices stay in the editor until confirmation.
		function TeamPicker({ kind, label, items, value, fallback, expanded, expand, choose, disabled, t }) {
			const [query, search] = react.useState('');
			const trigger = react.useRef(null), options = react.useRef(null);
			const selected = items.find(item => item.id === value);
			const searchable = kind === 'model' || items.length >= 8;
			const q = query.trim().toLowerCase();
			const results = q ? items.filter(item => [item.label, item.providerName, item.id].join(' ').toLowerCase().includes(q)) : items;
			const current = results.includes(selected) ? selected : results[0];
			const close = () => { expand(null); trigger.current?.focus(); };
			const pick = item => { choose(item.id); close(); };
			react.useEffect(() => {
				if (!expanded) { search(''); return; }
				const list = options.current;
				(list?.querySelector('input') ?? list?.querySelector('[tabindex="0"]'))?.focus();
			}, [expanded]);
			function navigate(e) {
				if (e.nativeEvent?.isComposing || e.keyCode === 229) return;
				if (e.key === 'Escape' && expanded) { e.stopPropagation(); e.preventDefault(); close(); return; }
				const input = e.target.tagName === 'INPUT';
				if (input && chatEnter(e)) { e.preventDefault(); if (results.length) pick(q ? results[0] : current); return; }
				if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && (input || !['Home', 'End'].includes(e.key))) return;
				e.preventDefault();
				if (!expanded) { expand(kind); return; }
				const buttons = Array.from(options.current.querySelectorAll('button:not(:disabled)'));
				const index = buttons.indexOf(e.target);
				if (e.key === 'ArrowUp' && index === 0 && searchable) { options.current.querySelector('input')?.focus(); return; }
				const next = e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1 : e.key === 'ArrowDown' ? index + 1 : index < 0 ? buttons.length - 1 : index - 1;
				buttons[next]?.focus();
			}
			const display = selected ? [selected.label, selected.providerName].filter(Boolean).join(' · ') : fallback;
			return el('div', { className: 'dshOrchTeamPicker', 'data-picker': kind, onKeyDown: navigate },
				el('button', { type: 'button', ref: trigger, className: 'dshOrchSeatRow', disabled, 'aria-expanded': expanded,
					'data-active': expanded ? '' : undefined, onClick: () => expand(expanded ? null : kind) },
					el('span', { className: 'dshOrchSeatRowLabel' }, label),
					el('span', { className: 'dshOrchSeatRowValue', title: display }, display),
					el('span', { className: 'dshOrchSeatRowArrow', 'aria-hidden': true }, expanded ? '▴' : '▾')),
				expanded && el('div', { className: 'dshOrchSeatOptions', ref: options, role: 'group', 'aria-label': label },
					searchable && react_jsx_runtime.jsx('input', { type: 'search', className: 'dshOrchSeatSearch', disabled, value: query,
						placeholder: kind === 'model' ? t('modelSearch') : label, 'aria-label': kind === 'model' ? t('modelSearch') : label,
						onChange: e => search(e.target.value) }),
					!results.length && el('span', { className: 'dshOrchSeatNote', role: 'status' }, `${label} · 0`),
					el('div', { className: 'dshOrchTeamChoices' }, results.map(item => react_jsx_runtime.jsxs('button', {
						type: 'button', className: 'dshOrchSeatOption', disabled, tabIndex: current === item ? 0 : -1,
						'data-selected': selected === item ? '' : undefined, 'aria-pressed': selected === item, onClick: () => pick(item),
						children: [el('span', { className: 'dshOrchSeatOptionName' }, item.label),
							item.providerName && el('span', { className: 'dshOrchSeatOptionMeta' }, item.providerName),
							selected === item && el('span', { 'aria-hidden': true }, '✓')]
					}, item.id)))));
		}
		function TeamEditor({ member, action, onSave, cancel, disabled, t, models, groups, controls, primary }) {
			const [name, setName] = react.useState(member?.name ?? '');
			const [duty, setDuty] = react.useState('');
			const [model, setModel] = react.useState(member?.selection ?? '');
			const [effort, setEffort] = react.useState(member?.options?.reasoningEffort ?? '');
			const [expanded, expand] = react.useState(null);
			const adding = action === 'add';
			const selected = models.find(m => m.id === (adding && !model ? primary : model));
			const efforts = adding || action === 'select' ? teamEfforts(selected, groups, controls) : [];
			const modelItems = models.map(m => ({ id: m.id, label: m.name ?? m.model, providerName: m.providerName ?? m.provider }));
			if (adding) modelItems.unshift({ id: '', label: t('orchTeamInherit') });
			const effortItems = [{ id: '', label: t('orchInherit') }, ...efforts.map(e => ({ id: e.id, label: e.name ?? e.id }))];
			const picker = (kind, key, items, value, choose, fallback) => react_jsx_runtime.jsx(TeamPicker, {
				kind, label: t(key), items, value, choose, fallback, expanded: expanded === kind, expand, disabled, t
			}, kind);
			const chooseName = action === 'rename' || action === 'add';
			const submit = () => onSave(teamPayload(action, member, { name, duty, model, effort: efforts.length > 0 ? effort : undefined }));
			const invalid = disabled || chooseName && (!name.trim() || name.trim() === member?.name)
				|| action === 'remove' && (member.busy || member.id === 'main') || (action === 'select' || adding && model) && !selected
				|| efforts.length > 0 && !effortItems.some(item => item.id === effort);
			const input = (key, value, change, maxLength) => react_jsx_runtime.jsx('input', { className: 'dshOrchInput',
				'aria-label': t(key), placeholder: t(key), value, maxLength, disabled, onChange: e => change(e.target.value),
				onKeyDown: e => { if (chatEnter(e)) { e.preventDefault(); if (!invalid) submit(); } } });
			return el('div', { className: 'dshOrchSeatConfirm' },
				action === 'remove' && el('span', null, fill(t('orchTeamConfirm'), { name: member.name })),
				chooseName && input('orchTeamName', name, setName, 40),
				action === 'add' && input('orchTeamDuty', duty, setDuty, 300),
				(action === 'select' || adding) && picker('model', 'orchExecutorLabel', modelItems, model, id => {
					if (id !== model) { setModel(id); setEffort(''); }
				}, member?.model || t('orchChooseExecutor')),
				efforts.length > 0 && picker('effort', 'orchExecutorEffort', effortItems, effort, setEffort, effort),
				el('div', { className: 'dshOrchSeatConfirmActions' },
					el('button', { type: 'button', className: 'dshOrchButton', onClick: cancel, disabled }, t('orchTeamCancel')),
					el('button', { type: 'button', className: 'dshOrchButton', 'data-danger': action === 'remove' || undefined,
						onClick: submit, disabled: invalid }, t(action === 'remove' ? 'orchTeamRemove' : action === 'add' ? 'orchTeamAdd' : 'orchTeamApply'))));
		}
		// Stable across slots and historical events; never use roster index as identity.
		function executorAvatar(name) {
			const label=String(name||'').trim(), words=label.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
			const initials=words.length>1 ? Array.from(words[0])[0]+Array.from(words[1])[0] : Array.from(words[0]||label||'?').slice(0,2).join('');
			let hash=0;
			for (const ch of label.toLowerCase()) hash=(Math.imul(hash,31)+ch.codePointAt(0))>>>0;
			const colors=['#536fc6','#178193','#3f967b','#9e665e','#b65d88','#4073db','#a57244','#5767ad','#bd5075','#128a79','#bd7517','#824bd5','#15819d','#934eb8','#5e8b39','#516ea7'];
			return el('span',{className:'dshOrchAvatar','aria-hidden':true,style:{'--orch-person':colors[(hash>>>7)%colors.length]}},initials.toUpperCase());
		}
		function shortModel(label) {
			const full=String(label||'').trim(), name=full.split('/').pop()||full;
			return name.replace(/^gemini-(\d+(?:\.\d+)?)-([a-z]+)/i,(_,n,k)=>'Gemini '+n+' '+k[0].toUpperCase()+k.slice(1))
				.replace(/^deepseek-v([\d.]+)-(flash|pro)$/i,(_,n,k)=>'DeepSeek V'+n+' '+k[0].toUpperCase()+k.slice(1));
		}
		function BoardView(props) {
			const preset = props.useProjection?.('agentPreset');
			if (!props.available || !props.store?.board || !props.childView && preset && preset !== ORCH_PRESET)
				return el('div', { className: 'dshOrchBoardEmpty' }, props.t('orchBoardHint'));
			return react_jsx_runtime.jsx(ExecutorBoard, props, props.sessionId);
		}
		function Timeline({board,members,version,t}) {
			const [chosen,choose]=react.useState('');
			const filter=members.some(m=>m.id===chosen) ? chosen : '';
			return el('section',{className:'dshOrchTimeline','aria-label':t('orchTimeline')},
				el('div',{className:'dshOrchTimelineHead'},el('strong',null,t('orchTimeline')),
					members.length>1 && el('div',{className:'dshOrchFilters'},[{id:'',name:t('orchAllMembers')},...members].map(m=>
						react_jsx_runtime.jsx('button',{type:'button','aria-pressed':filter===m.id,onClick:()=>choose(m.id),children:m.name},m.id)))),
				version===0 ? el('p',{className:'dshOrchBoardMeta'},t('orchNoEvents')) : react_jsx_runtime.jsx(TimelineRows,{board,filter,version,t},filter));
		}
		function timelineRow(item,t) {
			const previous=item.before, renamed=previous && previous.task!==item.task;
			const [status,tone]=item.kind==='change' ? [renamed?'orchRetitled':'orchRelabeled','purple'] : item.kind==='start' ? ['orchStarted','blue'] : memberStates[item.status] ?? memberStates.error;
			const date=new Date(item.at), clock=formatClock(item.at);
			const oldTags=previous?.tags??[];
			const changed=item.kind==='change' && (renamed && previous.task || oldTags.length);
			const chip=(tag,del)=>react_jsx_runtime.jsx(del?'del':'span',{className:'dshOrchTag','data-tone':tag.color,children:tag.text},String(del)+tag.text);
			return react_jsx_runtime.jsxs('li',{className:'dshOrchEvent','data-tone':tone,'data-kind':item.kind,children:[
				el('time',{dateTime:date.toISOString(),title:date.toLocaleString()},clock),
				el('div',{className:'dshOrchEventBody'},executorAvatar(item.name),el('strong',null,item.name),el('span',{className:'dshOrchAction'},t(status)),
					(item.task || renamed) && el('span',{className:'dshOrchEventTask'},item.task || t('orchCleared')),
					item.kind==='finish' && Number.isFinite(item.startedAt) && el('span',{className:'dshOrchBoardMeta'},`${Math.max(0,item.at-item.startedAt)/1000 < 1 ? '<1' : Math.round((item.at-item.startedAt)/1000)} s`),
					item.kind==='change' && item.tags.length>0 && el('div',{className:'dshOrchTags'},item.tags.map(tag=>chip(tag,false))),
					oldTags.length>0 && !item.tags.length && el('span',{className:'dshOrchBoardMeta'},t('orchCleared')),
					!!changed && el('details',{className:'dshOrchEarlier'},
						el('summary',null,el('span',null,t('orchEarlier')),el('span',null,t('orchHideEarlier'))),
						renamed && previous.task && el('div',null,t('orchOldTask'),'　',el('del',null,previous.task)),
						oldTags.length>0 && el('div',{className:'dshOrchTags'},t('orchOldTags'),oldTags.map(tag=>chip(tag,!item.tags.some(cur=>cur.text===tag.text && cur.color===tag.color))))))
			]},item.seq);
		}
		function TimelineRows({board,filter,version,t}) {
			const [page,setPage]=react.useState(null), [cursor,setCursor]=react.useState(null), [retry,reload]=react.useState(0);
			const [error,fail]=react.useState(false), [pending,setPending]=react.useState(false);
			const lastVersion=react.useRef(version);
			react.useEffect(()=>{
				const control=new AbortController(), before=lastVersion.current===version ? cursor : null;
				lastVersion.current=version;
				setPending(true);fail(false);
				board.timeline(filter,before,control.signal).then(next=>{
					if (control.signal.aborted) return;
					setPage(old=>{
						if (!old?.items.length || !next.items.length && !before) return next;
						if (before) return {...next,items:[...old.items,...next.items.filter(e=>e.seq<old.items.at(-1).seq)]};
						if (!next.items.some(e=>e.seq===old.items[0].seq)) return next;
						return {...old,items:[...next.items.filter(e=>e.seq>old.items[0].seq),...old.items].slice(0,1000)};
					});
				}).catch(()=>{if(!control.signal.aborted)fail(true)}).finally(()=>{if(!control.signal.aborted)setPending(false)});
				return ()=>control.abort();
			},[board,filter,version,cursor,retry]);
			return el('div',{'aria-busy':pending},
				page?.items.length ? el('ol',null,page.items.flatMap((item,i,items)=>{
					const day=new Date(item.at), row=timelineRow(item,t);
					if (i && new Date(items[i-1].at).toDateString()===day.toDateString()) return [row];
					return [react_jsx_runtime.jsx('li',{className:'dshOrchDay',children:day.toLocaleDateString(undefined,{year:'numeric',month:'short',day:'numeric'})},'day:'+item.seq),row];
				})) : !error && el('p',{className:'dshOrchBoardMeta'},t(page?'orchNoEvents':'orchBoardLoading')),
				error && el('button',{className:'dshOrchButton',type:'button',onClick:()=>reload(v=>v+1)},t('orchCardOffline')+' · '+t('orchAgain')),
				!!page?.before && !error && el('button',{className:'dshOrchButton',type:'button',disabled:pending,onClick:()=>{setCursor(page.before);reload(v=>v+1)}},t('orchMoreEvents')));
		}
		function BoardSettings({store,state,t,sessionId,modelDirectories,openChat}) {
			const dir=findModelDirectory(modelDirectories,sessionId);
			const native=react.useMemo(()=>bindModelDirectory(dir),[dir]);
			const directory=react.useSyncExternalStore(native.subscribe,native.getSnapshot,native.getServerSnapshot);
			react.useEffect(()=>{native.load();store.refresh?.(true,true)},[native,store]);
			return react_jsx_runtime.jsx(TeamRoster,{state,t,store,groups:directory?.groups,wide:true,openChat});
		}
		// The planner can be idle between dispatch and delivery. Keep the shared
		// board live even with the picker closed; never take over the composer.
		function workSummary({ members, stale }, t, compact) {
			const working = members.filter(m => m.busy || m.status === 'running');
			const review = members.filter(m => m.unread && !m.busy && m.status !== 'running');
			if (!working.length && !review.length) return null;
			const parts = [];
			if (working.length) parts.push(members.length === 1 ? t('orchWorkingSolo') : fill(t('orchWorkingCount'), { n: working.length }));
			if (review.length) parts.push(members.length === 1 ? t('orchReviewSolo') : fill(t('orchReviewCount'), { n: review.length }));
			const label = stale ? t('orchCardOffline') : parts.join(' · ');
			return el('span', { className: 'dshOrchWorkSummary', role: 'status', 'aria-atomic': true,
				'data-phase': stale ? 'offline' : working.length ? 'running' : 'review',
				title: compact && !stale ? label + ' · ' + t('orchWorkHint') : label }, label);
		}
		function WorkBadge({ board, t }) {
			return workSummary(react.useSyncExternalStore(board.subscribe, board.getSnapshot, board.getSnapshot), t, true);
		}
		function ExecutorBoard({ t, store, openChat, sessionId, modelDirectories }) {
			const {board}=store;
			const state=react.useSyncExternalStore(store.subscribe,store.getSnapshot,store.getSnapshot);
			const [manage,setManage]=react.useState(false);
			const layoutKey='dsh-orch-mode:board-layout';
			const [layout,selectLayout]=react.useState(()=>{
				try { if (localStorage.getItem(layoutKey)==='list') return 'list'; } catch {}
				return 'cards';
			});
			const root=react.useRef(null);
			function switchView(next) {
				setManage(false); selectLayout(next);
				if(root.current) root.current.scrollTop=0;
				try { localStorage.setItem(layoutKey,next); } catch {}
			}
			const { members, stale, version } = react.useSyncExternalStore(board.subscribe, board.getSnapshot, board.getSnapshot);
			react.useEffect(()=>{
				if(!members?.length || !root.current) return;
				const frame=requestAnimationFrame(()=>root.current?.scrollIntoView({block:'start',inline:'nearest'}));
				return ()=>cancelAnimationFrame(frame);
			},[!!members?.length,manage]);
			if (!members.length) return el('div', { className: 'dshOrchBoardEmpty', role: 'status' }, t(stale ? 'orchCardOffline' : 'orchBoardLoading'));
			const card = m => {
				const [label, tone] = memberStates[m.status];
				const when = formatClock(m.status === 'running' ? m.startedAt : m.finishedAt);
				const details=state.executors?.find(item=>item.id===m.id);
				const used=details?.usage;
				const tokens=used && ['uncachedInput','cacheRead','cacheWrite','output'].reduce((sum,k)=>sum+(used[k]??0),0);
				const meta=[m.model,details?.options?.reasoningEffort,tokens>0 && cardNumber.format(tokens)+' tok'].filter(Boolean).join(' · ');
				const action = m.childId ? fill(t('orchTeamOpen'), { name: m.name }) : t('orchNoChat');
				return react_jsx_runtime.jsxs('button', {
					type: 'button', className: 'dshOrchBoardCard', 'data-executor': m.id, 'data-status': m.status,
					title: [action,m.duty].filter(Boolean).join('\n'), disabled: !m.childId, onClick: () => openChat(m.childId, m.name),
					children: [
						el('span', { className: 'dshOrchIdentity' }, executorAvatar(m.name),el('strong', null, m.name),
							el('span', { className: 'dshOrchStatus', 'data-tone': tone }, t(label))),
						el('span',{className:'dshOrchAssignment'},
							m.task && el('strong',{className:'dshOrchTask'},el('small',null,t(m.busy && m.startedAt?'orchCurrent':'orchLatest')),m.task),
							m.tags.length > 0 && el('span', { className: 'dshOrchTags' }, m.tags.map(({ text, color }, i) =>
								react_jsx_runtime.jsx('span', { className: 'dshOrchTag', 'data-tone': color, children: text }, i))),
							!!m.unread && el('span', { className: 'dshOrchFlag' }, t('orchUnread')),
							!!m.intervened && el('span', { className: 'dshOrchFlag' }, t('orchIntervened'))),
						el('span', { className: 'dshOrchBoardFoot' },
							m.model && el('span', { className: 'dshOrchBoardMeta',title:meta }, shortModel(m.model)),
							el('span',{className:'dshOrchWhen'},when), el('span', { className: 'dshOrchBoardLink', 'aria-label': action }, m.childId ? t('orchDmLabel') + ' ↗' : action))
					]
				}, m.id);
			};
			const view=layout==='list'?'list':'cards';
			const nextView=view==='list'?'cards':'list', switchLabel=t(view==='list'?'orchCardsView':'orchRowsView');
			return el('section', { ref:root,className: 'dshOrchBoard', 'aria-label': t('orchBoard'),'data-layout':view },
				el('div', { className: 'dshOrchBoardHead' }, fill(t('orchTeamCount'), { n: members.length }),
					stale ? el('span', { role: 'status' }, t('orchCardOffline')) : workSummary({members, stale}, t),
					!manage && el('button',{type:'button',className:'dshOrchLayoutToggle',title:switchLabel,'aria-label':switchLabel,onClick:()=>switchView(nextView)},
						el('svg',{width:16,height:16,viewBox:'0 0 20 20',fill:'none',stroke:'currentColor',strokeWidth:1.5,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},
							el('path',{d:nextView==='list'?'M3 5h1m3 0h10M3 10h1m3 0h10M3 15h1m3 0h10':'M3 3h5v5H3zM12 3h5v5h-5zM3 12h5v5H3zM12 12h5v5h-5z'}))),
					state.enabled && el('button',{type:'button',className:'dshOrchButton dshOrchManageToggle','aria-pressed':manage,onClick:()=>setManage(v=>!v)},t(manage?'orchOverview':'orchManage'))),
				manage && state.enabled ? el('div',{className:'dshOrchSettingsPage'},react_jsx_runtime.jsx(BoardSettings,{store,state,t,sessionId,modelDirectories,openChat})) : el('div', { className: 'dshOrchBoardGrid' },
					view==='list' && el('div',{className:'dshOrchListLabels'},el('span',null,t('orchMemberModel')),el('span',null,t('orchTaskTags')),el('span',null,t('orchStatusUpdated'))),members.map(card)),
				!manage && Number.isSafeInteger(version) && react_jsx_runtime.jsx(Timeline,{board,members,version,t}));
		}
		function seatIcon(name) {
			const paths = {
				planner:'M12 2 22 8 12 14 2 8Z M2 12l10 6 10-6 M2 16l10 6 10-6',
				executor:'M14 20v-2a6 5 0 0 0-12 0v2M12 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M16 4q6 3 0 7M18 14q4 1 4 6',
				settings:'M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
				chat:'M4 4h16v13H9l-5 4zM8 9h8M8 13h5', edit:'M4 16 16 4l4 4L8 20H4zM14 6l4 4', down:'m6 9 6 6 6-6',
				remove:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7', search:'M18 10a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0m-2 6 5 5',
			};
			return el('svg',{width:16,height:16,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:1.7,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},el('path',{d:paths[name]}));
		}
		function TeamRoster({ t, state, store, groups, wide, openChat, quick = false }) {
			const [manage,setManage] = react.useState(false), [detail,setDetail] = react.useState(null);
			const table = !!wide || manage || !quick;
			const [editing, edit] = react.useState(null), [error, fail] = react.useState(null);
			const [pending, pendingSet] = react.useState(false), active = react.useRef(false);
			const members = state.executors, team = wide || quick || showTeam(members), disabled = pending || state.saving || state.error;
			const allModels = state.models.filter(m => !m.external && m.roles.includes('executor'));
			const poolEntries = Array.isArray(state.pools?.executor?.entries) ? state.pools.executor.entries : [];
			const models = poolEntries.length ? poolEntries.map(entry => allModels.find(m => m.id === entry.id)).filter(Boolean) : allModels;
			react.useEffect(() => store.board?.subscribe(() => {}), [store]);
			function choose(action, member) {
				fail(null);
				edit(action ? { action, id: member?.id } : null);
			}
			async function save(payload) {
				if (disabled || active.current) return;
				active.current = true;
				pendingSet(true);
				fail(null);
				try {
					const result = await store.team(payload);
					if (result === 'ok') edit(null);
					else fail(result?.error || t(result === 'busy' ? 'orchSettingsBusy' : result === 'stale' ? 'orchResetChanged' : 'orchSettingFailed'));
				} finally { active.current = false; pendingSet(false); }
			}
			const editor = member => editing && editing.id === member?.id && react_jsx_runtime.jsx(TeamEditor, {
				member, action: editing.action, onSave: save, cancel: () => choose(null), disabled, t, models, groups, controls: state.controls.executor,
				primary: members.find(m => m.id === 'main')?.selection ?? state.executor
			}, `${editing.id}:${editing.action}`);
			const action = (member, kind, label, content, title) => el('button', { type: 'button', className: 'dshOrchTeamAction', disabled,
				'data-action':kind, title:title || t(label), 'aria-label': `${t(label)} · ${member.name}`,
				onClick: () => kind === 'stop' ? save(teamPayload(kind, member)) : choose(kind, member) }, content ?? t(label));
			const add = members.length < 12 && editing?.action !== 'add' && el('button', { type:'button', disabled,
				className:'dshOrchSeatRow dshOrchAddMember', onClick:()=>choose('add') }, `＋ ${t('orchTeamAdd')}`);
			const rows = team && members.map(
				m => {
					const model = allModels.find(item => item.id === m.selection)?.name ?? m.model;
					const used = m.usage && (m.usage.uncachedInput ?? 0) + (m.usage.cacheRead ?? 0) + (m.usage.cacheWrite ?? 0) + (m.usage.output ?? 0);
					const title = [model,m.options?.reasoningEffort].filter(Boolean).join(' · ');
					const chat = m.childId ? fill(t('orchTeamOpen'), {name:m.name}) : t('orchNoChat');
					const expanded = detail === m.id;
					return react_jsx_runtime.jsxs('div', { className:'dshOrchMember', 'data-detail':expanded, children: [
						el('div',{className:'dshOrchSeatRecord'},
							el('button',{type:'button',className:'dshOrchMemberName', 'aria-expanded':expanded, onClick:()=>setDetail(expanded?null:m.id)},
								executorAvatar(m.name), el('strong',null,m.name), m.id==='main' && el('small',null,t(table?'orchTeamMain':'orchSeatPrimary'))),
							action(m,'select','orchTeamModel',el('span',{className:'dshOrchMemberModel'}, el('span',null,table ? shortModel(model || t('orchChooseExecutor')) : shortModel(model || t('orchChooseExecutor')).replace(/^DeepSeek V[\d.]+ |^Gemini [\d.]+ /i,'')),seatIcon('down')),title),
							table && el('span',{className:'dshOrchMemberTotal'},used>0?`${cardNumber.format(used)} tok`:'—'),
							el('div',{className:'dshOrchMemberTools'},
								m.busy && m.childId && action(m,'stop','orchChatStop'),
								openChat && el('button',{type:'button',className:'dshOrchTeamAction','data-action':'chat',disabled:!m.childId||pending,title:chat,'aria-label':chat,
									onClick:()=>openChat(m.childId,m.name)},seatIcon('chat'), table && el('span',null,t('orchSeatChat'))),
								table && action(m,'rename','orchTeamRename',seatIcon('edit')),
								table && !m.busy && m.id!=='main' && action(m,'remove','orchTeamRemove',seatIcon('remove')))),
						(m.busy || m.unread) && el('span',{className:'dshOrchSeatNote'},t(m.busy?'orchActRunning':'orchUnread')),
						expanded && el('div',{className:'dshOrchSeatNote'},title, m.duty && el('div',null,m.duty)),
						editor(m)
					] }, m.id);
				});
			return el('div', { className: 'dshOrchSeatGroup dshOrchTeam', 'data-table':table },
				quick && el('div',{className:'dshOrchSeatHeading'},el('strong',null,t(manage?'orchSeatManage':'orchSeatMembers')),el('small',null,members.length),
					el('button',{type:'button',className:'dshOrchTeamAction',onClick:()=>setManage(v=>!v)},t(manage?'orchSeatBack':'orchSeatManage'),manage?' ←':' ↗')),
				wide && add,
				wide && editor(),
				!team && members.filter(m => m.busy || m.unread).map(m => react_jsx_runtime.jsxs('div', {
					className: 'dshOrchWorkRow', children: [
						el('span', null, m.name, ' · ', t(m.busy ? 'orchActRunning' : 'orchUnread')),
						m.busy && m.childId && action(m, 'stop', 'orchChatStop')
					]
				}, m.id)),
				team && el('div',{className:'dshOrchMemberGrid'},
					wide && el('div',{className:'dshOrchSeatRecord dshOrchSeatColumns'},...['orchSeatMembers','orchSeatModel','orchSeatUsage','orchSeatActions'].map(k=>el('span',null,t(k)))),rows),
				!wide && add, !wide && editor(),
				wide && el('div',{className:'dshOrchSeatNote'},t('orchSwitchHint')),
				error && el('div', { className: 'dshOrchSeatError', role: 'alert' }, error));
		}
		//#endregion
		//#region src/client/orch-model-capsule.jsx
		function OrchModelCapsule({ sessionId, t, composer, modelDirectories, available, useProjection, openChat }) {
			const store = composer.forSession(sessionId);
			const state = (0, react.useSyncExternalStore)(store.subscribe, store.getSnapshot, store.getSnapshot);
			const preset = typeof useProjection === "function" ? useProjection("agentPreset") : void 0;
			const orchestrator = typeof useProjection === "function" ? preset === ORCH_PRESET : state?.enabled === true;
			const visible = available !== false && orchestrator;
			const directory = visible ? findModelDirectory(modelDirectories, sessionId) : void 0;
			const native = (0, react.useMemo)(() => bindModelDirectory(directory), [directory]);
			const directoryState = (0, react.useSyncExternalStore)(native.subscribe, native.getSnapshot, native.getServerSnapshot);
			const [open, setOpen] = (0, react.useState)(false);
			const [allModels, setAllModels] = react.useState(false);
			const [expanded, setExpanded] = (0, react.useState)(null);
			const [query, setQuery] = (0, react.useState)("");
			const [saveError, setSaveError] = (0, react.useState)(null);
			const rootRef = (0, react.useRef)(null);
			(0, react.useEffect)(() => {
				store.refresh?.();
			}, [store]);
			(0, react.useEffect)(() => {
				if (visible) native.load();
			}, [visible, native]);
			(0, react.useEffect)(() => {
				if (visible && open) {
					native.load();
					store.refresh?.(true, true);
				}
			}, [
				visible,
				open,
				native,
				store
			]);
			(0, react.useEffect)(() => {
				if (!visible || !open) return void 0;
				const onDown = (e) => {
					if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false);
				};
				const fit = () => {
					const root = rootRef.current;
					if (!root) return;
					const {top,right} = root.getBoundingClientRect();
					root.style.setProperty('--orch-seat-space', Math.max(96,top-18)+'px');
					root.style.setProperty('--orch-seat-adjust', Math.min(Math.max(0, Math.min(open==='executor'?384:338,window.innerWidth-24)+12-right),Math.max(0,window.innerWidth-right-12))+'px');
				};
				fit(); window.addEventListener('resize',fit);
				const onKey = (e) => {
					if (e.key === "Escape") {
						rootRef.current?.querySelector('.dshOrchSeatTrigger[data-active]')?.focus();
						setOpen(false);
					}
				};
				document.addEventListener("pointerdown", onDown);
				document.addEventListener("keydown", onKey);
				return () => {
					document.removeEventListener("pointerdown", onDown);
					document.removeEventListener("keydown", onKey);
					window.removeEventListener('resize',fit);
				};
			}, [visible, open]);
			if (!visible) return null;
			const ready = state?.enabled === true;
			const tr = (key) => typeof t === "function" ? t(key) : key;
			const rows = ready ? buildOrchRoleRows({
				orchState: state,
				directoryState,
				t: tr
			}) : [];
			const planner = ready ? activePlannerInfo(state, directoryState, tr) : null;
			const executor = ready ? activeExecutorInfo(state, tr) : null;
			const label = ready ? capsuleTriggerText({
				orchState: state,
				directoryState,
				t: tr
			}) : tr("orchPlanner");
			function recordVerdict(res, fallbackKey) {
				if (res === "ok" || res === void 0) {
					setSaveError(null);
					return true;
				}
				if (res === "busy") setSaveError(tr("orchSettingsBusy"));
				else if (res === "stale") setSaveError(tr("orchResetChanged"));
				else setSaveError(tr(fallbackKey));
				return false;
			}
			async function pick(row, item) {
				setSaveError(null);
				if (row.id === "planner-model") {
					if (recordVerdict(item.kind === "external" ? await store.selectPlanner({
						enabled: true,
						model: item.id,
						reasoningEffort: item.defaultEffort
					}) : await store.selectPlanner({
						enabled: false,
						provider: item.provider,
						nativeModel: item.model,
						model: item.id
					}), "orchSettingFailed")) setExpanded(null);
					return;
				}
				if (row.id === "planner-effort") {
					if (recordVerdict(await store.selectPlanner(planner.external ? {
						enabled: true,
						...planner.id != null ? { model: planner.id } : {},
						reasoningEffort: item.id
					} : {
						enabled: false,
						provider: planner.provider,
						nativeModel: planner.model,
						reasoningEffort: item.id
					}), "orchSettingFailed")) setExpanded(null);
					return;
				}
				if (row.id === "planner-speed") {
					if (recordVerdict(await store.configure("planner", planner.route, "speedMode", item.id), "orchSettingFailed")) setExpanded(null);
					return;
				}
				if (row.id === "executor-model") {
					if (recordVerdict(await store.select(item.id), "orchSelectFailed")) setExpanded(null);
					return;
				}
				if (row.id === "executor-effort") {
					if (recordVerdict(await store.configure("executor", executor.route, "reasoningEffort", item.id), "orchSettingFailed")) setExpanded(null);
					return;
				}
				if (row.id === "executor-speed") {
					if (recordVerdict(await store.configure("executor", executor.route, "speedMode", item.id), "orchSettingFailed")) setExpanded(null);
				}
			}
			async function savePool(role, scope, entries) {
				setSaveError(null);
				recordVerdict(await store.savePool(role, scope, entries), "orchSettingFailed");
			}
			async function resetPool(role, options) {
				setSaveError(null);
				recordVerdict(await store.resetPoolHealth(role, options), "orchSettingFailed");
			}
			async function switchPolicy(mode) {
				setSaveError(null);
				recordVerdict(await store.setPolicy(mode, "session"), "orchSettingFailed");
			}
			const plannerPoolItems = rows.find((r) => r.id === "planner-model")?.items ?? [];
			const executorRow = rows.find((r) => r.id === "executor-model");
			const executorPoolItems = executorRow?.allItems ?? executorRow?.items ?? [];
			const rawTotalOf = (u) => {
				if (!u || !(u.reported > 0)) return 0;
				return (u.uncachedInput ?? 0) + (u.output ?? 0) + (u.cacheSamples > 0 ? u.cacheRead ?? 0 : 0) + (u.writeSamples > 0 ? u.cacheWrite ?? 0 : 0);
			};
			const errorMessage = saveError || (state.error ? tr("orchReadFailed") : null);
			const team = ready && showTeam(state.executors);
			const settings = ready && open === 'settings';
			const roster = ready && open === 'executor';
			const roleRows = children => roster && team ? el('details',{className:'dshOrchPrimarySettings'},
				el('summary',{title:tr('orchSwitchHint')},tr('orchTeamMain'),' · ',tr('orchSeatModel'),seatIcon('down')),children) : children;
			const trigger = (id, title, caption) => react_jsx_runtime.jsxs('button', {
				type:'button', className:'dshOrchSeatTrigger', 'data-menu':id, title, 'aria-label':title,
				'aria-expanded':open===id, 'data-active':open===id?'':undefined,
				onClick:()=>{ setOpen(v=>v===id?false:id); setExpanded(null); setQuery(''); setAllModels(false); setSaveError(null); },
				children:[seatIcon(id),id==='executor' && store.board && react_jsx_runtime.jsx(WorkBadge,{board:store.board,t:tr},sessionId),
					caption && el('span',{className:'dshOrchSeatText'},caption),caption && el('span',{className:'dshOrchSeatChevron'},seatIcon('down'))]
			},id);
			const goToChat = (childId, identity) => {
				setOpen(false);
				rootRef.current?.querySelector('.dshOrchSeatTrigger')?.focus();
				openChat(childId, identity);
			};
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: "dshOrchModeSeat",
				ref: rootRef,
				children: [trigger('planner',tr('orchPlannerLabel')+' · '+label,shortModel(planner?.label)||tr('orchPlanner')),
					trigger('executor',tr('orchSeatMembers')+' · '+label,tr('orchSeatMembers')+' '+(state.executors?.length??0)),
					trigger('settings',tr('orchSeatSettings')), open && react_jsx_runtime.jsxs('div', {
					className:'dshOrchSeatPopover', 'data-menu':open, role:'group',
					'aria-label':tr(settings?'orchSeatSettings':roster?'orchSeatMembers':'orchPlannerLabel'),
					children: [
						(settings || open==='planner') && el('div',{className:'dshOrchSeatHeading',title:tr('orchSwitchHint')},
							el('strong',null,tr(settings?'orchSeatSettings':'orchPlannerLabel')),el('small',null,tr(settings?'orchSeatSession':'orchSeatNext'))),
						roster && react_jsx_runtime.jsx(TeamRoster, { t: tr, state, store, groups: directoryState?.groups, quick:true, openChat:openChat && goToChat }, sessionId),
						roleRows(rows.filter(row=>row.id.startsWith(open+'-')).map((row) => {
							const primary = row.id==='planner-model';
							const isOpen = expanded === row.id || (primary && !expanded);
							const q = query.trim().toLowerCase();
							const matches = isOpen && q ? row.items.filter((it) => `${it.label} ${it.providerName??''} ${it.detail ?? ''} ${it.id}`.toLowerCase().includes(q)) : row.items;
							const current = primary && matches.find(it=>it.id===row.selected);
							const others = current ? matches.filter(it=>it!==current) : matches;
							const more = primary && !allModels && !q && others.length>5;
							const items = [...(current?[current]:[]), ...(more?others.slice(0,5):others)];
							return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: "dshOrchSeatGroup",
								children: [!(primary && isOpen) && react_jsx_runtime.jsxs('button', {
									type: 'button', className:'dshOrchSeatRow',
									disabled: row.disabled,
									"aria-expanded": isOpen,
									"data-active": isOpen ? "" : void 0,
									onClick: () => {
										setExpanded(isOpen ? null : row.id);
										setQuery("");
									},
									children: [
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: "dshOrchSeatRowLabel",
											children: team && row.id.startsWith('executor-') ? `${tr('orchTeamMain')} · ${row.label}` : row.label
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: "dshOrchSeatRowValue",
											children: row.value
										}),
										/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: "dshOrchSeatRowArrow",
											"aria-hidden": "true",
											children: isOpen ? "▴" : "▾"
										})
									]
								}), isOpen && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
									className: "dshOrchSeatOptions",
									'data-primary':primary,
									children: [row.id.endsWith('-model') && el('label',{className:'dshOrchSearchBox'},seatIcon('search'),react_jsx_runtime.jsx('input', {
										className:'dshOrchSeatSearch', type:'search', value:query, 'aria-label':tr('modelSearch'),
										onChange:e=>setQuery(e.target.value), placeholder:tr('modelSearch')
									})), items.map((item) => react_jsx_runtime.jsxs('button', {
										'data-section':primary && !q ? (item===current?tr('orchSeatCurrent'):item===others[0]?tr('orchSeatOthers'):undefined):undefined,
										title:[item.label,item.providerName].filter(Boolean).join(' · '),
										type: "button",
										className: "dshOrchSeatOption",
										"data-selected": item.id === row.selected ? "" : void 0,
										disabled: item.disabled || row.disabled,
										onClick: () => pick(row, item),
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: "dshOrchSeatOptionName",
											children: item.label
										}), item.detail && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: "dshOrchSeatOptionMeta",
											children: item.detail
										})]
									}, item.id)), more && el('button',{type:'button',className:'dshOrchSeatRow dshOrchAllModels',onClick:()=>setAllModels(true)},tr('orchSeatAll'),' ›')]
								})]
							}, row.id);
						})),
						roster && state.childId && !state.executors.some(m=>m.childId===state.childId) && openChat && el('button', {
							type:'button', className:'dshOrchSeatRow', onClick:()=>goToChat(state.childId)
						}, tr('orchChatOpen'),' ↗'),
						roster && (!team || state.executorSwitch) && (0, react_jsx_runtime.jsx)("div", {
							className: "dshOrchSeatConfirm", role: "status",
							children: tr(state.executorSwitch === "step" ? "orchSwitchStep" : state.executorSwitch === "delegation" ? "orchSwitchLater" : "orchSwitchHint")
						}),
						settings && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(OrchPoolEditor, {
							role: "planner",
							state,
							availableItems: plannerPoolItems,
							activeId: planner?.id ?? null,
							disabled: Boolean(planner?.busy),
							expanded: expanded === "pool-planner",
							onToggle: () => {
								setExpanded(expanded === "pool-planner" ? null : "pool-planner");
								setQuery("");
							},
							onSave: savePool,
							onReset: resetPool,
							t: tr
						}),
						settings && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(OrchPoolEditor, {
							role: "executor",
							state,
							availableItems: executorPoolItems,
							activeId: executor?.id ?? null,
							disabled: state.saving === true,
							expanded: expanded === "pool-executor",
							onToggle: () => {
								setExpanded(expanded === "pool-executor" ? null : "pool-executor");
								setQuery("");
							},
							onSave: savePool,
							onReset: resetPool,
							t: tr
						}),
						settings && react_jsx_runtime.jsxs('div', {
							className:'dshOrchSeatGroup dshOrchSeatPolicy', role:'group',
							'aria-label':tr('orchPolicyTitle'),
							title: tr("orchPolicyHint"),
							children: [
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
									className: "dshOrchSeatGroupLabel",
									children: tr("orchPolicyTitle")
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
									style: { display: "flex", gap: "6px", flexWrap: "wrap", padding: "2px 0 4px" },
									children: [["readonly", "orchPolicyReadonly"], ["full", "orchPolicyFull"]].map(([mode, labelKey]) => {
										const active = (state.plannerPolicy?.mode ?? "readonly") === mode;
										return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
											type: "button",
											disabled: state.saving === true,
											onClick: () => { if (!active) void switchPolicy(mode); },
											style: {
												fontSize: "11px",
												padding: "3px 8px",
												borderRadius: "6px",
												cursor: active ? "default" : "pointer",
												border: active ? "1px solid var(--dsh-accent, #3b82f6)" : "1px solid var(--dsh-border, rgba(128,128,128,0.28))",
												background: active ? "var(--dsh-accent-subtle, rgba(59,130,246,0.14))" : "transparent",
												color: active ? "var(--dsh-accent, #3b82f6)" : "inherit",
												fontWeight: active ? 600 : 400
											},
											children: tr(labelKey)
										}, mode);
									})
								})
							]
						}),
						settings && react_jsx_runtime.jsxs('section', {
							className:'dshOrchSeatStats', 'aria-label':tr('orchUsageTitle'),
							children: [
								el('div',{className:'dshOrchSeatHeading'},tr('orchSeatStats'),el('small',null,cardNumber.format(rawTotalOf(state.usage?.planner)+rawTotalOf(state.usage?.executor))+' tok')),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)(OrchTokenChart, {
									series: state.usageSeries,
									plannerTotal: rawTotalOf(state.usage?.planner),
									executorTotal: rawTotalOf(state.usage?.executor),
									t: tr
								}),
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
									className: "dshOrchUsageMeta",
									title: tr("orchUsageHint"),
									children: [["planner", "orchPlanner"], ["executor", "orchExecutor"]].map(([role, labelKey]) => {
										const usage = state.usage?.[role];
										const { cache: ratio, total } = orchUsageReading(usage);
										const cache = cacheCoverage(ratio, usage?.cacheSamples, usage?.calls, tr);
										return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", { children: fill(tr("orchUsageCompact"), {
											role: tr(labelKey),
											cache,
											total
										}) }, role);
									})
								}),
								(() => {
									const stats = state.toolStats ?? EMPTY.toolStats;
									const writeWarn = stats.plannerWrite > 0;
									return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
										style: {
											fontSize: "11px",
											lineHeight: 1.45,
											opacity: 0.9,
											paddingTop: "4px",
											borderTop: "1px dashed var(--dsh-border, rgba(128,128,128,0.22))",
											display: "flex",
											flexWrap: "wrap",
											gap: "4px 8px"
										},
										children: [
											/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
												children: [
													tr("orchDivisionDirect"),
													"：",
													tr("orchDivisionRead"),
													" ",
													stats.plannerRead,
													" · ",
													/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
														style: writeWarn ? { color: "var(--dsh-warning, #d97706)", fontWeight: 600 } : void 0,
														children: [tr("orchDivisionWrite"), " ", stats.plannerWrite]
													}),
													stats.plannerBlocked > 0 ? ` · ${tr("orchDivisionBlocked")} ${stats.plannerBlocked}` : ""
												]
											}),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { style: { opacity: 0.45 }, children: "|" }),
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
												children: `${tr("orchDivisionDelegated")}：${stats.delegations}（${tr("orchDivisionExecTools")} ${stats.executorTools}）`
											})
										]
									});
								})()
							]
						}),
						errorMessage && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
							className: "dshOrchSeatError",
							children: errorMessage
						})
					]
				})]
			});
		}
		//#endregion
		//#region src/client/markdown-table.js
		function pipeRow(line) {
			if (typeof line !== "string") return null;
			const text = line.trim();
			const cells = [];
			const spans = text.matchAll(/`[^`]+`/g);
			let code = spans.next().value, start = 0, slashes = 0;
			for (let i = 0; i < text.length; i++) {
				if (code?.index === i) {
					i += code[0].length - 1;
					slashes = 0;
					code = spans.next().value;
					continue;
				}
				const c = text[i];
				if (c === "\\") {
					slashes++;
					continue;
				}
				if (c === "|" && slashes % 2 === 0) {
					if (i > 0) cells.push(text.slice(start, i).trim());
					start = i + 1;
				}
				slashes = 0;
			}
			if (start === 0) return null;
			if (start < text.length) cells.push(text.slice(start).trim());
			return cells.length ? cells : null;
		}
		const separatorCell = /^:?-+:?$/;
		const unescapePipe = (cell) => cell.replace(/(\\+)\|/g, (token, slashes) => slashes.length % 2 ? `${slashes.slice(1)}|` : token);
		function readTableHeader(lines, index) {
			const header = pipeRow(lines[index]), separator = lines[index + 1];
			if (!header?.length || typeof separator !== "string") return null;
			const markers = pipeRow(separator) ?? [separator.trim()];
			if (markers.length !== header.length || !markers.every((cell) => separatorCell.test(cell))) return null;
			return {
				header: header.map(unescapePipe),
				alignment: markers.map((marker) => marker.endsWith(":") ? marker.startsWith(":") ? "center" : "right" : marker.startsWith(":") ? "left" : null)
			};
		}
		function readTableRow(line, width) {
			const cells = pipeRow(line);
			return cells && cells.length <= width ? Array.from({ length: width }, (_, i) => unescapePipe(cells[i] ?? "")) : null;
		}
		//#endregion
		//#region src/client/markdown.jsx
		const BLOCK_START = /^\s*(```|#{1,6}\s|[-*]\s|\d+\.\s)/;
		const INLINE = /(`[^`\n]+`|\*\*[^*\n]+\*\*|__[^_\n]+__|\*[^*\n]+\*|\[[^\]\n]+\]\([^)\s]+\))/g;
		function inline(text) {
			const out = [];
			let last = 0;
			for (const match of text.matchAll(INLINE)) {
				if (match.index > last) out.push(text.slice(last, match.index));
				const token = match[0];
				if (token.startsWith("`")) out.push(/* @__PURE__ */ (0, react_jsx_runtime.jsx)("code", { children: token.slice(1, -1) }, match.index));
				else if (token.startsWith("**") || token.startsWith("__")) out.push(/* @__PURE__ */ (0, react_jsx_runtime.jsx)("strong", { children: token.slice(2, -2) }, match.index));
				else if (token.startsWith("[")) {
					const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
					out.push(link && /^https?:\/\//i.test(link[2]) ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("a", {
						href: link[2],
						rel: "noopener noreferrer",
						target: "_blank",
						children: link[1]
					}, match.index) : token);
				} else out.push(/* @__PURE__ */ (0, react_jsx_runtime.jsx)("em", { children: token.slice(1, -1) }, match.index));
				last = match.index + token.length;
			}
			if (last < text.length) out.push(text.slice(last));
			return out;
		}
		function OrchTable({ header, alignment, rows }) {
			const cellProps = (column) => ({ "data-align": alignment[column] ?? void 0 });
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				className: "dshOrchMdTableScroll",
				role: "region",
				"aria-label": header.filter(Boolean).join(" · ") || void 0,
				tabIndex: 0,
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("table", {
					className: "dshOrchMdTable",
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("thead", { children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("tr", { children: header.map((cell, column) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("th", {
						scope: "col",
						...cellProps(column),
						children: inline(cell)
					}, column)) }) }), rows.length > 0 && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("tbody", { children: rows.map((row, index) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("tr", { children: row.map((cell, column) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("td", {
						...cellProps(column),
						children: inline(cell)
					}, column)) }, index)) })]
				})
			});
		}
		function OrchMarkdown({ text }) {
			const lines = String(text ?? "").replace(/\r\n?/g, "\n").split("\n");
			const blocks = [];
			let i = 0;
			while (i < lines.length) {
				const line = lines[i];
				if (/^\s*```/.test(line)) {
					const body = [];
					i++;
					while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) body.push(lines[i++]);
					i++;
					blocks.push(/* @__PURE__ */ (0, react_jsx_runtime.jsx)("pre", {
						className: "dshOrchMdCode",
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("code", { children: body.join("\n") })
					}, blocks.length));
					continue;
				}
				const heading = /^\s*(#{1,6})\s+(.*)$/.exec(line);
				if (heading) {
					blocks.push(/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						className: "dshOrchMdHeading",
						children: inline(heading[2])
					}, blocks.length));
					i++;
					continue;
				}
				if (/^\s*[-*]\s+/.test(line)) {
					const items = [];
					while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*[-*]\s+/, ""));
					blocks.push(/* @__PURE__ */ (0, react_jsx_runtime.jsx)("ul", { children: items.map((item, n) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("li", { children: inline(item) }, n)) }, blocks.length));
					continue;
				}
				if (/^\s*\d+\.\s+/.test(line)) {
					const items = [];
					while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*\d+\.\s+/, ""));
					blocks.push(/* @__PURE__ */ (0, react_jsx_runtime.jsx)("ol", { children: items.map((item, n) => /* @__PURE__ */ (0, react_jsx_runtime.jsx)("li", { children: inline(item) }, n)) }, blocks.length));
					continue;
				}
				if (!line.trim()) {
					i++;
					continue;
				}
				const table = readTableHeader(lines, i);
				if (table) {
					const rows = [];
					i += 2;
					while (i < lines.length && !BLOCK_START.test(lines[i]) && !readTableHeader(lines, i)) {
						const row = readTableRow(lines[i], table.header.length);
						if (!row) break;
						rows.push(row);
						i++;
					}
					blocks.push(/* @__PURE__ */ (0, react_jsx_runtime.jsx)(OrchTable, {
						...table,
						rows
					}, blocks.length));
					continue;
				}
				const para = [lines[i++]];
				while (i < lines.length && lines[i].trim() && !BLOCK_START.test(lines[i]) && !readTableHeader(lines, i)) para.push(lines[i++]);
				blocks.push(/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", { children: inline(para.join("\n")) }, blocks.length));
			}
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(react_jsx_runtime.Fragment, { children: blocks });
		}
		//#endregion
		//#region src/client/exchange.jsx
		const STATUS = {
			proposed: "orchStatusProposed",
			completed: "orchStatusCompleted",
			limited: "orchStatusLimited",
			aborted: "orchStatusAborted",
			yielded: "orchStatusYielded",
			error: "orchStatusError"
		};
		const STEP = {
			started: "orchActStarted",
			succeeded: "orchActSucceeded",
			failed: "orchActFailed"
		};
		// Cards read only public records, never raw LLM messages. Keep the cursor across
		// transport restarts. Completed cards fetch a single summary until opened.
		function activityChildId(page) {
			// Only this call's persisted binding is authoritative. A reset, model
			// switch or later executor selection must never retarget an old card.
			const id = page?.childId ?? page?.events?.findLast(e => text(e.childId))?.childId;
			return text(id) ? id : undefined;
		}
		function useActivity(store, callId, live, expanded) {
			const [log, setLog] = react.useState({ events: [] });
			const cursor = react.useRef(0);
			const generation = store.generation;
			const summary = !live && !expanded;
			react.useEffect(() => {
				if (!store.activity || !callId) return;
				let controller, retry, closed = false;
				const stop = () => { clearTimeout(retry); controller?.abort(); };
				const sync = () => {
					stop();
					if (closed || document.visibilityState === 'hidden' || (generation && !generation.getSnapshot())) return;
					controller = new AbortController();
					void read(controller.signal);
				};
				async function read(signal) {
					try {
						let follow = false;
						while (!signal.aborted) {
							const response = await store.activity({ callId, after: cursor.current, follow, summary }, signal);
							if (signal.aborted) return;
							if (!response?.ok) throw Error('activity');
							const { events, more, active, known } = response.value;
							const finish = events.findLast(e => e.kind === 'finish');
							const childId = activityChildId(response.value);
							if (summary) {
								if (finish || childId) setLog(old => ({ ...old, childId: childId ?? old.childId, finish: finish ?? old.finish, error: false }));
								return;
							}
							const delta = events.filter(e => e.seq > cursor.current);
							if (delta.length) cursor.current = delta.at(-1).seq;
							const interrupted = known && !active && !more;
							setLog(old => ({ events: delta.length ? old.events.concat(delta) : old.events,
								childId: childId ?? old.childId, finish: finish ?? old.finish, interrupted: interrupted && !finish && !old.finish }));
							if (finish || (!more && (!live || interrupted))) return;
							follow = !more;
						}
					} catch {
						if (signal.aborted) return;
						setLog(old => ({ ...old, error: true }));
						if (live || expanded) retry = setTimeout(sync, 3000);
					}
				}
				const off = generation?.subscribe(sync);
				document.addEventListener('visibilitychange', sync);
				sync();
				return () => { closed = true; stop(); off?.(); document.removeEventListener('visibilitychange', sync); };
			}, [store, callId, live, summary, generation]);
			return log;
		}
		function cardRows(events, fallback) {
			const rows = [], calls = new Map();
			let meter, start, model;
			for (const event of events) {
				if (event.kind === 'start') start = event.at;
				if (event.kind === 'route' || event.kind === 'start') {
					model = event.model;
					if (meter) meter = { ...meter, contextTokens: undefined, contextWindow: undefined };
				}
				if (event.kind === 'meter') meter = event;
				if (event.kind === 'compacted') rows.push(event);
				if (event.kind !== 'action') continue;
				let row = calls.get(event.callId);
				if (!row) {
					row = { started: event.at };
					calls.set(event.callId, row);
					rows.push(row);
				}
				Object.assign(row, event, { input: event.input ?? row.input });
			}
			if (!calls.size && Array.isArray(fallback)) fallback.forEach((e, index) => {
				if (typeof e?.action === 'string') rows.push({ kind: 'action', label: e.action, phase: e.status, ref: e.ref, callId: 'legacy-' + index });
			});
			return { rows, meter, start, model, calls: calls.size };
		}
		const cardNumber = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
		const duration = ms => ms < 60000 ? `${(Math.max(ms, 0) / 1000).toFixed(1)}s` : `${Math.floor(ms/60000)}m ${Math.floor(ms/1000)%60}s`;
		const el = (type, props, ...children) => react_jsx_runtime.jsxs(type, { ...props, children });
		function ActionRow({ row, t, store, callId, now, done, lastFailure }) {
			const [archive, setArchive] = react.useState(null);
			const request = react.useRef(null);
			react.useEffect(() => () => request.current?.abort(), []);
			const load = async () => {
				request.current?.abort();
				const { signal } = request.current = new AbortController();
				setArchive({ ...archive, busy: true });
				try {
					const response = await store.activity({ callId, detail: row.seq, offset: archive?.next ?? 0 }, signal);
					if (signal.aborted) return;
					if (!response?.ok) throw Error('archive');
					setArchive({ text: (archive?.text ?? '') + response.value.text, next: response.value.next });
				} catch { if (!signal.aborted) setArchive({ ...archive, error: true }); }
			};
			const phase = row.phase === 'started' && done ? 'aborted' : row.phase;
			const name = (row.label === row.tool && row.input ? row.input.split('\n')[0] : row.label) || row.tool;
			const output = archive?.text ?? row.output;
			const hasDetail = row.input || output || (row.ref && row.seq);
			const status = phase === 'aborted' ? t('orchStatusAborted') : Object.hasOwn(STEP, phase) ? t(STEP[phase]) : '';
			const line = el(hasDetail ? 'summary' : 'div', { className: hasDetail ? undefined : 'dshOrchStepReadOnly' },
				el('span', { className: 'dshOrchStepStatus', 'data-status': phase }, status),
				el('span', { className: 'dshOrchStepName', title: name }, name),
				row.started && el('span', { className: 'dshOrchStepRef' }, duration((phase === 'started' ? now : row.at) - row.started)));
			return el(hasDetail ? 'details' : 'div', { className: 'dshOrchStep', 'data-last-failure': lastFailure || undefined }, line,
				row.input && el('pre', null, row.input), output && el('pre', null, output),
				row.seq && row.ref && archive?.next !== null && el('button', { type: 'button', className: 'dshOrchRead', onClick: load, disabled: !!archive?.busy },
					archive?.error ? t('orchCardRetry') : archive?.busy ? '…' : archive?.next ? t('orchCardMore') : `${t('orchCardArchive')} · ${row.ref}`));
		}
		function cardView(rows, running, status, opened) {
			const failed = !running && !['completed', 'proposed', 'yielded', 'reverted', 'noop'].includes(status);
			const mode = running ? 'live' : failed ? 'failed' : 'done';
			// Completion changes mode, so a manually opened live card folds exactly once.
			const open = opened?.mode === mode ? opened.value : failed;
			const shown = open ? rows : running ? rows.filter(row => row.kind === 'action').slice(-3) : [];
			return { failed, mode, open, shown };
		}
		function cardExcerpt(reply) {
			if (!text(reply)) return '';
			// A literal excerpt, not a generated summary. Do not split surrogate pairs.
			const first = reply.trimStart().split(/\r?\n[ \t]*\r?\n/, 1)[0];
			const chars = Array.from(first);
			return chars.length > 220 ? chars.slice(0, 220).join('') + '…' : first;
		}
		function cardTab(mode, opened, lastFailure) {
			return (opened?.mode === mode && opened.tab) || (mode === 'live' || lastFailure ? 'steps' : 'delivery');
		}
		function OrchWorkCard({ t, store, callId, data, openChat }) {
			const result = data.value;
			const live = data.running || result?.status === 'running';
			const [opened, setOpened] = react.useState(null);
			const [now, setNow] = react.useState(Date.now);
			const shouldExpand = !live && !['completed', 'proposed', 'yielded', 'reverted', 'noop'].includes(result?.status);
			const log = useActivity(store, callId, live, shouldExpand || !!opened?.value);
			const { rows, meter, start, model, calls } = react.useMemo(() => cardRows(log.events, result?.process), [log.events, result]);
			const finish = log.finish;
			const running = live && !finish && !log.interrupted;
			const status = finish?.status ?? (log.interrupted && live ? 'aborted' : result?.status);
			const { failed, mode, open, shown } = cardView(rows, running, status, opened);
			const lastFailure = failed && rows.findLast(row => row.phase === 'failed');
			const selected = cardTab(mode, opened, lastFailure);
			const full = opened?.mode === mode && !!opened.full;
			const body = react.useRef(null), following = react.useRef(true);
			const showSteps = open ? selected === 'steps' : running;
			const choose = tab => setOpened({ mode, value: true, tab, full });
			react.useEffect(() => {
				if (!running) return;
				const timer = setInterval(() => setNow(Date.now()), 1000);
				return () => clearInterval(timer);
			}, [running]);
			react.useEffect(() => {
				if (!open || !showSteps || !body.current || !following.current || body.current.querySelector('details[open]')) return;
				const box = body.current;
				if (running) box.scrollTop = box.scrollHeight;
				else if (lastFailure) {
					const step = box.querySelector('.dshOrchStep[data-last-failure]');
					if (step) box.scrollTop += step.getBoundingClientRect().top - box.getBoundingClientRect().top - 8;
				}
			}, [log.events, running, open, showSteps, lastFailure]);
			const title = running ? t('orchActRunning') : log.interrupted && live ? t('orchInterrupted') : Object.hasOwn(STATUS, status) ? t(STATUS[status]) : status;
			const executorName = finish?.executorName || log.events.find(e => e.kind === 'start')?.executorName || data.executor;
			const identity = executorName && executorName !== '默认' ? executorName : undefined;
			const modelLabel = finish?.model || model || result?.model || t('orchExecutor');
			const count = Math.max(calls || rows.filter(row => row.kind === 'action').length, finish?.calls ?? result?.toolCalls ?? 0);
			const from = finish?.start ?? start;
			const stats = [fill(t('orchCardCalls'), { n: count }),
				meter?.tokens && `${cardNumber.format(meter.tokens)} tok`,
				meter?.contextTokens && fill(t('orchCardContext'), { used: (meter.contextEstimated ? '≈' : '') + cardNumber.format(meter.contextTokens), window: meter.contextWindow ? cardNumber.format(meter.contextWindow) : '—' }),
				meter?.usageCalls > 0 && fill(t('orchCardCache'), { n: cacheCoverage(
					meter.cacheSamples > 0 && Number.isFinite(meter.cacheRatio) ? `${Math.round(meter.cacheRatio * 100)}%` : '—',
					meter.cacheSamples, meter.usageCalls, t) })].filter(Boolean);
			const reply = !running && (result?.status === 'running' ? finish?.text : result?.text || finish?.text);
			const refs = [...new Set([result?.evidence, ...(Array.isArray(result?.refs) ? result.refs : []), result?.refsRange].filter(Boolean))];
			const warning = failed && (lastFailure?.output || reply || title);
			const excerpt = open && !running ? cardExcerpt(reply) : '';
			const reports = Array.isArray(result?.reports) ? result.reports : [];
			const expandable = !!excerpt && (excerpt !== reply.trimStart() || reports.length > 0);
			const tabs = ['delivery', 'steps', 'request'];
			const labels = [t('orchCardDelivery'), t('orchExchangeProcess'), t('orchCardRequest')];
			const tabKey = (event, i) => {
				const next = { ArrowLeft: (i + 2) % 3, ArrowRight: (i + 1) % 3, Home: 0, End: 2 }[event.key];
				if (!Number.isInteger(next)) return;
				event.preventDefault();
				event.currentTarget.parentElement.children[next].focus();
				choose(tabs[next]);
			};
			const textBlock = value => text(value) && el('section', { className: 'dshOrchTextBody' }, react_jsx_runtime.jsx(OrchMarkdown, { text: value }));
			const label = identity || t('orchExecutor');
			const elapsed = from && (running || finish) ? duration((finish?.at ?? now) - from) : '';
			const viewStatus = running ? 'running' : status === 'aborted' ? 'aborted' : failed ? 'failed' : status;
			return el('section', { className: 'dshOrchCard', 'aria-label': t('orchExchangeTitle') },
				el('div', { className: 'dshOrchCardTop' },
					el('button', { type: 'button', className: 'dshOrchHead', 'aria-expanded': open,
						onClick: () => { following.current = true; setOpened({ mode, value: !open }); } },
						executorAvatar(label),
						el('span', { className: 'dshOrchCardMain' },
							el('span', { className: 'dshOrchCardWho' }, el('strong', { title: label }, label),
								modelLabel !== label && el('span', { title: modelLabel }, shortModel(modelLabel))),
							text(data.task) && el('span', { className: 'dshOrchCardTask', title: data.task }, data.task)),
						el('span', { className: 'dshOrchCardInfo' },
							el('span', { className: 'dshOrchStepStatus', 'data-status': viewStatus }, title),
							el('span', null, [stats[0], !open && !running && Number.isFinite(meter?.tokens) && `${cardNumber.format(meter.tokens)} tok`, elapsed].filter(Boolean).join(' · '))),
						el('span', { className: 'dshOrchCardArrow', 'aria-hidden': true })),
					log.childId && openChat && el('button', { type: 'button', className: 'dshOrchRead dshOrchChatOpen',
						'aria-label': t('orchChatOpen'), title: t('orchChatOpen'),
						onClick: () => openChat(log.childId, identity) },seatIcon('chat'),el('span',null,t('orchDmLabel')))),
				warning && el('div', { className: 'dshOrchWarning' }, warning.slice(0, 360)),
				open && el('div', { className: 'dshOrchCardTabs', role: 'tablist', 'aria-label': t('orchExchangeTitle') },
					tabs.map((tab, i) => react_jsx_runtime.jsxs('button', {
						type: 'button', role: 'tab', 'aria-selected': selected === tab, tabIndex: selected === tab ? 0 : -1,
						onClick: () => choose(tab), onKeyDown: e => tabKey(e, i),
						children: [labels[i], tab === 'steps' && el('span', null, count)]
					}, tab))),
				// Keep live details and loaded archive pages mounted across tab switches.
				(open || running) && el('div', { className: 'dshOrchScroll', hidden: !showSteps, ref: body,
					role: open ? 'tabpanel' : undefined, 'aria-label': labels[1], tabIndex: 0, onScroll: e => {
						const s = e.currentTarget;
						if (showSteps) following.current = s.scrollHeight - s.clientHeight - s.scrollTop < 24;
					} },
					shown.length > 0 ? el('div', { className: 'dshOrchSteps', 'aria-label': t('orchExchangeProcess') }, shown.map(row => row.kind === 'compacted'
						? react_jsx_runtime.jsx('div', { className: 'dshOrchMeasure', children: fill(t('orchActCompacted'), { n: row.messages }) + (row.before && row.after ? ` · ${cardNumber.format(row.before)} → ${cardNumber.format(row.after)}` : '') }, row.seq)
						: react_jsx_runtime.jsx(ActionRow, { row, store, callId, t, now, done: !running, lastFailure: row === lastFailure }, 'a:' + row.callId)))
						: open && el('small', null, running ? t('orchExchangeRunning') : t('orchCardNoSteps'))),
				open && selected === 'request' && el('div', { className: 'dshOrchScroll', role: 'tabpanel', 'aria-label': labels[2], tabIndex: 0 },
					textBlock(data.instruction) || t('orchExchangeEmpty')),
				open && selected === 'delivery' && el('div', { className: 'dshOrchScroll', role: 'tabpanel', 'aria-label': labels[0], tabIndex: 0 },
					(full || !expandable) && reports.map((item, i) => react_jsx_runtime.jsx(OrchMarkdown, { text: [item.summary, item.question].filter(Boolean).join('\n') }, i)),
					textBlock(full || !expandable ? reply : excerpt),
					!excerpt && !reports.length && el('small', null, running ? t('orchCardAwaiting') : t('orchExchangeEmpty')),
					refs.length > 0 && el('small', null, fill(t('orchExchangeRefs'), { refs: refs.join(' · ') }))),
				open && selected === 'delivery' && expandable && el('button', { type: 'button', className: 'dshOrchRead dshOrchCardMore', 'aria-expanded': full,
					onClick: () => setOpened({ mode, value: true, tab: selected, full: !full }) },
					full ? t('orchCardLess') : t('orchCardFull'), el('span', { className: 'dshOrchCardArrow', 'aria-hidden': true })),
				(open || running) && el('div', { className: 'dshOrchMeasure' }, stats.join(' · '), log.error && ` · ${t('orchCardOffline')}`));
		}
		//#endregion
		//#region src/client/node.jsx
		const ORCH_EXCHANGE_KIND = "dsh-orch-mode-exchange";
		const work = "orch_work";
		function contentText(message) {
			return (message?.content ?? []).filter((part) => part?.type === "text").map((part) => part.text).join("\n");
		}
		function resultValue(event) {
			const message = event.data?.message;
			const text = contentText(message);
			try {
				const value = JSON.parse(text);
				if (value?.role === "executor") return value;
			} catch {}
			if (message?.isError && event.data?.error?.name === work) return {
				role: "executor",
				status: "error",
				text: text || event.data.error.reason || ""
			};
		}
		function callArgs(raw) {
			try {
				const value = typeof raw === "string" ? JSON.parse(raw) : raw;
				const read = (key) => typeof value?.[key] === "string" ? value[key] : "";
				const mode = read("mode"), requested = read("access");
				const access = mode === "consult" || mode === "propose" || requested === "read-only" ? "read-only" : ["step", "autonomous"].includes(mode) && (!requested || requested === "workspace") ? "workspace" : "";
				return {
					instruction: read("instruction") || read("message"),
					// The call's public title is immutable. Never substitute live board data,
					// the dispatch receipt's task ID, or the first line of the instruction.
					task: /^[^<>\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]{1,48}$/u.test(read('task')) ? read('task').trim() : '',
					executor: read('executor').trim(),
					mode,
					access
				};
			} catch {
				return {
					instruction: "",
					mode: "",
					access: ""
				};
			}
		}
		const orchExchangeDefinition = {
			kind: ORCH_EXCHANGE_KIND,
			target: "chat",
			match(event) {
				if (event.type === "tool/call") {
					const id = event.data?.callId;
					return event.data?.name === work && typeof id === "string" ? {
						id,
						role: "start"
					} : null;
				}
				if (event.type !== "tool/result") return null;
				const message = event.data?.message, id = message?.toolCallId ?? message?.source?.callId;
				return typeof id === "string" && resultValue(event) !== void 0 ? {
					id,
					role: "update"
				} : null;
			},
			start(_context, match) {
				const event = match.event;
				return event.type === "tool/call" ? {
					argsRaw: event.data.arguments,
					seq: event.seq,
					value: void 0
				} : {
					argsRaw: "",
					seq: event.seq,
					value: resultValue(event)
				};
			},
			update(context, match) {
				const value = resultValue(match.event);
				return value === void 0 ? context.state : {
					...context.state,
					value
				};
			},
			buildViewNode(context) {
				const state = context.state;
				if (!state) return null;
				const location = context.start?.location ?? context.matches[0]?.location ?? { kind: "unresolved" };
				return {
					key: context.key,
					kind: ORCH_EXCHANGE_KIND,
					id: context.id,
					target: "chat",
					anchorSeq: state.seq,
					location,
					visibility: "visible",
					groupTree: "turn",
					data: {
						...callArgs(state.argsRaw),
						value: state.value,
						running: state.value === void 0
					}
				};
			}
		};
		function OrchExchangeNode({ node, t, store, useProjection, openChat, sessionId }) {
			return useProjection("agentPreset") === "orchestrator" ? react_jsx_runtime.jsx(OrchWorkCard,
				{ t, store, openChat, callId: node.id, data: node.data }, JSON.stringify([sessionId, node.id])) : null;
		}
		//#endregion
		//#region src/client/executor-chat.js
		// Keep native parent navigation and addressed history. Orch one-shot children
		// are not part of the generic spawn catalog; use our verified roster for siblings.
		function ExecutorLineage({child,board,openChat,t}) {
			if (!child || !board) return null;
			return react_jsx_runtime.jsx(ExecutorSiblings,{child,board,openChat,t},child);
		}
		function ExecutorSiblings({child,board,openChat,t}) {
			const {members}=react.useSyncExternalStore(board.subscribe,board.getSnapshot,board.getSnapshot);
			const current=members?.find(m=>m.childId===child);
			const [position,setPosition]=react.useState(null), root=react.useRef(null), trigger=react.useRef(null);
			react.useEffect(()=>{
				if (!position) return;
				const close=()=>setPosition(null);
				const outside=e=>{if(!root.current?.contains(e.target))close()};
				const escape=e=>{if(e.key==='Escape'){close();trigger.current?.focus()}};
				document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape);window.addEventListener('resize',close);
				return ()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape);window.removeEventListener('resize',close)};
			},[position]);
			if (!current) return null;
			const toggle=()=>{
				const rect=trigger.current.getBoundingClientRect();
				setPosition(position?null:{left:Math.max(8,Math.min(rect.left,window.innerWidth-312)),top:rect.bottom+5,maxHeight:Math.max(80,window.innerHeight-rect.bottom-20)});
			};
			return el('div',{className:'dshOrchLineage',ref:root,onBlur:e=>{if(!e.currentTarget.contains(e.relatedTarget))setPosition(null)}},
				el('button',{type:'button',ref:trigger,'aria-expanded':!!position,title:current.name,onClick:toggle},el('strong',null,current.name),seatIcon('down')),
				position && el('div',{className:'dshOrchSiblings',popover:'manual',ref:node=>{if(node?.isConnected && !node.matches(':popover-open'))node.showPopover()},style:position,role:'group','aria-label':t('orchSeatMembers') },
					members.map(m=>react_jsx_runtime.jsxs('button',{type:'button',disabled:!m.childId,'aria-current':m.childId===child?'page':undefined,
						onClick:()=>{setPosition(null);if(m.childId!==child)openChat(m.childId,m.name)},children:[executorAvatar(m.name),el('strong',null,m.name),
						el('span',null,m.childId===child?'✓':!m.childId?t('orchNoChat'):m.busy?t('orchActRunning'):'')]},m.id))));
		}
		function chatEnter(e) {
			return e.key === 'Enter' && !e.shiftKey && !e.nativeEvent?.isComposing && e.keyCode !== 229;
		}
		function nativeLinks(rpc, workspace) {
			const known = new Set();
			let generation = 0;
			const key = a => NS + ':link:' + JSON.stringify([a.parentSessionId, a.childSessionId]);
			return {
				async open(sessionId, childId) {
					if (!sessionId || !childId || sessionId === childId) return;
					const next = ++generation;
					try {
						const r = await rpc('orch/chat', {sessionId, childId, action:'open'});
						if (next !== generation) return;
						const a = r?.value;
						if (!r?.ok || a?.parentSessionId !== sessionId || a.childSessionId !== childId || a.mode !== 'one-shot') throw Error(r?.error?.message || 'Executor unavailable');
						known.add(key(a));
						try { sessionStorage.setItem(key(a), '1'); } catch {}
						workspace.openSession(a);
					} catch (e) { if (next === generation) window.alert(e.message); }
				},
				select(owner) {
					const a = owner.session?.subagent?.address;
					if (owner.pendingInteraction || a?.mode !== 'one-shot') return null;
					let ours = known.has(key(a));
					try { ours ||= sessionStorage.getItem(key(a)) === '1'; } catch {}
					return ours ? {address:a, rpc, back:()=>workspace.openSession(a.parentSessionId)} : null;
				}
			};
		}
		function ExecutorInput({matched,t}) {
			return react_jsx_runtime.jsx(DirectInput,{...matched,t},matched.address.childSessionId);
		}
		function DirectInput({address, rpc, back, t}) {
			const [draft,write]=react.useState(''), [state,show]=react.useState(null), [error,fail]=react.useState('');
			const locked=react.useRef(false), [pending,setPending]=react.useState(false), version=react.useRef(0);
			const {parentSessionId:sessionId,childSessionId:childId}=address;
			const call=async(action,body,signal)=>{
				const r=await rpc('orch/chat',{sessionId,childId,action,...body},signal);
				if (!r?.ok) throw Error(r?.error?.message || t('orchCardOffline'));
				return r.value;
			};
			react.useEffect(()=>{
				const controller=new AbortController(); let timer;
				async function check(){
					let delay=3500;
					if (!locked.current && !document.hidden) {
						const seq=version.current;
						try { const result=await call('status',{},controller.signal);
							if (!controller.signal.aborted && seq===version.current) show(result);
							if (result.busy) delay=750;
						} catch(e) { if(!controller.signal.aborted && seq===version.current) show({archived:true,error:e.message}); }
					}
					if(!controller.signal.aborted) timer=setTimeout(check,delay);
				}
				void check(); return ()=>{controller.abort();clearTimeout(timer)};
			},[sessionId,childId,state?.busy]);
			async function act(){
				if(locked.current || !state || state.archived || (!state.busy && !draft.trim())) return;
				locked.current=true; version.current++; setPending(true); fail('');
				try {const result=await call(state.busy?'stop':'send',state.busy?{}:{text:draft});show({...state,...result,error:null}); if(!state.busy) write('');}
				catch(e){fail(e.message)}finally{locked.current=false;setPending(false)}
			}
			return el('div',{className:'dshOrchDirect'},
				state?.archived && el('button',{type:'button',onClick:back},'← '+t('orchChatBack')),
				(error || state?.error) && el('div',{role:'alert'},error || state.error),
				state && !state.archived && react_jsx_runtime.jsx('textarea',{rows:1,placeholder:state.name?fill(t('orchDmPrompt'),{name:state.name}):t('orchChatInput'),'aria-label':t('orchChatInput'),value:draft,maxLength:64000,disabled:pending,onChange:e=>write(e.target.value),onKeyDown:e=>{if(chatEnter(e) && !state.busy){e.preventDefault();void act()}}}),
				state && !state.archived && el('div',{className:'dshOrchDirectActions'},
					el('span',{className:'dshOrchRecipient',title:t('orchDmNote')},seatIcon('chat'),t('orchDmLabel'),el('strong',null,state.name)),
					state.model && el('span',{className:'dshOrchDmModel',title:state.model},shortModel(state.model)),
					el('button',{type:'button',className:'dshOrchSend','data-stop':!!state.busy,'aria-label':t(state.busy?'orchChatStop':'orchChatSend'),title:t(state.busy?'orchChatStop':'orchChatSend'),disabled:pending || (!state.busy && !draft.trim()),onClick:act},
						el('svg',{width:20,height:20,viewBox:'0 0 20 20','aria-hidden':true},state.busy?el('rect',{x:5,y:5,width:10,height:10,rx:2,fill:'currentColor'}):el('path',{d:'M10 16V4m-5 5 5-5 5 5',stroke:'currentColor',strokeWidth:1.8,strokeLinecap:'round',strokeLinejoin:'round',fill:'none'})))));
		}
		//#endregion
		//#region src/client/style.js
		const STYLE = `
.dshOrchBoard,.dshOrchBoardEmpty{flex:1 1 auto;min-width:0;min-height:0;width:100%;height:100%;box-sizing:border-box;isolation:isolate;overflow:auto;padding:clamp(16px,4%,44px);font-size:14px;line-height:1.5;color:var(--dsw-alias-label-primary)}
.dshOrchBoardEmpty{display:grid;place-items:center;text-align:center;color:var(--dsw-alias-label-secondary)}
.dshOrchAvatar{display:inline-grid;place-items:center;width:29px;height:29px;flex:none;border-radius:8px;font:600 11.5px/1.2 'Segoe UI',sans-serif;color:color-mix(in srgb,var(--orch-person) 70%,var(--dsw-alias-label-primary));background:color-mix(in srgb,var(--orch-person) 13%,transparent);unicode-bidi:isolate}
.dshOrchBoard,.dshOrchDirect,.dshOrchCard,.dshOrchModeSeat,.dshOrchLineage{--dsw-alias-brand-primary:var(--dsw-alias-state-business-primary,#4176e6)}
.dshOrchBoard{container-type:inline-size;overflow-anchor:none;padding:clamp(12px,2.7%,32px) clamp(12px,3.8%,46px) 20px}
.dshOrchBoardHead,.dshOrchBoardGrid{max-width:1130px;margin-inline:auto}
.dshOrchLayoutToggle{margin-inline-start:auto;display:grid;place-items:center;width:32px;height:32px;background:transparent;border:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);cursor:pointer;border-radius:8px}
.dshOrchLayoutToggle:hover{color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-interactive-bg-hover)}
.dshOrchListLabels{display:none}
.dshOrchAssignment{display:flex;flex-direction:column;gap:8px;align-items:start;min-width:0}
.dshOrchBoardHead,.dshOrchIdentity,.dshOrchTags,.dshOrchBoardFoot{display:flex;align-items:center;flex-wrap:wrap;gap:6px 10px}
.dshOrchBoardHead{justify-content:space-between;font-size:16px;font-weight:600;margin-bottom:18px}
.dshOrchBoardGrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr));gap:12px}
.dshOrchBoardCard{display:flex;flex-direction:column;align-items:stretch;gap:10px;min-width:0;box-sizing:border-box;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;padding:14px 15px 10px;background:var(--dsw-alias-bg-base);color:inherit;font:inherit;text-align:start;white-space:normal;overflow-wrap:anywhere}
.dshOrchBoardCard:disabled{cursor:default;opacity:1}
.dshOrchBoardCard:enabled{cursor:pointer}
.dshOrchBoardCard:enabled:hover,.dshOrchMember summary:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dshOrchBoardCard:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.dshOrchIdentity{font-size:14px;gap:8px}.dshOrchIdentity strong{min-width:0;flex:1}.dshOrchIdentity .dshOrchStatus{font-size:12px}
.dshOrchBoard [data-tone=gray]{--tone:var(--dsw-alias-label-secondary)}
.dshOrchBoard [data-tone=blue]{--tone:#438afa}
.dshOrchBoard [data-tone=green]{--tone:#12ad83}
.dshOrchBoard [data-tone=red]{--tone:#ed575c}
.dshOrchBoard [data-tone=amber]{--tone:#e29718}
.dshOrchBoard [data-tone=purple]{--tone:#a376ed}
.dshOrchTags{gap:5px}
.dshOrchTask{font-size:13.5px;font-weight:550;line-height:1.6;overflow-wrap:anywhere}
.dshOrchTask small{font-size:12px;font-weight:400;color:var(--dsw-alias-label-secondary);margin-inline-end:8px}
.dshOrchBoard[data-layout=list] .dshOrchTask small{display:none}
.dshOrchTimeline{max-width:1130px;margin:24px auto 0;padding:16px 0;border-top:1px solid var(--dsw-alias-border-l1);container-type:inline-size;overflow-wrap:anywhere}
.dshOrchDay{display:flex;align-items:center;gap:12px;margin:16px 0 10px;font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary)}
.dshOrchDay:after{content:'';flex:1;border-top:1px solid var(--dsw-alias-border-l1)}
.dshOrchEarlier{flex-basis:100%;min-width:0;color:var(--dsw-alias-label-secondary);font-size:12px}
.dshOrchEarlier summary{cursor:pointer;width:fit-content}.dshOrchEarlier summary:hover{color:var(--dsw-alias-brand-primary)}
.dshOrchEarlier[open] summary span:first-child,.dshOrchEarlier:not([open]) summary span:last-child{display:none}
.dshOrchEarlier>div{padding:5px 10px;background:var(--dsw-alias-interactive-bg-hover);border-radius:6px}
.dshOrchEventBody .dshOrchAvatar{width:24px;height:24px;border-radius:6px;font-size:10px}
.dshOrchEventBody>.dshOrchTags,.dshOrchEvent[data-kind=change] .dshOrchEventTask{flex-basis:100%}
.dshOrchEventBody>.dshOrchBoardMeta{margin-inline-start:auto}
.dshOrchTimelineHead,.dshOrchFilters,.dshOrchEventBody{display:flex;flex-wrap:wrap;align-items:center;gap:7px 10px}
.dshOrchTimelineHead{justify-content:space-between;margin-bottom:16px;font-size:16px}
.dshOrchFilters{gap:4px}
.dshOrchFilters button{appearance:none;border:1px solid transparent;background:transparent;font:inherit;font-weight:500;line-height:19px;font-size:13px;padding:5px 10px;cursor:pointer;border-radius:8px;color:var(--dsw-alias-label-secondary);max-width:100%}
.dshOrchFilters button:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.dshOrchTimeline .dshOrchFilters button[aria-pressed=true]{border-color:color-mix(in srgb,#438afa 18%,transparent)}
.dshOrchFilters button:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dshOrchFilters button[aria-pressed=true]{background:color-mix(in srgb,#438afa 12%,transparent);color:color-mix(in srgb,#438afa 66%,var(--dsw-alias-label-primary));font-weight:600}
.dshOrchTimeline ol{list-style:none;padding:0;margin:0}
.dshOrchEvent{display:grid;grid-template-columns:72px minmax(0,1fr);position:relative;gap:4px 12px;padding:6px 0 16px 24px;line-height:24px;font-size:13px}
.dshOrchEvent:before{content:'';position:absolute;left:3px;top:14px;width:8px;height:8px;border-radius:50%;background:var(--tone);box-shadow:0 0 0 3px color-mix(in srgb,var(--tone) 14%,transparent)}
.dshOrchEvent:not(:last-child):after{content:'';position:absolute;left:6.5px;top:26px;bottom:-10px;width:1px;background:var(--dsw-alias-border-l1)}
.dshOrchEvent time,.dshOrchEvent del{font-size:12px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.dshOrchBoard .dshOrchTag{font-weight:500;font-size:12px;line-height:18px;padding:2px 7px;border-inline-start-width:2px;border-radius:4px}
.dshOrchEvent del.dshOrchTag{background:var(--dsw-alias-interactive-bg-hover);font-weight:400}
.dshOrchAction{color:color-mix(in srgb,var(--tone) 62%,var(--dsw-alias-label-primary));font-weight:550}
.dshOrchEventTask{font-size:14px}
@container (max-width:560px){.dshOrchEvent{grid-template-columns:minmax(0,1fr)}.dshOrchFilters{gap:3px}.dshOrchFilters button{padding:4px 7px}.dshOrchEventBody{gap:5px 8px}}
.dshOrchTag,.dshOrchStatus{font-size:13px;font-weight:600;color:color-mix(in srgb,var(--tone) 46%,var(--dsw-alias-label-primary))}
.dshOrchTags,.dshOrchEventBody{min-width:0;max-width:100%}
.dshOrchTag{box-sizing:border-box;max-width:100%;white-space:normal;overflow-wrap:anywhere;unicode-bidi:isolate;border-radius:6px;padding:2px 8px;background:color-mix(in srgb,var(--tone) 19%,transparent);border-inline-start:3px solid var(--tone)}
.dshOrchStatus{display:inline-flex;align-items:center;gap:6px;white-space:nowrap}
.dshOrchStatus:before{content:'';width:7px;height:7px;border-radius:50%;background:var(--tone)}
.dshOrchBoardMeta,.dshOrchBoardFoot,.dshOrchMember summary{font-size:12px;color:var(--dsw-alias-label-secondary)}
.dshOrchBoardFoot{margin-top:auto;padding-top:12px;border-top:1px solid var(--dsw-alias-border-l1);font-variant-numeric:tabular-nums}
.dshOrchBoardLink{margin-inline-start:auto}
.dshOrchBoardFoot{gap:5px;padding-top:9px}.dshOrchBoardFoot .dshOrchBoardMeta:after{content:' ·'}
.dshOrchBoard[data-layout=list] .dshOrchBoardGrid{grid-template-columns:minmax(0,1fr);gap:0;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;overflow:hidden}
.dshOrchBoard[data-layout=list] .dshOrchBoardCard{border:0;border-radius:0;border-bottom:1px solid var(--dsw-alias-border-l1);padding:11px 16px}
.dshOrchBoard[data-layout=list] .dshOrchBoardCard:last-child{border-bottom:0}
.dshOrchBoard[data-layout=list] .dshOrchBoardCard:focus-visible{outline-offset:-2px}
.dshOrchBoard[data-layout=list] .dshOrchAssignment{gap:5px}
@container (min-width:710px){
.dshOrchBoard[data-layout=list] .dshOrchBoardCard,.dshOrchListLabels{display:grid;grid-template-columns:minmax(175px,21%) minmax(0,1fr) 116px;gap:3px 16px;align-items:center}
.dshOrchListLabels{background:var(--dsw-alias-interactive-bg-hover);padding:9px 16px;font-size:12px;color:var(--dsw-alias-label-secondary)}.dshOrchListLabels span:last-child{text-align:end}
.dshOrchBoard[data-layout=list] .dshOrchBoardCard{grid-template-rows:auto auto;align-content:center}
.dshOrchBoard[data-layout=list] :is(.dshOrchIdentity,.dshOrchBoardFoot){display:contents}
.dshOrchBoard[data-layout=list] .dshOrchIdentity .dshOrchAvatar{grid-area:1/1/3/2}
.dshOrchBoard[data-layout=list] .dshOrchIdentity strong{grid-area:1/1;padding-inline-start:37px;align-self:end}
.dshOrchBoard[data-layout=list] .dshOrchBoardFoot .dshOrchBoardMeta{grid-area:2/1;padding-inline-start:37px;align-self:start}
.dshOrchBoard[data-layout=list] .dshOrchBoardFoot .dshOrchBoardMeta:after{content:none}
.dshOrchBoard[data-layout=list] .dshOrchAssignment{grid-area:1/2/3/3}
.dshOrchBoard[data-layout=list] .dshOrchStatus{grid-area:1/3;justify-self:end;align-self:end}
.dshOrchBoard[data-layout=list] .dshOrchWhen{grid-area:2/3;justify-self:start;align-self:start}
.dshOrchBoard[data-layout=list] .dshOrchBoardLink{grid-area:2/3;align-self:start;font-size:0}
.dshOrchBoard[data-layout=list] .dshOrchBoardLink:after{content:'↗';font-size:13px}
.dshOrchBoard[data-layout=list] .dshOrchBoardCard:disabled .dshOrchBoardLink{display:none}
}
.dshOrchFlag,.dshOrchBoardCard:enabled .dshOrchBoardLink{color:var(--dsw-alias-brand-primary);font-weight:600}
.dshOrchMember summary{cursor:pointer;border-radius:6px;padding:5px 8px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dshOrchBoardHead .dshOrchManageToggle{font-weight:500;font-size:13px;padding:6px 14px}
.dshOrchSettingsPage{max-width:1056px;margin:auto}
.dshOrchSettingsPage .dshOrchMember summary{padding:14px 12px;white-space:normal;font-size:14px;display:list-item}
.dshOrchSettingsPage .dshOrchMember summary strong{display:inline-block;min-width:7em}
.dshOrchSettingsPage .dshOrchSeatConfirm{max-width:540px}
.dshOrchSettingsPage .dshOrchSeatRow{margin-top:12px;justify-content:center;border:1px dashed var(--dsw-alias-border-l1)}
.dshOrchMember summary strong{color:var(--dsw-alias-label-primary)}

.dshOrchPill,.dshOrchButton,.dshOrchInput {
  color:var(--dsw-alias-label-primary);
  border:1px solid var(--dsw-alias-border-l1);
  border-radius:8px;
  background:var(--dsw-alias-bg-base);
  font:inherit;
}
.dshOrchPill,.dshOrchButton { cursor:pointer;padding:4px 8px; }
.dshOrchPill {
  font-size:12px;line-height:18px;display:inline-block;min-width:0;max-width:min(100%,32em);
  white-space:nowrap;text-overflow:ellipsis;overflow:hidden;color:var(--dsw-alias-label-secondary);
}
.dshOrchExecutor { max-width:min(24vw,18em); }
.dshOrchActivity { max-width:min(44vw,28em); }
.dshOrchCardTop{display:flex;align-items:center;gap:4px}
.dshOrchCardTop .dshOrchChatOpen{flex:none;justify-content:center;width:30px;height:30px;font-size:18px}
.dshOrchDirect{margin:6px auto 14px;width:min(100% - 28px,812px);box-sizing:border-box;padding:12px 12px 9px 16px;border:1px solid var(--dsw-alias-border-l1);border-radius:20px;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-base);box-shadow:0 4px 20px #1725390d;font-size:14px;container-type:inline-size}
.dshOrchDirect textarea{display:block;font:inherit;line-height:1.6;resize:none;width:100%;background:none;border:none;color:inherit;outline:none;field-sizing:content;min-height:40px;max-height:min(36vh,260px);box-sizing:border-box;padding:1px 2px 6px}
.dshOrchDirect textarea::placeholder{color:var(--dsw-alias-label-caption)}
.dshOrchDirect:focus-within{border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 36%,var(--dsw-alias-border-l1))}
.dshOrchDirectActions,.dshOrchRecipient{display:flex;align-items:center;gap:7px;font-size:13px;color:var(--dsw-alias-label-secondary);white-space:nowrap;min-width:0}
.dshOrchRecipient strong,.dshOrchDmModel{min-width:0;overflow:hidden;text-overflow:ellipsis;font-weight:500}.dshOrchRecipient svg{flex:none}.dshOrchDmModel{margin-inline-start:auto;margin-inline-end:6px}
@container(max-width:420px){.dshOrchDmModel{display:none}}
/* Keep the native ancestor path; suppress only the empty one-shot switcher in this header. */
nav:has(+ div [data-slot="conversation.session.header.actions"] .dshOrchLineage)>span:last-child>[data-slot="conversation.session.header.lineage"][data-plugin="@deepseek-ai/dsh-client-ui-subagent"]:has([data-subagent-action]){display:none!important}
.dshOrchLineage{min-width:0;color:var(--dsw-alias-label-primary)}
.dshOrchLineage button{display:flex;align-items:center;gap:6px;font:inherit;cursor:pointer;color:inherit;border:0;border-radius:7px;background:none;padding:4px}
.dshOrchLineage button:hover,.dshOrchLineage button[aria-current]{background:var(--dsw-alias-interactive-bg-hover)}
.dshOrchLineage>button strong{max-width:min(35vw,22em);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dshOrchSiblings{position:fixed;inset:auto;margin:0;color:var(--dsw-alias-label-primary);z-index:1500;width:min(304px,100vw - 16px);background:var(--dsw-alias-bg-base);border:1px solid var(--dsw-alias-border-l1);border-radius:12px;padding:6px;box-sizing:border-box;box-shadow:0 8px 26px #11223e1f;overflow:auto}
.dshOrchSiblings button{width:100%;padding:7px 9px;gap:9px;font-size:13px;text-align:start;white-space:normal;overflow-wrap:anywhere}
.dshOrchSiblings button:disabled{opacity:.6;cursor:default}.dshOrchSiblings button>span:last-child{margin-inline-start:auto;font-size:12px;color:var(--dsw-alias-brand-primary)}
.dshOrchDirect .dshOrchSend{flex:none;display:grid;place-items:center;cursor:pointer;border:0;border-radius:50%;width:32px;height:32px;background:var(--dsw-alias-brand-primary);color:white}
.dshOrchRecipient:not(:has(+.dshOrchDmModel)){margin-inline-end:auto}
@container(max-width:420px){.dshOrchDirectActions .dshOrchRecipient{margin-inline-end:auto}}
.dshOrchDirect .dshOrchSend:disabled{opacity:.42;cursor:default}
.dshOrchDirect [role=alert]{overflow-wrap:anywhere;color:var(--dsw-alias-label-secondary)}

.dshOrchPill[data-active] { color:var(--dsw-alias-label-primary);font-weight:600; }
.dshOrchPill:hover,.dshOrchButton:hover { background:var(--dsw-alias-interactive-bg-hover); }
.dshOrchDialog {
  box-sizing:border-box;width:min(460px,calc(100vw - 32px));max-height:calc(100dvh - 32px);overflow:auto;
  padding:16px;border-radius:12px;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-base);
  border:1px solid var(--dsw-alias-border-l1);font:inherit;font-size:14px;
}
.dshOrchDialog::backdrop { background:color-mix(in srgb, var(--dsw-alias-label-tertiary) 32%, transparent); }
.dshOrchDialogHeader,.dshOrchActions { display:flex;align-items:center;justify-content:space-between;gap:8px; }
.dshOrchActions { justify-content:flex-end;flex-wrap:wrap;margin-top:12px; }
.dshOrchDialog p { margin:8px 0; }
.dshOrchMuted { color:var(--dsw-alias-label-secondary); }
.dshOrchError { color:var(--dsw-alias-state-error-primary); }
.dshOrchField { display:grid;gap:4px;margin-top:12px;min-width:0; }
.dshOrchInput { box-sizing:border-box;max-width:100%;width:100%;padding:6px 8px; }
.dshOrchButton:disabled,.dshOrchInput:disabled { cursor:default;opacity:.55; }
.dshOrchUsage { display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,170px),1fr));gap:12px;margin-top:12px; }
.dshOrchUsage dl { margin:6px 0; }
.dshOrchUsage dl>div { display:flex;justify-content:space-between;gap:8px;margin:2px 0; }
.dshOrchUsage dt { color:var(--dsw-alias-label-secondary); }
.dshOrchUsage dd { margin:0;font-variant-numeric:tabular-nums; }
.dshOrchHead,.dshOrchRead{display:flex;gap:8px;align-items:center;min-width:0;font:inherit;color:inherit;border:0;background:transparent;cursor:pointer;border-radius:6px;text-align:start}
.dshOrchHead{width:100%;padding:4px;font-size:13px;font-variant-numeric:tabular-nums;white-space:nowrap}
.dshOrchRead{font-size:12px;color:var(--dsw-alias-brand-primary);padding:4px 8px}
.dshOrchHead:hover,.dshOrchRead:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dshOrchHead:focus-visible,.dshOrchRead:focus-visible{outline:2px solid var(--dsw-alias-brand-primary)}
.dshOrchMeasure{padding:6px 4px 0;color:var(--dsw-alias-label-secondary);font-size:12px;font-variant-numeric:tabular-nums}
.dshOrchScroll{max-height:min(27rem,50vh);overflow:auto;overscroll-behavior:contain}
.dshOrchWarning{padding:5px 4px;font-size:13px;white-space:pre-wrap;color:var(--dsw-alias-state-error-primary)}
.dshOrchCard pre{margin:4px 8px;max-height:14rem;padding:6px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;background:var(--dsw-alias-markdown-code-block)}
.dshOrchCard {
  box-sizing:border-box;min-width:0;overflow-wrap:anywhere;border-radius:10px;container-type:inline-size;
  color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-base);
  --oc-line:var(--dsw-alias-border-l1);--oc-muted:var(--dsw-alias-label-secondary);--oc-accent:var(--dsw-alias-brand-primary);
  --oc-success:var(--dsw-alias-state-success-primary,light-dark(#087e62,#54d4b2));
}
.dshOrchCard .dshOrchCardTop{padding:4px 8px;gap:2px}
.dshOrchCard .dshOrchHead{flex:1;gap:11px;padding:8px 7px;line-height:1.5}
.dshOrchCard .dshOrchAvatar{width:33px;height:33px;flex:none}
.dshOrchCardMain,.dshOrchCardInfo{min-width:0;display:grid;gap:3px}
.dshOrchCardMain{flex:1}
.dshOrchCardWho{display:flex;align-items:center;min-width:0;gap:8px}
.dshOrchCardWho strong,.dshOrchCardWho span,.dshOrchCardTask{min-width:0;overflow:hidden;text-overflow:ellipsis}
.dshOrchCardWho strong{font-size:13.5px;font-weight:600}
.dshOrchCardWho span{font-size:12px;color:var(--oc-muted);border-inline-start:1px solid var(--oc-line);padding-inline-start:8px;max-width:52%}
.dshOrchCardTask{color:var(--dsw-alias-label-primary);font-size:13.5px;line-height:1.6;white-space:normal;overflow-wrap:anywhere;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2}
.dshOrchHead[aria-expanded=true] .dshOrchCardTask{-webkit-line-clamp:unset}
.dshOrchCard .dshOrchCardWho strong,.dshOrchBoard .dshOrchIdentity strong{font-size:15px;font-weight:600}
.dshOrchCard .dshOrchCardTop .dshOrchChatOpen{width:auto;display:flex;gap:5px;color:var(--oc-accent);padding:6px 8px;font-size:12px;white-space:nowrap;flex:none}
.dshOrchCard .dshOrchChatOpen svg{width:16px;height:16px}
.dshOrchCard .dshOrchCardInfo .dshOrchStepStatus,.dshOrchIdentity .dshOrchStatus{padding:2px 7px;border-radius:6px;background:color-mix(in srgb,currentColor 8%,transparent)}
.dshOrchCard:has([data-status=running]),.dshOrchBoardCard[data-status=running]{border-color:color-mix(in srgb,#4176e6 50%,var(--dsw-alias-border-l1))}
@container (max-width:580px){.dshOrchCard .dshOrchChatOpen span{display:none}}
.dshOrchHead[aria-expanded=true] .dshOrchCardTask{white-space:normal;overflow-wrap:anywhere}
.dshOrchCardInfo{flex:none;justify-items:end;font-size:12px;color:var(--oc-muted)}
.dshOrchCard .dshOrchCardInfo .dshOrchStepStatus{display:flex;gap:5px;align-items:center;font-weight:500;border:0;padding:0;font-size:12px}
.dshOrchCardInfo .dshOrchStepStatus::before{content:'';height:6px;width:6px;border-radius:50%;background:currentColor}
.dshOrchCard .dshOrchCardInfo [data-status=completed]{color:var(--oc-success)}
.dshOrchCard .dshOrchCardInfo [data-status=completed]::before{content:'✓';display:grid;place-items:center;width:12px;height:12px;font-size:10px;line-height:1;border:1px solid currentColor;background:none}
.dshOrchCard .dshOrchCardInfo [data-status=running]{color:var(--oc-accent)}
.dshOrchCard .dshOrchCardInfo [data-status=aborted]{color:var(--oc-muted)}
.dshOrchCardArrow{width:6px;height:6px;flex:none;color:var(--oc-muted);border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:rotate(45deg);margin:0 4px 3px}
.dshOrchCard [aria-expanded=true]>.dshOrchCardArrow{transform:rotate(225deg);margin:3px 4px 0}
.dshOrchCardTabs{display:flex;align-items:stretch;gap:22px;padding-inline:18px;border-block:1px solid var(--oc-line);overflow-x:auto}
.dshOrchCardTabs button{display:flex;align-items:center;gap:6px;white-space:nowrap;color:var(--oc-muted);padding:10px 0;background:none;font:inherit;font-size:13px;cursor:pointer;border:0;border-bottom:2px solid transparent}
.dshOrchCardTabs button[aria-selected=true]{color:var(--oc-accent);border-color:currentColor;font-weight:600}
.dshOrchCardTabs button:hover{color:var(--oc-accent)}
.dshOrchCardTabs button span{background:color-mix(in srgb,currentColor 9%,transparent);border-radius:5px;font-size:12px;padding:1px 6px}
.dshOrchCardTabs button:focus-visible,.dshOrchCard .dshOrchScroll:focus-visible{outline:2px solid var(--oc-accent);outline-offset:-2px}
.dshOrchCard .dshOrchScroll{padding:8px 18px;max-height:min(21rem,42vh);scrollbar-width:thin}
.dshOrchCard .dshOrchScroll[hidden]{display:none}
.dshOrchCard .dshOrchScroll:empty{display:none}
.dshOrchCard .dshOrchTextBody{line-height:1.75;font-size:13.5px}
.dshOrchCard .dshOrchCardMore{justify-content:center;border-top:1px solid var(--oc-line);border-radius:0;width:100%;padding:7px}
.dshOrchCard>.dshOrchMeasure{padding:8px 18px;border-top:1px solid var(--oc-line);background:color-mix(in srgb,var(--oc-muted) 4%,transparent);border-radius:0 0 10px 10px;line-height:1.6}
.dshOrchCard .dshOrchWarning{padding:6px 18px;max-height:7rem;overflow:auto}
.dshOrchCard .dshOrchSteps{border:none;background:none}
.dshOrchCard .dshOrchStep>summary,.dshOrchCard .dshOrchStepReadOnly{gap:10px;padding:8px 0}
.dshOrchCard .dshOrchStep .dshOrchStepStatus{border:none;background:color-mix(in srgb,currentColor 9%,transparent)}
.dshOrchCard .dshOrchStep [data-status=succeeded]{color:var(--oc-success)}
.dshOrchCard .dshOrchStep [data-status=started]{color:var(--oc-accent)}
@container (max-width:510px){
.dshOrchCard .dshOrchHead{gap:7px;padding:6px 2px}
.dshOrchCardWho{display:grid;gap:1px}
.dshOrchCardWho span{max-width:100%;border:none;padding:0}
.dshOrchCard .dshOrchAvatar{width:26px;height:26px}
.dshOrchCardInfo{white-space:normal;max-width:27%;text-align:end;font-size:11px}
.dshOrchCardTabs{gap:14px;padding-inline:10px}
.dshOrchCard .dshOrchScroll,.dshOrchCard>.dshOrchMeasure{padding-inline:10px}
}
@container (max-width:340px){.dshOrchCard .dshOrchAvatar{display:none}.dshOrchCardTabs{gap:9px}.dshOrchCardTabs button{font-size:12px}}
.dshOrchTextBody { margin:8px 0;font-size:14px; }
.dshOrchTextBody :is(p,ul,ol) { margin:6px 0; }
.dshOrchTextBody :is(ul,ol) { padding-inline-start:20px; }
.dshOrchMdHeading { font-weight:600; }
.dshOrchMdTableScroll { max-width:100%;overflow-x:auto;margin:8px 0; }
.dshOrchMdTableScroll:focus-visible { outline:2px solid var(--dsw-alias-label-secondary);outline-offset:-2px; }
.dshOrchMdTable { width:100%;border-collapse:collapse;font:inherit; }
.dshOrchMdTable :is(th,td) {
  min-width:4em;padding:5px 8px;vertical-align:top;text-align:start;
  border:1px solid var(--dsw-alias-border-l1);overflow-wrap:anywhere;
}
.dshOrchMdTable th { font-weight:600;background:var(--dsw-alias-interactive-bg-hover); }
.dshOrchMdTable [data-align="left"] { text-align:left; }
.dshOrchMdTable [data-align="center"] { text-align:center; }
.dshOrchMdTable [data-align="right"] { text-align:right; }
.dshOrchMdCode,.dshOrchToolText {
  box-sizing:border-box;max-height:14rem;overflow:auto;padding:6px 8px;margin:4px 0 8px;white-space:pre-wrap;
  border-radius:6px;background:var(--dsw-alias-markdown-code-block);color:var(--dsw-alias-label-primary);
}
.dshOrchStepRef{min-width:0;color:var(--dsw-alias-label-secondary);font-size:12px;overflow-wrap:anywhere}
.dshOrchStepStatus{flex:none;padding:1px 6px;border:1px solid var(--dsw-alias-border-l1);border-radius:5px;color:var(--dsw-alias-label-primary);font-size:11px;font-weight:600;line-height:1.45;white-space:nowrap}
.dshOrchStepStatus[data-status="failed"]{color:var(--dsw-alias-state-error-primary);border-color:currentColor}
.dshOrchSteps{min-width:0;border:1px solid var(--dsw-alias-border-l1);border-radius:7px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-size:13px;line-height:1.5}
.dshOrchStep+.dshOrchStep{border-block-start:1px solid var(--dsw-alias-border-l1)}
.dshOrchSteps .dshOrchStep{margin:0;padding:0;border-inline-start:0}
.dshOrchStep>summary,.dshOrchSteps .dshOrchStepReadOnly{display:flex;align-items:center;gap:6px;min-width:0;padding:5px 8px;color:var(--dsw-alias-label-primary)}
.dshOrchStep>summary{list-style:none;cursor:pointer}
.dshOrchStep>summary::-webkit-details-marker{display:none}
.dshOrchStep>summary::before{content:'';width:5px;height:5px;flex:none;border:solid var(--dsw-alias-label-secondary);border-width:0 1.5px 1.5px 0;transform:rotate(-45deg);margin-inline:1px 4px}
.dshOrchStep[open]>summary::before{transform:rotate(45deg)}
.dshOrchStep>summary:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dshOrchStep>summary:focus-visible{outline:2px solid var(--dsw-alias-label-secondary);outline-offset:-2px}
.dshOrchStepName{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dshOrchStep[open] .dshOrchStepName,.dshOrchStepReadOnly .dshOrchStepName{white-space:normal;overflow-wrap:anywhere}
.dshOrchStepRef{flex:none;font-variant-numeric:tabular-nums}
.dshOrchToolLabel{display:block;margin:2px 8px 0}

/* ── Pure Orch seat: the composer's single model entry point while the
   Orchestrator preset is active. Chrome mirrors the native chip (28px, 13/20,
   radius-sm, hover fill) so it reads as one of the composer's own controls. ── */
.dshOrchModeSeat{position:relative;display:flex;align-items:center;min-width:0}
.dshOrchModeSeat .dshOrchSeatTrigger[data-menu]{gap:6px;padding:4px 7px;max-width:min(24vw,15em);border-radius:7px}
.dshOrchModeSeat .dshOrchSeatTrigger[data-menu=settings]{flex:none}
.dshOrchModeSeat .dshOrchSeatTrigger[data-active]{color:var(--dsw-alias-brand-primary);background:color-mix(in srgb,currentColor 9%,transparent);font-weight:500}
.dshOrchSeatTrigger svg,.dshOrchSeatRecord svg{flex:none;display:block}
.dshOrchSeatTrigger .dshOrchSeatChevron{width:14px;height:16px}
.dshOrchSeatTrigger .dshOrchWorkSummary{min-width:0;flex:0 1 auto;max-width:10em}
.dshOrchModeSeat .dshOrchSeatPopover{inset-inline-end:calc(-1 * var(--orch-seat-adjust,0px));width:min(338px,calc(100vw - 24px));max-height:min(72vh,580px,var(--orch-seat-space,72vh));grid-template-columns:minmax(0,1fr);padding:8px;overscroll-behavior:contain}
.dshOrchSeatPopover[data-menu=executor]{width:min(384px,calc(100vw - 24px))}
.dshOrchSeatPopover .dshOrchSeatGroup{min-width:0;grid-template-columns:minmax(0,1fr)}
.dshOrchSeatHeading,.dshOrchMemberTools,.dshOrchMemberName,.dshOrchMemberModel,.dshOrchSeatRecord .dshOrchTeamAction{display:flex;align-items:center;gap:6px;min-width:0}
.dshOrchSeatHeading{padding:8px 9px;gap:9px}
.dshOrchSeatHeading strong{font-size:14px}
.dshOrchSeatHeading small,.dshOrchMemberTotal,.dshOrchSeatColumns{font-size:12px;color:var(--dsw-alias-label-secondary)}
.dshOrchSeatHeading>:last-child{margin-inline-start:auto}
.dshOrchTeam .dshOrchSeatHeading .dshOrchTeamAction,.dshOrchSeatPopover .dshOrchAllModels,.dshOrchSeatPopover .dshOrchAddMember,.dshOrchTeamAction[data-action=chat]{color:var(--dsw-alias-brand-primary)}
.dshOrchSeatPopover .dshOrchAllModels{justify-content:space-between}
.dshOrchSeatPopover .dshOrchSeatStats{border-top:1px solid var(--dsw-alias-border-l1);padding-top:6px;min-width:0}
.dshOrchSeatStats .dshOrchSeatHeading{font-weight:500}
.dshOrchSeatPopover .dshOrchSeatPolicy{display:flex;align-items:center;flex-wrap:wrap;justify-content:space-between;order:-1;border-top:0;margin:0;border-bottom:1px solid var(--dsw-alias-border-l1);padding:7px 0 11px}
.dshOrchSeatPopover>.dshOrchSeatHeading{order:-2}
.dshOrchSeatPolicy .dshOrchSeatGroupLabel{color:inherit;font:inherit}
.dshOrchSeatPopover>.dshOrchSeatGroup>.dshOrchSeatRow{min-height:39px}
.dshOrchSearchBox{display:block;position:relative;margin:0 4px 4px}
.dshOrchSearchBox svg{position:absolute;inset-inline-start:10px;top:12px;color:var(--dsw-alias-label-caption)}
.dshOrchSearchBox .dshOrchSeatSearch{padding:7px 8px 7px 33px}
.dshOrchSeatOptions[data-primary] .dshOrchSeatOption{min-height:36px}
.dshOrchSeatOptions[data-primary] .dshOrchSeatOption[data-selected]{color:var(--dsw-alias-brand-primary);background:color-mix(in srgb,currentColor 8%,transparent);font-weight:600}
.dshOrchSeatOptions[data-primary] [data-selected]:after{content:'✓'}
.dshOrchSeatOptions [data-section]{position:relative;margin-top:26px}
.dshOrchSeatOptions [data-section]:before{content:attr(data-section);position:absolute;inset-inline-start:8px;top:-22px;font-size:12px;font-weight:400;color:var(--dsw-alias-label-secondary);pointer-events:none}
.dshOrchSeatPopover .dshOrchSeatConfirm[role=status]{font-size:12px;color:var(--dsw-alias-label-secondary);background:none}
.dshOrchMemberGrid{container-type:inline-size;min-width:0}
.dshOrchSeatRecord{display:grid;grid-template-columns:minmax(0,1.7fr) minmax(0,1fr) auto;align-items:center;gap:6px;padding:4px 6px;min-width:0}
.dshOrchMemberName{background:none;cursor:pointer;color:inherit;border:0;text-align:start;padding:0;font:inherit;gap:8px}
.dshOrchMemberName .dshOrchAvatar{width:29px;height:29px;font-size:11px}
.dshOrchMemberName small,.dshOrchTeam .dshOrchSeatHeading small{font-size:11px;border-radius:5px;color:var(--dsw-alias-brand-primary);background:color-mix(in srgb,currentColor 9%,transparent);padding:1px 5px;flex:none}
.dshOrchMemberModel{margin-inline-start:auto}
.dshOrchMemberModel>span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dshOrchMemberTools{justify-content:flex-end;gap:2px;flex-wrap:wrap}
.dshOrchMemberTools .dshOrchTeamAction{padding:5px}
.dshOrchMemberTools .dshOrchTeamAction[data-action=stop],.dshOrchMemberTools .dshOrchTeamAction[data-action=remove]:hover{color:var(--dsw-alias-state-error-primary)}
.dshOrchTeam .dshOrchMember{padding:4px 0;border:none}
.dshOrchTeam .dshOrchMember[data-detail=true]{background:color-mix(in srgb,var(--dsw-alias-brand-primary) 6%,transparent)}
.dshOrchMemberGrid .dshOrchMember>.dshOrchSeatNote{padding:2px 12px 7px 46px}
.dshOrchTeam[data-table=true] .dshOrchSeatRecord{grid-template-columns:minmax(0,1.4fr) minmax(0,1.15fr) minmax(90px,.68fr) minmax(152px,1fr);padding:12px 18px;gap:14px}
.dshOrchTeam[data-table=true] .dshOrchMemberModel{margin:0;font-size:13px;color:var(--dsw-alias-label-primary)}
.dshOrchTeam[data-table=true] .dshOrchMemberName{font-size:14px}
.dshOrchTeam[data-table=true] .dshOrchMemberGrid{border:1px solid var(--dsw-alias-border-l1);border-radius:12px;overflow:hidden}
.dshOrchTeam[data-table=true] .dshOrchMember+.dshOrchMember{border-top:1px solid var(--dsw-alias-border-l1)}
.dshOrchSeatColumns{background:var(--dsw-alias-bg-layer-1)}
.dshOrchSeatColumns>:last-child{text-align:end}
.dshOrchSettingsPage .dshOrchTeam .dshOrchAddMember{margin:0 0 12px;justify-self:end;width:auto;background:var(--dsw-alias-brand-primary);color:white;border:0;padding:7px 12px}
.dshOrchSettingsPage .dshOrchMemberGrid .dshOrchSeatConfirm{margin:4px 12px 10px}
@container (max-width:700px){
 .dshOrchTeam[data-table=true] .dshOrchSeatRecord{grid-template-columns:minmax(0,1fr) auto;gap:3px 8px;padding:7px 9px}
 .dshOrchTeam[data-table=true] .dshOrchSeatColumns{display:none}
 .dshOrchTeam[data-table=true] .dshOrchMemberTools{grid-row:1;grid-column:2}
 .dshOrchTeam[data-table=true] .dshOrchMemberTotal{text-align:end}
 .dshOrchMemberTools [data-action=chat]>span{display:none}
}
@media(max-width:680px){.dshOrchModeSeat .dshOrchSeatTrigger[data-menu]{gap:3px;padding-inline:5px}.dshOrchModeSeat .dshOrchSeatChevron{display:none}.dshOrchModeSeat .dshOrchSeatTrigger[data-menu=executor] .dshOrchSeatText{display:none}.dshOrchModeSeat .dshOrchSeatTrigger[data-menu=executor]{max-width:32vw}}
.dshOrchPrimarySettings summary{display:flex;align-items:center;justify-content:space-between;cursor:pointer;font-size:12px;color:var(--dsw-alias-label-secondary);padding:8px;border-top:1px solid var(--dsw-alias-border-l1)}
.dshOrchPrimarySettings[open] summary svg{transform:rotate(180deg)}
.dshOrchSeatRecord .dshOrchMemberTools .dshOrchTeamAction[data-action=chat]{color:var(--dsw-alias-brand-primary)}
.dshOrchSeatPopover .dshOrchMemberName strong{font-weight:600;overflow-wrap:anywhere;min-width:0}
.dshOrchSeatPopover .dshOrchMemberTools{max-width:90px}
.dshOrchSeatPopover .dshOrchSeatRecord .dshOrchMemberModel{max-width:100%}
.dshOrchSeatPopover .dshOrchSeatRecord .dshOrchTeamAction[data-action=select]{padding-inline:2px}
.dshOrchModeSeat .dshOrchSeatTrigger .dshOrchWorkSummary{flex:0 1 auto;min-width:0}
.dshOrchSeatTrigger{
  display:flex;align-items:center;gap:4px;min-width:0;max-width:min(52vw,26em);height:28px;padding:0 4px 0 8px;
  border:none;border-radius:var(--dsw-radius-sm);outline:none;background:transparent;
  color:var(--dsw-alias-label-secondary);font:inherit;font-size:13px;line-height:20px;font-weight:400;cursor:pointer;
}
@media (hover:hover){.dshOrchSeatTrigger:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}}
.dshOrchSeatTrigger:focus-visible{box-shadow:0 0 0 2px var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary))}
.dshOrchSeatTrigger:disabled{color:var(--dsw-alias-label-dimmed);cursor:default}
.dshOrchSeatTrigger[data-active]{color:var(--dsw-alias-label-primary);font-weight:600}
.dshOrchWorkSummary{font-size:12px;line-height:18px;font-weight:550;font-variant-numeric:tabular-nums;border-radius:6px;padding:1px 6px;color:var(--dsw-alias-brand-primary);background:color-mix(in srgb,currentColor 9%,transparent);white-space:nowrap}
.dshOrchWorkSummary[data-phase=review]{color:var(--dsw-alias-label-primary);background:color-mix(in srgb,#e29718 18%,transparent)}
.dshOrchWorkSummary[data-phase=offline]{color:var(--dsw-alias-label-secondary)}
.dshOrchSeatTrigger .dshOrchWorkSummary{flex:none;box-sizing:border-box;max-width:calc(100% - 18px);overflow:hidden;text-overflow:ellipsis}
.dshOrchWorkRow{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:4px 8px;font-size:13px;overflow-wrap:anywhere}
.dshOrchWorkRow .dshOrchTeamAction{flex:none;color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l1)}
.dshOrchSeatText{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dshOrchSeatFlag{flex:none;color:var(--dsw-alias-label-caption);font-size:12px}
.dshOrchSeatChevron{flex:none;width:12px;height:12px;transition:transform .12s ease}
.dshOrchSeatTrigger[aria-expanded="true"] .dshOrchSeatChevron{transform:rotate(180deg)}
.dshOrchSeatPopover{
  position:absolute;inset-inline-end:0;bottom:calc(100% + 6px);z-index:32;box-sizing:border-box;
  display:grid;gap:2px;min-width:min(300px,calc(100vw - 24px));max-width:min(420px,calc(100vw - 24px));
  max-height:min(60vh,420px);overflow:auto;padding:6px;border-radius:12px;
  border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-base);
  color:var(--dsw-alias-label-primary);box-shadow:0 12px 32px color-mix(in srgb, var(--dsw-alias-label-tertiary) 24%, transparent);
  font-size:13px;line-height:20px;
}
.dshOrchSeatGroup{display:grid;gap:2px;padding:2px 0}
.dshOrchTeam,.dshOrchMember{min-width:0;grid-template-columns:minmax(0,1fr);overflow-wrap:anywhere}
.dshOrchMember{display:grid;padding:5px 0;border-bottom:1px solid var(--dsw-alias-border-l1)}
.dshOrchRoster>summary{cursor:pointer;padding:6px 8px;font-weight:600;color:var(--dsw-alias-label-primary)}
.dshOrchRoster>summary:hover{border-radius:8px;background:var(--dsw-alias-interactive-bg-hover)}
.dshOrchMemberActions{display:flex;flex-wrap:wrap;align-items:center;gap:4px}
.dshOrchTeamAction{font:inherit;color:var(--dsw-alias-label-secondary);background:none;border:0;cursor:pointer;border-radius:6px;padding:4px 8px;font-size:12px}
.dshOrchTeamAction:not(:disabled):hover{background:var(--dsw-alias-interactive-bg-hover)}
.dshOrchTeamAction:disabled{cursor:default;opacity:.55}
.dshOrchTeam .dshOrchSeatConfirm{min-width:0;grid-template-columns:minmax(0,1fr)}
.dshOrchTeamPicker{min-width:0;container-type:inline-size}
.dshOrchTeam .dshOrchTeamPicker>.dshOrchSeatRow{margin:0;justify-content:flex-start;border:1px solid var(--dsw-alias-border-l1);min-height:34px}
.dshOrchTeamPicker .dshOrchSeatOptions{min-width:0;padding:4px 0}
.dshOrchTeamChoices{max-height:min(248px,32dvh);overflow:auto;overscroll-behavior:contain;scrollbar-width:thin}
.dshOrchTeamPicker .dshOrchSeatOption{min-height:34px}
.dshOrchTeamPicker .dshOrchSeatOptionMeta{flex:0 1 auto;min-width:0;max-width:44%;overflow-wrap:anywhere;white-space:normal}
.dshOrchTeamPicker .dshOrchSeatOptionName{white-space:normal;overflow-wrap:anywhere}
.dshOrchTeamPicker :is(.dshOrchSeatOption,.dshOrchSeatSearch):focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}
@container (max-width:340px){
  .dshOrchTeamPicker :is(.dshOrchSeatRow,.dshOrchSeatOption){display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 6px}
  .dshOrchTeamPicker .dshOrchSeatRowValue,.dshOrchTeamPicker .dshOrchSeatOptionMeta{grid-column:1;max-width:100%;text-align:start;white-space:normal;overflow-wrap:anywhere}
  .dshOrchTeamPicker [aria-hidden=true]{grid-column:2;grid-row:1 / span 2}
}
.dshOrchTeam [data-danger=true]{color:var(--dsw-alias-state-error-primary)}
.dshOrchTeam .dshOrchInput{min-width:0}
.dshOrchSeatGroup+.dshOrchSeatGroup{border-block-start:1px solid var(--dsw-alias-border-l1);margin-block-start:4px;padding-block-start:6px}
.dshOrchSeatGroupLabel{padding:2px 8px;color:var(--dsw-alias-label-caption);font-size:11px;font-weight:600;letter-spacing:.02em}
.dshOrchSeatRow{
  display:flex;align-items:center;gap:8px;width:100%;box-sizing:border-box;padding:6px 8px;
  border:none;border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary);
  font:inherit;text-align:start;cursor:pointer;
}
.dshOrchSeatRow:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}
.dshOrchSeatRow:focus-visible{outline:2px solid var(--dsw-alias-label-secondary);outline-offset:-2px}
.dshOrchSeatRow:disabled{cursor:default;opacity:.55}
.dshOrchSeatRow[data-active]{font-weight:600}
.dshOrchSeatRowLabel{flex:none;color:var(--dsw-alias-label-secondary)}
.dshOrchSeatRowValue{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:end}
.dshOrchSeatRowArrow{flex:none;width:12px;height:12px;color:var(--dsw-alias-label-tertiary)}
.dshOrchSeatOption{
  display:flex;align-items:center;gap:8px;width:100%;box-sizing:border-box;padding:5px 8px;
  border:none;border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary);
  font:inherit;text-align:start;cursor:pointer;
}
.dshOrchSeatOption:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}
.dshOrchSeatOption[data-selected]{background:var(--dsw-alias-interactive-bg-selected,var(--dsw-alias-interactive-bg-hover))}
.dshOrchSeatOption:disabled{cursor:default;opacity:.55}
.dshOrchSeatOptionName{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dshOrchSeatOptionMeta{flex:none;color:var(--dsw-alias-label-caption);font-size:11px}
.dshOrchSeatSearch{box-sizing:border-box;width:100%;margin:2px 0 4px;padding:5px 8px;border-radius:8px;
  border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-base);color:inherit;font:inherit}
.dshOrchSeatNote{padding:2px 8px 4px;color:var(--dsw-alias-label-caption);font-size:12px;overflow-wrap:anywhere}
.dshOrchSeatError{padding:4px 8px;border-radius:8px;color:var(--dsw-alias-state-error-primary);font-size:12px}
.dshOrchSeatConfirm{display:grid;gap:8px;padding:8px;border-radius:10px;background:var(--dsw-alias-bg-layer-1)}
.dshOrchSeatConfirmActions{display:flex;justify-content:flex-end;gap:8px}
.dshOrchPoolBody{display:grid;gap:6px;padding:4px 6px 6px}
.dshOrchPoolScopeRow,.dshOrchPoolFooter{display:flex;flex-wrap:wrap;align-items:center;gap:4px}
.dshOrchPoolChip{
  padding:2px 8px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1);
  background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:11px;cursor:pointer;
}
.dshOrchPoolChip:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dshOrchPoolChip[data-active]{background:var(--dsw-alias-interactive-bg-selected,var(--dsw-alias-interactive-bg-hover));color:var(--dsw-alias-label-primary);font-weight:600}
.dshOrchPoolChip:disabled{opacity:.5;cursor:default}
.dshOrchPoolBanner{padding:4px 8px;border-radius:8px;font-size:11px;line-height:1.4;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-state-error-primary)}
.dshOrchPoolItem{display:flex;align-items:center;gap:6px;padding:4px 6px;border-radius:8px;background:var(--dsw-alias-bg-layer-1)}
.dshOrchPoolIndex{flex:none;color:var(--dsw-alias-label-caption);font-size:11px;font-variant-numeric:tabular-nums;width:16px}
.dshOrchPoolName{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px}
.dshOrchPoolTag{flex:none;padding:1px 5px;border-radius:6px;font-size:10px;line-height:1.4;font-weight:600}
.dshOrchPoolTag[data-tone="ok"]{background:color-mix(in srgb,#10b981 16%,transparent);color:#10b981}
.dshOrchPoolTag[data-tone="warn"]{background:color-mix(in srgb,#f59e0b 18%,transparent);color:#d97706}
.dshOrchPoolTag[data-tone="error"]{background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 16%,transparent);color:var(--dsw-alias-state-error-primary)}
.dshOrchPoolBtns{display:flex;align-items:center;gap:2px;flex:none}
.dshOrchPoolMiniBtn{
  width:20px;height:20px;padding:0;border:none;border-radius:6px;background:transparent;
  color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;line-height:1;cursor:pointer;
}
.dshOrchPoolMiniBtn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dshOrchPoolMiniBtn:disabled{opacity:.35;cursor:default}
.dshOrchChartBox{display:grid;gap:4px;padding:4px 8px}
.dshOrchChartLegend{display:flex;flex-wrap:wrap;gap:6px 10px;font-size:11px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.dshOrchChartLegendItem{display:inline-flex;align-items:center;gap:4px}
.dshOrchChartDot{width:7px;height:7px;border-radius:999px;display:inline-block}
.dshOrchDotTotal{background:var(--dsw-alias-label-tertiary,#94a3b8)}
.dshOrchDotPlanner{background:#3b82f6}
.dshOrchDotExecutor{background:#10b981}
.dshOrchChartSvg{width:100%;height:84px;display:block;overflow:visible}
.dshOrchChartGrid{stroke:var(--dsw-alias-border-l1);stroke-width:.75;stroke-dasharray:2 2}
.dshOrchChartAxis{stroke:var(--dsw-alias-border-l2,var(--dsw-alias-border-l1));stroke-width:1}
.dshOrchChartAreaPlanner{fill:color-mix(in srgb,#3b82f6 12%,transparent)}
.dshOrchChartAreaExecutor{fill:color-mix(in srgb,#10b981 12%,transparent)}
.dshOrchChartLineTotal{fill:none;stroke:var(--dsw-alias-label-tertiary,#94a3b8);stroke-width:1;stroke-dasharray:3 2}
.dshOrchChartLinePlanner{fill:none;stroke:#3b82f6;stroke-width:1.75;stroke-linejoin:round;stroke-linecap:round}
.dshOrchChartLineExecutor{fill:none;stroke:#10b981;stroke-width:1.75;stroke-linejoin:round;stroke-linecap:round}
.dshOrchChartPointPlanner{fill:#3b82f6}
.dshOrchChartPointExecutor{fill:#10b981}
.dshOrchChartTick{fill:var(--dsw-alias-label-caption);font-size:9px;font-variant-numeric:tabular-nums}
.dshOrchChartEmpty{padding:4px 8px;color:var(--dsw-alias-label-caption);font-size:11px}
.dshOrchUsageMeta{padding:0 8px 2px;color:var(--dsw-alias-label-caption);font-size:11px;display:grid;gap:1px;font-variant-numeric:tabular-nums}

/* Hide the native model seat only while our Orch seat is mounted. Relies on
   DSH's documented [data-slot] anchors in InputBar: [data-slot="conversation.input.right"]
   precedes [data-slot="conversation.input.model"] as a direct sibling.
   Non-Orchestrator sessions render no .dshOrchModeSeat, so the native/pretty-cool
   model picker stays untouched. */
[data-slot="conversation.input.right"]:has(.dshOrchModeSeat) ~ [data-slot="conversation.input.model"] {
  display: none !important;
}
`;
		//#endregion
		//#region src/client/index.jsx
		const NS = "dsh-orch-mode";
		const name = NS;
		const inject = [
			"slots",
			"locale",
			"connection",
			"sessions",
			"uiConversation",
			"modelDirectories", "uiWorkspace"
		];
		function apply(ctx) {
			const connection = ctx.get("connection");
			const sessions = ctx.get("sessions");
			const uiConversation = ctx.get("uiConversation");
			const modelDirectories = ctx.get("modelDirectories");
			const rpc = (endpoint, payload, signal) => connection.rpc.call("/api", endpoint.startsWith(`${NS}/`) ? endpoint : `${NS}/${endpoint}`, payload, signal);
			const composer = createOrchComposer(rpc, sessions, connection);
			const chat = nativeLinks(rpc, ctx.get('uiWorkspace'));
			ctx.slots.inject('conversation.composer', () => ctx.slots.register({
				name: 'conversation.composer', priority: -11, locale: NS, select: chat.select
			}, ExecutorInput));
			ctx.effect(() => ctx.locale.register(NS, dictionaries), `${NS}: translations`);
			ctx.effect(() => {
				const style = document.createElement("style");
				style.dataset.plugin = NS;
				style.textContent = STYLE;
				document.head.append(style);
				return () => style.remove();
			}, `${NS}: scoped styling`);
			const sessionProps = (sessionId) => ({
				sessionId,
				composer,
				store: composer.forSession(sessionId),
				openChat: (childId, identity) => chat.open(sessionId, childId, identity),
				modelDirectories,
				available: !!sessionId && sessions.subagentAddress(sessionId) === void 0
			});
			ctx.slots.inject("conversation.input.right", () => ctx.slots.register({
				name: "conversation.input.right",
				id: `${NS}-capsule`,
				order: 14,
				locale: NS,
				inject: sessionProps
			}, OrchModelCapsule));
			ctx.slots.inject('conversation.session.header.actions', () => ctx.slots.register({
				name:'conversation.session.header.actions', id:`${NS}-siblings`,order:-100,locale:NS,
				inject:id=>{
					const address=id && sessions.subagentAddress(id);
					if(!address || !chat.select({session:{subagent:{address}}})) return {};
					const parent=sessionProps(address.parentSessionId);
					return {child:address.childSessionId,board:parent.store.board,openChat:parent.openChat};
				}
			},ExecutorLineage));
			ctx.slots.inject('conversation.view', () => ctx.slots.register({
				name: 'conversation.view', id: `${NS}-board`, order: 1000, locale: NS,
				label: () => ctx.locale.bind(NS)('orchBoard'), inject: id=>{
					const addr=id && sessions.subagentAddress(id);
					if (addr && chat.select({session:{subagent:{address:addr}}})) return {...sessionProps(addr.parentSessionId),childView:true};
					return sessionProps(id);
				}
			}, BoardView));
			ctx.effect(() => uiConversation.events.register(orchExchangeDefinition), `${NS}: conversation exchange`);
			ctx.slots.inject("conversation.chat.node", () => ctx.slots.register({
				name: "conversation.chat.node",
				key: ORCH_EXCHANGE_KIND,
				locale: NS,
				inject: sessionProps
			}, OrchExchangeNode));
		}
		//#endregion
		exports.apply = apply;
		exports.inject = inject;
		exports.name = name;
		return module.exports;
	}
});
