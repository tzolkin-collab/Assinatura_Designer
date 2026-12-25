// Sobe fotos reais para a biblioteca de mídia de uma marca (por padrão a Amanda Coelho: as que a Gabriela
// mandou por WhatsApp). Não passa o arquivo por chamada de API nem por base64: lê do disco e grava direto.
//
//   pnpm exec tsx scripts/loadAmandaPhotos.ts --dir "<pasta com as fotos>"                    simula
//   pnpm exec tsx scripts/loadAmandaPhotos.ts --dir "<pasta com as fotos>" --apply            envia
//   pnpm exec tsx scripts/loadAmandaPhotos.ts --file "<uma foto>" --tags retrato,palco --apply   uma foto, com etiquetas
//   pnpm exec tsx scripts/loadAmandaPhotos.ts --dir "<pasta>" --slug outra-marca              outra marca
//
// Opções: --dir (pasta) ou --file (uma foto); --slug (padrão amanda-coelho); --tags a,b,c (padrão foto-real);
// --apply (sem ele só simula e nada é gravado).
//
// Aceita .jpg .jpeg .png .webp. Cada foto é orientada pelo EXIF (celular) e limitada a 3000 px no maior lado,
// sem alterar o conteúdo: é a MESMA foto, só reduzida. Idempotente: foto que já está na biblioteca (mesmo nome)
// não é enviada de novo. Vídeos e .heic são avisados e ignorados.
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import prisma from '../src/infra/prisma.js';
import { uploadFileToR2 } from '../src/infra/r2.js';

const arg = (n: string) => {
  const i = process.argv.indexOf(n);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const SLUG = arg('--slug') ?? 'amanda-coelho';
const dir = arg('--dir');
const file = arg('--file');
const tags = (arg('--tags') ?? 'foto-real').split(',').map((t) => t.trim()).filter(Boolean).slice(0, 8);
const apply = process.argv.includes('--apply');
const OK = /\.(jpe?g|png|webp)$/i;

async function main() {
  if (!dir && !file) throw new Error('Informe --dir (pasta das fotos) ou --file (uma foto).');
  if (dir && file) throw new Error('Use --dir OU --file, não os dois.');
  if (tags.length === 0) throw new Error('--tags ficou vazio.');
  const brand = await prisma.brand.findUnique({ where: { slug: SLUG }, select: { id: true, name: true } });
  if (!brand) throw new Error(`Projeto "${SLUG}" não existe neste banco.`);

  // Com --file a "pasta" é a do arquivo e a lista tem só ele.
  const base_dir = file ? path.dirname(file) : (dir as string);
  if (!fs.existsSync(file ?? base_dir)) throw new Error(`Não encontrei: ${file ?? base_dir}`);
  const todos = file ? [path.basename(file)] : fs.readdirSync(base_dir).filter((f) => fs.statSync(path.join(base_dir, f)).isFile());
  const ignorados = todos.filter((f) => !OK.test(f));
  const fotos = todos.filter((f) => OK.test(f)).sort();
  for (const f of ignorados) console.log(`  ignorado (formato não aceito): ${f}`);
  if (fotos.length === 0) throw new Error('Nenhuma foto .jpg/.png/.webp (HEIC e vídeo não entram).');

  const nomeDe = (f: string) => `Foto real — ${f}`;
  const existentes = new Set((await prisma.asset.findMany({ where: { brandId: brand.id, name: { in: fotos.map(nomeDe) } }, select: { name: true } })).map((a) => a.name));
  console.log(`Projeto: ${brand.name} (${SLUG}). ${fotos.length} foto(s), ${existentes.size} já na biblioteca. Etiquetas: ${tags.join(', ')}.`);

  for (const f of fotos) {
    const nome = nomeDe(f);
    const bruto = fs.readFileSync(path.join(base_dir, f));
    if (bruto.length > 25 * 1024 * 1024) { console.log(`  ignorado (maior que 25 MB): ${f}`); continue; }
    const meta = await sharp(bruto).metadata();
    console.log(`  ${existentes.has(nome) ? 'já existe ' : 'enviar    '} ${nome} (${meta.width}x${meta.height}, ${Math.round(bruto.length / 1024)} KB)`);
    if (!apply || existentes.has(nome)) continue;

    const pronta = await sharp(bruto).rotate().resize({ width: 3000, height: 3000, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 92 }).toBuffer({ resolveWithObject: true });
    const base = f.replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9_-]+/g, '-');
    const url = await uploadFileToR2(pronta.data, `amanda-foto-${base}.jpg`, 'image/jpeg', `brands/${brand.id}`);
    await prisma.asset.create({
      data: {
        brandId: brand.id,
        name: nome,
        url,
        fileType: 'image/jpeg',
        sizeBytes: pronta.data.length,
        width: pronta.info.width,
        height: pronta.info.height,
        source: 'upload',
        tags,
      },
    });
    console.log(`    enviada: ${nome}`);
  }
  if (!apply) console.log('Simulação: nada foi enviado. Rode com --apply.');
}

main()
  .catch((e) => {
    console.error('ERRO', e instanceof Error ? e.message : e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
