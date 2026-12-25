/**
 * Resolves the list of brand IDs whose media library is visible to a brand
 * (the brand itself plus its base brand when it is a collab).
 */
export function resolveLibraryBrandIds(brand: { id: string; parentBrandId?: string | null }): string[] {
  return brand.parentBrandId ? [brand.id, brand.parentBrandId] : [brand.id];
}
