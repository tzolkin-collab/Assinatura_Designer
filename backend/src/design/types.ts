import type { HtmlDesignSlide } from './htmlDesign.js';

/** Canonical serialized shape of `Post.content` for `html-design` decks. */
export interface HtmlSlideContent {
  kind?: string;
  width?: number;
  height?: number;
  fonts?: string[];
  slides?: HtmlDesignSlide[];
  [key: string]: unknown;
}
