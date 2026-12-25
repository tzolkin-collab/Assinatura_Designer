/**
 * Resposta DIGITADA nas pausas do pipeline (regra 3 de
 * docs/features/06_modo_guiado_pergunta_ativa.md).
 *
 * As pausas (roteiro, amostra de estilo, regra de foto real, candidatos de imagem) só
 * entendiam o rótulo exato do botão ou uma regex curta. Quem respondia conversando —
 * "sim, pode seguir" — perdia a pausa: o roteiro era descartado e a mensagem caía no
 * modelo, que replanejava e perguntava de novo. Na pausa de candidatos de imagem o
 * prejuízo era maior: a peça já estava pela metade.
 *
 * Aqui a resposta é lida no servidor, sem modelo, e cai em um de três vereditos:
 *
 *   approve    a pessoa aprovou. Só quando a mensagem INTEIRA é feita de palavras de
 *              aprovação: qualquer palavra fora da lista ("mas", "não", "troca",
 *              "slide", um número) impede. Aprovar dispara geração, que custa dinheiro;
 *              na dúvida, não aprova.
 *   undecided  a pessoa ainda não decidiu (fez uma pergunta). A pausa continua aberta:
 *              o modelo responde a dúvida e o mesmo cartão segue na tela.
 *   decline    a pessoa pediu mudança, recusou ou falou de outra coisa. A pausa morre e
 *              a conversa segue, como sempre foi.
 *
 * Funções puras, sem sessão nem rede, para poderem ser testadas frase a frase.
 */

export type PauseKind = 'roteiro' | 'amostra-de-estilo' | 'foto-real' | 'candidatos-de-imagem';
export type PauseVerdict = 'approve' | 'undecided' | 'decline';
export type ImageChoice = 'library' | 'new';

/** Aprovação é curta. Mensagem longa feita só de "sim" não existe; se existir, o modelo lê. */
const MAX_APPROVAL_WORDS = 10;

/** Palavras que, sozinhas, já são um "sim". */
const STRONG = new Set([
  'sim', 's', 'ss', 'yes', 'ok', 'okay', 'okey', 'blz', 'beleza', 'joia', 'certo', 'certinho',
  'isso', 'exato', 'exatamente', 'perfeito', 'perfeita', 'otimo', 'otima', 'show', 'top',
  'fechado', 'fechou', 'combinado', 'tranquilo', 'positivo', 'claro', 'certeza', 'uhum', 'aham',
  'aprovado', 'aprovada', 'aprovo', 'aprova', 'aprovar', 'aprovei',
  'confirmo', 'confirma', 'confirmar', 'confirmado', 'confirmada', 'concordo',
  'pode', 'podemos', 'gera', 'gerar', 'gere',
  'segue', 'seguir', 'siga', 'continua', 'continuar', 'continue', 'prossiga', 'prosseguir', 'prossegue',
  'manda', 'mandar', 'mande', 'bora', 'vamos', 'vai', 'dale', 'partiu',
  'gostei', 'amei', 'adorei', 'curti', 'bom', 'boa', 'bem', 'lindo', 'linda', 'legal',
  'maravilhoso', 'maravilhosa',
]);

/** Palavras que acompanham um "sim" sem mudar o sentido. Sozinhas não aprovam nada. */
const FILLER = new Set([
  'o', 'a', 'os', 'as', 'e', 'eh', 'de', 'do', 'da', 'que', 'eu', 'voce', 'vc', 'me', 'mim',
  'pra', 'para', 'pro', 'por', 'favor', 'pf', 'pfv', 'com', 'em', 'la', 'ai', 'ne', 'hein', 'opa',
  'entao', 'ja', 'agora', 'assim', 'mesmo', 'mesma', 'tudo', 'muito', 'demais', 'super',
  'esse', 'essa', 'este', 'esta', 'desse', 'dessa', 'nesse', 'nessa', 'linha', 'jeito', 'forma',
  'ta', 'tah', 'to', 'estou', 'ficou', 'fica', 'ser', 'ir', 'frente', 'quero', 'como',
  'obrigado', 'obrigada', 'obg', 'valeu', 'vlw',
  'deck', 'apresentacao', 'carrossel', 'post', 'arte', 'peca', 'resto', 'restante',
  'inteiro', 'inteira', 'completo', 'completa',
]);

