import { memBrandKey, memUserKey, redis } from '../infra/redis.js';

export interface BrandMemory {
  brandSlug: string;
  brandVoice?: string;
  pastPresentations: Array<{ id: string; title: string; templateIds: string[]; createdAt: number }>;
  preferences: Record<string, unknown>;
  updatedAt: number;
}

export interface UserMemory {
  userId: string;
  recentBrands: string[];
  preferences: Record<string, unknown>;
  updatedAt: number;
}

export async function getBrandMemory(brandSlug: string): Promise<BrandMemory> {
  const raw = await redis.get(memBrandKey(brandSlug));
  if (raw) return JSON.parse(raw) as BrandMemory;
  return { brandSlug, pastPresentations: [], preferences: {}, updatedAt: Date.now() };
}

export async function updateBrandMemory(
  brandSlug: string,
  patch: Partial<BrandMemory>,
): Promise<void> {
  const mem = await getBrandMemory(brandSlug);
  await redis.set(memBrandKey(brandSlug), JSON.stringify({ ...mem, ...patch, updatedAt: Date.now() }));
}

export async function getUserMemory(userId: string): Promise<UserMemory> {
  const raw = await redis.get(memUserKey(userId));
  if (raw) return JSON.parse(raw) as UserMemory;
  return { userId, recentBrands: [], preferences: {}, updatedAt: Date.now() };
}

export async function updateUserMemory(
  userId: string,
  patch: Partial<UserMemory>,
): Promise<void> {
  const mem = await getUserMemory(userId);
  await redis.set(memUserKey(userId), JSON.stringify({ ...mem, ...patch, updatedAt: Date.now() }));
}

export async function touchRecentBrand(userId: string, brandSlug: string): Promise<void> {
  const mem = await getUserMemory(userId);
  const brands = [brandSlug, ...mem.recentBrands.filter((b) => b !== brandSlug)].slice(0, 10);
  await updateUserMemory(userId, { recentBrands: brands });
}
