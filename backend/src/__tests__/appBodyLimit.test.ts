import { describe, it, expect } from 'vitest';
import { isLargeJsonRoute } from '../app.js';

describe('isLargeJsonRoute', () => {
  it('permite payload de 25mb apenas em rotas de upload, IA, posts e assets/brands', () => {
    expect(isLargeJsonRoute('/api/posts/123')).toBe(true);
    expect(isLargeJsonRoute('/api/ai/generate')).toBe(true);
    expect(isLargeJsonRoute('/api/upload')).toBe(true);
    expect(isLargeJsonRoute('/api/fabrica/sessions')).toBe(true);
    expect(isLargeJsonRoute('/api/asana/attachments')).toBe(true);
    expect(isLargeJsonRoute('/api/google/import')).toBe(true);
    expect(isLargeJsonRoute('/api/brands/minha-marca/assets/import-base64')).toBe(true);
    expect(isLargeJsonRoute('/api/brands/minha-marca')).toBe(true);
  });

  it('mantém limite padrão de 2mb para auth, health, members, memory e rotas públicas', () => {
    expect(isLargeJsonRoute('/api/auth/login')).toBe(false);
    expect(isLargeJsonRoute('/api/auth/google')).toBe(false);
    expect(isLargeJsonRoute('/api/health/ready')).toBe(false);
    expect(isLargeJsonRoute('/api/settings')).toBe(false);
    expect(isLargeJsonRoute('/api/folders')).toBe(false);
    expect(isLargeJsonRoute('/api/notifications')).toBe(false);
    expect(isLargeJsonRoute('/api/canva/export')).toBe(false);
    expect(isLargeJsonRoute('/api/public/presentations/slug')).toBe(false);
    expect(isLargeJsonRoute('/api/brands/brand-1/members')).toBe(false);
    expect(isLargeJsonRoute('/api/brands/brand-1/memory')).toBe(false);
  });
});
