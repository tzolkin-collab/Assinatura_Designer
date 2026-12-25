import { Type, type Tool, type FunctionDeclaration } from '@google/genai';
import prisma from '../../infra/prisma.js';
import { getBrandMemory, updateBrandMemory } from '../../brand/memoryStore.js';
import { tryDecryptToken, encryptToken } from '../../infra/tokenCrypto.js';
import { uploadFileToR2 } from '../../infra/r2.js';
import { config } from '../../config.js';
import { refreshOAuthToken, isTokenExpiringSoon } from '../../integrations/connectorOAuth.js';
import { logger } from '../../infra/logger.js';

// ── Definitions (Schemas) ──

// Editar o deck era o ÚNICO verbo central do produto que não era ferramenta: o
// modelo tinha que escrever `[EDIT]{json}` no meio da prosa e um regex tentava
// parsear. Isso já quebrou em produção — um `]` no payload derrubava o
// JSON.parse e a Gabi prometia "vou ajustar" com o design intacto, sem erro
// nenhum. Como ferramenta, ou executa ou dá erro; e o instante da chamada vira
// um evento que a tela mostra.
//
// `index` é 0-BASED por compatibilidade com o caminho antigo, que segue vivo
// como fallback e é documentado assim no prompt. Mudar a base aqui faria os
// dois caminhos divergirem em silêncio, que é o pior desfecho possível.
const editarSlidesSchema: FunctionDeclaration = {
  name: 'editarSlides',
  description: 'Edita cirurgicamente slides da arte que JÁ existe nesta conversa, preservando todo o resto idêntico. NÃO regenera a peça. Use sempre que já houver arte e o pedido for localizado (ex.: "mais contraste no slide 2", "troca o título do primeiro"). Se ainda não existe arte nenhuma, NÃO use esta ferramenta.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      edits: {
        type: Type.ARRAY,
        description: 'Um item para CADA slide a alterar. Não agrupe dois slides num item só.',
        items: {
          type: Type.OBJECT,
          properties: {
            index: {
              type: Type.INTEGER,
              description: 'Índice do slide, começando em ZERO. O primeiro slide é 0, o segundo é 1.',
            },
            instruction: {
              type: Type.STRING,
              description: 'O que mudar neste slide, concreto e autocontido — sem depender do texto da conversa. Ex.: "escurecer o fundo para garantir contraste WCAG com o texto branco".',
            },
          },
          required: ['index', 'instruction'],
        },
      },
    },
    required: ['edits'],
  },
};

const updateMemorySchema: FunctionDeclaration = {
  name: 'updateBrandMemory',
  description: 'Adiciona ou remove uma regra de design ou preferência visual aprendida sobre a marca. Use isso SEMPRE que o usuário expressar uma preferência (ex: "não gosto de azul", "use fontes serifadas", "nunca use gradientes").',
  parameters: {
    type: Type.OBJECT,
    properties: {
      action: {
        type: Type.STRING,
        description: 'Ação a realizar: "add" para adicionar/atualizar, "remove" para deletar.',
      },
      key: {
        type: Type.STRING,
        description: 'Um identificador curto e em minúsculas para a regra, ex: "cores", "tipografia", "estilo_fundo".',
      },
      value: {
        type: Type.STRING,
        description: 'O texto descritivo da regra, ex: "Nunca usar fundos gradientes". Vazio se a ação for "remove".',
      },
    },
    required: ['action', 'key'],
  },
};

const createAsanaTaskSchema: FunctionDeclaration = {
  name: 'createAsanaTask',
  description: 'Cria uma tarefa no Asana para um design ou aprovação. Requer que o usuário tenha o Asana conectado.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      projectId: {
        type: Type.STRING,
        description: 'O ID do projeto no Asana (gid) onde a tarefa será criada. Opcional.',
      },
      name: {
        type: Type.STRING,
        description: 'Nome da tarefa (ex: "Revisar Design: Post Instagram").',
      },
      notes: {
        type: Type.STRING,
        description: 'Descrição ou detalhes adicionais da tarefa.',
      },
    },
    required: ['name'],
  },
};

const listAsanaProjectsSchema: FunctionDeclaration = {
  name: 'listAsanaProjects',
  description: 'Lista os projetos do Asana do usuário para encontrar o projectId correto antes de criar uma tarefa.',
};

const generateRoteiroLinkSchema: FunctionDeclaration = {
  name: 'generateRoteiroLink',
  description: 'Gera um link compartilhável para um roteiro em Markdown. Use isso quando criar um roteiro detalhado para aprovação da usuária. Retorna a URL pública.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      markdownContent: {
        type: Type.STRING,
        description: 'O conteúdo completo do roteiro formatado em Markdown.',
      },
    },
    required: ['markdownContent'],
  },
};

export const brainTools: Tool[] = [
  {
    functionDeclarations: [editarSlidesSchema, updateMemorySchema, createAsanaTaskSchema, listAsanaProjectsSchema, generateRoteiroLinkSchema],
  },
];

// ── Executors ──

