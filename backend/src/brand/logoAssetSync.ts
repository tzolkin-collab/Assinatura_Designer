import prisma from '../infra/prisma.js';

/**
 * Upserts a brand's official logo Asset (`source: 'branding'`) so it appears in the
 * Media Library without duplicating the file in R2.
 */
export async function syncBrandLogoAsset(
  brand: { id: string; name: string },
  logoUrl: string,
): Promise<void> {
  const fileName = logoUrl.split('/').pop() ?? 'logo';
  const existing = await prisma.asset.findFirst({
    where: { brandId: brand.id, source: 'branding' },
  });

  if (existing) {
    await prisma.asset.update({
      where: { id: existing.id },
      data: { url: logoUrl, name: fileName, updatedAt: new Date() },
    });
    return;
  }

  const ext = fileName.split('.').pop()?.toLowerCase() ?? 'svg';
  const fileType =
    ext === 'svg'
      ? 'image/svg+xml'
      : ext === 'png'
        ? 'image/png'
        : ext === 'jpg' || ext === 'jpeg'
          ? 'image/jpeg'
          : 'image/png';

  await prisma.asset.create({
    data: {
      brandId: brand.id,
      name: `Logo — ${brand.name}`,
      url: logoUrl,
      fileType,
      sizeBytes: 0,
      source: 'branding',
      tags: ['logo', 'branding'],
    },
  });
}
