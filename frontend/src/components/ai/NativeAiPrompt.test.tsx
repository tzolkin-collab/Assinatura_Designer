import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import NativeAiPrompt, { type NativeAiPromptProps } from './NativeAiPrompt';
import type { ArtistAdvice, NativeAiEstimate } from '@/lib/api/nativeAi';

const estimates: NativeAiEstimate[] = [
  { feature: 'chat', label: 'Conversa com o agente', estimated: true, usd: 0.01, brl: 0.06, basis: 'historico', sample: 20 },
  { feature: 'pipeline', label: 'Geração da peça', estimated: true, usd: 0.43, brl: 2.4, basis: 'historico', sample: 8 },
];

const artist: ArtistAdvice = {
  recommended: 'alternativo',
  reason: 'É uma peça de um slide só.',
  selected: 'alternativo',
  locked: false,
  options: [
    { choice: 'padrao', label: 'Gemini 3.1 Pro', model: 'gemini-3.1-pro-preview', note: 'O modelo que o Designer usa hoje.' },
    { choice: 'alternativo', label: 'Gemini 4 Hydrogen', model: 'gemini-4-hydrogen', note: 'Modelo mais novo.' },
  ],
};

function render(props: Partial<NativeAiPromptProps> = {}) {
  return renderToStaticMarkup(
    <NativeAiPrompt
      scope="conversa"
      estimates={estimates}
      semEstimativa={false}
      artist={artist}
      choice="alternativo"
      onChoice={() => {}}
      onAnswer={() => {}}
      {...props}
    />,
  );
}

const botoes = (html: string) => html.match(/<button[^>]*>/g) ?? [];

describe('foco inicial da janela de ativação', () => {
  it('começa no título, que não é botão: Enter por hábito não cancela nem ativa', () => {
    const html = render();
    const marcados = html.match(/<[a-z0-9]+[^>]*data-autofocus[^>]*>/g) ?? [];
    expect(marcados).toHaveLength(1);
    expect(marcados[0]).toMatch(/^<h2/);
    expect(marcados[0]).toContain('tabindex="-1"');
  });

  it('nenhum botão pede o foco, nem o "Não usar" (Enter nele cancelava o envio)', () => {
    for (const scope of ['conversa', 'acao'] as const) {
      const tags = botoes(render({ scope }));
      expect(tags.length).toBeGreaterThanOrEqual(2);
      for (const tag of tags) expect(tag).not.toMatch(/autofocus/i);
    }
  });
});

describe('texto da janela', () => {
  it('na conversa diz que vale para a conversa inteira e onde desligar', () => {
    const html = render();
    expect(html).toContain('Usar a IA do Designer nesta conversa?');
    expect(html).toContain('as próximas mensagens seguem sem perguntar');
    expect(html).toContain('ao lado do campo de mensagem');
    expect(html).toContain('Cada mensagem');
    expect(html).toContain('Cada geração da peça');
    expect(html).toContain('Ativar nesta conversa');
    // O modelo aparece aqui, na única vez que a janela abre, e diz onde trocar depois.
    expect(html).toContain('Recomendado');
    expect(html).toContain('Dá para trocar depois');
  });

  it('nas outras ações continua valendo só para a ação', () => {
    const html = render({ scope: 'acao', artist: null, choice: null });
    expect(html).toContain('Usar a IA do Designer nesta ação?');
    expect(html).toContain('Ativar e continuar');
    expect(html).toContain('Se esta mensagem gerar a peça');
    expect(html).not.toContain('Dá para trocar depois');
    expect(html).not.toContain('Modelo da arte');
  });

  it('peça em pausa: o modelo aparece travado, sem a marca de recomendado nem o "trocar depois"', () => {
    const html = render({ artist: { ...artist, locked: true, selected: 'padrao' }, choice: 'padrao' });
    expect(html).toMatch(/<fieldset[^>]* disabled=""/);
    expect(html).not.toContain('Recomendado');
    expect(html).not.toContain('Dá para trocar depois');
  });
});
