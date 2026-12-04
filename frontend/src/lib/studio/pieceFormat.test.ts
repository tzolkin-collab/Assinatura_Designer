import { describe, expect, it } from 'vitest';
import { CREATIVE_FORMAT_OPTIONS } from '@/components/studio/CreativeFormatBar';
import { designFormatForPreset } from './pieceFormat';

// O formato marcado na barra vai para a janela de ativação da IA, que recomenda o modelo da arte.
describe('designFormatForPreset', () => {
  it('traduz cada preset para o formato que o servidor conhece', () => {
    expect(designFormatForPreset('presentation-16x9')).toBe('presentation');
    expect(designFormatForPreset('ebook-a4')).toBe('ebook');
    expect(designFormatForPreset('ig-single-4x5')).toBe('single');
    expect(designFormatForPreset('ig-single-1x1')).toBe('single');
    expect(designFormatForPreset('ig-carousel-4x5')).toBe('carousel');
    expect(designFormatForPreset('ig-carousel-1x1')).toBe('carousel');
    expect(designFormatForPreset('ig-story-9x16')).toBe('story');
    expect(designFormatForPreset('ig-reel-9x16')).toBe('reel');
  });

  it('"Livre" não diz o formato', () => {
    expect(designFormatForPreset('auto')).toBeNull();
    expect(designFormatForPreset('qualquer-coisa')).toBeNull();
  });

  it('todo preset da barra, fora o "Livre", tem tradução: preset novo sem formato falha aqui', () => {
    for (const option of CREATIVE_FORMAT_OPTIONS) {
      if (option.id === 'auto') continue;
      expect(designFormatForPreset(option.id), option.id).not.toBeNull();
    }
  });
});
