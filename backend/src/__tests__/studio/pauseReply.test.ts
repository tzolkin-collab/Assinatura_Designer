// Resposta DIGITADA nas pausas do pipeline (regra 3 de docs/features/06_modo_guiado_pergunta_ativa.md).
// Aprovar dispara geração, que custa dinheiro: a lista do que NÃO aprova importa tanto quanto a do que aprova.

import { describe, it, expect } from 'vitest';
import {
  classifyImageChoice,
  classifyPauseReply,
  isApproval,
  isPlainQuestion,
  normalizeReply,
  pauseNoteForModel,
} from '../../studio/pauseReply';

describe('normalizeReply', () => {
  it('tira acento, pontuação e caixa; encolhe letra repetida; joinha vira "sim"', () => {
    expect(normalizeReply('  Tá ÓTIMO!!! ')).toBe('ta otimo');
    expect(normalizeReply('Siiiim')).toBe('sim');
    expect(normalizeReply('👍')).toBe('sim');
    expect(normalizeReply('👎')).toBe('nao');
    expect(normalizeReply('manda ver')).toBe('manda');
  });
});

describe('aprovação no roteiro', () => {
  it.each([
    // o que já valia antes (rótulo do botão e a regex antiga) continua valendo
    'Aprovar roteiro e gerar', 'aprovado', 'Aprovo', 'aprovar', 'pode gerar', 'gera', 'manda ver', 'Perfeito, pode gerar.',
    // o que a pessoa digita de verdade
    'sim', 'Sim!', 'sim, pode seguir', 'pode seguir', 'ok', 'Ok, pode gerar', 'tá bom', 'está ótimo', 'ficou bom',
    'isso mesmo', 'perfeito', 'fechado', 'pode', 'bora', 'manda bala', 'pode mandar', 'gostei, pode gerar',
    'pra mim tá ótimo', 'para mim está bom', 'pode gerar a apresentação inteira', 'tudo certo', 'segue em frente',
    'siiim', '👍', 'ok 👍', 'sim, obrigada',
  ])('"%s" aprova', (frase) => {
    expect(isApproval(frase, 'roteiro')).toBe(true);
    expect(classifyPauseReply(frase, 'roteiro')).toBe('approve');
  });

  it.each([
    // ressalva, recusa ou pedido de mudança
    'sim, mas troca o slide 2', 'tá bom, só muda o título', 'não', 'ainda não', 'não gostei', 'quase',
    'Ajustar o roteiro', 'quero ajustar', 'pode trocar o slide 3', 'gera de novo', 'gera outro', 'refaz',
    'pode gerar com fotos novas', 'pode gerar o slide 2', 'pode seguir sem a foto',
    // desistência feita só de palavras mansas
    'pode deixar pra lá', 'deixa pra lá', 'para com isso', 'para tudo', 'pode parar', 'cancela', '👎',
    // talvez, cumprimento, conversa
    'vamos ver', 'bom dia', 'boa noite', 'oi', 'obrigada', 'hmm', 'o que', 'boa pergunta',
    // pergunta nunca aprova, mesmo feita de "sim"
    'pode gerar?', 'tá bom?', 'sim?',
    // texto vazio
    '', '   ',
  ])('"%s" NÃO aprova', (frase) => {
    expect(isApproval(frase, 'roteiro')).toBe(false);
    expect(classifyPauseReply(frase, 'roteiro')).not.toBe('approve');
  });

  it('mensagem longa não aprova, por mais afirmativa que seja', () => {
    expect(isApproval('sim sim sim sim sim sim sim sim sim sim sim', 'roteiro')).toBe(false);
  });

  it('anexo nunca aprova: quem manda arquivo traz material novo', () => {
    expect(classifyPauseReply('sim', 'roteiro', { hasAttachments: true })).toBe('decline');
  });
});

describe('aprovação nas outras pausas', () => {
  it.each(['Aprovado', 'agradou', 'agradou sim', 'gostei do estilo', 'pode seguir nessa linha', 'ficou lindo'])(
    'amostra de estilo: "%s" aprova', (frase) => {
      expect(classifyPauseReply(frase, 'amostra-de-estilo')).toBe('approve');
    });

  it.each(['Quero mudar algo', 'deixa mais escuro', 'agradou, mas muda a fonte', 'não agradou'])(
    'amostra de estilo: "%s" não aprova', (frase) => {
      expect(classifyPauseReply(frase, 'amostra-de-estilo')).toBe('decline');
    });

  it.each([
    'Confirmar regra de foto real', 'Ativar regra de foto real', 'sim', 'pode ativar', 'confirmo', 'ativa',
    'pode usar só fotos reais', 'só foto real', 'usa a regra',
  ])('foto real: "%s" confirma', (frase) => {
    expect(classifyPauseReply(frase, 'foto-real')).toBe('approve');
  });

  // A regra é obrigatória em todo projeto: recusá-la não abre outro caminho. Derrubar a pausa jogava
  // fora a geração pedida, e o cartão voltava no disparo seguinte (visto em produção, 03/12).
  it.each([
    'não', 'Não', 'não quero essa regra', 'prefiro foto gerada', 'pode gerar pessoa',
    'Eu permito gerar eu só não quero ativar a regra de não poder gerar', 'nao ativa', 'não precisa',
  ])('foto real: "%s" não confirma, e a pausa fica com a geração pedida', (frase) => {
    expect(classifyPauseReply(frase, 'foto-real')).toBe('undecided');
  });

  it.each(['não, muda o slide 2', 'troca o título', 'deixa pra lá', 'cancela', 'não quero mais essa peça', 'esquece'])(
    'foto real: "%s" pede outra coisa ou desiste, e a pausa morre', (frase) => {
      expect(classifyPauseReply(frase, 'foto-real')).toBe('decline');
    });

  it('foto real com anexo: material novo, a pausa morre como nas outras', () => {
    expect(classifyPauseReply('não', 'foto-real', { hasAttachments: true })).toBe('decline');
  });

  it('o "não" sozinho continua derrubando as outras pausas', () => {
    expect(classifyPauseReply('não', 'roteiro')).toBe('decline');
    expect(classifyPauseReply('prefiro outra fonte', 'amostra-de-estilo')).toBe('decline');
  });

  it('o assunto de uma pausa não vale como "sim" na outra', () => {
    expect(isApproval('usa a regra', 'foto-real')).toBe(true);
    expect(isApproval('usa a regra', 'roteiro')).toBe(false);
  });
});

