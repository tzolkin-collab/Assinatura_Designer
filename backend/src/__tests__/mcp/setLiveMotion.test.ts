// set_live_motion: o agente grava o roteiro da apresentação ao vivo como DADO, nunca como script.
// Transporte e OAuth reais do harness; banco em memória (prismaMock).
import '../helpers/client'; // mocka prisma e redis do processo de teste (precisa vir antes do resto)
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type request from 'supertest';
import { prismaMock } from '../helpers/client';
import { buildHarness, callTool, connect, mcpPost, type Harness } from './harness';

vi.mock('../../design/postVersions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../design/postVersions')>()),
  snapshotPost: vi.fn(async () => ({ id: 'versao-nova' })),
}));
import { snapshotPost } from '../../design/postVersions';
import { checkLiveSelectors } from '../../design/liveDeck';

const POST = '44444444-4444-4444-8444-444444444444';
let h: Harness;

type Result = { isError?: boolean; content: Array<{ type: string; text: string }>; structuredContent?: Record<string, any> };
const result = (res: request.Response) => res.body.result as Result;

const SLIDES = [
  '<div class="s1-canvas"><h1 class="s1-title">O EMPREENDEDOR<br>QUE CRESCE</h1><p class="s1-author">AMANDA</p></div>',
  '<div class="s2-canvas"><div class="s2-letter-col"><span class="s2-letter">C</span></div><h2 class="s2-title">CORAGEM</h2></div>',
  '<div class="s3-canvas"><div class="s3-letter-col"><span class="s3-letter">E</span></div><h2 class="s3-title">ESTRATÉGIA</h2></div>',
];
const ownedContent = { kind: 'html-design', width: 1920, height: 1080, fonts: ['Inter'], mcp: { userId: 'user-1' } };

function mockPost(content: Record<string, unknown> = ownedContent) {
  prismaMock.post.findFirst.mockImplementation((async (args: { select?: { slides?: unknown } }) =>
    args?.select?.slides
      ? { slides: SLIDES.map((html) => ({ contentJson: { html, css: '' } })) }
      : { id: POST, type: 'PRESENTATION', name: 'Deck', content }) as never);
  prismaMock.post.update.mockResolvedValue({} as never);
}

const asWriter = () => connect(h, { scope: 'designer.write', scopes: ['designer.write'], brandSlugs: ['marca-a'] });
const call = async (args: Record<string, unknown>, flow?: { accessToken: string }) => {
  const f = flow ?? (await asWriter());
  return result(await mcpPost(h.app, f.accessToken, callTool('set_live_motion', { brandSlug: 'marca-a', postId: POST, ...args })));
};
const savedContent = () => (prismaMock.post.update.mock.calls.at(-1)![0] as { data: { content: any } }).data.content;

const roteiro = [
  { enter: [{ fx: 'lines', target: '.s1-title', dur: 1.25 }, { fx: 'track', target: '.s1-author', at: 0.5 }] },
  { enter: [{ fx: 'reveal', target: '[class$="-letter-col"]' }, { fx: 'lines', target: '[class$="-title"]', at: 0.25 }] },
  {
    enter: [{ fx: 'reveal', target: '[class$="-letter-col"]' }],
    in: {
      kind: 'carry',
      from: '[class$="-letter-col"]',
      exit: '[class$="-title"]',
      steps: [{ fx: 'lines', target: '[class$="-title"]', at: 0.55 }],
    },
  },
];

beforeEach(() => {
  h = buildHarness();
  h.addMember('user-1', 'brand-a', 'EDITOR');
  vi.mocked(snapshotPost).mockClear();
  prismaMock.post.update.mockReset();
  mockPost();
});

