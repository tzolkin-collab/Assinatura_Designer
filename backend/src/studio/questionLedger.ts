// Registro de decisões do modo guiado: o que já foi perguntado e respondido nesta
// conversa. Regras em docs/features/06_modo_guiado_pergunta_ativa.md.
//
// Existe porque o modelo não lembra sozinho. A pergunta ia para a tela dentro da tag
// [QUESTION:{...}], e `stripQuestionTag` a removia da mensagem persistida — quando a
// resposta do modelo era SÓ a tag, o histórico guardava uma mensagem de assistente
// VAZIA. No turno seguinte o modelo via "usuário pediu um carrossel / assistente disse
// nada / usuário disse 'Minimalista'" e, obediente ao checklist pré-geração, fazia a
// MESMA pergunta de novo. Como `parseQuestionTag` gera um uuid novo a cada vez, o
// frontend tratava a repetição como pergunta nova e puxava a tela para o cartão: o
// "pop-up que volta". Aqui o servidor passa a ter a memória que o modelo não tem, e
// decide se a pergunta aparece.
//
// Funções puras, sem Redis nem WS: testáveis isoladas.

import type { AnsweredQuestion, FabricaQuestion } from './sessionState.js';

/** Teto de perguntas DO MODELO por conversa antes da primeira geração (regra 2). */
export const MAX_MODEL_QUESTIONS = 2;

/** Acima disto duas perguntas são "a mesma pergunta em outras palavras". */
const SIMILARITY_THRESHOLD = 0.6;

/** Palavras curtas e de ligação não distinguem uma pergunta de outra. */
const STOPWORDS = new Set([
  'a', 'ao', 'aos', 'as', 'com', 'como', 'da', 'das', 'de', 'do', 'dos', 'e', 'em', 'essa',
  'esse', 'essas', 'esses', 'esta', 'este', 'eu', 'na', 'nas', 'no', 'nos', 'o', 'os', 'ou',
  'para', 'pra', 'por', 'qual', 'quais', 'que', 'se', 'sua', 'seu', 'suas', 'seus', 'um',
  'uma', 'voce', 'vai', 'ser', 'tem', 'mais', 'prefere', 'quer', 'gostaria',
]);

/**
 * Chave estável de uma pergunta: sem acento, sem pontuação, sem caixa. Duas emissões
 * literalmente iguais do modelo colapsam na mesma chave.
 */
