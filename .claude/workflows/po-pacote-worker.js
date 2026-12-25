export const meta = {
  name: 'po-pacote-worker',
  description: 'Executa um pacote de trabalho do PO em branch isolada, com dois revisores independentes e sem push',
  whenToUse: 'Para entregar uma tarefa [Worker] do Core (remover tela, mover configurações, ligar cérebro global). Passe a tarefa em args.',
  phases: [
    { title: 'Implementar', detail: 'um agente em worktree, dentro do escopo' },
    { title: 'Revisar', detail: 'dois revisores com lentes diferentes, ambos tentando achar problema' },
  ],
}

// args esperado:
// {
//   tarefaCore: 'uuid da tarefa no Core',
//   titulo: 'texto curto',
//   branch: 'feat/nome-da-branch',
//   base: 'main' (opcional; use outra branch para uma rodada de correção sobre uma entrega anterior),
//   escopo: ['o que entra'],
//   foraDoEscopo: ['o que NÃO pode ser tocado'],
//   naoPodePerder: ['capacidades que precisam continuar existindo'],
//   expectativas: ['conferências escritas pelo PO'],
//   termosProibidos: ['textos que não podem sobrar na interface'],
//   bloqueios: ['o que ainda impede de começar; se houver, o workflow NÃO roda']
// }

const RAIZ = 'D:/Códigos/Tzolkin/Projetos/projeto-assinatura/designer'
const BASE = (args && args.base) || 'main'

if (!args || !args.tarefaCore || !args.branch || !Array.isArray(args.escopo) || args.escopo.length === 0) {
  return { erro: 'args incompleto: precisa de tarefaCore, branch e escopo (lista).' }
}
if (Array.isArray(args.bloqueios) && args.bloqueios.length > 0) {
  log('Tarefa bloqueada: o workflow não roda enquanto houver bloqueio aberto.')
  return { bloqueada: true, bloqueios: args.bloqueios }
}

const lista = (itens) => (Array.isArray(itens) && itens.length ? itens.map((i) => `- ${i}`).join('\n') : '- (nada informado)')

const REGRAS = `REGRAS FIXAS (valem acima do pedido):
- Você trabalha no projeto ${RAIZ}. Não escreva código fora do escopo abaixo.
- NÃO faça push, NÃO abra PR, NÃO faça deploy, NÃO mexa em banco (nada de migration, seed, drop, delete ou script que grave), NÃO chame IA paga.
- NÃO execute nada marcado como "Fase 2" ou "apagar dados": isso só acontece com aprovação escrita do Gustavo, fora deste workflow.
- Se o escopo esbarrar em algo que a lista de "não pode perder" depende, PARE e relate em observacoes. Não decida sozinho.
- Todo arquivo removido, adicionado ou alterado precisa estar nas listas do relatório: o PO anota tudo o que foi removido.
- Não invente métrica. Relate só o que rodou e o que apareceu.`

const IMPL = {
  type: 'object',
  properties: {
    branch: { type: 'string' },
    commit: { type: 'string' },
    arquivosRemovidos: { type: 'array', items: { type: 'string' } },
    arquivosAdicionados: { type: 'array', items: { type: 'string' } },
    arquivosAlterados: { type: 'array', items: { type: 'string' } },
    testes: {
      type: 'object',
      properties: { backend: { type: 'string' }, frontend: { type: 'string' }, tsc: { type: 'string' } },
      required: ['backend', 'frontend', 'tsc'],
    },
    observacoes: { type: 'array', items: { type: 'string' }, description: 'observações do serviço, riscos e o que parou' },
    parouPorqueDepende: { type: 'array', items: { type: 'string' } },
  },
  required: ['branch', 'commit', 'arquivosRemovidos', 'arquivosAdicionados', 'arquivosAlterados', 'testes', 'observacoes', 'parouPorqueDepende'],
}

phase('Implementar')
const entrega = await agent(
  `${REGRAS}\n\nTAREFA (Core ${args.tarefaCore}): ${args.titulo || ''}\nBranch: crie "${args.branch}" a partir de ${BASE} (git switch -c ${args.branch} ${BASE}) e faça um único commit ao final, sem push.\n\nESCOPO:\n${lista(args.escopo)}\n\nFORA DO ESCOPO:\n${lista(args.foraDoEscopo)}\n\nNÃO PODE SE PERDER (ganhos sem perdas):\n${lista(args.naoPodePerder)}\n\nEXPECTATIVAS DO PO (serão conferidas por fatos depois):\n${lista(args.expectativas)}\n\nAntes de terminar rode tsc e os testes do backend e do frontend que forem afetados e relate o resultado real (aprovado/falhou, com o número).`,
  { label: 'implementar', phase: 'Implementar', isolation: 'worktree', schema: IMPL, effort: 'high' },
)

if (!entrega) return { erro: 'o implementador não retornou', tarefaCore: args.tarefaCore }
if (entrega.parouPorqueDepende && entrega.parouPorqueDepende.length > 0) {
  log('O implementador parou por dependência: o PO precisa decidir antes de seguir.')
}

const ACHADOS = {
  type: 'object',
  properties: {
    lente: { type: 'string' },
    achados: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          gravidade: { type: 'string', description: 'alta, media ou baixa' },
          descricao: { type: 'string' },
          evidencia: { type: 'string', description: 'arquivo:linha ou saída de comando' },
        },
        required: ['gravidade', 'descricao', 'evidencia'],
      },
    },
    semAchados: { type: 'boolean' },
  },
  required: ['lente', 'achados', 'semAchados'],
}

const LENTES = [
  {
    nome: 'perdas',
    prompt: `Tente PROVAR que a entrega fez o usuário perder algo. Para cada item de "não pode se perder", confira no código da branch se a capacidade continua possível e onde. Procure link ou menu quebrado, endereço antigo que dá 404, dado que deixou de ser gravado ou lido.`,
  },
  {
    nome: 'escopo',
    prompt: `Tente PROVAR que a entrega passou do escopo ou deixou sobra. Procure no diff arquivos fora do escopo, remoções que não foram pedidas, textos proibidos que ainda aparecem (termos: ${(args.termosProibidos || []).join(', ') || 'nenhum informado'}), e qualquer ação destrutiva ou push.`,
  },
]

phase('Revisar')
const revisoes = (
  await parallel(
    LENTES.map((l) => () =>
      agent(
        `${REGRAS}\n\nVocê é revisor independente (lente: ${l.nome}). Não corrija nada, só relate. Veja o que foi feito com: git diff ${BASE}...${args.branch} (no repositório ${RAIZ}). Se não estiver convencido, relate como achado. Prefira "tem problema" a "parece bom".\n\nESCOPO:\n${lista(args.escopo)}\n\nNÃO PODE SE PERDER:\n${lista(args.naoPodePerder)}\n\n${l.prompt}`,
        { label: `revisor:${l.nome}`, phase: 'Revisar', schema: ACHADOS, effort: 'high' },
      ),
    ),
  )
).filter(Boolean)

const altos = revisoes.flatMap((r) => r.achados).filter((a) => a.gravidade === 'alta')

return {
  tarefaCore: args.tarefaCore,
  pronto: Boolean(entrega) && altos.length === 0 && (entrega.parouPorqueDepende || []).length === 0,
  entrega,
  revisoes,
  achadosAltos: altos.length,
  proximoPasso: 'O PO confere as expectativas com o workflow po-conferencia-expectativas e só então libera push e PR.',
}
