// Equipe interna: com `INTERNAL_TEAM_AUTO_MEMBERSHIP=true`, TODO usuário é membro de TODA marca.
//
// Histórico: em 17/07/2026 o Designer era tratado como ferramenta interna e esta regra valia sempre
// (o multi-tenant por convite fazia conta sem membership logar num app deserto). Em 02/10/2026 a
// Gabriela pediu o contrário: projeto privado por padrão, compartilhado caso a caso. Desde 02/12 a
// regra fica DESLIGADA por padrão e só roda com a variável acima.
//
// Desligada, esta função não faz nada: quem já era membro continua sendo (nenhum acesso é tirado
// aqui), projeto novo nasce só com quem criou, e conta nova entra sem projeto até ser convidada.
// Desdobramento continua herdando os membros da base no momento em que é criado (routes/brands.ts).
//
// Papéis (quando ligada): membership existente NUNCA é rebaixada/alterada; só criamos as que
// faltam — user.role ADMIN vira OWNER da marca, demais viram EDITOR.

import prisma from '../infra/prisma.js';
import { logger } from '../infra/logger.js';
import { rootAdminDbEmail } from './rootAdmin.js';
import { config } from '../config.js';

export async function ensureInternalTeamMemberships(): Promise<void> {
  if (!config.internalTeamAutoMembership) return;

  // O login root (lib/rootAdmin.ts) fica fora da regra: não vira membro de marca nenhuma.
  const [users, brands, existing] = await Promise.all([
    prisma.user.findMany({ where: { email: { not: rootAdminDbEmail() } }, select: { id: true, role: true } }),
    prisma.brand.findMany({ select: { id: true } }),
    prisma.brandMember.findMany({ select: { userId: true, brandId: true } }),
  ]);

  const has = new Set(existing.map((m) => `${m.userId}:${m.brandId}`));
  const missing: Array<{ userId: string; brandId: string; role: 'OWNER' | 'EDITOR' }> = [];

  for (const u of users) {
    for (const b of brands) {
      if (!has.has(`${u.id}:${b.id}`)) {
        missing.push({ userId: u.id, brandId: b.id, role: u.role === 'ADMIN' ? 'OWNER' : 'EDITOR' });
      }
    }
  }

  if (missing.length > 0) {
    await prisma.brandMember.createMany({ data: missing, skipDuplicates: true });
    logger.info('Equipe interna sincronizada: memberships criadas', { criadas: missing.length });
  }
}
