// Edição de texto direto no palco: o servidor troca só o miolo do elemento apontado.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prismaMock } from '../helpers/client';

vi.mock('../../design/slideEdit', () => ({
  applySlideCode: vi.fn(async (i: { index: number; html: string; css?: string }) => ({
    slideIndex: i.index,
    slide: { html: i.html, css: i.css },
    slideCount: 3,
  })),
}));
import { applySlideCode } from '../../design/slideEdit';
import { applySlideText, replaceSlideText, slideTextSchema } from '../../design/slideText';

const SLIDE =
  '<div class="s1-wrap"><h1 class="s1-title" data-editable="true" data-role="headline">Título <span class="s1-gold">dourado</span></h1>' +
  '<p class="s1-body">Corpo do slide.</p><div data-photo-slot="1"></div></div>' +
  '<svg viewBox="0 0 10 10"><text x="1" y="5">rótulo</text></svg>';

describe('replaceSlideText', () => {
  it('troca só o texto do elemento apontado e preserva atributos, irmãos e o resto do slide', () => {
    const out = replaceSlideText(SLIDE, { path: [0, 1], before: 'Corpo do slide.', html: 'Corpo novo.' })!;
    expect(out).toContain('<p class="s1-body">Corpo novo.</p>');
    expect(out).toContain('data-role="headline">Título <span class="s1-gold">dourado</span></h1>');
    expect(out).toContain('<div data-photo-slot="1"></div>');
    expect(out).toContain('<svg viewBox="0 0 10 10">');
  });

  it('mantém a marcação de linha (span com classe) que a pessoa não apagou', () => {
    const out = replaceSlideText(SLIDE, {
      path: [0, 0],
      before: 'Título dourado',
      html: 'Novo título <span class="s1-gold">dourado</span>',
    })!;
    expect(out).toContain('data-editable="true" data-role="headline">Novo título <span class="s1-gold">dourado</span></h1>');
  });

  it('linha nova do navegador (<div>) vira <br>; bloco, script e atributo de edição não entram', () => {
    const out = replaceSlideText(SLIDE, {
      path: [0, 1],
      before: 'Corpo do slide.',
      html: 'Linha um<div>Linha dois</div><script>alert(1)</script><span contenteditable="true">fim</span><br>',
    })!;
    expect(out).toContain('<p class="s1-body">Linha um<br>Linha dois');
    expect(out).not.toMatch(/<div>Linha|contenteditable/);
    // O texto de dentro do script sobra como texto morto; a sanitização da gravação é quem cuida de script.
    expect(out).toContain('<span>fim</span></p>');
  });

  it('recusa quando o elemento não é mais o mesmo (o slide mudou por outro caminho)', () => {
    expect(replaceSlideText(SLIDE, { path: [0, 1], before: 'Outro texto', html: 'x' })).toBeNull();
    expect(replaceSlideText(SLIDE, { path: [0, 7], before: 'Corpo do slide.', html: 'x' })).toBeNull();
  });

  it('não apaga o texto todo nem mexe em texto de SVG', () => {
    expect(replaceSlideText(SLIDE, { path: [0, 1], before: 'Corpo do slide.', html: '<br>' })).toBeNull();
    expect(replaceSlideText(SLIDE, { path: [1, 0], before: 'rótulo', html: 'novo' })).toBeNull();
  });

  it('o corpo é validado', () => {
    expect(slideTextSchema.safeParse({ path: [], before: '', html: 'x' }).success).toBe(false);
    expect(slideTextSchema.safeParse({ path: [0], before: 'a', html: '' }).success).toBe(false);
    expect(slideTextSchema.safeParse({ path: [-1], before: 'a', html: 'b' }).success).toBe(false);
  });
});

describe('applySlideText', () => {
  beforeEach(() => {
    vi.mocked(applySlideCode).mockClear();
  });

  it('grava pela mesma porta da edição de código, com o CSS que o slide já tinha', async () => {
    prismaMock.slide.findFirst.mockResolvedValue({ contentJson: { html: SLIDE, css: '.s1-body{color:red}' } } as never);

    const out = await applySlideText({
      postId: 'post-1',
      index: 0,
      edit: { path: [0, 1], before: 'Corpo do slide.', html: 'Corpo novo.' },
      userId: 'u1',
    });

    expect(applySlideCode).toHaveBeenCalledWith(
      expect.objectContaining({ postId: 'post-1', index: 0, css: '.s1-body{color:red}', source: 'EDITOR', userId: 'u1' }),
    );
    expect(out.slide.html).toContain('Corpo novo.');
  });

  it('slide que mudou no meio do caminho dá 409 e nada é gravado', async () => {
    prismaMock.slide.findFirst.mockResolvedValue({ contentJson: { html: '<p>Já é outro</p>' } } as never);
    await expect(
      applySlideText({ postId: 'post-1', index: 0, edit: { path: [0], before: 'Corpo do slide.', html: 'x' } }),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(applySlideCode).not.toHaveBeenCalled();
  });

  it('slide que não existe dá 404', async () => {
    prismaMock.slide.findFirst.mockResolvedValue(null as never);
    await expect(
      applySlideText({ postId: 'post-1', index: 9, edit: { path: [0], before: 'a', html: 'b' } }),
    ).rejects.toMatchObject({ statusCode: 404 });
  });
});
