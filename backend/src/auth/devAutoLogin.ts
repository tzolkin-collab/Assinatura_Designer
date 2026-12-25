import prisma from '../infra/prisma.js';

type Env = Record<string, string | undefined>;

export const DEV_ROOT_DEFAULT_EMAIL = 'brtzolkin@gmail.com';

export function getDevAutoLoginEmail(env: Env = process.env): string | null {
  if (env.NODE_ENV !== 'development') return null;

  const explicitEmail = env.DEV_AUTO_LOGIN_EMAIL?.trim().toLowerCase();
  if (explicitEmail && explicitEmail.includes('@')) {
    return explicitEmail;
  }

  const rootFlag = (env.root ?? env.ROOT)?.trim().toLowerCase();
  if (rootFlag === 'dev') {
    return DEV_ROOT_DEFAULT_EMAIL;
  }

  return null;
}

const LOOPBACK_ADDRESSES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/**
 * O auto-login só atende a própria máquina. O backend de desenvolvimento escuta em todas as
 * interfaces e aceita qualquer origem no CORS, então sem esta trava qualquer pessoa na mesma
 * rede pegaria um token de quem está logado no dev.
 */
export function isLoopbackAddress(address: string | undefined): boolean {
  return Boolean(address && LOOPBACK_ADDRESSES.has(address));
}

/**
 * Só lê: devolve a conta que já existe com esse e-mail, com o papel que ela já tem.
 * O backend local aponta para o banco de produção, então o auto-login não cria usuário
 * nem promove ninguém a ADMIN/OWNER — isso fica para a tela de Equipe, de propósito.
 */
export async function findDevUser(email: string) {
  return prisma.user.findUnique({
    where: { email },
    select: { id: true, email: true, name: true, role: true },
  });
}
