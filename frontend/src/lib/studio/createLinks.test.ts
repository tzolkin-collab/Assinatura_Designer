import { describe, expect, it } from 'vitest';
import { CREATIVE_FORMAT_OPTIONS } from '@/components/studio/CreativeFormatBar';
import { CREATE_GROUPS, INSTAGRAM_CREATE_LINKS, createHref, newPieceHref, planFabricaOpening } from './createLinks';

describe('atalhos de criação', () => {
  it('todo atalho aponta para um formato que existe na tela Criar', () => {
    const ids = new Set(CREATIVE_FORMAT_OPTIONS.map((o) => o.id));
    for (const g of CREATE_GROUPS) for (const i of g.items) expect(ids.has(i.preset)).toBe(true);
  });

  it('Instagram tem post, carrossel, story e reels com movimento', () => {
    expect(INSTAGRAM_CREATE_LINKS.map((i) => i.label)).toEqual(['Post', 'Carrossel', 'Story', 'Reels com movimento']);
    expect(createHref('amanda-coelho', 'ig-reel-9x16')).toBe('/amanda-coelho/fabrica?formato=ig-reel-9x16');
  });
});

// Bug de 03/12/2026: "Nova apresentação" abria a tela Criar na conversa antiga que a aba tinha
// guardado. Quem pede peça nova começa conversa nova; só o "Criar" do menu continua a anterior.
describe('que conversa a tela Criar abre', () => {
  const GUARDADA = 'conversa-antiga-da-aba';
  const abrir = (url: Partial<{ sessionId: string; formato: string; nova: string }>, guardada: string | null = GUARDADA) =>
    planFabricaOpening({
      sessionIdFromUrl: url.sessionId ?? null,
      formatoFromUrl: url.formato ?? null,
      novaFromUrl: url.nova ?? null,
      storedSessionId: guardada,
    });

  it('atalho com formato ("Nova apresentação", "Post"...) começa do zero, mesmo com conversa guardada', () => {
    expect(abrir({ formato: 'presentation-16x9' })).toEqual({ resume: null, startFresh: true });
  });

  it('todo atalho de criação gera um endereço que começa do zero', () => {
    for (const g of CREATE_GROUPS) {
      for (const i of g.items) {
        const query = new URLSearchParams(createHref('marca', i.preset).split('?')[1]);
        expect(abrir({ formato: query.get('formato') ?? undefined }).startFresh).toBe(true);
      }
    }
  });

  it('"Novo material" e "Criar o primeiro" (sem formato) também começam do zero', () => {
    expect(newPieceHref('amanda-coelho')).toBe('/amanda-coelho/fabrica?nova=1');
    const query = new URLSearchParams(newPieceHref('marca').split('?')[1]);
    expect(abrir({ nova: query.get('nova') ?? undefined })).toEqual({ resume: null, startFresh: true });
  });

  it('"Criar" no menu (endereço sem parâmetro) continua a conversa guardada na aba', () => {
    expect(abrir({})).toEqual({ resume: GUARDADA, startFresh: false });
    expect(abrir({}, null)).toEqual({ resume: null, startFresh: false });
  });

  it('reabrir uma conversa pela galeria não apaga a guardada, e o sessionId da URL manda', () => {
    expect(abrir({ sessionId: 'conversa-da-galeria' })).toEqual({ resume: GUARDADA, startFresh: false });
    expect(abrir({ sessionId: 'conversa-da-galeria', formato: 'ig-story-9x16' }).startFresh).toBe(false);
  });
});