describe('set_live_motion', () => {
  it('grava o roteiro em content.live, guarda a versão antes e confere os seletores', async () => {
    const r = await call({ slides: roteiro });
    expect(r.isError).toBeFalsy();
    expect(r.structuredContent).toMatchObject({ slideCount: 3, slidesWithMotion: 3, builds: 0, ok: true, issues: [] });
    expect(snapshotPost).toHaveBeenCalledWith(POST, expect.objectContaining({ source: 'AI', userId: 'user-1' }));
    const content = savedContent();
    expect(content.live).toEqual({ version: 1, slides: roteiro });
    expect(content.mcp).toEqual({ userId: 'user-1' }); // o resto do conteúdo fica como estava
    expect(content.slides).toBeUndefined(); // slides moram na tabela própria
  });

  it('slide sem item vira slide parado (o roteiro sempre tem o tamanho da peça)', async () => {
    await call({ slides: [roteiro[0]] });
    expect(savedContent().live.slides).toEqual([roteiro[0], {}, {}]);
  });

  it('seletor que não acha nada volta em issues (o efeito não aconteceria)', async () => {
    const r = await call({ slides: [{ enter: [{ fx: 'lines', target: '.s1-titulo' }, { fx: 'fade', target: 'p[' }] }] });
    expect(r.structuredContent!.ok).toBe(false);
    expect(r.structuredContent!.issues).toEqual([
      { slide: 1, where: 'enter[0] lines', selector: '.s1-titulo', problem: 'nao_encontrado' },
      { slide: 1, where: 'enter[1] fade', selector: 'p[', problem: 'seletor_invalido' },
    ]);
    expect(r.content[0]!.text).toContain('Slide 1 · enter[0] lines: ".s1-titulo"');
  });

  it('curva, duração em ms ou callback são recusados: a curva é do runtime', async () => {
    const r = await call({ slides: [{ enter: [{ fx: 'rise', target: '.s1-title', ease: 'bounce.out' }] }] });
    expect(r.isError).toBe(true);
    expect(prismaMock.post.update).not.toHaveBeenCalled();
  });

  it('carry e collapse exigem o que viaja (e collapse, para onde)', async () => {
    const r1 = await call({ slides: [{}, { in: { kind: 'carry' } }] });
    const r2 = await call({ slides: [{}, { in: { kind: 'collapse', from: '.a' } }] });
    expect(r1.isError).toBe(true);
    expect(r2.isError).toBe(true);
  });

  it('roteiro maior que a peça é recusado', async () => {
    const r = await call({ slides: [{}, {}, {}, { enter: [{ fx: 'fade', target: 'p' }] }] });
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toContain('A peça tem 3 slides');
  });

  it('clear apaga só o roteiro', async () => {
    mockPost({ ...ownedContent, live: { version: 1, slides: roteiro } });
    const r = await call({ clear: true });
    expect(r.structuredContent).toMatchObject({ cleared: true });
    expect(savedContent()).toEqual(ownedContent);
  });

  it('CSS do roteiro não fecha a tag <style>', async () => {
    await call({ slides: [{ css: '.x{}</style><script>alert(1)</script>', enter: [{ fx: 'fade', target: '.s1-author' }] }] });
    expect(savedContent().live.slides[0].css).not.toMatch(/<\//);
  });

  it('peça de outra pessoa (sem edit_all) não é alterada', async () => {
    mockPost({ ...ownedContent, mcp: { userId: 'outra' } });
    const r = await call({ slides: roteiro });
    expect(r.isError).toBe(true);
    expect(prismaMock.post.update).not.toHaveBeenCalled();
  });

  it('só leitura não grava roteiro', async () => {
    const reader = await connect(h, { brandSlugs: ['marca-a'] });
    const res = await mcpPost(h.app, reader.accessToken, callTool('set_live_motion', { brandSlug: 'marca-a', postId: POST, slides: roteiro }));
    // Recusado já no HTTP (403 insufficient_scope) ou, num lote, como erro da ferramenta.
    expect(res.status === 403 || result(res)?.isError === true).toBe(true);
    expect(prismaMock.post.update).not.toHaveBeenCalled();
  });
});

describe('checkLiveSelectors', () => {
  it('confere a transição no slide certo: from/exit no anterior, to/into/steps no novo', () => {
    const issues = checkLiveSelectors(
      { version: 1, slides: [{}, { in: { kind: 'collapse', from: '.s1-title', into: '.nao-existe', exit: '.s2-title' } }] },
      SLIDES,
    );
    expect(issues).toEqual([
      { slide: 1, where: 'in.exit (slide 2)', selector: '.s2-title', problem: 'nao_encontrado' },
      { slide: 2, where: 'in.into', selector: '.nao-existe', problem: 'nao_encontrado' },
    ]);
  });

  it('transição no primeiro slide é apontada', () => {
    expect(checkLiveSelectors({ version: 1, slides: [{ in: { kind: 'cut' } }] }, SLIDES)[0]!.problem).toBe('sem_slide_anterior');
  });
});
