export type AssetSource =
  | 'upload'
  | 'drive'
  | 'canva'
  | 'asana'
  | 'ai-generated'
  | 'brandbook'
  | 'branding'
  | 'unsplash';

export interface BrandAsset {
  id: string;
  name: string;
  url: string;
  fileType: string;
  sizeBytes: number;
  width?: number | null;
  height?: number | null;
  folderId?: string | null;
  /** Origem: upload, drive, canva, asana, branding, brandbook ou ai-generated. */
  source?: string | null;
  createdAt?: string;
}

export interface UsedBrandAsset {
  id: string;
  url: string;
  name: string;
}
