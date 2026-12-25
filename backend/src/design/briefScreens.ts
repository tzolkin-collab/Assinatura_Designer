// Briefing tela a tela.
//
// Até 05/12/2026 o artista recebia `prompt.slice(0, 6000)`. O briefing da Solace tinha 16.964
// caracteres e o corte caía no meio da tela 2: as composições das telas 3 a 11 (linha curva com
// quatro pontos, "AMANDA" na lateral, faixas) nunca chegaram ao artista, enquanto o revisor, que
// recebe o briefing inteiro, reprovava a peça cobrando exatamente isso.
//
// Agora o briefing vai inteiro, e quando ele é escrito tela a tela ("TELA 7 | ...", "Slide 7:")
// cada lote recebe a parte geral mais o bloco das telas que vai desenhar, colado ao slide.

/** Teto de sanidade: um briefing real cabe folgado (17 mil caracteres ≈ 5 mil tokens). */
export const MAX_BRIEF_CHARS = 60_000;

export interface BriefScreens {
  /** O briefing sem os blocos de tela (contexto, regras, mapa de cores, conferência final). */
  general: string;
  /** Bloco de cada tela, pelo número que o briefing deu a ela (1-based). */
  screens: Map<number, string>;
}

// "TELA 7 | TÍTULO", "Tela 7 — título", "SLIDE 7:", "Lâmina 7", "Página 7" no começo da linha.
const SCREEN_HEADER = /^\s*(?:#{1,4}\s*)?(?:\*\*)?\s*(?:tela|slide|l[âa]mina|p[áa]gina)\s+(\d{1,3})\s*(?:\*\*)?\s*(?:[|:—–-].*)?$/i;
// Cabeçalho de seção em caixa alta ("COMPOSIÇÃO", "CONFERÊNCIA FINAL").
const CAPS_HEADING = /^\s*[A-ZÀ-Ý0-9][A-ZÀ-Ý0-9 .,&/()–—-]{2,60}\s*$/;

export function capBrief(brief: string): string {
  return brief.length > MAX_BRIEF_CHARS ? brief.slice(0, MAX_BRIEF_CHARS) : brief;
}

/**
 * Separa os blocos de tela do resto. Só reconhece a estrutura quando há pelo menos duas telas
 * numeradas em ordem crescente: um "slide 3" solto numa frase não vira bloco.
 *
 * O último bloco termina no primeiro cabeçalho em caixa alta que NÃO apareceu como subtítulo dentro
 * das telas anteriores (ex.: "CONFERÊNCIA FINAL" depois da tela 11, enquanto "COMPOSIÇÃO" e
 * "TEXTO NA TELA" continuam dentro dela).
 */
export function splitBriefByScreen(brief: string): BriefScreens {
  const lines = brief.split(/\r?\n/);
  const headers: Array<{ line: number; n: number }> = [];
  lines.forEach((l, i) => {
    const m = SCREEN_HEADER.exec(l);
    if (m) headers.push({ line: i, n: Number(m[1]) });
  });
  const crescente = headers.length >= 2 && headers.every((h, i) => i === 0 || h.n > headers[i - 1]!.n);
  if (!crescente) return { general: brief, screens: new Map() };

  const subtitulos = new Set<string>();
  for (let h = 0; h < headers.length - 1; h++) {
    for (let i = headers[h]!.line + 1; i < headers[h + 1]!.line; i++) {
      if (CAPS_HEADING.test(lines[i]!)) subtitulos.add(lines[i]!.trim());
    }
  }

  const ultimo = headers[headers.length - 1]!;
  let fimUltimo = lines.length;
  // Sem subtítulos conhecidos não dá para saber onde a última tela acaba: ela vai até o fim.
  if (subtitulos.size > 0) {
    for (let i = ultimo.line + 1; i < lines.length; i++) {
      const t = lines[i]!.trim();
      if (CAPS_HEADING.test(lines[i]!) && !subtitulos.has(t) && !SCREEN_HEADER.test(lines[i]!)) { fimUltimo = i; break; }
    }
  }

  const screens = new Map<number, string>();
  headers.forEach((h, k) => {
    const fim = k + 1 < headers.length ? headers[k + 1]!.line : fimUltimo;
    screens.set(h.n, lines.slice(h.line, fim).join('\n').trim());
  });
  const general = [
    ...lines.slice(0, headers[0]!.line),
    ...lines.slice(fimUltimo),
  ].join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return { general, screens };
}

/**
 * O briefing que um lote recebe: a parte geral inteira e, se o briefing veio tela a tela, só os
 * blocos dos slides deste lote, identificados pelo número da tela (= `order` do roteiro).
 */
export function briefForBatch(brief: string, slideNumbers: number[]): string {
  const capped = capBrief(brief);
  const { general, screens } = splitBriefByScreen(capped);
  if (screens.size === 0) return `Briefing:\n${capped}`;
  const blocos = slideNumbers
    .map((n) => (screens.has(n) ? `--- SLIDE ${n} (tela ${n} do briefing) ---\n${screens.get(n)}` : ''))
    .filter(Boolean);
  const outras = [...screens.keys()].filter((n) => !slideNumbers.includes(n));
  return [
    `Briefing (parte geral, vale para todos os slides):\n${general}`,
    blocos.length
      ? `COMPOSIÇÃO PEDIDA PARA OS SLIDES DESTE LOTE (o briefing descreveu tela a tela: siga cada bloco à risca; ele vence o catálogo de componentes e as preferências genéricas deste prompt, e nada que o bloco não pede, como faixa, caixa ou selo, deve ser acrescentado):\n\n${blocos.join('\n\n')}`
      : '',
    outras.length ? `(As telas ${outras.join(', ')} são desenhadas em outros lotes.)` : '',
  ].filter(Boolean).join('\n\n');
}

/** Instrução de correção com o bloco do briefing da tela, quando ele existe. */
export function withScreenBrief(instruction: string, brief: string, slideNumber: number): string {
  const bloco = splitBriefByScreen(capBrief(brief)).screens.get(slideNumber);
  return bloco ? `${instruction}\n\nO que o briefing pede para esta tela (referência para a correção):\n${bloco}` : instruction;
}
