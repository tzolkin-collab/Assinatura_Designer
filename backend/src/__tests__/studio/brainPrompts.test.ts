// O prompt do cérebro tem de dizer as mesmas regras que o servidor aplica
// (docs/features/06_modo_guiado_pergunta_ativa.md), e as substituições por regex de
// `buildBrainSystemPrompt` têm de continuar casando com o texto: quando um título muda e
// a regex não, a substituição falha em silêncio e o modelo recebe a regra que a nota nega.

import { describe, it, expect } from 'vitest';
import { BRAIN_SYSTEM_PROMPT, buildBrainSystemPrompt } from '../../agents/brain/prompts';

describe('regras de pergunta no prompt', () => {
  it('não manda mais encadear perguntas obrigatórias antes de gerar', () => {
    expect(BRAIN_SYSTEM_PROMPT).not.toContain('em duas etapas');
    expect(BRAIN_SYSTEM_PROMPT).not.toMatch(/Passo [12]/);
    expect(BRAIN_SYSTEM_PROMPT).not.toContain('DEVE obrigatoriamente alinhar e confirmar 3 pontos');
  });

  it('diz as regras novas: uma por vez, teto de 2, nunca repetir, resposta no chat conta', () => {
    expect(BRAIN_SYSTEM_PROMPT).toContain('UMA pergunta por vez');
    expect(BRAIN_SYSTEM_PROMPT).toContain('No máximo 2 perguntas em toda a conversa');
    expect(BRAIN_SYSTEM_PROMPT).toContain('Nunca repita uma pergunta já respondida');
    expect(BRAIN_SYSTEM_PROMPT).toContain('uma mensagem digitada normalmente no chat');
    expect(BRAIN_SYSTEM_PROMPT).toContain('Já decidido nesta conversa');
  });
});

describe('buildBrainSystemPrompt: as substituições continuam casando', () => {
  const padrao = buildBrainSystemPrompt({ brainActive: false, photoRuleOn: false });
  const fotoReal = buildBrainSystemPrompt({ brainActive: false, photoRuleOn: true });

  it('sem a regra de foto real, o prompt segue inteiro', () => {
    expect(padrao).toBe(BRAIN_SYSTEM_PROMPT);
    expect(padrao).toContain('banco Unsplash');
    expect(padrao).toContain('acrescente ":force-ai"');
    expect(padrao).toContain('Gerar Imagem Avulsa');
  });

  it('com a regra de foto real, somem o tipo de imagem, o sufixo de imagem e a imagem avulsa', () => {
    expect(fotoReal).not.toContain('banco Unsplash');
    expect(fotoReal).not.toContain('acrescente ":force-ai"');
    expect(fotoReal).not.toContain('Gerar Imagem Avulsa');
    // O checklist continua lá, na versão sem tipo de imagem, e ainda com a regra de uma pergunta só.
    expect(fotoReal).toContain('**CHECKLIST PRÉ-GERAÇÃO:**');
    expect(fotoReal).toContain('uma única');
    expect(fotoReal).toContain('## Regra desta conversa: fotografia real');
  });
});
