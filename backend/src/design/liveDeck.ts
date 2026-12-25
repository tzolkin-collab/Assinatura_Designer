import { JSDOM } from 'jsdom';
import { z } from 'zod';

/**
 * Roteiro de movimento da apresentação ao vivo (`content.live`), lado do servidor.
 *
 * O formato é o mesmo de `frontend/src/lib/live-deck/spec.ts` (que normaliza de novo na
 * leitura) e quem anima é `frontend/public/live-deck/runtime.js`. Mudou um, muda os três.
 *
 * Aqui o schema é ESTRITO: campo desconhecido (ease, duration, onComplete...) é recusado com
 * mensagem, em vez de sumir calado. O agente descreve papel, tempo e relação; a curva é do runtime.
 */

export const LIVE_FX = [
  'lines', 'rise', 'fade', 'slide', 'wipe', 'reveal', 'settle', 'bar', 'lift', 'draw', 'pop', 'track', 'pan',
] as const;
export const LIVE_SIDES = ['left', 'right', 'top', 'bottom'] as const;
export const LIVE_TRANSITIONS = ['wipe', 'cut', 'carry', 'collapse'] as const;

/** O que cada efeito faz, para a descrição da ferramenta. */
export const LIVE_FX_GUIDE: Record<(typeof LIVE_FX)[number], string> = {
  lines: 'título sobe de dentro da própria linha (máscara por linha; quebra no <br>)',
  rise: 'sobe `amount` px (18) e aparece',
  fade: 'só aparece',
  slide: 'entra pelo lado `from`, `amount` px (48)',
  wipe: 'cortina abrindo do lado `from` (bottom); `amount` sobe junto',
  reveal: 'coluna nasce de baixo com folga no recorte (letra gigante com foto)',
  settle: 'foto assenta saindo de um zoom de `amount`% (16)',
  bar: 'faixa/filete cresce a partir do lado `from` (left)',
  lift: 'número ou palavra sobe de dentro da caixa (a caixa precisa de overflow:hidden)',
  draw: 'traço SVG (line, path, polygon) é desenhado',
  pop: 'cresce de um ponto; `origin` "450 410" em SVG ou "50% 100%" em HTML',
  track: 'letras se abrem até o espaçamento original (rótulo, assinatura)',
  pan: 'foto de fundo (ou foto no glifo) desliza `amount`% (50) até o enquadramento',
};

const selector = z.string().trim().min(1).max(300);

export const liveStepSchema = z
  .object({
    fx: z.enum(LIVE_FX),
    target: selector.describe('Seletor CSS dentro do slide.'),
    at: z.number().min(0).max(10).optional().describe('Segundos depois do início da cena.'),
    dur: z.number().min(0.15).max(4).optional().describe('Duração em segundos; sem ela vale a do efeito.'),
    each: z.enum(['wave', 'together']).optional().describe('Vários alvos: em onda (atrasos que encolhem) ou juntos.'),
    order: z.literal('reverse').optional(),
    from: z.enum(LIVE_SIDES).optional(),
    amount: z.number().min(0).max(400).optional(),
    origin: z.string().regex(/^[\d.%\s-]{1,40}$/, 'origin aceita só coordenadas, ex.: "450 410" ou "50% 100%"').optional(),
  })
  .strict();

export const liveTransitionSchema = z
  .object({
    kind: z.enum(LIVE_TRANSITIONS),
    from: selector.optional().describe('carry/collapse: elemento do slide ANTERIOR que viaja.'),
    to: selector.optional().describe('carry: onde ele chega neste slide (sem isto, o mesmo seletor).'),
    into: selector.optional().describe('collapse: elemento deste slide onde ele se recolhe.'),
    point: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]).optional().describe('collapse: ponto dentro de `into`, em fração.'),
    exit: selector.optional().describe('Elementos do slide anterior que saem de cena.'),
    steps: z.array(liveStepSchema).max(40).optional().describe('carry/collapse: o que entra neste slide (no lugar de `enter`).'),
  })
  .strict()
  .superRefine((t, ctx) => {
    if ((t.kind === 'carry' || t.kind === 'collapse') && !t.from) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${t.kind} precisa de \`from\`.` });
    }
    if (t.kind === 'collapse' && !t.into) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'collapse precisa de `into`.' });
    }
  });

