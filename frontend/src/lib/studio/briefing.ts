// Briefing da peça (Cérebro de IA §4 e §12): o status do texto é o CAMPO em que ele foi escrito, não uma
// marca digitada no meio dele. Os campos viram o texto que o backend já sabe ler
// (`backend/src/designerBrain/copyBlocks.ts`), então a pessoa nunca vê nem escreve `[FALA]` e afins.
//
// Os três campos de texto longo existem em todo tipo de peça. Os campos curtos são os do template do
// §12 para cada tipo (apresentação, imagem avulsa, e-book A4), com os rótulos dela.

export type BriefingMode = 'presentation' | 'image' | 'ebook';

export interface Briefing {
  /** TEXTO APROVADO: vira texto da arte, palavra por palavra. */
  approved: string;
  /** FALA / CONTEXTO NÃO VISÍVEL: orienta a IA, nunca aparece na arte. */
  context: string;
  /** INFORMAÇÕES INTERNAS OU PROIBIDAS: nem é enviado à IA como orientação. */
  internal: string;
  /** Campos curtos do template do §12, por chave. Ausente = nenhum preenchido. */
  details?: Record<string, string>;
}

export const EMPTY_BRIEFING: Briefing = { approved: '', context: '', internal: '' };

/**
 * Para onde vai um campo curto:
 * - `guidance`: orienta a IA e nunca aparece na arte (objetivo, público, ritmo...);
 * - `visible`: é texto da peça, entra como aprovado (a chamada para ação);
 * - `forbidden`: proibição que a IA precisa conhecer para obedecer, sem virar texto.
 */
export type DetailKind = 'guidance' | 'visible' | 'forbidden';

export interface DetailField {
  key: string;
  /** Rótulo do template dela (§12), sem alteração. */
  label: string;
  hint?: string;
  placeholder?: string;
  kind: DetailKind;
  /** Campo de texto mais alto (estrutura, ritmo). */
  long?: boolean;
}

const OBJETIVO: DetailField = { key: 'objetivo', label: 'Objetivo', kind: 'guidance', placeholder: 'O que a peça precisa conseguir' };
const PUBLICO: DetailField = { key: 'publico', label: 'Público', kind: 'guidance', placeholder: 'Quem vai ver' };

/** Campos curtos de cada tipo de peça, na ordem do template do §12. */
export const DETAIL_FIELDS: Record<BriefingMode, readonly DetailField[]> = {
  presentation: [
    OBJETIVO,
    PUBLICO,
    { key: 'ocasiao', label: 'Ocasião', kind: 'guidance', placeholder: 'Evento, reunião, aula...' },
    { key: 'quemApresenta', label: 'Quem apresenta', kind: 'guidance' },
    { key: 'totalSlides', label: 'Número total de slides', kind: 'guidance', placeholder: 'Ex.: 12', hint: 'Quantidade fechada: o Designer não cria nem junta slides.' },
    { key: 'fotos', label: 'Fotos reais disponíveis', kind: 'guidance', placeholder: 'Quais fotos usar, ou "não"', hint: 'Só entram fotos que estão em Fotos e arquivos ou anexadas aqui.' },
    { key: 'elementos', label: 'Logos / QR / gráficos / prints', kind: 'guidance', placeholder: 'O que precisa entrar e em qual slide' },
    { key: 'ritmo', label: 'Observações de ritmo / destaque', kind: 'guidance', long: true, placeholder: 'Slide 3: impacto, uma frase só\nSlide 7: comparação lado a lado', hint: 'Direção de arte por slide: função, peso e o que deve dominar.' },
  ],
  image: [
    OBJETIVO,
    { key: 'canal', label: 'Canal / uso', kind: 'guidance', placeholder: 'Feed, story, capa, anúncio...' },
    { key: 'fotoReal', label: 'Foto real', kind: 'guidance', placeholder: 'Qual foto, ou "não haverá foto"' },
    { key: 'obrigatorios', label: 'Logo / elementos obrigatórios', kind: 'guidance' },
    { key: 'proibidos', label: 'Elementos proibidos', kind: 'forbidden', placeholder: 'O que não pode aparecer nesta peça' },
    { key: 'cta', label: 'CTA, se houver', kind: 'visible', placeholder: 'Texto exato da chamada', hint: 'Aparece na arte, palavra por palavra.' },
  ],
  ebook: [
    OBJETIVO,
    PUBLICO,
    { key: 'estrutura', label: 'Estrutura / capítulos', kind: 'guidance', long: true, placeholder: '1. Abertura\n2. ...' },
    { key: 'destaques', label: 'Trechos de destaque', kind: 'guidance', long: true, placeholder: 'Frases do texto aprovado que merecem página ou caixa própria', hint: 'São trechos do texto aprovado: o Designer só muda o peso deles.' },
    { key: 'fotos', label: 'Fotos reais disponíveis', kind: 'guidance', placeholder: 'Quais fotos usar, ou "não"' },
    { key: 'tabelas', label: 'Tabelas / dados / QR / links', kind: 'guidance', placeholder: 'O que entra como tabela, dado ou link', hint: 'O conteúdo em si vai no texto aprovado.' },
    { key: 'obrigatorios', label: 'Elementos obrigatórios', kind: 'guidance' },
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
 * Os campos curtos do §12 seguem o mesmo princípio: objetivo, público, ritmo e afins entram como
 * CONTEXTO (orientam, nunca aparecem); a chamada para ação é texto da peça e entra como APROVADO;
 * elemento proibido vai como contexto, porque a IA precisa conhecer a proibição para obedecer.
 */
export function composeBriefing(message: string, b: Briefing, mode: BriefingMode = 'presentation'): string {
  if (isBriefingEmpty(b)) return message;
  const details = detailsOf(b, mode);
  const guidance = details.filter((d) => d.field.kind === 'guidance').map((d) => detailLine(d.field, d.value));
  const forbidden = details
    .filter((d) => d.field.kind === 'forbidden')
    .map((d) => `${d.field.label.toUpperCase()} (não usar na peça): ${neutralize(d.value)}`);
  const visible = details.filter((d) => d.field.kind === 'visible').map((d) => neutralize(d.value));

  const context = [...guidance, ...forbidden, b.context.trim() ? neutralize(b.context) : ''].filter(Boolean);
  const approved = [b.approved.trim() ? neutralize(b.approved) : '', ...visible].filter(Boolean);

  const parts: string[] = [];
  if (message.trim()) parts.push(`[APOIO]\n${neutralize(message)}`);
  if (approved.length > 0) parts.push(`[APROVADO]\n${approved.join('\n\n')}`);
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
