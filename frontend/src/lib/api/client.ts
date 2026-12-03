// designer/frontend/src/lib/api.ts

import { clearAuthSession, getAuthToken, isSafeRedirectPath } from './authSession';
import { NATIVE_AI_HEADER, NATIVE_AI_NOT_ACTIVATED, confirmNativeAi, nativeAiFeatureOf } from './nativeAi';

// Sem a variável definida, o site publicado fala com o backend do Easypanel e o local com a porta 4000.
const DEFAULT_API_BASE =
  process.env.NODE_ENV === 'production'
    ? 'https://assinatura-designerv2.rzkso2.easypanel.host/api'
    : 'http://localhost:4000/api';

export const API_BASE = process.env.NEXT_PUBLIC_API_URL || DEFAULT_API_BASE;

/**
 * Endereço do login que volta para a tela atual depois de entrar (ex.: o link de consentimento de um
 * agente). Só caminho do próprio app e nunca a própria tela de login, para não criar laço.
 */
function loginUrlComRetorno(): string {
  if (typeof window === 'undefined') return '/login';
  const here = `${window.location.pathname}${window.location.search}`;
  const ok = isSafeRedirectPath(here) && !here.startsWith('/login') && here !== '/';
  return ok ? `/login?redirect=${encodeURIComponent(here)}` : '/login';
}

interface FetchOptions extends RequestInit {
  /**
   * `true` (default) = obrigatório, redireciona pro /login se não houver token.
   * `false` = nunca manda o header, mesmo se houver um token salvo.
   * `'optional'` = manda o token SE existir, mas não exige nem redireciona se
   * não houver — usado pela apresentação pública, que serve tanto visitante
   * anônimo quanto o próprio designer logado (que aí ganha poderes extra).
   */
  requireAuth?: boolean | 'optional';
}

export class ApiError extends Error {
  constructor(public status: number, public message: string, public code?: string) {
    super(message);
  }
}

/** A pessoa viu a expectativa de gasto e escolheu não usar a IA do Designer. Não é falha: nada a avisar em vermelho. */
export function isNativeAiDeclined(e: unknown): boolean {
  return e instanceof ApiError && e.code === NATIVE_AI_NOT_ACTIVATED;
}

/**
 * 403 = autenticado, mas sem permissão na marca. Diferente de 401 (sessão inválida),
 * NÃO desloga: deslogar alguém por tentar uma ação acima do seu papel seria absurdo.
 * A interface deve prevenir o 403 desabilitando o controle (ver `useBrandPermissions`);
 * isto aqui é a rede de segurança para quando escapar.
 */
export function isForbidden(error: unknown): boolean {
  return error instanceof ApiError && error.status === 403;
}

/** Mensagem pronta para o usuário, já tratando o caso de permissão. */
export function getApiErrorMessage(error: unknown, fallback = 'Algo deu errado.'): string {
  if (isForbidden(error)) {
    return error instanceof ApiError && error.message
      ? error.message
      : 'Você não tem permissão para realizar esta ação.';
  }
  if (error instanceof ApiError) return error.message || fallback;
  if (error instanceof Error) return error.message || fallback;
  return fallback;
}

export function isAbortError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  return 'name' in error && (error as { name?: unknown }).name === 'AbortError';
}

/**
 * fetch com erro de REDE traduzido: "TypeError: Failed to fetch" não diz nada
 * para quem está logando (backend reiniciando, porta errada, CORS). Vira um
 * ApiError(0) com mensagem acionável — status 0 = a requisição nem chegou.
 */
async function fetchComRedeAmigavel(input: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(input, init);
  } catch (err) {
    if (init?.signal?.aborted || isAbortError(err)) throw err;
    throw new ApiError(
      0,
      'Não consegui falar com o servidor. Ele pode estar reiniciando — espere alguns segundos e tente de novo.',
      'NETWORK',
    );
  }
}

