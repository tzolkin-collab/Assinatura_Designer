// Atalhos de criação, por destino. Fonte única da Visão geral e do estado vazio de Materiais:
// cada item abre a tela Criar já no formato (`?formato=<id da barra de formatos>`).
import type { CreativeFormatPresetId } from '@/components/studio/CreativeFormatBar';

export interface CreateLink {
  label: string;
  badge: string;
  preset: CreativeFormatPresetId;
}

export interface CreateGroup {
  label: string;
  items: readonly CreateLink[];
}

export const INSTAGRAM_CREATE_LINKS: readonly CreateLink[] = [
  { label: 'Post', badge: '4:5', preset: 'ig-single-4x5' },
  { label: 'Carrossel', badge: '4:5', preset: 'ig-carousel-4x5' },
  { label: 'Story', badge: '9:16', preset: 'ig-story-9x16' },
  { label: 'Reels com movimento', badge: '9:16', preset: 'ig-reel-9x16' },
];

export const CREATE_GROUPS: readonly CreateGroup[] = [
  { label: 'Instagram', items: INSTAGRAM_CREATE_LINKS },
  {
    label: 'Apresentação e e-book',
    items: [
      { label: 'Apresentação', badge: '16:9', preset: 'presentation-16x9' },
      { label: 'E-book', badge: 'A4', preset: 'ebook-a4' },
    ],
  },
];

export function createHref(slug: string, preset: CreativeFormatPresetId): string {
  return `/${slug}/fabrica?formato=${preset}`;
}
