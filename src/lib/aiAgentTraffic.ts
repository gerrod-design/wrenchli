// The AI-agent pattern table and matcher live in the root middleware.ts,
// which must stay self-contained (it imports nothing; see the header note
// there). This module re-exports them so app-side code and the unit tests
// have a normal src/ import path to the exact code the middleware ships.
// Same pattern as src/lib/doorRouting.ts.
export { AI_AGENT_PATTERNS, matchAiAgent, recordAiTrafficHit } from "../../middleware";
export type { AiAgentClass, AiAgentPattern, AiTrafficHit } from "../../middleware";
