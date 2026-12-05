import { describe, it, expect } from 'vitest';
import React from 'react';
import fs from 'fs';
import path from 'path';
import { renderToStaticMarkup } from 'react-dom/server';
import Modal from './Modal';

const globals = fs.readFileSync(path.resolve(__dirname, '../../app/globals.css'), 'utf8');
const provider = fs.readFileSync(path.resolve(__dirname, './AppFeedbackProvider.tsx'), 'utf8');

function token(name: string): number {
  const m = globals.match(new RegExp(`${name}:\\s*(\\d+)`));
  if (!m) throw new Error(`token ${name} não definido em globals.css`);
  return Number(m[1]);
}

describe('camada do modal', () => {
  it('usa --z-modal por padrão e aceita outra camada', () => {
    expect(renderToStaticMarkup(<Modal onClose={() => {}}>x</Modal>)).toContain('z-index:var(--z-modal, 1000)');
    expect(renderToStaticMarkup(<Modal onClose={() => {}} zIndex="var(--z-confirm, 1500)">x</Modal>))
      .toContain('z-index:var(--z-confirm, 1500)');
  });

  // A confirmação de "Excluir arte" é pedida de dentro da prévia, que usa --z-modal-nested. Quando a
  // confirmação ficava em --z-modal ela abria atrás da prévia e o botão parecia não fazer nada.
  it('a confirmação global fica acima de qualquer modal e abaixo do aviso', () => {
    expect(provider).toContain('zIndex="var(--z-confirm, 1500)"');
    expect(token('--z-confirm')).toBeGreaterThan(token('--z-modal-nested'));
    expect(token('--z-confirm')).toBeGreaterThan(token('--z-modal'));
    expect(token('--z-confirm')).toBeLessThan(token('--z-toast'));
  });
});
