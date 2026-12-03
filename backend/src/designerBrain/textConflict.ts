import { tokenize } from './textCheck.js';
import type { TextBlock } from './types.js';

// Conflito entre versões do texto (Cérebro de IA §2): quando chegam duas versões do mesmo trecho,
// o Designer não escolhe uma em silêncio. Marca o conflito, diz quais são e a peça não pode ser
// chamada de final até a pessoa dizer qual vale.
//
// Só olha blocos que viram texto da peça (aprovado e em revisão) e só quando a pessoa usou marcas:
// sem marcas o texto é um bloco só e não há o que comparar. A régua é conservadora de propósito
// (trechos curtos e textos idênticos nunca são conflito), porque um falso alarme trava a entrega.

export interface TextConflict {
  /** Posição dos dois blocos entre os que viram texto da peça (1-based), na ordem em que vieram. */
  first: number;
  second: number;
  firstExcerpt: string;
  secondExcerpt: string;
}

/** Abaixo disso é título curto ou assinatura: repetir com variação é normal, não é conflito. */
const MIN_TOKENS = 6;
/** Parte das palavras em comum para dois blocos serem "o mesmo trecho em duas versões". */
const SAME_PASSAGE = 0.7;

function excerpt(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > 90 ? `${flat.slice(0, 87).trimEnd()}...` : flat;
}

function similarity(a: string[], b: string[]): number {
  const sa = new Set(a);
  const sb = new Set(b);
  let shared = 0;
  for (const t of sa) if (sb.has(t)) shared++;
  const union = sa.size + sb.size - shared;
  return union === 0 ? 0 : shared / union;
}

export function findTextConflicts(blocks: TextBlock[]): TextConflict[] {
  const forSlides = blocks.filter((b) => b.status === 'approved' || b.status === 'in-review');
  const tokens = forSlides.map((b) => tokenize(b.text));
  const out: TextConflict[] = [];
  for (let i = 0; i < forSlides.length; i++) {
    for (let j = i + 1; j < forSlides.length; j++) {
      const a = tokens[i]!;
      const b = tokens[j]!;
      if (a.length < MIN_TOKENS || b.length < MIN_TOKENS) continue;
      // Mesmo texto repetido (bordão, assinatura) não é duas versões.
      if (a.join(' ') === b.join(' ')) continue;
      if (similarity(a, b) < SAME_PASSAGE) continue;
      out.push({
        first: i + 1,
        second: j + 1,
        firstExcerpt: excerpt(forSlides[i]!.text),
        secondExcerpt: excerpt(forSlides[j]!.text),
      });
    }
  }
  return out;
}

/** Frase pronta para a pessoa: quais blocos conflitam e o que fazer. */
export function formatTextConflict(c: TextConflict): string {
  return `Chegaram duas versões do mesmo trecho (blocos ${c.first} e ${c.second}): "${c.firstExcerpt}" e "${c.secondExcerpt}". Diga qual vale e gere de novo; até lá a peça fica como rascunho.`;
}
