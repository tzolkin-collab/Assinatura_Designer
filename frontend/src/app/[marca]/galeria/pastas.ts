import type { FolderNode } from '@/types';
import { collectFolderSubtree } from '@/lib/brand/folderTree';

/**
 * Da raiz até a pasta (inclusive): é o caminho que aparece no topo da pasta aberta.
 * Pai que não existe mais (pasta órfã) encerra o caminho, e um ciclo vindo do banco também,
 * em vez de travar a tela.
 */
export function caminhoDaPasta(folderId: string, folders: FolderNode[]): FolderNode[] {
  const porId = new Map(folders.map((f) => [f.id, f]));
  const caminho: FolderNode[] = [];
  const vistos = new Set<string>();
  let atual = porId.get(folderId);
  while (atual && !vistos.has(atual.id)) {
    vistos.add(atual.id);
    caminho.unshift(atual);
    atual = atual.parentId ? porId.get(atual.parentId) : undefined;
  }
  return caminho;
}

/**
 * Artes de uma pasta e das subpastas dela, mais recentes primeiro. A pasta mostra as capas
 * do que tem dentro (inclusive nas subpastas): uma pasta só com subpastas não pode parecer vazia.
 */
export function artesDaPasta<T extends { folderId?: string | null; createdAt?: string }>(
  folderId: string,
  byParent: Map<string | null, FolderNode[]>,
  posts: T[],
): T[] {
  const ids = collectFolderSubtree(folderId, byParent);
  return posts
    .filter((p) => !!p.folderId && ids.has(p.folderId))
    .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
}

/** "3 artes · 1 subpasta", "1 arte", "Vazia". */
export function resumoDaPasta(artes: number, subpastas: number): string {
  const partes: string[] = [];
  if (artes > 0) partes.push(`${artes} ${artes === 1 ? 'arte' : 'artes'}`);
  if (subpastas > 0) partes.push(`${subpastas} ${subpastas === 1 ? 'subpasta' : 'subpastas'}`);
  return partes.length ? partes.join(' · ') : 'Vazia';
}