export function normalizeQuestionKey(question: string): string {
  return question
    .normalize('NFD')
    .replace(/[̀-ͯ]/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
}

function contentTokens(question: string): Set<string> {
  return new Set(
    normalizeQuestionKey(question)
      .split(' ')
      .filter((t) => t.length > 2 && !STOPWORDS.has(t)),
  );
}

/** Jaccard sobre as palavras de conteúdo: 1 = mesma pergunta, 0 = nada em comum. */
export function questionSimilarity(a: string, b: string): number {
  const ta = contentTokens(a);
  const tb = contentTokens(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let comuns = 0;
  for (const t of ta) if (tb.has(t)) comuns += 1;
  return comuns / (ta.size + tb.size - comuns);
}

/**
 * Esta pergunta já foi respondida nesta conversa? Casa pela chave exata, pelo `field`
 * (quando o modelo o informa — "palette", "format"...) ou por semelhança de palavras,
 * porque o modelo reformula a mesma dúvida a cada turno em vez de repeti-la igual.
 */
export function findAnswered(
  ledger: AnsweredQuestion[] | undefined,
  question: string,
  field?: string,
): AnsweredQuestion | undefined {
  if (!ledger || ledger.length === 0) return undefined;
  const key = normalizeQuestionKey(question);
  return ledger.find(
    (a) =>
      a.key === key ||
      (field !== undefined && a.field === field) ||
      questionSimilarity(a.question, question) >= SIMILARITY_THRESHOLD,
  );
}

/**
 * Grava a resposta. Idempotente por chave: responder duas vezes a mesma pergunta não
 * duplica a decisão, só atualiza o que foi respondido.
 */
export function recordAnswer(
  ledger: AnsweredQuestion[] | undefined,
  question: FabricaQuestion,
  answer: string,
  at = Date.now(),
): AnsweredQuestion[] {
  const entrada: AnsweredQuestion = {
    key: normalizeQuestionKey(question.question),
    question: question.question,
    answer: answer.trim(),
    at,
    ...(question.field ? { field: question.field } : {}),
  };
  const atual = ledger ?? [];
  const i = atual.findIndex((a) => a.key === entrada.key);
  if (i >= 0) {
    const copia = atual.slice();
    copia[i] = entrada;
    return copia;
  }
  return [...atual, entrada];
}

export type QuestionVerdict =
  | { admit: true }
  | { admit: false; reason: 'ja-respondida'; previous: AnsweredQuestion }
  | { admit: false; reason: 'teto-de-perguntas' | 'geracao-em-curso' | 'ja-gerou' | 'modo-automatico' };

/**
 * O portão da regra 1, 2 e 4: o modelo PEDE a pergunta, o servidor decide se ela
 * aparece. Perguntas do sistema (pausas do pipeline) não passam por aqui — são pontos
 * de decisão determinísticos, não dúvidas do modelo.
 */
export function admitModelQuestion(params: {
  question: string;
  field?: string;
  answered?: AnsweredQuestion[];
  askedCount?: number;
  /** Fase atual da sessão. */
  generationActive: boolean;
  /** A conversa já produziu uma peça? Daí em diante o pedido é ajuste. */
  hasGenerated: boolean;
  /** A pessoa pediu modo automático (ou pulou): o sistema decide sozinho. */
  autoMode: boolean;
}): QuestionVerdict {
  if (params.generationActive) return { admit: false, reason: 'geracao-em-curso' };
  if (params.hasGenerated) return { admit: false, reason: 'ja-gerou' };
  if (params.autoMode) return { admit: false, reason: 'modo-automatico' };

  const previous = findAnswered(params.answered, params.question, params.field);
  if (previous) return { admit: false, reason: 'ja-respondida', previous };

  if ((params.askedCount ?? 0) >= MAX_MODEL_QUESTIONS) {
    return { admit: false, reason: 'teto-de-perguntas' };
  }
  return { admit: true };
}

/**
 * Bloco de memória que vai no systemInstruction de TODA chamada (regra 6). É o que
 * impede o modelo de recomeçar o checklist pré-geração a cada turno.
 */
export function answeredQuestionsBlock(ledger: AnsweredQuestion[] | undefined): string {
  if (!ledger || ledger.length === 0) return '';
  const linhas = ledger.map((a) => `- ${a.question} → **${a.answer}**`).join('\n');
  return [
    '## Já decidido nesta conversa',
    'Estas perguntas JÁ foram respondidas pela pessoa. São decisões fechadas: use-as e',
    'NUNCA pergunte isso de novo, nem com outras palavras. Se precisar de algo que não',
    'está aqui, pergunte só esse algo.',
    linhas,
  ].join('\n');
}

/**
 * Como a pergunta do assistente fica registrada no histórico quando a resposta do
 * modelo era só a tag (regra 6). Sem isto o histórico guardava string vazia e o modelo
 * não tinha como saber que havia perguntado.
 */
export function questionAsHistoryText(question: FabricaQuestion): string {
  const opcoes = question.options.map((o) => o.label).filter(Boolean);
  const sufixo = opcoes.length > 0 ? `\n\nOpções: ${opcoes.join(' · ')}` : '';
  return `${question.question}${sufixo}`;
}

/**
 * O que o modelo lê no turno em que a resposta chega. A mensagem PERSISTIDA continua
 * sendo o que a pessoa respondeu (o chat não fica poluído); a ligação pergunta→resposta
 * viaja só neste turno, como já acontece com a nota de interrupção.
 */
export function answerNoteForModel(question: FabricaQuestion, answer: string): string {
  return `A mensagem abaixo é a resposta à pergunta ativa "${question.question}". Resposta: "${answer.trim()}". Essa decisão está fechada — siga com ela e não pergunte isso de novo.`;
}
