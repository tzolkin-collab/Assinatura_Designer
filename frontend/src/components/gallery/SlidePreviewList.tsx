'use client';

import React, { memo, useMemo } from 'react';
import dynamic from 'next/dynamic';
import type { HtmlSlideContent } from '@/types';
import type { HtmlDesignPostContent } from '@/lib/design/content';
import styles from '../../app/[marca]/galeria/brand-galeria.module.css';

const HtmlSlideRenderer = dynamic(() => import('@/components/design-document/HtmlSlideRenderer'), { ssr: false });

interface SlidePreviewItemProps {
  slideContent: HtmlDesignPostContent;
  index: number;
  aspectRatio: string;
}

const SlidePreviewItem = memo(function SlidePreviewItem({
  slideContent,
  index,
  aspectRatio,
}: SlidePreviewItemProps) {
  return (
    <div className={styles.adobePreviewSlideContainer}>
      <div className={styles.adobePreviewSlideHeader}>Slide {index + 1}</div>
      <div className={styles.adobePreviewSlideContent} style={{ aspectRatio }}>
        <HtmlSlideRenderer content={slideContent} mode="contain" hideNav />
      </div>
    </div>
  );
});

export interface SlidePreviewListProps {
  imageUrl?: string | null;
  htmlContent: HtmlDesignPostContent | null;
  aspectRatio: string;
}

export const SlidePreviewList = memo(function SlidePreviewList({
  imageUrl,
  htmlContent,
  aspectRatio,
}: SlidePreviewListProps) {
  const slideContents = useMemo(() => {
    if (!htmlContent) return [];
    return htmlContent.slides.map((slide: HtmlSlideContent) => ({
      ...htmlContent,
      slides: [slide],
    }));
  }, [htmlContent]);

  if (imageUrl) {
    return (
      <div className={styles.adobePreviewSlideContainer}>
        <div className={styles.adobePreviewSlideHeader}>Imagem final</div>
        <div className={styles.adobePreviewSlideContent} style={{ aspectRatio }}>
          <img src={imageUrl} alt="Preview" className={styles.adobePreviewImage} />
        </div>
      </div>
    );
  }

  if (slideContents.length > 0) {
    return (
      <>
        {slideContents.map((slideContent, idx) => (
          <SlidePreviewItem key={idx} slideContent={slideContent} index={idx} aspectRatio={aspectRatio} />
        ))}
      </>
    );
  }

  return <div style={{ color: 'var(--color-text-tertiary)' }}>Sem preview disponível</div>;
});
