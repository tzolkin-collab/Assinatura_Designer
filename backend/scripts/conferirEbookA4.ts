// Confere o formato e-book A4 SEM banco e sem IA: renderiza as páginas de exemplo com o mesmo
// caminho do export (chromium + pdf-lib) e relata o tamanho de cada página do PDF.
//
//   pnpm exec tsx scripts/conferirEbookA4.ts <pasta de saída>
//
// Grava na pasta: ebook-exemplo.pdf e pagina-1.png ... pagina-N.png. Sai com erro se alguma
// página do PDF não tiver 210 x 297 mm.
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { resolveCanvasSize, isPrintFormat } from '../src/design/canvasSize.js';
import { validateHtmlDesign } from '../src/design/htmlDesign.js';
import { resolveRenderableDeck } from '../src/design/renderableDeck.js';
import { exportarPdf } from '../src/export/deckExport.js';
import { renderHtmlToPng } from '../src/export/htmlRaster.js';
import { PAGINAS_EXEMPLO } from './criarEbookExemplo.js';

async function main() {
  const out = path.resolve(process.argv[2] ?? '.');
  fs.mkdirSync(out, { recursive: true });

  const canvas = resolveCanvasSize('ebook');
  const content = validateHtmlDesign(
    { slides: PAGINAS_EXEMPLO, fonts: ['Fraunces', 'Inter'] },
    { width: canvas.width, height: canvas.height, format: 'ebook' },
  );
  const deck = resolveRenderableDeck(content);
  if (!deck) throw new Error('As páginas de exemplo não formam um deck renderizável.');

  const pdf = await exportarPdf(deck, undefined, isPrintFormat(content.format));
  fs.writeFileSync(path.join(out, 'ebook-exemplo.pdf'), pdf);

  const doc = await PDFDocument.load(pdf);
  const mm = (pt: number) => (pt / 72) * 25.4;
  let ok = doc.getPageCount() === deck.count;
  doc.getPages().forEach((p, i) => {
    const { width, height } = p.getSize();
    const w = mm(width);
    const h = mm(height);
    const a4 = Math.abs(w - 210) < 0.1 && Math.abs(h - 297) < 0.1;
    if (!a4) ok = false;
    console.log(`página ${i + 1}: ${w.toFixed(1)} x ${h.toFixed(1)} mm ${a4 ? '(A4)' : '(NÃO é A4)'}`);
  });

  for (let i = 0; i < deck.count; i++) {
    const png = await renderHtmlToPng(deck.docAt(i), { width: deck.width, height: deck.height, maxDim: 0 });
    fs.writeFileSync(path.join(out, `pagina-${i + 1}.png`), png);
  }
  console.log(`${deck.count} páginas, PDF de ${(pdf.length / 1024).toFixed(0)} KB em ${out}`);
  if (!ok) throw new Error('O PDF não saiu em A4.');
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
