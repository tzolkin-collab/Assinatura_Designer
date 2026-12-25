import { describe, it, expect } from 'vitest';
import { renderCollabMemory, type LinkedPartner } from '../../designerBrain/savedProfile';

// Collab com projeto existente: a identidade do parceiro entra na camada do collab, lida do
// próprio projeto parceiro, sem ninguém reenviar logo nem copiar paleta à mão.
describe('camada do collab com projeto parceiro', () => {
  const detalhes = { context: 'Campanha conjunta', partner: { name: 'Indiana', brandSlug: 'farmacia-indiana' }, baseProtagonism: 60 };

  it('sem projeto ligado, fica como antes: só o nome do parceiro', () => {
    const texto = renderCollabMemory(detalhes, null, 'Amanda + Indiana');
    expect(texto).toContain('Parceiro: Indiana');
    expect(texto).not.toContain('IDENTIDADE DO PARCEIRO');
  });

  it('com ficha no projeto parceiro, a identidade dele entra como segunda camada', () => {
    const parceiro: LinkedPartner = {
      name: 'Farmacia Indiana',
      logoUrl: 'https://cdn.exemplo.com/indiana.png',
      profile: { essence: 'Farmácia de bairro, próxima e confiável', palette: [{ hex: '#0A1F8F', name: 'Azul Indiana' }] } as LinkedPartner['profile'],
      colors: [],
      fonts: [],
    };
    const texto = renderCollabMemory(detalhes, null, 'Amanda + Indiana', parceiro);
    expect(texto).toContain('Parceiro: Farmacia Indiana (logo nos ativos)');
    expect(texto).toContain('IDENTIDADE DO PARCEIRO Farmacia Indiana');
    expect(texto).toContain('#0A1F8F');
    expect(texto).toContain('não invente regra do parceiro');
  });

  it('sem ficha, usa as cores e fontes da Identidade visual do parceiro', () => {
    const parceiro: LinkedPartner = { name: 'Indiana', logoUrl: null, profile: null, colors: ['#0A1F8F', '#FFFFFF'], fonts: ['Montserrat'] };
    const texto = renderCollabMemory(detalhes, null, 'Amanda + Indiana', parceiro);
    expect(texto).toContain('Cores: #0A1F8F, #FFFFFF');
    expect(texto).toContain('Fontes: Montserrat');
  });

  it('parceiro sem ficha, cor nem fonte não acrescenta bloco vazio', () => {
    const parceiro: LinkedPartner = { name: 'Indiana', logoUrl: null, profile: null, colors: [], fonts: [] };
    expect(renderCollabMemory(detalhes, null, 'Amanda + Indiana', parceiro)).not.toContain('IDENTIDADE DO PARCEIRO');
  });
});
