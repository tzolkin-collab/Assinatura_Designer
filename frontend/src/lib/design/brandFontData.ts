'use client';

import { useEffect, useMemo, useState } from 'react';
import { API_BASE } from '@/lib/api/client';
import { parseFontRefs } from './fontFamilies';

// Os slides rodam num iframe de origem opaca (sandbox sem allow-same-origin), e o Chrome recusa a
// esse iframe o download da fonte na API, mesmo com CORS aberto. A página baixa os arquivos e os
// entrega como data:, que o iframe aceita. O cache é do módulo: uma fonte é baixada uma vez por
// aba, não uma vez por slide nem por miniatura.
const fontCache = new Map<string, Promise<string | null>>();

export function fontAsDataUrl(assetId: string): Promise<string | null> {
  let p = fontCache.get(assetId);
  if (!p) {
    p = fetch(`${API_BASE}/public/fonts/${assetId}`)
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
      .then(
        (blob) =>
          new Promise<string | null>((resolve) => {
            const fr = new FileReader();
            fr.onload = () => resolve(typeof fr.result === 'string' ? fr.result : null);
            fr.onerror = () => resolve(null);
            fr.readAsDataURL(blob);
          }),
      )
      .catch(() => {
        fontCache.delete(assetId);
        return null; // sem o arquivo, o iframe tenta a URL da API (e cai na fonte reserva se falhar)
      });
    fontCache.set(assetId, p);
  }
  return p;
}

/**
 * Fontes próprias da peça já como data:, por id do arquivo. `null` enquanto baixa; depois, o mapa
 * (vazio quando a peça não tem fonte própria ou nenhuma pôde ser baixada).
 */
export function useBrandFontData(fontFaces: unknown): Record<string, string> | null {
  const fontIds = useMemo(() => parseFontRefs(fontFaces).map((r) => r.assetId).join(','), [fontFaces]);
  const [loaded, setLoaded] = useState<{ ids: string; map: Record<string, string> } | null>(null);

  useEffect(() => {
    let alive = true;
    const ids = fontIds ? fontIds.split(',') : [];
    Promise.all(ids.map((id) => fontAsDataUrl(id).then((url) => [id, url] as const))).then((pairs) => {
      if (!alive) return;
      const map: Record<string, string> = {};
      for (const [id, url] of pairs) if (url) map[id] = url;
      setLoaded({ ids: fontIds, map });
    });
    return () => {
      alive = false;
    };
  }, [fontIds]);

  // O mapa de outra peça não serve para esta: enquanto o novo não chega, ainda está baixando.
  return loaded && loaded.ids === fontIds ? loaded.map : null;
}