interface SkillContext {
  userId?: string;
  brandSlug: string;
}

// Helpers para Asana
const ASANA_API_BASE = 'https://app.asana.com/api/1.0';

async function getAsanaTokenForSkill(userId: string): Promise<string> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { asanaToken: true, asanaRefreshToken: true, asanaTokenExpiry: true },
  });
  const accessToken = tryDecryptToken(user?.asanaToken);
  if (!accessToken) throw new Error('Usuário não possui o Asana conectado ou autenticado.');

  const refreshToken = tryDecryptToken(user?.asanaRefreshToken);
  if (!refreshToken || !isTokenExpiringSoon(user?.asanaTokenExpiry)) {
    return accessToken;
  }

  try {
    const tokens = await refreshOAuthToken('https://app.asana.com/-/oauth_token', {
      client_id: config.asanaClientId,
      client_secret: config.asanaClientSecret,
      refresh_token: refreshToken,
    });
    await prisma.user.update({
      where: { id: userId },
      data: {
        asanaToken: encryptToken(tokens.access_token),
        asanaRefreshToken: tokens.refresh_token ? encryptToken(tokens.refresh_token) : undefined,
        asanaTokenExpiry: new Date(Date.now() + tokens.expires_in * 1000),
      },
    });
    return tokens.access_token;
  } catch (err) {
    logger.warn('[Skill Asana] Falha ao renovar token. Usando o antigo.', { error: (err as Error).message });
    return accessToken;
  }
}

type SkillArgs = {
  action?: string;
  key?: string;
  value?: unknown;
  markdownContent?: string;
  name?: string;
  notes?: string;
  projectId?: string;
};

type SkillResult = Record<string, unknown>;

export async function executeSkill(
  name: string,
  args: SkillArgs,
  context: SkillContext
): Promise<SkillResult> {
  try {
    if (name === 'updateBrandMemory') {
      const mem = await getBrandMemory(context.brandSlug);
      const prefs = { ...mem.preferences };
      const key = String(args.key ?? '');

      if (args.action === 'add' && key) {
        prefs[key] = args.value;
      } else if (args.action === 'remove' && key) {
        delete prefs[key];
      }

      await updateBrandMemory(context.brandSlug, { preferences: prefs });
      return { success: true, message: `Memória atualizada com sucesso. Chave ${key} foi ${args.action === 'add' ? 'adicionada' : 'removida'}.` };
    }

    if (name === 'generateRoteiroLink') {
      const buffer = Buffer.from(args.markdownContent || '', 'utf8');
      const url = await uploadFileToR2(buffer, 'roteiro.md', 'text/markdown', 'roteiros');
      return { success: true, url };
    }

    if (name === 'listAsanaProjects') {
      if (!context.userId) return { success: false, error: 'Requer usuário autenticado.' };
      const token = await getAsanaTokenForSkill(context.userId);

      const meRes = await fetch(`${ASANA_API_BASE}/users/me?opt_fields=workspaces`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!meRes.ok) return { success: false, error: 'Falha ao buscar workspaces no Asana.' };
      const me = (await meRes.json()) as { data?: { workspaces?: Array<{ gid: string }> } };

      const allProjects: Array<{ gid: string; name?: string }> = [];
      for (const ws of (me.data?.workspaces || [])) {
        const r = await fetch(`${ASANA_API_BASE}/workspaces/${ws.gid}/projects?limit=20&archived=false&opt_fields=name`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (r.ok) {
          const body = (await r.json()) as { data?: Array<{ gid: string; name?: string }> };
          allProjects.push(...(body.data || []));
        }
      }
      return { success: true, projects: allProjects };
    }

    if (name === 'createAsanaTask') {
      if (!context.userId) return { success: false, error: 'Requer usuário autenticado.' };
      const token = await getAsanaTokenForSkill(context.userId);

      const taskData: { name?: string; notes: string; projects?: string[]; workspace?: string } = {
        name: args.name,
        notes: args.notes || '',
      };

      // Se não passar projectId explícito, joga no workspace padrão do usuário (minhas tarefas)
      if (args.projectId) {
        taskData.projects = [args.projectId];
      } else {
        const meRes = await fetch(`${ASANA_API_BASE}/users/me?opt_fields=workspaces`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        const me = (await meRes.json()) as { data?: { workspaces?: Array<{ gid: string }> } };
        const wsId = me.data?.workspaces?.[0]?.gid;
        if (wsId) {
          taskData.workspace = wsId;
        }
      }

      const res = await fetch(`${ASANA_API_BASE}/tasks`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify({ data: taskData })
      });

      if (!res.ok) {
        const txt = await res.text();
        return { success: false, error: `Falha na API do Asana: ${txt}` };
      }

      const body = (await res.json()) as { data?: { gid?: string; permalink_url?: string } };
      return { success: true, taskId: body.data?.gid, permalink: body.data?.permalink_url };
    }

    return { success: false, error: `Skill desconhecida: ${name}` };
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    logger.error(`[Skill Execution Error] ${name}`, { error: msg });
    return { success: false, error: msg };
  }
}
