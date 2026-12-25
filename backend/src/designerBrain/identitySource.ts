// Fonte única da identidade. Com o Cérebro ligado e a ficha do projeto preenchida, as cores e fontes
// que o artista recebe na linha "Cores oficiais / Fontes" são as DA FICHA. O cadastro antigo
// (BrandConfig.colors / primaryFonts) só vale enquanto a ficha não tem aquele campo. Sem isso o
// modelo recebia duas paletas (cadastro e ficha) e podia misturar.

export interface IdentityProfileLike {
  palette?: Array<{ hex: string }> | null;
  typography?: Array<{ family: string }> | null;
}

export interface IdentitySource {
  colors: string[];
  primaryFonts: string[];
}

export function resolveIdentitySource(
  registered: IdentitySource,
  profile: IdentityProfileLike | null | undefined,
  brainOn: boolean,
): IdentitySource {
  if (!brainOn || !profile) return registered;
  const colors = (profile.palette ?? []).map((c) => c.hex).filter(Boolean);
  const fonts = (profile.typography ?? []).map((t) => t.family.trim()).filter(Boolean);
  return {
    colors: colors.length ? [...new Set(colors)] : registered.colors,
    primaryFonts: fonts.length ? [...new Set(fonts)] : registered.primaryFonts,
  };
}
