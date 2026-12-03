import { useEffect } from 'react';
import { useConfig } from '@/hooks';
import { loadGoogleFontsStylesheet } from '@/lib/design/fontFamilies';

export function useBranding(slug: string) {
  const { config, loading, error } = useConfig(slug);

  useEffect(() => {
    if (!config) return;

    // Retrieve colors and fonts from config, with safe fallbacks
    const colors = Array.isArray(config.colors) ? config.colors : [];
    const primaryColor = colors[0] || '#171717';
    const secondaryColor = colors[1] || '#ff6b35';
    const tertiaryColor = colors[2] || '#f4f4f4';

    const fonts = Array.isArray(config.primaryFonts) ? config.primaryFonts : [];
    const headingFont = fonts[0] || 'Inter';
    const bodyFont = fonts[1] || 'Inter';

    // Inject CSS variables into the document root element
    document.documentElement.style.setProperty('--brand-primary', primaryColor);
    document.documentElement.style.setProperty('--brand-secondary', secondaryColor);
    document.documentElement.style.setProperty('--brand-tertiary', tertiaryColor);
    document.documentElement.style.setProperty('--font-heading', headingFont);
    document.documentElement.style.setProperty('--font-body', bodyFont);

    loadGoogleFontsStylesheet([headingFont, bodyFont], { linkId: 'dynamic-brand-fonts' });
  }, [config]);

  return { config, loading, error };
}
