// Briefing da peça (Cérebro de IA §4 e §12): o status do texto é o CAMPO em que ele foi escrito, não uma
// marca digitada no meio dele. Os campos viram o texto que o backend já sabe ler
// (`backend/src/designerBrain/copyBlocks.ts`), então a pessoa nunca vê nem escreve `[FALA]` e afins.
//
// Os três campos de texto longo existem em todo tipo de peça. Os campos curtos são os do template do
// §12 para cada tipo (apresentação, imagem avulsa, e-book A4), enxugados: ficou um campo por decisão
// que muda a arte, e o resto do template dela virou exemplo no campo de observações. O de-para está
// em `docs/features/09_briefing_por_campos.md`.

export type BriefingMode = 'presentation' | 'image' | 'ebook';

export interface Briefing {
  /** TEXTO APROVADO: vira texto da arte, palavra por palavra. */
  approved: string;
  /** OBSERVAÇÕES: orientam a IA, nunca aparecem na arte. */
  context: string;
  /** INFORMAÇÕES INTERNAS OU PROIBIDAS: nem é enviado à IA como orientação. */
  internal: string;
  /** Campos curtos do template do §12, por chave. Ausente = nenhum preenchido. */
  details?: Record<string, string>;
}

export const EMPTY_BRIEFING: Briefing = { approved: '', context: '', internal: '' };

/**
 * Para onde vai um campo curto:
 * - `guidance`: orienta a IA e nunca aparece na arte (objetivo, elementos, contagem de slides...);
 * - `forbidden`: proibição que a IA precisa conhecer para obedecer, sem virar texto.
 */
export type DetailKind = 'guidance' | 'forbidden';

export interface DetailField {
  key: string;
  label: string;
  hint?: string;
  placeholder?: string;
  kind: DetailKind;
  /** Campo de texto mais alto (estrutura, ritmo). */
  long?: boolean;
}

/** A regra de foto real só aceita foto que já existe no projeto: vale nos três tipos de peça. */
const FOTO_HINT = 'Só entram fotos que estão em Fotos e arquivos ou anexadas aqui.';

/**
 * Campos curtos de cada tipo de peça. Um campo por decisão que muda a arte: para que serve a peça,
 * o que precisa aparecer nela e, quando é estrutural, o tamanho (slides, capítulos). Ocasião, público,
 * quem apresenta, ritmo por slide e trechos de destaque não são campos: vão nas observações.
 */
export const DETAIL_FIELDS: Record<BriefingMode, readonly DetailField[]> = {
  presentation: [
    { key: 'objetivo', label: 'Objetivo', kind: 'guidance', placeholder: 'O que a peça precisa conseguir, e quem vai ver' },
    { key: 'totalSlides', label: 'Número total de slides', kind: 'guidance', placeholder: 'Ex.: 12', hint: 'Quantidade fechada: o Designer não cria nem junta slides.' },
    { key: 'elementos', label: 'Fotos e elementos', kind: 'guidance', placeholder: 'Fotos, logo, QR, gráficos — e em qual slide', hint: FOTO_HINT },
  ],
  image: [
    { key: 'objetivo', label: 'Objetivo', kind: 'guidance', placeholder: 'O que a peça precisa conseguir, e onde vai ser usada' },
    { key: 'elementos', label: 'Fotos e elementos', kind: 'guidance', placeholder: 'Foto, logo, QR — o que precisa entrar', hint: FOTO_HINT },
    { key: 'proibidos', label: 'Elementos proibidos', kind: 'forbidden', placeholder: 'O que não pode aparecer nesta peça' },
  ],
  ebook: [
    { key: 'objetivo', label: 'Objetivo', kind: 'guidance', placeholder: 'O que a peça precisa conseguir, e quem vai ler' },
    { key: 'estrutura', label: 'Estrutura / capítulos', kind: 'guidance', long: true, placeholder: '1. Abertura\n2. ...' },
    { key: 'elementos', label: 'Fotos e elementos', kind: 'guidance', placeholder: 'Fotos, tabelas, dados, QR, links', hint: FOTO_HINT },
  ],
};