/** O que cada pausa acrescenta: o assunto da pergunta dela, dito de volta, não é ressalva. */
const EXTRA: Record<PauseKind, { strong: string[]; filler: string[] }> = {
  'roteiro': { strong: [], filler: ['roteiro', 'estrutura', 'divisao'] },
  'amostra-de-estilo': { strong: ['agradou', 'agrada'], filler: ['estilo', 'visual', 'linguagem', 'amostra'] },
  'foto-real': {
    strong: ['ativa', 'ativar', 'ative', 'ativo', 'ativado', 'liga', 'ligar', 'ligue', 'usa', 'usar', 'use', 'real', 'reais'],
    filler: ['regra', 'foto', 'fotos', 'fotografia', 'fotografias', 'so', 'somente', 'apenas'],
  },
  'candidatos-de-imagem': { strong: [], filler: [] },
};

/** Pedido de mudança, recusa ou desistência. Com um destes a mensagem nunca é "só uma dúvida". */
const PIECE_CHANGE_WORDS = String.raw`troc\w*|mud\w*|ajust\w*|alter\w*|tira\w*|tire\w*|remov\w*|coloc\w*|adicion\w*|inclu\w*|acrescent\w*|refa\w*|substitu\w*|aument\w*|diminu\w*|reduz\w*|deix\w*|ponh\w*|poe|bota\w*|cort\w*|encurt\w*|reescrev\w*|corrig\w*|melhor\w*|invert\w*|reorden\w*|apag\w*|exclu\w*|delet\w*`;
const CHANGE_OR_REFUSAL = new RegExp(String.raw`\b(nao|nunca|${PIECE_CHANGE_WORDS}|prefir\w*|cancel\w*|desist\w*|esquec\w*)\b`);
/**
 * Pedido de mudança NA PEÇA, para a pausa da regra de foto real. Fica de fora o que ali recusa a
 * regra em vez de pedir outra peça: o "não" sozinho e o "prefiro" ("prefiro foto gerada").
 * Desistência é lida à parte, por CANCEL.
 */
const PIECE_CHANGE = new RegExp(String.raw`\b(${PIECE_CHANGE_WORDS})\b`);

/**
 * Desistência dita com todas as letras. Vem ANTES de qualquer leitura de "sim": "pode
 * deixar pra lá" é feita só de palavras mansas e quer dizer o contrário. "para" é
 * preposição ("para mim está bom") e também é "pare"; aqui entra só quando abre a frase
 * sem ser "para mim", ou vem em "para com", "para de", "para aí", "para tudo".
 * Na pausa de imagens é só isto que encerra a pausa.
 */
const CANCEL = /\b(cancel\w*|desist\w*|esquec\w*|pare|parar|parou|deixa\w* (pra|para) la|nao quero mais)\b|^para(?! mim)\b|\bpara (ai|com|de|tudo|isso)\b/;

/** Como uma dúvida começa quando a pessoa não põe o ponto de interrogação. */
const QUESTION_OPENER = /^(quant[oa]s?|qual|quais|como|por que|porque|pq|o que|oq|onde|quando|quem|cade|sera|tem como|da pra|da para|e se|consegue|posso|voce consegue)\b/;

const APPROVAL_EMOJI = /[\u{1F44D}\u{2705}\u{1F44C}\u{1F680}\u{1F44F}\u{1F64C}]/gu;
const REFUSAL_EMOJI = /[\u{1F44E}\u{274C}\u{1F6AB}]/gu;

/** minúsculas, sem acento, sem pontuação, "siiim" vira "sim", joinha vira "sim". */
export function normalizeReply(message: string): string {
  return message
    .replace(APPROVAL_EMOJI, ' sim ')
    .replace(REFUSAL_EMOJI, ' nao ')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/(.)\1{2,}/g, '$1')
    .replace(/[^a-z0-9]+/g, ' ')
    // "manda ver", "manda bala": a expressão inteira é um "sim"; "ver" e "bala" soltos não são
    // ("vamos ver" é um talvez).
    .replace(/\bmanda (ver|bala|brasa)\b/g, 'manda')
    .trim();
}

