// IA nativa "uma vez por conversa" (decisão do Gustavo, 03/12/2026).
//
// A primeira ação desta conversa que usa a IA do Designer abre a janela de ativação, com a
// expectativa de gasto e o modelo da arte. Com o "sim", as mensagens, as respostas em cartão, o
// "Pausar e enviar" e a recusa da peça seguintes, NA MESMA CONVERSA, seguem sem perguntar.
// Conversa nova pergunta de novo.
//
// O consentimento continua à vista e reversível: enquanto vale, o controle "IA ativa" fica ao lado
// do campo de mensagem, com o modelo da arte e o botão de desligar (NativeAiConversationControl).
//
// A ativação fica na aba (sessionStorage), com a mesma vida da conversa aberta nela
// (`fabrica_session_<marca>`): recarregar a página não pergunta de novo; outra aba pergunta.
// O servidor não muda: cada mensagem continua chegando com `nativeAi: true`.

import type { ArtistChoice, NativeAiAnswer } from './nativeAi';

export interface ConversationAi {
  /** Modelo da arte escolhido para as peças desta conversa. Ausente = o padrão do servidor. */
  artistChoice?: ArtistChoice;
}

const PREFIX = 'designer_ia_conversa_';

// Espelho em memória: vale também onde não há sessionStorage (testes, navegador que o bloqueia).
const memoria = new Map<string, string>();
const ouvintes = new Set<() => void>();
// Uma pergunta aberta por conversa: dois cliques seguidos num cartão não abrem duas janelas.
const pendentes = new Map<string, Promise<NativeAiAnswer>>();

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

function ler(sid: string): string | null {
  if (memoria.has(sid)) return memoria.get(sid) ?? null;
  try {
    const salvo = storage()?.getItem(PREFIX + sid) ?? null;
    if (salvo !== null) memoria.set(sid, salvo);
    return salvo;
  } catch {
    return null;
  }
}

function gravar(sid: string, valor: ConversationAi | null) {
  if (valor === null) {
    memoria.delete(sid);
  } else {
    memoria.set(sid, JSON.stringify({ active: true, ...valor }));
  }
  try {
    const s = storage();
    if (valor === null) s?.removeItem(PREFIX + sid);
    else s?.setItem(PREFIX + sid, memoria.get(sid) as string);
  } catch {
    // Sem sessionStorage a ativação vale até recarregar a página.
  }
  ouvintes.forEach((ouvinte) => ouvinte());
}

const isArtistChoice = (v: unknown): v is ArtistChoice => v === 'padrao' || v === 'alternativo';

/** Lê o valor bruto guardado. Serve de snapshot para useSyncExternalStore (string compara por valor). */
export function conversationAiSnapshot(sid?: string | null): string | null {
  return sid ? ler(sid) : null;
}

/** Interpreta o valor bruto. Qualquer coisa estranha vale como "não ativada": na dúvida, pergunta. */
export function parseConversationAi(raw: string | null): ConversationAi | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { active?: unknown; artistChoice?: unknown };
    if (!v || v.active !== true) return null;
    return isArtistChoice(v.artistChoice) ? { artistChoice: v.artistChoice } : {};
  } catch {
    return null;
  }
}

/** A ativação desta conversa, ou null se ela ainda não foi ativada (ou foi desligada). */
export function conversationAiOf(sid?: string | null): ConversationAi | null {
  return parseConversationAi(conversationAiSnapshot(sid));
}

export function activateConversationAi(sid: string, artistChoice?: ArtistChoice): void {
  gravar(sid, artistChoice ? { artistChoice } : {});
}

/** Troca o modelo da arte das próximas peças. Só vale com a conversa ativa: não ativa nada sozinho. */
export function setConversationArtistChoice(sid: string, artistChoice: ArtistChoice): void {
  if (!conversationAiOf(sid)) return;
  gravar(sid, { artistChoice });
}

/** Desliga: a próxima ação desta conversa volta a perguntar. */
export function deactivateConversationAi(sid: string): void {
  gravar(sid, null);
}

export function subscribeConversationAi(ouvinte: () => void): () => void {
  ouvintes.add(ouvinte);
  return () => {
    ouvintes.delete(ouvinte);
  };
}

/**
 * O "pode usar a IA?" de uma ação da conversa.
 *
 * Conversa já ativa: sim na hora, com o modelo da arte escolhido. Senão pergunta (a janela) e, com
 * o sim, ativa a conversa inteira. Sem conversa ainda (a sessão está nascendo), pergunta e não
 * guarda nada.
 */
export function ensureConversationAi(
  sid: string | null | undefined,
  perguntar: () => Promise<NativeAiAnswer>,
): Promise<NativeAiAnswer> {
  const ativa = conversationAiOf(sid);
  if (ativa) return Promise.resolve({ ok: true, ...(ativa.artistChoice ? { artistChoice: ativa.artistChoice } : {}) });
  if (!sid) return perguntar();

  const aberta = pendentes.get(sid);
  if (aberta) return aberta;

  const pergunta = perguntar()
    .then((answer) => {
      if (answer.ok) activateConversationAi(sid, answer.artistChoice);
      return answer;
    })
    .finally(() => {
      pendentes.delete(sid);
    });
  pendentes.set(sid, pergunta);
  return pergunta;
}