/** O texto longo principal muda de nome conforme o template dela. */
export const APPROVED_LABEL: Record<BriefingMode, string> = {
  presentation: 'Texto aprovado por slide',
  image: 'Texto exato',
  ebook: 'Texto aprovado',
};

export const INTERNAL_LABEL: Record<BriefingMode, string> = {
  presentation: 'Informações internas ou proibidas',
  image: 'Informações internas ou proibidas',
  ebook: 'Informações não exibíveis',
};

function detailsOf(b: Briefing, mode: BriefingMode): Array<{ field: DetailField; value: string }> {
  const details = b.details ?? {};
  return DETAIL_FIELDS[mode]
    .map((field) => ({ field, value: (details[field.key] ?? '').trim() }))
    .filter((d) => d.value);
}

export function isBriefingEmpty(b: Briefing): boolean {
  const anyDetail = Object.values(b.details ?? {}).some((v) => v.trim());
  return !b.approved.trim() && !b.context.trim() && !b.internal.trim() && !anyDetail;
}

/** Conta os campos preenchidos, para o resumo do painel. */
export function filledFields(b: Briefing, mode?: BriefingMode): number {
  const long = [b.approved, b.context, b.internal].filter((v) => v.trim()).length;
  return long + (mode ? detailsOf(b, mode).length : 0);
}

/** Total de campos do painel naquele tipo de peça. */
export function totalFields(mode: BriefingMode): number {
  return 3 + DETAIL_FIELDS[mode].length;
}

// Um texto digitado dentro de um campo não pode abrir uma marca por conta própria: senão "[INTERNO]" colado
// no campo de texto aprovado mudaria o status do bloco. A linha que abre com colchetes perde os colchetes.
function neutralize(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/^(\s*)\[([^\]\n]{2,20})\]/, '$1($2)'))
    .join('\n')
    .trim();
}

function detailLine(field: DetailField, value: string): string {
  const label = field.label.toUpperCase();
  const text = neutralize(value);
  return text.includes('\n') ? `${label}:\n${text}` : `${label}: ${text}`;
}

/**
 * Junta a mensagem do chat e os campos do briefing no texto que o backend lê.
 * Sem briefing preenchido, devolve a mensagem intacta. Com briefing, a mensagem do chat vira APOIO
 * (instrução para a IA): sem marca ela valeria como texto aprovado e iria parar na arte.
 *
 * Os campos curtos seguem o mesmo princípio: objetivo, elementos e afins entram como CONTEXTO
 * (orientam, nunca aparecem); elemento proibido também vai como contexto, porque a IA precisa
 * conhecer a proibição para obedecer. Só o campo de texto aprovado vira texto da peça.
 */
export function composeBriefing(message: string, b: Briefing, mode: BriefingMode = 'presentation'): string {
  if (isBriefingEmpty(b)) return message;
  const details = detailsOf(b, mode);
  const guidance = details.filter((d) => d.field.kind === 'guidance').map((d) => detailLine(d.field, d.value));
  const forbidden = details
    .filter((d) => d.field.kind === 'forbidden')
    .map((d) => `${d.field.label.toUpperCase()} (não usar na peça): ${neutralize(d.value)}`);

  const context = [...guidance, ...forbidden, b.context.trim() ? neutralize(b.context) : ''].filter(Boolean);

  const parts: string[] = [];
  if (message.trim()) parts.push(`[APOIO]\n${neutralize(message)}`);
  if (b.approved.trim()) parts.push(`[APROVADO]\n${neutralize(b.approved)}`);
  if (context.length > 0) parts.push(`[CONTEXTO]\n${context.join('\n')}`);
  if (b.internal.trim()) parts.push(`[INTERNO]\n${neutralize(b.internal)}`);
  return parts.join('\n\n');
}

/** Tipo de peça do briefing a partir do formato escolhido na barra de formatos. */
export function briefingModeForPreset(presetId: string): BriefingMode {
  if (presetId === 'ebook-a4') return 'ebook';
  if (presetId === 'presentation-16x9' || presetId === 'auto') return 'presentation';
  return 'image';
}
