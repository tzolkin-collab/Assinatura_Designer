import { exportDesign, waitForExport } from './canvaClient.js';

export interface DownloadedCanvaPage {
  index: number;
  buffer: Buffer;
}

export class CanvaExportStageError extends Error {
  readonly stage: 'start' | 'job' | 'urls' | 'download';
  constructor(stage: 'start' | 'job' | 'urls' | 'download', message: string) {
    super(message);
    this.name = 'CanvaExportStageError';
    this.stage = stage;
  }
}

/**
 * Exports a Canva design as PNGs, waits for completion, and downloads each page buffer.
 */
export async function exportCanvaDesignImages(
  userId: string,
  designId: string,
): Promise<DownloadedCanvaPage[]> {
  let exportJob: { job?: { id?: string } };
  try {
    exportJob = (await exportDesign(userId, designId, 'png')) as { job?: { id?: string } };
  } catch (err) {
    throw new CanvaExportStageError('start', (err as Error).message);
  }

  const jobId = exportJob?.job?.id;
  if (!jobId) {
    throw new CanvaExportStageError('start', 'Canva não retornou o id do job de export');
  }

  let exported: Record<string, unknown>;
  try {
    exported = await waitForExport(userId, jobId);
  } catch (err) {
    throw new CanvaExportStageError('job', (err as Error).message);
  }

  const urls = ((exported.job as Record<string, unknown> | undefined)?.urls as string[] | undefined) ?? [];
  if (urls.length === 0) {
    throw new CanvaExportStageError('urls', 'O Canva não retornou imagens exportadas para este design');
  }

  const pages: DownloadedCanvaPage[] = [];
  for (let i = 0; i < urls.length; i++) {
    const res = await fetch(urls[i]!);
    if (!res.ok) continue;
    pages.push({ index: i, buffer: Buffer.from(await res.arrayBuffer()) });
  }

  if (pages.length === 0) {
    throw new CanvaExportStageError('download', 'Nenhuma página do design pôde ser importada.');
  }

  return pages;
}
