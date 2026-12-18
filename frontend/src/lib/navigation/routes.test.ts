import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  ACCOUNT_SETTINGS,
  BRAND_SETTINGS,
  BRAND_SETTINGS_GROUP,
  EXTRAS_NAV,
  GLOBAL_NAV,
  NO_SIDEBAR_ROUTES,
  brandKitNav,
  brandNav,
  isActivePath,
} from './routes';

const APP = path.resolve(__dirname, '../../app');

const todos = () => [
  ...GLOBAL_NAV,
  ...brandNav('marca'),
  ...brandKitNav('marca'),
  BRAND_SETTINGS_GROUP,
  ...BRAND_SETTINGS,
  ...ACCOUNT_SETTINGS,
  ...EXTRAS_NAV,
];

describe('navegação', () => {
  it('cada item tem um ícone próprio (antes Globe, Eye e Settings se repetiam)', () => {
    const icones = todos().map((i) => i.icon);
    expect(new Set(icones).size).toBe(icones.length);
  });

  it('nenhum nome se repete dentro do mesmo menu', () => {
    const rotulos = todos().map((i) => i.label);
    expect(new Set(rotulos).size).toBe(rotulos.length);
  });

  it('os endereços da marca e globais não se repetem', () => {
    const hrefs = [...GLOBAL_NAV, ...brandNav('m'), ...brandKitNav('m'), ...EXTRAS_NAV].map((i) => i.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });

  it('cada seção de configuração da marca tem uma página de verdade', () => {
    for (const s of BRAND_SETTINGS) {
      const pagina = path.join(APP, '[marca]', 'configuracoes', s.key, 'page.tsx');
      expect(fs.existsSync(pagina), `falta a página de "${s.label}" (${s.key})`).toBe(true);
    }
  });

  it('cada item de navegação da marca e global tem uma página de verdade', () => {
    for (const s of ACCOUNT_SETTINGS) {
      const pagina = path.join(APP, 'configuracoes', s.key, 'page.tsx');
      expect(fs.existsSync(pagina), `falta a página de "${s.label}" (${s.key})`).toBe(true);
    }
    for (const i of [...GLOBAL_NAV, ...EXTRAS_NAV]) {
      const pagina = path.join(APP, ...i.href.split('/').filter(Boolean), 'page.tsx');
      expect(fs.existsSync(pagina), `falta a página de "${i.label}" (${i.href})`).toBe(true);
    }
    for (const i of [...brandNav('x'), ...brandKitNav('x')]) {
      const trecho = i.href.split('/').filter(Boolean).slice(1); // sem o slug
      const pagina = path.join(APP, '[marca]', ...trecho, 'page.tsx');
      expect(fs.existsSync(pagina), `falta a página de "${i.label}" (${i.href})`).toBe(true);
    }
  });

  it('o menu não repete o que as configurações já têm, nem traz atalhos sem tela própria', () => {
    const menu = [...brandNav('m'), ...brandKitNav('m')].map((i) => i.href);
    expect(menu).not.toContain('/m/editor');
    for (const sec of BRAND_SETTINGS) expect(menu).not.toContain(`/m/configuracoes/${sec.key}`);
    expect(GLOBAL_NAV.map((i) => i.href)).not.toContain('/projetos');
  });
});

describe('isActivePath', () => {
  it('igualdade exata ou prefixo de página interna', () => {
    expect(isActivePath('/a/galeria', '/a/galeria')).toBe(true);
    expect(isActivePath('/a/galeria/x', '/a/galeria')).toBe(true);
  });

  it('não casa por prefixo de texto parecido', () => {
    expect(isActivePath('/a/galeria-velha', '/a/galeria')).toBe(false);
  });

  it('com exact, só a própria página (a "Visão geral" não acende nas filhas)', () => {
    expect(isActivePath('/a/configuracoes', '/a/configuracoes', true)).toBe(true);
    expect(isActivePath('/a/configuracoes/branding', '/a/configuracoes', true)).toBe(false);
  });
});

describe('telas sem menu', () => {
  it('as telas de entrada rodam sem o menu, que chama a API e manda para o login antes de haver token', () => {
    for (const rota of ['/login', '/register', '/auth/callback']) {
      expect(NO_SIDEBAR_ROUTES).toContain(rota);
    }
  });
});
