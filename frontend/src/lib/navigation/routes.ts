import {
  BarChart3,
  Bot,
  BookOpen,
  Brain,
  GalleryHorizontalEnd,
  House,
  Images,
  LayoutGrid,
  MonitorPlay,
  Palette,
  PlugZap,
  Settings,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  UserRound,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';

// FONTE ÚNICA da navegação. O menu lateral e as telas de configuração leem daqui: cada item tem UM
// nome, UM ícone e UM endereço.
//
// Desenho (dez/2026): o menu tem três blocos e nada mais.
//   1. Com projeto aberto: Visão geral, Criar, Materiais, Publicadas. Os rótulos vêm dos mockups
//      da Gabriela (doc do Cérebro, §1.1.2). A galeria de projetos NÃO é item de menu: o app abre
//      direto no último projeto e a troca é pelo seletor do topo, que também leva à lista completa
//      (decisão do Gustavo em 02/12/2026: com poucos projetos, uma tela só de lista era um passo a mais).
//   2. Projeto: o que define a identidade e alimenta a IA (Cérebro, Identidade visual, Fotos e
//      arquivos). Os nomes seguem o documento da Gabriela ("CÉREBRO DE IA DO SISTEMA DESIGNER", §1.1):
//      a unidade é o PROJETO, não a marca, e a biblioteca se chama "Fotos e arquivos".
//   3. Rodapé: Configurações (conta e marca numa tela só) e Documentação.
// Saíram do menu, sem perder o endereço: "Editor" (só reabria a última peça; o editor abre pela
// Galeria) e "Projetos da equipe" (era o mesmo filtro "Descobrir" que já existe em Marcas).

export interface NavDef {
  label: string;
  icon: LucideIcon;
  href: string;
}

/** Lista de projetos: aparece dentro do seletor do topo, não como item do menu. */
export const GLOBAL_NAV: NavDef[] = [
  { label: 'Todos os projetos', icon: LayoutGrid, href: '/galeria' },
];

/** Rodapé do menu: vale com ou sem marca aberta. */
export const EXTRAS_NAV: NavDef[] = [
  { label: 'Configurações', icon: Settings, href: '/configuracoes' },
  { label: 'Documentação', icon: BookOpen, href: '/extras/docs' },
];

/** Trabalho do dia a dia de uma marca. */
export function brandNav(marca: string): NavDef[] {
  return [
    { label: 'Visão geral', icon: House, href: `/${marca}` },
    { label: 'Criar', icon: Sparkles, href: `/${marca}/fabrica` },
    { label: 'Materiais', icon: GalleryHorizontalEnd, href: `/${marca}/galeria` },
    { label: 'Publicadas', icon: MonitorPlay, href: `/${marca}/apresentacoes` },
  ];
}

/** O que define a marca e alimenta a IA. */
export function brandKitNav(marca: string): NavDef[] {
  return [
    { label: 'Cérebro da IA', icon: Brain, href: `/${marca}/cerebro` },
    { label: 'Identidade visual', icon: Palette, href: `/${marca}/configuracoes/branding` },
    { label: 'Fotos e arquivos', icon: Images, href: `/${marca}/configuracoes/midia` },
  ];
}

export interface SettingsSection {
  /** Último trecho do endereço: /{marca}/configuracoes/{key} ou /configuracoes/{key}. '' = raiz. */
  key: string;
  label: string;
  description: string;
  icon: LucideIcon;
  /** Só administradores veem. */
  adminOnly?: boolean;
}

/** Configurações da conta: /configuracoes/{key}. */
export const ACCOUNT_SETTINGS: SettingsSection[] = [
  { key: 'perfil', label: 'Perfil', description: 'Nome de exibição, senha e credenciais.', icon: UserRound },
  { key: 'integracoes', label: 'Integrações', description: 'Canva, Google Drive, Asana e agentes externos.', icon: PlugZap },
  { key: 'agent', label: 'Modelos e limites', description: 'Modelos padrão, limites de tokens e orçamento.', icon: Settings2, adminOnly: true },
  { key: 'billing', label: 'Uso de IA', description: 'Consumo e custo estimado de todas as marcas.', icon: Wallet, adminOnly: true },
];

/** Configurações de uma marca: /{marca}/configuracoes/{key}. Identidade e Biblioteca saíram daqui:
 *  são material de trabalho e ficam no menu da marca. */
export const BRAND_SETTINGS: SettingsSection[] = [
  { key: 'agent', label: 'Instruções do agente', description: 'O que o agente de IA deve seguir neste projeto.', icon: Bot },
  { key: 'equipe', label: 'Equipe', description: 'Quem pode editar ou só visualizar.', icon: Users },
  { key: 'billing', label: 'Uso de IA do projeto', description: 'Consumo e custo estimado por modelo, mês a mês.', icon: BarChart3 },
];

/** Raiz das configurações da marca (/{marca}/configuracoes): nome, endereço e exclusão. */
export const BRAND_SETTINGS_GROUP = { label: 'Geral do projeto', icon: SlidersHorizontal } as const;

/** O item está ativo? Igualdade exata para a raiz de uma seção, prefixo para páginas internas. */
export function isActivePath(pathname: string, href: string, exact = false): boolean {
  if (pathname === href) return true;
  return !exact && pathname.startsWith(`${href}/`);
}

// /mcp/consent: o agente abre esta tela direto no navegador; é uma decisão isolada, sem o menu do app.
// /auth/callback e /register rodam SEM sessão: o menu chama a API ao montar, não acha token e manda
// para o /login antes de o callback do Google gravar o token (o login com Google ficava num vaivém).
export const NO_SIDEBAR_ROUTES = ['/login', '/register', '/auth/callback', '/onboarding', '/mcp/consent'] as const;

// Apresentação hospedada é pública (sem sessão) e precisa da tela inteira, sem nenhum chrome do app.
export const NO_SIDEBAR_PREFIXES = ['/apresentacao/'] as const;

// Segmentos de primeiro nível que pertencem ao shell global (ou sub-rotas conhecidas) e não são slugs de marca.
export const KNOWN_ROOT_SEGMENTS = [
  'galeria', 'projetos', 'configuracoes', 'convite', 'registro', 'extras', 'login', 'onboarding',
  'fabrica', 'editor', 'equipe', 'apresentacoes',
] as const;