describe('dúvida mantém a pausa aberta', () => {
  it.each(['quantos slides são?', 'por que 9 slides?', 'o que é essa regra', 'como funciona isso', 'pode gerar?', 'isso é o estilo final?'])(
    '"%s" é só uma dúvida', (frase) => {
      expect(isPlainQuestion(frase)).toBe(true);
      expect(classifyPauseReply(frase, 'roteiro')).toBe('undecided');
    });

  it.each(['pode trocar o slide 2?', 'não dá pra ter menos slides?', 'tira a capa?', 'dá pra cancelar?'])(
    '"%s" é pedido de mudança em forma de pergunta: a pausa morre e o modelo trata', (frase) => {
      expect(isPlainQuestion(frase)).toBe(false);
      expect(classifyPauseReply(frase, 'roteiro')).toBe('decline');
    });
});

describe('escolha na pausa de candidatos de imagem', () => {
  it.each([
    'Usar as fotos da biblioteca', 'usa as da biblioteca', 'biblioteca', 'pode usar', 'usa essas', 'essas mesmo',
    'pode ser as da biblioteca', 'não gera, usa essas', 'as sugeridas',
  ])('"%s" → biblioteca', (frase) => {
    expect(classifyImageChoice(frase)).toBe('library');
    expect(classifyPauseReply(frase, 'candidatos-de-imagem')).toBe('approve');
  });

  it.each([
    'Gerar novas fotos', 'gera novas', 'novas', 'prefiro que gere uma nova', 'do zero', 'cria outras',
    'não quero essas, gera novas',
  ])('"%s" → fotos novas', (frase) => {
    expect(classifyImageChoice(frase)).toBe('new');
  });

  it.each([
    'sim', 'ok', 'tanto faz', 'gera novas em vez dessas e usa essas', 'usa essas. gera novas', 'quais são essas?', 'não sei',
    // negar um caminho não escolhe o outro
    'essas não', 'essa foto não combina, deixa sem foto', 'não gera',
    // desistência não é escolha, mesmo falando em "essa"
    'não quero mais essa peça',
  ])('"%s" não escolhe nada', (frase) => {
    expect(classifyImageChoice(frase)).toBeNull();
  });

  it('quem não escolheu não perde a peça pela metade: a pausa fica', () => {
    expect(classifyPauseReply('sim', 'candidatos-de-imagem')).toBe('undecided');
    expect(classifyPauseReply('tanto faz', 'candidatos-de-imagem')).toBe('undecided');
    expect(classifyPauseReply('troca a foto do slide 2', 'candidatos-de-imagem')).toBe('undecided');
  });

  it('só desistência dita com todas as letras encerra a pausa', () => {
    expect(classifyPauseReply('cancela', 'candidatos-de-imagem')).toBe('decline');
    expect(classifyPauseReply('deixa pra lá', 'candidatos-de-imagem')).toBe('decline');
    expect(classifyPauseReply('não quero mais essa peça', 'candidatos-de-imagem')).toBe('decline');
  });
});

describe('nota ao modelo', () => {
  it('dúvida: diz o que está na tela, que a decisão continua aberta e que não é para agir', () => {
    const nota = pauseNoteForModel('roteiro', 'undecided');
    expect(nota).toContain('roteiro proposto');
    expect(nota).toContain('A decisão continua aberta');
    expect(nota).toContain('Não emita [QUESTION]');
  });

  it('foto real sem decisão: diz o que a regra libera, que ela não desliga e como confirmar', () => {
    const nota = pauseNoteForModel('foto-real', 'undecided');
    expect(nota).toContain('formas, elementos gráficos e desenho vetorial continuam liberados');
    expect(nota).toContain('não pode ser desligada');
    expect(nota).toContain('Não prometa desligar a regra');
    expect(nota).toContain('A geração pedida ainda NÃO começou');
  });

  it('a explicação da regra só entra na pausa de foto real', () => {
    expect(pauseNoteForModel('roteiro', 'undecided')).not.toContain('Não prometa desligar a regra');
  });

  it('recusa: diz que não é aprovação e como retomar', () => {
    const nota = pauseNoteForModel('foto-real', 'decline');
    expect(nota).toContain('regra de foto real');
    expect(nota).toContain('NÃO é uma aprovação');
    expect(nota).toContain('a geração só começa depois que ela confirmar');
  });
});