/** A mensagem inteira é um "sim" para esta pausa? Qualquer palavra de fora da lista impede. */
export function isApproval(message: string, kind: PauseKind): boolean {
  if (message.includes('?')) return false;
  const norm = normalizeReply(message);
  if (CANCEL.test(norm)) return false;
  const words = norm.split(' ').filter(Boolean);
  if (words.length === 0 || words.length > MAX_APPROVAL_WORDS) return false;
  const strong = new Set([...STRONG, ...EXTRA[kind].strong]);
  const filler = new Set([...FILLER, ...EXTRA[kind].filler]);
  let temSim = false;
  for (const word of words) {
    if (strong.has(word)) temSim = true;
    else if (!filler.has(word)) return false;
  }
  return temSim;
}

/** É uma dúvida, e só uma dúvida (sem pedido de mudança embutido)? */
export function isPlainQuestion(message: string): boolean {
  const norm = normalizeReply(message);
  if (!norm) return false;
  if (CHANGE_OR_REFUSAL.test(norm) || CANCEL.test(norm)) return false;
  return message.includes('?') || QUESTION_OPENER.test(norm);
}

const LIBRARY_WORDS = new Set([
  'biblioteca', 'essa', 'essas', 'esse', 'esses', 'sugerida', 'sugeridas', 'sugestao', 'sugestoes',
  'existentes', 'mesmas', 'achou', 'encontrou', 'reaproveita', 'reaproveitar', 'reaproveite', 'reusa', 'reusar',
]);
/** "usa" sozinho aponta para a biblioteca; "usa fotos novas" não. */
const LIBRARY_WEAK = new Set(['usa', 'usar', 'use']);
const NEW_WORDS = new Set([
  'nova', 'novas', 'novo', 'novos', 'gera', 'gerar', 'gere', 'cria', 'criar', 'crie', 'zero',
  'outra', 'outras', 'outro', 'outros', 'diferente', 'diferentes',
]);

/**
 * Na pausa de candidatos de imagem a resposta é uma ESCOLHA entre dois caminhos, não um
 * sim/não. Lê oração por oração (vírgula e ponto separam; "e" e "mas" não): em "não
 * quero essas, gera novas" a primeira veta a biblioteca e a segunda escolhe fotos novas.
 *
 * Negar um caminho NÃO escolhe o outro: "essas não" pode querer dizer "nenhuma foto", e
 * gerar imagem por dedução custa. Oração com os dois sinais, orações que se contradizem
 * ou desistência ("não quero mais essa peça") não escolhem nada.
 */
export function classifyImageChoice(message: string): ImageChoice | null {
  if (message.includes('?')) return null;
  if (CANCEL.test(normalizeReply(message))) return null;
  const escolhidas = new Set<ImageChoice>();
  const vetadas = new Set<ImageChoice>();
  for (const clause of message.split(/[,.;!\n]+/)) {
    const words = normalizeReply(clause).split(' ').filter(Boolean);
    if (words.length === 0) continue;
    const nova = words.some((w) => NEW_WORDS.has(w));
    const biblioteca = words.some((w) => LIBRARY_WORDS.has(w)) || (!nova && words.some((w) => LIBRARY_WEAK.has(w)));
    if (nova && biblioteca) return null;
    if (!nova && !biblioteca) continue;
    const negada = words.includes('nao') || words.includes('nunca');
    (negada ? vetadas : escolhidas).add(biblioteca ? 'library' : 'new');
  }
  if (escolhidas.size !== 1) return null;
  const [escolha] = [...escolhidas];
  return vetadas.has(escolha!) ? null : escolha!;
}

/**
 * O veredito de uma resposta digitada numa pausa. Anexo nunca aprova: quem manda arquivo
 * está trazendo material novo, não dizendo "sim".
 *
 * Na pausa de candidatos de imagem a escolha em si vem de `classifyImageChoice`; aqui só
 * se decide o que fazer com quem NÃO escolheu. Lá a peça já está pela metade, então só uma
 * desistência dita com todas as letras encerra a pausa; qualquer outra coisa a mantém.
 */
