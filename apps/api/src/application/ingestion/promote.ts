/**
 * Promote facade.
 *
 * The promote step — turning a discovered job into a live listing — is
 * split across sibling modules; this facade re-exports the public
 * surface so existing imports (cron, tests) keep working unchanged:
 *
 * - ./promoteShared (Promote* types, legacy row shapes, parsing helpers)
 * - ./promoteGate (freshness window, walk-in drive gate: checkDriveGate)
 * - ./promotePayload (legacy row -> admin listing contract mapping)
 * - ./promotePublish (publish one gated candidate, duplicate lookup)
 * - ./promoteCandidates (read legacy ingestion tables)
 * - ./promoteCycle (runPromote: fetch, gate, publish, report)
 *
 * Nothing in those modules may import from promote.ts: this facade
 * imports them, so an import back would be a cycle.
 */

export type { PromoteHold, PromoteHoldReason, PromoteOptions, PromoteReport, PromoteSource } from './promoteShared';
export { checkDriveGate } from './promoteGate';
export { runPromote } from './promoteCycle';