export const liveSlideSchema = z
  .object({
    enter: z.array(liveStepSchema).max(40).optional().describe('Entrada do slide, num clique.'),
    builds: z.array(z.array(liveStepSchema).min(1).max(40)).max(8).optional().describe('Cada item é um clique a mais no mesmo slide.'),
    in: liveTransitionSchema.optional().describe('Como este slide nasce do anterior. Sem isto: cortina da direita.'),
    css: z.string().max(6000).optional().describe('CSS extra só do modo ao vivo (ex.: overflow:hidden para lift).'),
  })
  .strict();

export type LiveStep = z.infer<typeof liveStepSchema>;
export type LiveSlide = z.infer<typeof liveSlideSchema>;
export interface LiveDeck {
  version: 1;
  slides: LiveSlide[];
}

/** Mesma limpeza do frontend: CSS não fecha a tag <style>, não importa e não usa esquema de script. */
export function sanitizeLiveCss(css: string): string {
  return css
    .replace(/<\/?\s*style/gi, '')
    .replace(/<\//g, '')
    .replace(/@import[^;]*;?/gi, '')
    .replace(/expression\s*\(/gi, '')
    .replace(/(javascript|vbscript)\s*:/gi, '');
}

export interface LiveSelectorIssue {
  slide: number;
  where: string;
  selector: string;
  problem: 'nao_encontrado' | 'seletor_invalido' | 'titulo_vazio' | 'sem_slide_anterior';
}

/**
 * Confere cada seletor do roteiro contra o HTML de verdade de cada slide. Efeito que não acha
 * alvo não quebra a apresentação: ele só não acontece, e é exatamente isso que o agente não vê.
 */
export function checkLiveSelectors(live: LiveDeck, slidesHtml: string[]): LiveSelectorIssue[] {
  const docs = slidesHtml.map((html) => new JSDOM(`<div class="slide-root">${html}</div>`).window.document);
  const issues: LiveSelectorIssue[] = [];
  const check = (slideIdx: number, where: string, sel: string | undefined, fx?: string) => {
    if (!sel) return;
    const doc = docs[slideIdx];
    if (!doc) return;
    let found: Element[];
    try {
      found = [...doc.querySelectorAll(sel)];
    } catch {
      issues.push({ slide: slideIdx + 1, where, selector: sel, problem: 'seletor_invalido' });
      return;
    }
    if (found.length === 0) issues.push({ slide: slideIdx + 1, where, selector: sel, problem: 'nao_encontrado' });
    else if (fx === 'lines' && found.every((el) => !el.textContent?.trim())) {
      issues.push({ slide: slideIdx + 1, where, selector: sel, problem: 'titulo_vazio' });
    }
  };
  live.slides.forEach((s, i) => {
    s.enter?.forEach((st, k) => check(i, `enter[${k}] ${st.fx}`, st.target, st.fx));
    s.builds?.forEach((b, j) => b.forEach((st, k) => check(i, `builds[${j}][${k}] ${st.fx}`, st.target, st.fx)));
    if (s.in) {
      if (i === 0) {
        issues.push({ slide: 1, where: 'in', selector: s.in.kind, problem: 'sem_slide_anterior' });
      } else {
        check(i - 1, `in.from (slide ${i + 1})`, s.in.from);
        check(i - 1, `in.exit (slide ${i + 1})`, s.in.exit);
        check(i, 'in.to', s.in.to ?? (s.in.kind === 'carry' ? s.in.from : undefined));
        check(i, 'in.into', s.in.into);
        s.in.steps?.forEach((st, k) => check(i, `in.steps[${k}] ${st.fx}`, st.target, st.fx));
      }
    }
  });
  return issues;
}