export function classifyPauseReply(
  message: string,
  kind: PauseKind,
  opts: { hasAttachments?: boolean } = {},
): PauseVerdict {
  if (opts.hasAttachments) return 'decline';
  if (kind === 'candidatos-de-imagem') {
    if (CANCEL.test(normalizeReply(message))) return 'decline';
    return classifyImageChoice(message) ? 'approve' : 'undecided';
  }
  if (isApproval(message, kind)) return 'approve';
  if (isPlainQuestion(message)) return 'undecided';
  // Regra de foto real: ela é obrigatória em todo projeto, então recusá-la não abre outro caminho,
  // e derrubar a pausa só jogava fora a geração pedida (o "Não" digitado sumia com o pedido e o
  // cartão voltava no disparo seguinte). A pausa segue e o modelo explica o que a regra proíbe.
  // Só pedido de mudança ou desistência dita com todas as letras a encerra.
  if (kind === 'foto-real') {
    const norm = normalizeReply(message);
    if (!PIECE_CHANGE.test(norm) && !CANCEL.test(norm)) return 'undecided';
  }
  return 'decline';
}

const O_QUE_ESTA_NA_TELA: Record<PauseKind, string> = {
  'roteiro': 'o roteiro proposto, à espera de aprovação (nada foi gerado ainda)',
  'amostra-de-estilo': 'a amostra de estilo — só o primeiro slide foi gerado, o restante espera a aprovação dela',
  'foto-real': 'a pergunta do sistema sobre a regra de foto real (usar somente as fotografias reais fornecidas; nunca gerar pessoa, rosto, banco de imagem nem cenário artificial; onde faltar foto fica uma área reservada; formas, elementos gráficos e desenho vetorial continuam liberados). A regra vale para todo projeto e não pode ser desligada. A geração pedida ainda NÃO começou',
  'candidatos-de-imagem': 'a escolha entre usar as fotos sugeridas da biblioteca ou gerar fotos novas, com a geração parada no meio à espera dessa escolha',
};

const COMO_RETOMAR: Record<PauseKind, string> = {
  'roteiro': 'Aquele roteiro foi descartado. Se ela diz o que mudar, aplique e emita o [DISPATCH] de novo: o roteiro é replanejado e mostrado outra vez. Se ela só disse que quer ajustar, pergunte em uma frase o que mudar.',
  'amostra-de-estilo': 'O restante da apresentação não foi gerado. Trate a mensagem como pedido de ajuste de estilo e siga as regras normais de [EDIT] e [DISPATCH].',
  'foto-real': 'A regra é estrutural: a geração só começa depois que ela confirmar. Responda ao que ela disse; se ela pedir a geração de novo, emita o [DISPATCH] e a confirmação será pedida outra vez.',
  'candidatos-de-imagem': 'Aquela geração ficou parada nesse ponto. Responda ao que ela disse; se ela quiser a peça, emita o [DISPATCH] de novo.',
};

/**
 * O que o modelo precisa saber neste turno, e só neste: a pergunta do sistema não está no
 * histórico (ela é um cartão, não uma mensagem), então sem esta nota a resposta da pessoa
 * chega solta.
 */
export function pauseNoteForModel(kind: PauseKind, verdict: Exclude<PauseVerdict, 'approve'>): string {
  const naTela = O_QUE_ESTA_NA_TELA[kind];
  if (verdict === 'undecided') {
    return [
      `A pessoa está diante de uma pausa do sistema: ${naTela}. Em vez de decidir, ela mandou a mensagem abaixo.`,
      'Responda só o que ela perguntou, em 1 a 3 frases. A decisão continua aberta: o MESMO cartão segue na tela e ela decide por ele ou digitando.',
      'Não emita [QUESTION]. Não diga que mudou ou começou algo. Só emita [DISPATCH] se a mensagem pedir claramente outra peça ou uma mudança — aí a pausa atual é descartada.',
      kind === 'foto-real'
        ? 'Se ela recusou ou estranhou a regra, explique: ela vale para todo projeto e só proíbe inventar fotografia; formas, elementos gráficos e desenho vetorial continuam liberados; sem confirmar, nada é gerado. Não prometa desligar a regra. Ela confirma no cartão ou respondendo "sim".'
        : '',
    ].filter(Boolean).join(' ');
  }
  return [
    `A pessoa estava diante de uma pausa do sistema: ${naTela}. A mensagem abaixo é a resposta dela, e NÃO é uma aprovação.`,
    COMO_RETOMAR[kind],
  ].join(' ');
}
