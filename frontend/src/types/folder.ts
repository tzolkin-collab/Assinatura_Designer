export type FolderType = 'POST' | 'MEDIA';

export interface FolderNode {
  id: string;
  name: string;
  parentId: string | null;
  type?: FolderType;
}
