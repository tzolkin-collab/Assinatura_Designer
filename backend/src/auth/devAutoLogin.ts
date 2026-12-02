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

export async function ensureDevRootUser(email: string) {
  const user = await prisma.user.upsert({
    where: { email },
    update: { role: 'ADMIN' },
    create: { email, name: 'Root Dev', role: 'ADMIN' },
    select: { id: true, email: true, name: true, role: true },
  });

  const brands = await prisma.brand.findMany({ select: { id: true } });
  if (brands.length > 0) {
    await prisma.brandMember.createMany({
      data: brands.map((brand) => ({
        userId: user.id,
        brandId: brand.id,
        role: 'OWNER' as const,
      })),
      skipDuplicates: true,
    });
  }

  await prisma.brandMember.updateMany({
    where: { userId: user.id, role: { not: 'OWNER' } },
    data: { role: 'OWNER' },
  });

  return user;
}
