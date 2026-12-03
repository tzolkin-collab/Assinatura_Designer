import { draftRefusal, readFinalGate } from '../designerBrain/finalGate.js';

/**
 * Shared final-gate check before delivering/exporting a design: blocks pieces with
 * unreviewed text unless `confirmDraft` is explicitly set.
 */
export function assertDeliverableContent(
  content: unknown,
  action: string,
  confirmDraft: boolean | undefined,
  createBlockError: (message: string) => Error,
): void {
  const gate = readFinalGate(content);
  if (!gate || gate.blocking.length === 0 || confirmDraft) return;
  throw createBlockError(draftRefusal(gate, action));
}
