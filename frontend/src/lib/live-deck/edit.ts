import type { LiveDeck, LiveFx, LiveSlide, LiveStep, LiveTransitionKind } from './spec';

/**
 * Edição do roteiro de movimento pelo painel do editor.
 *
 * O roteiro nasce do agente (set_live_motion). Aqui a pessoa AJUSTA o que já existe: troca o
 * efeito, o tempo e a ordem, tira um passo, acrescenta um elemento do slide. Tudo imutável: cada
 * função devolve um roteiro novo, e o palco toca esse rascunho antes de gravar.
 */
export type StepGroup = { kind: 'enter' } | { kind: 'in' } | { kind: 'build'; n: number };

export interface StepGroupView {
  group: StepGroup;
  label: string;
  hint: string;
  steps: LiveStep[];
}

export const FX_LABEL: Record<LiveFx, string> = {
  lines: 'Título sobe por linha',
  rise: 'Sobe e aparece',
  fade: 'Aparece',
  slide: 'Entra de lado',
  wipe: 'Cortina',
  reveal: 'Nasce de baixo',
  settle: 'Foto assenta',
  bar: 'Faixa cresce',
  lift: 'Sobe de dentro da caixa',
  draw: 'Traço é desenhado',
  pop: 'Cresce de um ponto',
  track: 'Letras se abrem',
  pan: 'Foto desliza',
};

export const TRANSITION_LABEL: Record<LiveTransitionKind, string> = {
  wipe: 'Cortina',
  cut: 'Corte seco',
  carry: 'Um elemento atravessa do slide anterior',
  collapse: 'O slide anterior se recolhe num ponto',
};

/** carry e collapse dependem de seletores dos dois slides: só o agente monta. */
export function isScriptedTransition(kind: LiveTransitionKind | undefined): boolean {
  return kind === 'carry' || kind === 'collapse';
}

/** Os grupos de passos de um slide, na ordem em que acontecem. */
export function groupsOf(slide: LiveSlide | undefined): StepGroupView[] {
  const s = slide ?? {};
  const out: StepGroupView[] = [];
  // Com carry/collapse, a entrada que TOCA vem da transição; `enter` só vale quando se pula para o slide.
  if (isScriptedTransition(s.in?.kind) && s.in?.steps?.length) {
    out.push({ group: { kind: 'in' }, label: 'Entrada', hint: 'Acontece junto com a transição do slide anterior.', steps: s.in.steps });
    if (s.enter?.length) {
      out.push({ group: { kind: 'enter' }, label: 'Entrada ao pular para este slide', hint: 'Vale quando se chega aqui sem passar pelo anterior.', steps: s.enter });
    }
  } else {
    out.push({ group: { kind: 'enter' }, label: 'Entrada', hint: 'Acontece quando o slide aparece.', steps: s.enter ?? [] });
  }
  (s.builds ?? []).forEach((steps, n) => {
    out.push({ group: { kind: 'build', n }, label: `Clique ${n + 1}`, hint: 'Aparece com mais um clique no mesmo slide.', steps });
  });
  return out;
}

function readSteps(slide: LiveSlide, group: StepGroup): LiveStep[] {
  if (group.kind === 'enter') return slide.enter ?? [];
  if (group.kind === 'in') return slide.in?.steps ?? [];
  return slide.builds?.[group.n] ?? [];
}

function writeSteps(slide: LiveSlide, group: StepGroup, steps: LiveStep[]): LiveSlide {
  const next: LiveSlide = { ...slide };
  if (group.kind === 'enter') {
    if (steps.length) next.enter = steps;
    else delete next.enter;
  } else if (group.kind === 'in') {
    if (!slide.in) return slide;
    next.in = { ...slide.in };
    if (steps.length) next.in.steps = steps;
    else delete next.in.steps;
  } else {
    const builds = (slide.builds ?? []).slice();
    // Um clique sem nada para mostrar deixaria a pessoa clicando no vazio: sai junto.
    if (steps.length) builds[group.n] = steps;
    else builds.splice(group.n, 1);
    if (builds.length) next.builds = builds;
    else delete next.builds;
  }
  return next;
}

