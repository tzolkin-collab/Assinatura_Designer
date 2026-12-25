// O prompt do cérebro tem de dizer as mesmas regras que o servidor aplica
// (docs/features/06_modo_guiado_pergunta_ativa.md), e as substituições por regex de
// `buildBrainSystemPrompt` têm de continuar casando com o texto: quando um título muda e
// a regex não, a substituição falha em silêncio e o modelo recebe a regra que a nota nega.

import { describe, it, expect } from 'vitest';
import { BRAIN_SYSTEM_PROMPT, PHOTO_RULE_PENDING_NOTE, buildBrainSystemPrompt } from '../../agents/brain/prompts';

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

  it('sem a regra de foto real, o prompt segue inteiro, com o aviso de que ela ainda vai ser pedida', () => {
    expect(padrao).toBe(`${BRAIN_SYSTEM_PROMPT}\n\n${PHOTO_RULE_PENDING_NOTE}`);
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

// Visto em produção (03/12): o modelo dizia "Disparando a geração agora" e logo abaixo o cartão da
// regra de foto real dizia "Ainda não comecei a gerar". O exemplo do prompt ensinava "Já comecei.".
describe('o chat não anuncia geração que não começou', () => {
  it('o exemplo de despacho não diz mais que começou', () => {
    const exemplo = BRAIN_SYSTEM_PROMPT.split('## Exemplo de despacho')[1]?.split('\n## ')[0] ?? '';
    expect(exemplo).toContain('[DISPATCH:presentation]');
    expect(exemplo).not.toMatch(/comecei|começando|disparando|gerando/i);
  });

  it('proíbe anunciar começo e parada da geração', () => {
    expect(BRAIN_SYSTEM_PROMPT).toContain('Nunca diga que a geração começou, está começando ou foi disparada');
    expect(BRAIN_SYSTEM_PROMPT).toContain('não diga que "parou" ou "não disparou"');
  });

  it('o aviso da regra pendente sai quando a regra já foi confirmada, com ou sem o cérebro', () => {
    expect(buildBrainSystemPrompt({ brainActive: false, photoRuleOn: true })).not.toContain(PHOTO_RULE_PENDING_NOTE);
    expect(buildBrainSystemPrompt({ brainActive: true, photoRuleOn: true })).not.toContain(PHOTO_RULE_PENDING_NOTE);
    expect(buildBrainSystemPrompt({ brainActive: true, photoRuleOn: false })).toContain(PHOTO_RULE_PENDING_NOTE);
  });

  it('o aviso não promete dispensar a regra e diz o que ela libera', () => {
    expect(PHOTO_RULE_PENDING_NOTE).toContain('nunca prometa dispensá-la');
    expect(PHOTO_RULE_PENDING_NOTE).toContain('formas, elementos gráficos e desenho vetorial continuam liberados');
  });
});
