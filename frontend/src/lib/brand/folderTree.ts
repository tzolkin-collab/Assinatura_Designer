export function groupFoldersByParent<T extends { id: string; parentId: string | null }>(
  folders: T[],
): Map<string | null, T[]> {
  const ids = new Set(folders.map((f) => f.id));
  const map = new Map<string | null, T[]>();
  for (const folder of folders) {
    const parent = folder.parentId && ids.has(folder.parentId) ? folder.parentId : null;
    const arr = map.get(parent) ?? [];
    arr.push(folder);
    map.set(parent, arr);
  }
  return map;
}

export function collectFolderSubtree<T extends { id: string }>(
  rootId: string,
  byParent: Map<string | null, T[]>,
  set = new Set<string>(),
): Set<string> {
  set.add(rootId);
  for (const child of byParent.get(rootId) ?? []) {
    collectFolderSubtree(child.id, byParent, set);
  }
  return set;
}

export function flattenFolderTree<T extends { id: string; parentId: string | null }>(
  folders: T[],
): Array<{ folder: T; depth: number }> {
  const byParent = groupFoldersByParent(folders);
  const result: Array<{ folder: T; depth: number }> = [];
  const visit = (parentId: string | null, depth: number) => {
    for (const folder of byParent.get(parentId) ?? []) {
      result.push({ folder, depth });
      visit(folder.id, depth + 1);
    }
  };
  visit(null, 0);
  return result;
}
