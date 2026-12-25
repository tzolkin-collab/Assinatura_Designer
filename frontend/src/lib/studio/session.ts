import type { SessionPhase } from '@/types';

export {
  SESSION_PHASES,
  type SessionPhase,
  type WorkerStatus,
  type ReviewMode,
  type FabricaQuestionKind,
  type FabricaQuestionOption,
  type FabricaQuestion,
  type PresentationConfig,
} from '@/types';

export function isActiveGenerationPhase(phase: SessionPhase): boolean {
  return phase === 'running' || phase === 'reviewing' || phase === 'revising';
}
