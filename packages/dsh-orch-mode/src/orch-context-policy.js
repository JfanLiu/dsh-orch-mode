// DSH 0.3 does not advertise conversation-only adapters in ModelInfo yet.
// Only opt in known stateful adapters; unknown routes keep DSH safeguards.
const remoteSessions = new Set(['antigravity-acp'])
export const managesOwnContext = route => remoteSessions.has(route?.provider)
