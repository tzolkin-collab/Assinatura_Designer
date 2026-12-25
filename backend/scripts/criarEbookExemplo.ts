// Cria um e-book A4 de EXEMPLO, montado à mão (sem IA, sem custo), para conferir o formato no editor
// e no PDF: canvas A4, página a página, exportação em 210 x 297 mm.
//
//   pnpm exec tsx scripts/criarEbookExemplo.ts --brand <slug>            simula: valida e relata, não grava
//   pnpm exec tsx scripts/criarEbookExemplo.ts --brand <slug> --apply    cria a peça (rascunho) no projeto
//
// A peça nasce como rascunho, com "exemplo" no nome, e pode ser apagada pela Galeria.
// O texto é sobre o próprio formato: não é conteúdo de cliente e não usa foto.
import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import prisma from '../src/infra/prisma.js';
import { resolveCanvasSize, resolvePostType } from '../src/design/canvasSize.js';
import { validateHtmlDesign } from '../src/design/htmlDesign.js';
import { syncPostSlides } from '../src/design/postHelper.js';

const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const apply = process.argv.includes('--apply');
const slug = arg('--brand');

const M = 112; // margem: 19 mm
const rodape = (n: number, p: string) =>
  `<footer class="${p}-foot"><span>Guia de exemplo · formato A4</span><span>${n}</span></footer>`;
const rodapeCss = (p: string) =>
  `.${p}-foot{position:absolute;left:${M}px;right:${M}px;bottom:64px;display:flex;justify-content:space-between;` +
  `font:400 17px/1 Inter,sans-serif;color:#6b6b6b;border-top:1px solid #d9d9d9;padding-top:16px;}`;