function withSlide(deck: LiveDeck, slideIndex: number, fn: (s: LiveSlide) => LiveSlide): LiveDeck {
  if (slideIndex < 0 || slideIndex >= deck.slides.length) return deck;
  const slides = deck.slides.slice();
  slides[slideIndex] = fn(slides[slideIndex] ?? {});
  return { ...deck, slides };
}

function clean(step: LiveStep): LiveStep {
  const out = { ...step } as Record<string, unknown>;
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
  return out as unknown as LiveStep;
}

export function updateStep(deck: LiveDeck, slideIndex: number, group: StepGroup, i: number, patch: Partial<LiveStep>): LiveDeck {
  return withSlide(deck, slideIndex, (s) => {
    const steps = readSteps(s, group).slice();
    if (!steps[i]) return s;
    steps[i] = clean({ ...steps[i], ...patch });
    return writeSteps(s, group, steps);
  });
}

export function removeStep(deck: LiveDeck, slideIndex: number, group: StepGroup, i: number): LiveDeck {
  return withSlide(deck, slideIndex, (s) => {
    const steps = readSteps(s, group).slice();
    if (!steps[i]) return s;
    steps.splice(i, 1);
    return writeSteps(s, group, steps);
  });
}

/** Sobe (-1) ou desce (+1) um passo dentro do grupo. */
export function moveStep(deck: LiveDeck, slideIndex: number, group: StepGroup, i: number, dir: -1 | 1): LiveDeck {
  return withSlide(deck, slideIndex, (s) => {
    const steps = readSteps(s, group).slice();
    const j = i + dir;
    if (!steps[i] || !steps[j]) return s;
    [steps[i], steps[j]] = [steps[j]!, steps[i]!];
    return writeSteps(s, group, steps);
  });
}

/** Acrescenta um elemento à entrada, logo depois do último passo. */
export function addStep(deck: LiveDeck, slideIndex: number, group: StepGroup, target: string, fx: LiveFx = 'rise'): LiveDeck {
  const sel = target.trim();
  if (!sel) return deck;
  return withSlide(deck, slideIndex, (s) => {
    const steps = readSteps(s, group);
    const last = steps[steps.length - 1];
    const at = last ? Math.min(10, Math.round(((last.at ?? 0) + 0.15) * 100) / 100) : 0;
    return writeSteps(s, group, [...steps, clean({ fx, target: sel, at: at || undefined })]);
  });
}

/** Um clique novo no slide, já com o elemento que ele revela. */
export function addBuild(deck: LiveDeck, slideIndex: number, target: string, fx: LiveFx = 'rise'): LiveDeck {
  const sel = target.trim();
  if (!sel) return deck;
  return withSlide(deck, slideIndex, (s) => ({ ...s, builds: [...(s.builds ?? []), [{ fx, target: sel }]].slice(0, 8) }));
}

/** Só troca entre as transições simples; carry/collapse ficam como o agente escreveu. */
export function setSimpleTransition(deck: LiveDeck, slideIndex: number, kind: 'wipe' | 'cut'): LiveDeck {
  return withSlide(deck, slideIndex, (s) => {
    if (isScriptedTransition(s.in?.kind)) return s;
    return { ...s, in: { kind } };
  });
}

/** Classes do HTML do slide, como seletores: é de onde a pessoa escolhe o elemento a animar. */
export function selectorsOf(slideHtml: string, limit = 60): string[] {
  const seen = new Set<string>();
  for (const m of slideHtml.matchAll(/\bclass\s*=\s*"([^"]*)"/g)) {
    for (const cls of m[1]!.split(/\s+/)) {
      if (/^[A-Za-z_][\w-]*$/.test(cls)) seen.add(`.${cls}`);
      if (seen.size >= limit) return [...seen];
    }
  }
  return [...seen];
}

export function sameLive(a: LiveDeck | null, b: LiveDeck | null): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
