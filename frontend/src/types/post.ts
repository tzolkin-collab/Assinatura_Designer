import type { UsedBrandAsset } from './asset';
import type { DeckMotionConfig } from '@/lib/motion/types';

export type StudioAttachment = {
  name: string;
  mimeType: string;
  dataBase64: string;
};

export type StudioChatHistoryMessage = {
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: number;
  attachments?: StudioAttachment[];
};

export type HtmlSlideContent = {
  html: string;
  css?: string;
};

export type HtmlDesignPostContent = {
  kind: 'html-design';
  version: 1;
  source?: string;
  width: number;
  height: number;
  format?: string;
  fonts: string[];
  /** Fontes próprias da marca (referências à biblioteca; ver lib/design/fontFamilies). */
  fontFaces?: unknown;
  slides: HtmlSlideContent[];
  motion?: DeckMotionConfig;
  sessionId?: string;
  chatHistory?: StudioChatHistoryMessage[];
  reasoning?: string;
  /** Assets da Biblioteca de Mídia que entraram de fato neste deck (detectado no
   *  HTML final + resolvidos pelo imageResolver) — ver pipeline.ts. */
  usedAssets?: UsedBrandAsset[];
};

export type VersionSource = 'MANUAL' | 'EDITOR' | 'AI' | 'RESTORE';

export interface PostVersion {
  id: string;
  version: number;
  source: VersionSource;
  summary?: string | null;
  createdAt: string;
  createdBy?: {
    id: string;
    name: string;
    email: string;
  } | null;
}

export type Post = {
  id: string;
  name: string | null;
  type: string;
  status?: string;
  content?: unknown;
  previewUrl?: string | null;
  folderId?: string | null;
  createdAt: string;
  updatedAt?: string;
  brandId?: string;
  createdBy?: { id: string; name: string; email: string } | null;
  publicSlug?: string | null;
  publishedAt?: string | null;
  hostingConfig?: {
    autoplay?: boolean;
    showCounter?: boolean;
    motion?: DeckMotionConfig;
  } | null;
  /** Lista leve da Galeria (`view: 'gallery'`): `content` traz só a capa; o resto vem de GET /posts/:id. */
  light?: boolean;
  slideCount?: number;
  hasChatHistory?: boolean;
};

export type BrandPostsOptions = {
  /** 'gallery': lista leve (capa + contagem de slides), sem chatHistory nem os demais slides. */
  view?: 'gallery';
};
