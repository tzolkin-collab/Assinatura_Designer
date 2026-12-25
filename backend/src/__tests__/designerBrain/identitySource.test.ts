import { describe, expect, it } from 'vitest';
import { resolveIdentitySource } from '../../designerBrain/identitySource.js';

const cadastro = { colors: ['#111111', '#EEEEEE'], primaryFonts: ['Inter'] };

describe('fonte única da identidade', () => {
  it('com o cérebro ligado e a ficha preenchida, valem as cores e fontes da ficha', () => {
    const out = resolveIdentitySource(
      cadastro,
      { palette: [{ hex: '#0A0A0A' }, { hex: '#F5F0E8' }, { hex: '#0A0A0A' }], typography: [{ family: 'Queens' }, { family: 'Aeonik' }] },
      true,
    );
    expect(out).toEqual({ colors: ['#0A0A0A', '#F5F0E8'], primaryFonts: ['Queens', 'Aeonik'] });
  });

  it('campo vazio na ficha cai no cadastro, campo a campo', () => {
    expect(resolveIdentitySource(cadastro, { palette: [], typography: [{ family: 'Queens' }] }, true)).toEqual({
      colors: cadastro.colors,
      primaryFonts: ['Queens'],
    });
  });

  it('sem cérebro ou sem ficha, nada muda', () => {
    expect(resolveIdentitySource(cadastro, { palette: [{ hex: '#000000' }] }, false)).toBe(cadastro);
    expect(resolveIdentitySource(cadastro, null, true)).toBe(cadastro);
  });
});
