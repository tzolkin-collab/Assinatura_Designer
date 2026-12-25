import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { prismaMock } from '../helpers/client';
import { ensureInternalTeamMemberships } from '../../auth/internalTeam';

// O login root (rootSystem) fica fora da regra "todo usuário é membro de toda marca": não é membro
// de verdade de marca nenhuma. (A lista de Gestão de Tenants, que também o escondia, foi removida.)

describe('equipe interna ignora o login root', () => {
  beforeEach(() => {
    prismaMock.user.findMany = vi.fn().mockResolvedValue([{ id: 'u1', role: 'DESIGNER' }]);
    prismaMock.brand.findMany = vi.fn().mockResolvedValue([{ id: 'b1' }]);
    prismaMock.brandMember.findMany = vi.fn().mockResolvedValue([]);
    prismaMock.brandMember.createMany = vi.fn().mockResolvedValue({ count: 1 });
    vi.stubEnv('INTERNAL_TEAM_AUTO_MEMBERSHIP', 'true');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('exclui o e-mail interno do root da busca de usuários', async () => {
    await ensureInternalTeamMemberships();
    expect(prismaMock.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { email: { not: 'rootsystem' } } }),
    );
    expect(prismaMock.brandMember.createMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: [{ userId: 'u1', brandId: 'b1', role: 'EDITOR' }] }),
    );
  });
});

// Projeto privado por padrão (pedido da Gabriela, 02/10/2026): sem a variável, ninguém entra em
// projeto nenhum sozinho, e nenhum acesso existente é mexido.
describe('projeto privado por padrão', () => {
  beforeEach(() => {
    prismaMock.user.findMany = vi.fn().mockResolvedValue([{ id: 'u1', role: 'DESIGNER' }]);
    prismaMock.brand.findMany = vi.fn().mockResolvedValue([{ id: 'b1' }]);
    prismaMock.brandMember.findMany = vi.fn().mockResolvedValue([]);
    prismaMock.brandMember.createMany = vi.fn().mockResolvedValue({ count: 1 });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('sem a variável, não cria membership nem consulta o banco', async () => {
    vi.stubEnv('INTERNAL_TEAM_AUTO_MEMBERSHIP', '');
    await ensureInternalTeamMemberships();
    expect(prismaMock.user.findMany).not.toHaveBeenCalled();
    expect(prismaMock.brandMember.createMany).not.toHaveBeenCalled();
  });

  it('qualquer valor diferente de "true" mantém desligado', async () => {
    vi.stubEnv('INTERNAL_TEAM_AUTO_MEMBERSHIP', '1');
    await ensureInternalTeamMemberships();
    expect(prismaMock.brandMember.createMany).not.toHaveBeenCalled();
  });
});