export const PAGINAS_EXEMPLO: Array<{ html: string; css: string }> = [
  // 1. Capa
  {
    html: `<section class="e1-page">
  <p class="e1-kicker" data-editable="true" data-role="subtitle">Material de leitura · A4 vertical</p>
  <h1 class="e1-title" data-editable="true" data-role="headline">Guia de exemplo do formato e-book</h1>
  <p class="e1-sub" data-editable="true" data-role="body">Seis páginas montadas à mão para conferir margens, corpo de texto, exercício, tabela e exportação em PDF.</p>
  <div class="e1-rule"></div>
  <p class="e1-foot" data-editable="true" data-role="body">Designer · exemplo de teste, sem conteúdo de cliente</p>
</section>`,
    css: `.e1-page{position:absolute;inset:0;background:#0d0d0d;color:#fff;padding:${M}px;display:flex;flex-direction:column;}
.e1-kicker{font:500 21px/1.3 Inter,sans-serif;color:#b5b5b5;letter-spacing:.02em;}
.e1-title{font:500 124px/1.02 Fraunces,serif;letter-spacing:-.02em;margin-top:auto;max-width:900px;}
.e1-sub{font:400 27px/1.5 Inter,sans-serif;color:#d0d0d0;max-width:760px;margin-top:44px;}
.e1-rule{height:1px;background:#3a3a3a;margin-top:96px;}
.e1-foot{font:400 18px/1.3 Inter,sans-serif;color:#8f8f8f;margin-top:24px;}`,
  },
  // 2. Abertura de seção
  {
    html: `<section class="e2-page">
  <p class="e2-num">01</p>
  <h2 class="e2-title" data-editable="true" data-role="headline">O que muda quando a peça é para ler</h2>
  <p class="e2-lead" data-editable="true" data-role="body">Uma apresentação é vista de longe, um slide por vez, com alguém falando por cima. Um e-book é lido de perto, no ritmo de quem lê, muitas vezes impresso. O desenho da página acompanha essa diferença.</p>
  ${rodape(2, 'e2')}
</section>`,
    css: `.e2-page{position:absolute;inset:0;background:#f4f3f0;color:#111;padding:${M}px;}
.e2-num{font:400 300px/0.9 Fraunces,serif;color:#111;letter-spacing:-.04em;margin-top:200px;}
.e2-title{font:500 70px/1.1 Fraunces,serif;letter-spacing:-.015em;max-width:860px;margin-top:72px;}
.e2-lead{font:400 26px/1.55 Inter,sans-serif;color:#333;max-width:780px;margin-top:40px;}
${rodapeCss('e2')}`,
  },
  // 3. Página de conteúdo, duas colunas
  {
    html: `<section class="e3-page">
  <h2 class="e3-title" data-editable="true" data-role="headline">Página de conteúdo</h2>
  <p class="e3-intro" data-editable="true" data-role="subtitle">A mancha de texto é a mesma em todas as páginas: 19 mm de margem, duas colunas e corpo de 11 pontos.</p>
  <div class="e3-cols">
    <div>
      <h3 class="e3-h" data-editable="true" data-role="subtitle">Corpo que se lê sem esforço</h3>
      <p class="e3-p" data-editable="true" data-role="body">No papel, o texto de leitura fica entre 10,5 e 12 pontos. Menor que isso cansa; maior parece cartaz. A entrelinha generosa e a linha curta, de 55 a 80 caracteres, fazem o olho voltar ao começo da linha seguinte sem se perder.</p>
      <p class="e3-p" data-editable="true" data-role="body">Por isso a página larga se divide em duas colunas. Uma linha que atravessa os 21 centímetros do A4 obriga a pessoa a acompanhar com o dedo.</p>
      <h3 class="e3-h" data-editable="true" data-role="subtitle">O texto entra inteiro</h3>
      <p class="e3-p" data-editable="true" data-role="body">O e-book comporta mais conteúdo que um slide. O texto aprovado não é resumido nem trocado por tópicos para caber. Quando sobra texto, a página fica cheia e a decisão de cortar é de quem assina o material.</p>
    </div>
    <div>
      <h3 class="e3-h" data-editable="true" data-role="subtitle">Hierarquia em três níveis</h3>
      <p class="e3-p" data-editable="true" data-role="body">Título de página, subtítulo e corpo. Cada nível tem um tamanho e um peso, e eles se repetem do começo ao fim. Quem folheia entende a estrutura antes de ler a primeira frase.</p>
      <h3 class="e3-h" data-editable="true" data-role="subtitle">Fundo claro nas páginas de leitura</h3>
      <p class="e3-p" data-editable="true" data-role="body">Cor chapada fica para a capa, a abertura de seção e os destaques. Nas páginas de conteúdo o fundo é claro e uniforme: sustenta leitura longa e não gasta tinta de quem imprime em casa.</p>
      <p class="e3-p" data-editable="true" data-role="body">O rodapé é discreto e igual em todas elas, com o nome do material e o número da página.</p>
    </div>
  </div>
  ${rodape(3, 'e3')}
</section>`,
    css: `.e3-page{position:absolute;inset:0;background:#fff;color:#111;padding:${M}px;}
.e3-title{font:500 62px/1.1 Fraunces,serif;letter-spacing:-.015em;}
.e3-intro{font:400 26px/1.5 Inter,sans-serif;color:#444;max-width:820px;margin-top:24px;padding-bottom:40px;border-bottom:1px solid #d9d9d9;}
.e3-cols{display:grid;grid-template-columns:1fr 1fr;gap:56px;margin-top:48px;}
.e3-h{font:600 27px/1.3 Inter,sans-serif;margin:0 0 12px;}
.e3-p{font:400 23px/1.56 Inter,sans-serif;color:#222;margin:0 0 22px;}
.e3-p + .e3-h{margin-top:40px;}
${rodapeCss('e3')}`,
  },
  // 4. Destaque
  {
    html: `<section class="e4-page">
  <p class="e4-mark">“</p>
  <blockquote class="e4-quote" data-editable="true" data-role="headline">Pensar como publicação editorial, não como sequência de slides adaptados.</blockquote>
  <p class="e4-src" data-editable="true" data-role="body">Regra do modo e-book no Cérebro do Designer</p>
  <p class="e4-note" data-editable="true" data-role="body">A página de destaque quebra o ritmo da leitura de propósito: uma frase, muito espaço em volta, e a cor mais forte do documento.</p>
  ${rodape(4, 'e4')}
</section>`,
    css: `.e4-page{position:absolute;inset:0;background:#111;color:#fff;padding:${M}px;}
.e4-mark{font:400 260px/0.7 Fraunces,serif;color:#5c5c5c;margin-top:300px;}
.e4-quote{font:400 74px/1.16 Fraunces,serif;letter-spacing:-.015em;max-width:960px;margin:24px 0 0;}
.e4-src{font:500 21px/1.4 Inter,sans-serif;color:#a8a8a8;margin-top:48px;}
.e4-note{font:400 23px/1.56 Inter,sans-serif;color:#c9c9c9;max-width:640px;margin-top:150px;}
${rodapeCss('e4').replace('#6b6b6b', '#8f8f8f').replace('#d9d9d9', '#3a3a3a')}`,
  },
  // 5. Exercício
  {
    html: `<section class="e5-page">
  <p class="e5-tag" data-editable="true" data-role="subtitle">Exercício</p>
  <h2 class="e5-title" data-editable="true" data-role="headline">Antes de montar o seu material</h2>
  <p class="e5-intro" data-editable="true" data-role="body">Responda no próprio papel. As linhas têm a altura de quem escreve à mão.</p>
  <div class="e5-q">
    <p class="e5-n">1</p>
    <div class="e5-b">
      <p class="e5-ask" data-editable="true" data-role="body">Quem vai ler este material, e em que momento do dia?</p>
      <div class="e5-lines"><i></i><i></i><i></i></div>
    </div>
  </div>
  <div class="e5-q">
    <p class="e5-n">2</p>
    <div class="e5-b">
      <p class="e5-ask" data-editable="true" data-role="body">O que a pessoa precisa saber fazer quando chegar à última página?</p>
      <div class="e5-lines"><i></i><i></i><i></i></div>
    </div>
  </div>
  <div class="e5-q">
    <p class="e5-n">3</p>
    <div class="e5-b">
      <p class="e5-ask" data-editable="true" data-role="body">Quais trechos do texto aprovado não podem ser cortados em hipótese nenhuma?</p>
      <div class="e5-lines"><i></i><i></i><i></i><i></i></div>
    </div>
  </div>
  ${rodape(5, 'e5')}
</section>`,
    css: `.e5-page{position:absolute;inset:0;background:#fff;color:#111;padding:${M}px;}
.e5-tag{display:inline-block;font:600 19px/1 Inter,sans-serif;border:1px solid #111;border-radius:999px;padding:10px 18px;}
.e5-title{font:500 62px/1.1 Fraunces,serif;letter-spacing:-.015em;margin-top:28px;}
.e5-intro{font:400 24px/1.5 Inter,sans-serif;color:#444;margin-top:20px;padding-bottom:36px;border-bottom:1px solid #d9d9d9;}
.e5-q{display:grid;grid-template-columns:72px 1fr;margin-top:52px;}
.e5-n{font:400 60px/1 Fraunces,serif;color:#111;}
.e5-ask{font:500 25px/1.4 Inter,sans-serif;}
.e5-lines{margin-top:8px;}
.e5-lines i{display:block;height:62px;border-bottom:1px solid #9a9a9a;}
${rodapeCss('e5')}`,
  },
  // 6. Tabela e fechamento
  {
    html: `<section class="e6-page">
  <h2 class="e6-title" data-editable="true" data-role="headline">Apresentação e e-book, lado a lado</h2>
  <table class="e6-table">
    <thead><tr><th></th><th data-editable="true">Apresentação</th><th data-editable="true">E-book A4</th></tr></thead>
    <tbody>
      <tr><th data-editable="true">Formato</th><td data-editable="true">16:9, horizontal</td><td data-editable="true">A4 vertical, 210 × 297 mm</td></tr>
      <tr><th data-editable="true">Leitura</th><td data-editable="true">De longe, com alguém falando</td><td data-editable="true">De perto, no ritmo de quem lê</td></tr>
      <tr><th data-editable="true">Texto por página</th><td data-editable="true">Uma ideia dominante</td><td data-editable="true">Parágrafos inteiros, em colunas</td></tr>
      <tr><th data-editable="true">Movimento</th><td data-editable="true">Animado e vídeo MP4</td><td data-editable="true">Não tem</td></tr>
      <tr><th data-editable="true">Entrega</th><td data-editable="true">PDF, PPTX, vídeo, Canva, link</td><td data-editable="true">PDF em A4, pronto para imprimir</td></tr>
    </tbody>
  </table>
  <div class="e6-end">
    <h3 class="e6-h" data-editable="true" data-role="subtitle">Para fechar</h3>
    <p class="e6-p" data-editable="true" data-role="body">Este guia foi montado à mão, sem inteligência artificial, só para conferir o formato. Abra o menu Baixar e escolha “PDF em A4”: cada página deste editor vira uma folha de 210 por 297 milímetros, com o texto selecionável.</p>
  </div>
  ${rodape(6, 'e6')}
</section>`,
    css: `.e6-page{position:absolute;inset:0;background:#fff;color:#111;padding:${M}px;}
.e6-title{font:500 62px/1.1 Fraunces,serif;letter-spacing:-.015em;max-width:860px;}
.e6-table{width:100%;border-collapse:collapse;margin-top:56px;font:400 23px/1.4 Inter,sans-serif;}
.e6-table thead th{font:600 21px/1.3 Inter,sans-serif;text-align:left;padding:0 20px 16px 0;border-bottom:2px solid #111;}
.e6-table tbody th{font-weight:600;text-align:left;width:26%;}
.e6-table tbody th,.e6-table tbody td{padding:22px 20px 22px 0;border-bottom:1px solid #d9d9d9;vertical-align:top;}
.e6-end{margin-top:96px;background:#f4f3f0;padding:48px 52px;}
.e6-h{font:600 27px/1.3 Inter,sans-serif;}
.e6-p{font:400 23px/1.56 Inter,sans-serif;color:#222;margin-top:14px;max-width:820px;}
${rodapeCss('e6')}`,
  },
];

