import { describe, expect, it } from 'vitest';
import { CREATIVE_FORMAT_OPTIONS } from '@/components/studio/CreativeFormatBar';
import { CREATE_GROUPS, INSTAGRAM_CREATE_LINKS, createHref } from './createLinks';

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
