// Registro de decisões do modo guiado (funções puras). Regras em
// docs/features/06_modo_guiado_pergunta_ativa.md.

import { describe, it, expect } from 'vitest';
import {
  MAX_MODEL_QUESTIONS,
  admitModelQuestion,
  answerNoteForModel,
  answeredQuestionsBlock,
  findAnswered,
  normalizeQuestionKey,
  questionAsHistoryText,
  questionSimilarity,
  recordAnswer,
} from '../../studio/questionLedger';
import type { FabricaQuestion } from '../../studio/sessionState';

const pergunta = (question: string, extra: Partial<FabricaQuestion> = {}): FabricaQuestion => ({
  id: 'q1', kind: 'generic', question, options: [{ id: 'a', label: 'Minimalista' }, { id: 'b', label: 'Vibrante' }],
  allowFreeform: true, allowSkip: true, mode: 'manual', ...extra,
});

const base = { generationActive: false, hasGenerated: false, autoMode: false };

describe('chave e semelhança', () => {
  it('a chave ignora acento, caixa e pontuação', () => {
    expect(normalizeQuestionKey('Qual o ESTILO visual?!')).toBe(normalizeQuestionKey('qual o estilo visual'));
    expect(normalizeQuestionKey('Qual a direção?')).toBe('qual a direcao');
  });

  it('a mesma dúvida com outras palavras é reconhecida; dúvidas diferentes não', () => {
    expect(questionSimilarity('Qual o estilo visual?', 'Qual estilo visual você prefere?')).toBeGreaterThanOrEqual(0.6);
    expect(questionSimilarity('Qual o estilo visual?', 'Para onde vai exportar a peça?')).toBeLessThan(0.6);
  });
});

describe('recordAnswer', () => {
  it('guarda pergunta, resposta e o campo', () => {
    const ledger = recordAnswer(undefined, pergunta('Qual o estilo visual?', { field: 'style' }), '  Minimalista ', 10);
    expect(ledger).toEqual([{ key: 'qual o estilo visual', question: 'Qual o estilo visual?', answer: 'Minimalista', at: 10, field: 'style' }]);
  });

  it('responder de novo a mesma pergunta atualiza a decisão, sem duplicar', () => {
    const um = recordAnswer(undefined, pergunta('Qual o estilo visual?'), 'Minimalista', 1);
    const dois = recordAnswer(um, pergunta('Qual o estilo visual?'), 'Vibrante', 2);
    expect(dois).toHaveLength(1);
    expect(dois[0]!.answer).toBe('Vibrante');
    expect(um[0]!.answer).toBe('Minimalista');
  });
});

describe('findAnswered', () => {
  const ledger = recordAnswer(undefined, pergunta('Qual o estilo visual?', { field: 'style' }), 'Minimalista');

  it('acha pela chave exata, pelo campo e pela semelhança', () => {
    expect(findAnswered(ledger, 'qual o estilo visual')).toBeDefined();
    expect(findAnswered(ledger, 'Alguma coisa totalmente diferente', 'style')).toBeDefined();
    expect(findAnswered(ledger, 'Qual estilo visual você prefere?')).toBeDefined();
  });

  it('não confunde com uma pergunta de outro assunto', () => {
    expect(findAnswered(ledger, 'Para onde vai exportar a peça?')).toBeUndefined();
    expect(findAnswered(undefined, 'Qual o estilo visual?')).toBeUndefined();
  });
});

describe('admitModelQuestion: o servidor decide se a pergunta aparece', () => {
  it('pergunta inédita, antes da primeira geração, passa', () => {
    expect(admitModelQuestion({ ...base, question: 'Qual o estilo visual?' })).toEqual({ admit: true });
  });

  it('pergunta já respondida é recusada, com a resposta anterior', () => {
    const answered = recordAnswer(undefined, pergunta('Qual o estilo visual?'), 'Minimalista');
    const v = admitModelQuestion({ ...base, question: 'Qual estilo visual você prefere?', answered });
    expect(v).toMatchObject({ admit: false, reason: 'ja-respondida' });
    expect(v.admit === false && v.reason === 'ja-respondida' && v.previous.answer).toBe('Minimalista');
  });

  it('acima do teto de perguntas por conversa, recusa', () => {
    expect(admitModelQuestion({ ...base, question: 'Qual o objetivo?', askedCount: MAX_MODEL_QUESTIONS }))
      .toEqual({ admit: false, reason: 'teto-de-perguntas' });
    expect(admitModelQuestion({ ...base, question: 'Qual o objetivo?', askedCount: MAX_MODEL_QUESTIONS - 1 }))
      .toEqual({ admit: true });
  });

  it('não pergunta com a geração em curso, nem depois de já existir peça, nem no modo automático', () => {
    expect(admitModelQuestion({ ...base, question: 'x?', generationActive: true })).toMatchObject({ admit: false, reason: 'geracao-em-curso' });
    expect(admitModelQuestion({ ...base, question: 'x?', hasGenerated: true })).toMatchObject({ admit: false, reason: 'ja-gerou' });
    expect(admitModelQuestion({ ...base, question: 'x?', autoMode: true })).toMatchObject({ admit: false, reason: 'modo-automatico' });
  });
});

describe('o que o modelo recebe', () => {
  it('sem decisões não há bloco; com decisões, cada uma aparece com a resposta', () => {
    expect(answeredQuestionsBlock(undefined)).toBe('');
    expect(answeredQuestionsBlock([])).toBe('');
    const bloco = answeredQuestionsBlock(recordAnswer(undefined, pergunta('Qual o estilo visual?'), 'Minimalista'));
    expect(bloco).toContain('## Já decidido nesta conversa');
    expect(bloco).toContain('- Qual o estilo visual? → **Minimalista**');
    expect(bloco).toContain('NUNCA pergunte isso de novo');
  });

  it('a pergunta vira texto legível para o histórico, com as opções', () => {
    expect(questionAsHistoryText(pergunta('Qual o estilo visual?'))).toBe('Qual o estilo visual?\n\nOpções: Minimalista · Vibrante');
    expect(questionAsHistoryText(pergunta('Algo a dizer?', { options: [] }))).toBe('Algo a dizer?');
  });

  it('a nota do turno liga a pergunta à resposta', () => {
    const nota = answerNoteForModel(pergunta('Qual o estilo visual?'), ' Minimalista ');
    expect(nota).toContain('"Qual o estilo visual?"');
    expect(nota).toContain('Resposta: "Minimalista"');
    expect(nota).toContain('não pergunte isso de novo');
  });
});