async function apiFetch<T>(endpoint: string, options: FetchOptions = {}): Promise<T> {
  const { requireAuth = true, headers, ...customOptions } = options;

  const isFormData = typeof FormData !== 'undefined' && customOptions.body instanceof FormData;

  const headersConfig: Record<string, string> = {
    ...(headers as Record<string, string>),
  };

  if (!isFormData && !headersConfig['Content-Type']) {
    headersConfig['Content-Type'] = 'application/json';
  }

  if (requireAuth) {
    const token = getAuthToken();
    if (token) {
      headersConfig['Authorization'] = `Bearer ${token}`;
    } else if (requireAuth === true && typeof window !== 'undefined') {
      window.location.href = loginUrlComRetorno();
      throw new ApiError(401, 'Missing token, redirecting to login');
    }
  }

  const response = await fetchComRedeAmigavel(`${API_BASE}${endpoint}`, {
    headers: headersConfig,
    ...customOptions,
  });

  if (response.status === 401 && requireAuth === true && typeof window !== 'undefined') {
    clearAuthSession();
    window.location.href = loginUrlComRetorno();
  }

  if (response.status === 304) {
    return [] as unknown as T;
  }

  const data = await response.json().catch(() => null);

  // IA nativa: o servidor recusou porque este uso não foi ativado. Pergunta à pessoa, mostrando a
  // expectativa de gasto, e só repete a chamada com o "sim". Uma chamada que JÁ foi com a ativação
  // e mesmo assim voltou recusada não pergunta de novo, para não entrar em laço.
  if (!response.ok && data?.error?.code === NATIVE_AI_NOT_ACTIVATED && !headersConfig[NATIVE_AI_HEADER]) {
    const ativou = await confirmNativeAi([nativeAiFeatureOf(endpoint)]);
    if (!ativou) throw new ApiError(428, 'Ação cancelada: a IA do Designer não foi ativada.', NATIVE_AI_NOT_ACTIVATED);
    return apiFetch<T>(endpoint, { ...options, headers: { ...(headers as Record<string, string>), [NATIVE_AI_HEADER]: 'on' } });
  }

  if (!response.ok) {
    throw new ApiError(
      response.status,
      data?.error?.message || response.statusText,
      data?.error?.code
    );
  }

  if (data && typeof data === 'object' && 'data' in data) {
    return data.data;
  }

  return data as T;
}

export const api = {
  get: <T>(endpoint: string, options?: FetchOptions) =>
    apiFetch<T>(endpoint, { ...options, method: 'GET' }),
  post: <T, B = unknown>(endpoint: string, body: B, options?: FetchOptions) => {
    const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
    return apiFetch<T>(endpoint, {
      ...options,
      method: 'POST',
      body: isFormData ? (body as BodyInit) : JSON.stringify(body),
    });
  },
  put: <T, B = unknown>(endpoint: string, body: B, options?: FetchOptions) => {
    const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
    return apiFetch<T>(endpoint, {
      ...options,
      method: 'PUT',
      body: isFormData ? (body as BodyInit) : JSON.stringify(body),
    });
  },
  patch: <T, B = unknown>(endpoint: string, body?: B, options?: FetchOptions) => {
    const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
    return apiFetch<T>(endpoint, {
      ...options,
      method: 'PATCH',
      body: isFormData ? (body as BodyInit) : body ? JSON.stringify(body) : undefined,
    });
  },
  delete: <T>(endpoint: string, options?: FetchOptions) => apiFetch<T>(endpoint, { ...options, method: 'DELETE' }),
  uploadFile: async <T>(endpoint: string, file: File, options: FetchOptions = {}): Promise<T> => {
    const formData = new FormData();
    formData.append('file', file);
    
    const { requireAuth = true, headers, ...customOptions } = options;
    const headersConfig: Record<string, string> = {
      ...(headers as Record<string, string>),
    };
    // Let the browser set Content-Type for FormData (with boundary)

    if (requireAuth) {
      const token = getAuthToken();
      if (token) headersConfig['Authorization'] = `Bearer ${token}`;
    }

    const response = await fetchComRedeAmigavel(`${API_BASE}${endpoint}`, {
      method: 'POST',
      body: formData,
      headers: headersConfig,
      ...customOptions,
    });

    const data = await response.json().catch(() => null);
    if (!response.ok) {
      throw new ApiError(response.status, data?.error?.message || response.statusText, data?.error?.code);
    }
    return data.data;
  }
};
