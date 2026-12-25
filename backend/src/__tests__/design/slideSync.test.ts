import { describe, expect, it } from 'vitest';
import { sameJson, slideSyncTransactionOptions } from '../../design/postHelper.js';

describe('gravação dos slides de um deck', () => {
  it('o prazo da transação cresce com o deck e nunca fica no padrão de 5 s', () => {
    // 18 slides foi o deck real em que duplicar/mover/excluir estourava os 5 s.
    expect(slideSyncTransactionOptions(18).timeout).toBeGreaterThanOrEqual(20_000);
    expect(slideSyncTransactionOptions(1).timeout).toBe(20_000);
    expect(slideSyncTransactionOptions(60).timeout).toBe(90_000);
    expect(slideSyncTransactionOptions(500).timeout).toBe(120_000);
    expect(slideSyncTransactionOptions(18).maxWait).toBe(10_000);
  });

  it('compara JSON sem depender da ordem das chaves (o jsonb devolve em outra ordem)', () => {
    expect(sameJson({ html: '<p>a</p>', css: '.a{}' }, { css: '.a{}', html: '<p>a</p>' })).toBe(true);
    expect(sameJson({ a: [1, { b: 2, c: 3 }] }, { a: [1, { c: 3, b: 2 }] })).toBe(true);
    expect(sameJson({ a: 1, b: undefined }, { a: 1 })).toBe(true);
    expect(sameJson(null, null)).toBe(true);
  });

  it('qualquer diferença de conteúdo é diferença', () => {
    expect(sameJson({ html: '<p>a</p>' }, { html: '<p>b</p>' })).toBe(false);
    expect(sameJson({ a: [1, 2] }, { a: [2, 1] })).toBe(false);
    expect(sameJson({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(sameJson({ a: null }, { a: {} })).toBe(false);
    expect(sameJson([], {})).toBe(false);
    expect(sameJson('1', 1)).toBe(false);
  });
});
