/** Parser capability, never proof that a hook is installed or a native prompt is visible. */
export const attentionCapabilities = [
  { source: "claude-code", adapter: "claude-hook", events: ["PermissionRequest", "Notification", "AskUserQuestion", "ExitPlanMode", "Elicitation"], limitation: "原生配置和展示待验；通知无 ID 时仅为观察提醒" },
  { source: "antigravity", adapter: "antigravity-hook", events: ["ask_question"], limitation: "需在 ~/.gemini/antigravity/hooks/hooks.json 等目录显式启用；仅提问与生命周期观察，无远程回填" },
  { source: "codex", adapter: "codex-hook", events: ["PermissionRequest", "request_user_input"], limitation: "CLI hook 与 Desktop 运行时需分别验证；MCP/其他审批仅状态观察" },
  { source: "cursor", adapter: "cursor-hook", events: [], limitation: "生命周期可观测；原生提问/审批捕获尚未验证，不能用普通 PreToolUse 代替" },
  { source: "kimi", adapter: "kimi-hook", events: ["PermissionRequest", "AskUserQuestion", "ExitPlanMode"], limitation: "官方 Kimi hooks 格式；旧 Claude 包装实例需用 kimi-claude-hook" },
  { source: "glm", adapter: "glm-claude-hook", events: ["PermissionRequest", "AskUserQuestion", "ExitPlanMode"], limitation: "仅 Claude 包装实例；官方 ZCode 仍仅会话扫描" },
  { source: "codebuddy", adapter: "codebuddy-hook", events: ["PermissionRequest", "Notification", "AskUserQuestion", "Elicitation"], limitation: "CLI hooks Beta；不同版本 MCP 事件实际触发待验" },
  { source: "qoder", adapter: "qoder-hook", events: ["PermissionRequest", "Notification", "AskUserQuestion", "ExitPlanMode"], limitation: "CLI 与 IDE hooks 能力不同，须逐宿主启用" },
  { source: "qwen", adapter: "qwen-hook", events: ["PermissionRequest", "Notification", "ask_user_question", "exit_plan_mode"], limitation: "使用 Qwen 工具名，不能套用 Claude matcher" },
  { source: "opencode", adapter: "opencode-event", events: ["permission.asked", "permission.replied", "question.asked", "question.replied", "question.rejected"], limitation: "事件解码已支持；需接同一运行时事件订阅，未自动安装插件" },
  { source: "grok", adapter: null, events: [], limitation: "官方 hook 为 camelCase；通知子类型/计划审批事件未取得可靠合同，仍仅会话扫描" },
  { source: "dsh", adapter: null, events: [], limitation: "插件/协议接入待验证，不能把会话更新时间当成 HITL" },
  { source: "workbuddy", adapter: null, events: [], limitation: "仅数据库明确等待状态的降级观察，无请求级事件" },
  { source: "devin", adapter: null, events: [], limitation: "本地 CLI 仅会话/进程观察，不能套用云 API 的等待状态" },
].map((item) => ({ ...item, installed: "unknown" as const, native_verified: false, remote_reply: false }));