async function main() {
  const canvas = resolveCanvasSize('ebook');
  const validated = validateHtmlDesign(
    { slides: PAGINAS_EXEMPLO, fonts: ['Fraunces', 'Inter'] },
    { width: canvas.width, height: canvas.height, format: 'ebook' },
  );
  console.log(`E-book de exemplo: ${validated.slides.length} páginas, ${canvas.width}x${canvas.height} (A4 vertical).`);

  if (!slug) {
    console.log('Sem --brand: só validei as páginas. Nada foi gravado.');
    return;
  }
  const brand = await prisma.brand.findUnique({ where: { slug }, select: { id: true, name: true } });
  if (!brand) {
    console.error(`Projeto "${slug}" não existe neste banco.`);
    process.exit(1);
  }
  if (!apply) {
    console.log(`Simulação: criaria a peça "E-book A4 de exemplo (teste, pode apagar)" em ${brand.name}. Rode com --apply para gravar.`);
    return;
  }

  const postId = randomUUID();
  const { slides, ...stored } = validated;
  await prisma.post.create({
    data: {
      id: postId,
      brandId: brand.id,
      name: 'E-book A4 de exemplo (teste, pode apagar)',
      type: resolvePostType('ebook'),
      status: 'DRAFT',
      content: stored as unknown as Prisma.InputJsonValue,
    },
  });
  await syncPostSlides(postId, { ...stored, slides });
  console.log(`Criada em ${brand.name}: postId ${postId}`);
}

// Só roda quando este arquivo é o script chamado (conferirEbookA4.ts importa as páginas daqui).
if (/criarEbookExemplo/.test(process.argv[1] ?? '')) main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
