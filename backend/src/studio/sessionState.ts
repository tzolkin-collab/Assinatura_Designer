export const SESSION_PHASES = [
  'listening',
  'clarifying',
  'ready',
  'running',
  'reviewing',
  'revising',
  'done',
  'error',
] as const;

export type SessionPhase = typeof SESSION_PHASES[number];

export type WorkerStatus = 'idle' | 'running' | 'done' | 'error';

export type ReviewMode = 'auto' | 'manual';

export type FabricaQuestionKind = 'palette' | 'format' | 'priority' | 'brief' | 'style' | 'generic' | 'image-candidates' | 'font-compare';

export interface FabricaQuestionOption {
  id: string;
  label: string;
  description?: string;
  value?: string;
  /** Miniatura clicável (ex.: comparação de fonte original vs sugerida) — a
   *  opção em si já É a escolha, a imagem só ilustra o que ela representa. */
  imageUrl?: string;
}

export interface FabricaQuestion {
  id: string;
  kind: FabricaQuestionKind;
  question: string;
  options: FabricaQuestionOption[];
  allowFreeform: boolean;
  allowSkip: boolean;
  mode: ReviewMode;
  field?: string;
  helperText?: string;
  /**
   * Quem pediu a pergunta. `'model'` (default) passa pelo portão do registro de
   * decisões — teto por conversa e recusa de repetição. `'system'` é ponto de decisão
   * do pipeline (amostra de estilo, candidatos de imagem, regra de foto, roteiro):
   * resposta determinística, fora do teto. Ver studio/questionLedger.ts.
   */
  source?: 'model' | 'system';
  /** Miniaturas SÓ ilustrativas mostradas acima das opções (ex.: bundle de N
   *  candidatos de imagem da biblioteca) — ao contrário de options[].imageUrl,
   *  não são clicáveis nem correspondem 1:1 a uma opção. */
  previewImages?: Array<{ url: string; label: string }>;
}

/**
 * Uma decisão do modo guiado já tomada nesta conversa. O registro é o que impede a
 * mesma pergunta de voltar depois de respondida (regra 4 de
 * docs/features/06_modo_guiado_pergunta_ativa.md).
 */
export interface AnsweredQuestion {
  /** Chave normalizada da pergunta (ver normalizeQuestionKey). */
  key: string;
  /** Texto da pergunta, como foi mostrado. */
  question: string;
  /** O que a pessoa respondeu (label da opção, texto livre ou "pular"). */
  answer: string;
  at: number;
  /** Campo que a pergunta resolvia, quando o modelo o informou ("palette", "format"). */
  field?: string;
}

export interface PresentationConfig {
  autoMode?: boolean;
  requirePaletteConfirmation?: boolean;
  paletteApproved?: string[];
  paletteDirection?: string;
  paletteNotes?: string;
  visualVibe?: string;
  boldness?: 'safe' | 'balanced' | 'bold';
  photoPreference?: 'minimal' | 'balanced' | 'high';
  imageryStyle?: string;
  allowGeneratedGraphics?: boolean;
  allowSvgLayouts?: boolean;
  notes?: string;
}

export function isActiveGenerationPhase(phase: SessionPhase): boolean {
  return phase === 'running' || phase === 'reviewing' || phase === 'revising';
}
