export const meta = {
  name: 'po-mapeamento-configuracoes',
  description: 'Mapeia (somente leitura) o que as telas de configuração da marca fazem e quem depende delas',
  whenToUse: 'Antes de mover Agente e memória, Branding, Biblioteca de mídia, Gastos e Equipe para o Cérebro da IA e a Visão geral',
  phases: [
    { title: 'Mapear', detail: '4 leitores em paralelo, um por grupo de telas' },
    { title: 'Consolidar', detail: 'relatório único com conflitos para decisão do PO' },
  ],
}

// Tarefa no Core: "[Worker] Mapear dependências antes de mover as configurações da marca".
// Não altera NADA no projeto. Entrega um relatório que o PO confere por amostragem.

const RAIZ = 'D:/Códigos/Tzolkin/Projetos/projeto-assinatura/designer'

const REGRAS = `REGRAS (valem para você):
- Somente leitura. Não edite, não crie e não apague arquivo; não rode migration, seed, script que grave no banco ou comando que chame IA.
- Raiz do projeto: ${RAIZ} (frontend em frontend/, backend em backend/).
- Cada afirmação precisa de arquivo e linha (caminho:linha). O que for suposição vem marcado como "SUPOSIÇÃO".
- Não invente números nem notas. Se não deu para verificar, diga em naoVerificado.
- Escreva em português, frases curtas.`

const MAPA = {
  type: 'object',
  properties: {
    grupo: { type: 'string' },
    capacidades: { type: 'array', items: { type: 'string' }, description: 'o que o usuário consegue fazer hoje, uma por item' },
    dados: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          campo: { type: 'string' },
          onde: { type: 'string', description: 'endpoint ou modelo' },
          quemLe: { type: 'array', items: { type: 'string' }, description: 'arquivo:linha de cada leitor (pipeline, editor, Fábrica, exportação)' },
        },
        required: ['campo', 'onde', 'quemLe'],
      },
    },
    apontamentos: { type: 'array', items: { type: 'string' }, description: 'quem aponta para estas telas: menu, cards, links, redirects (arquivo:linha)' },
    conflitos: { type: 'array', items: { type: 'string' }, description: 'duplicidades ou instruções paralelas que pedem decisão antes de mover' },
    naoVerificado: { type: 'array', items: { type: 'string' } },
  },
  required: ['grupo', 'capacidades', 'dados', 'apontamentos', 'conflitos', 'naoVerificado'],
}

const GRUPOS = [
  {
    nome: 'Branding × ficha do Cérebro',
    foco: `Branding grava cores, fontes e diretrizes em /settings/:slug/config. O Cérebro tem paleta, tipografia e logo na ficha (frontend/src/app/[marca]/cerebro, backend/src/lib/designerBrain). SÃO DUAS FONTES DE VERDADE? Quem lê cada uma (pipeline, editor, Fábrica, exportação)? Se divergirem, qual vence hoje? Responda sim ou não com evidência.`,
  },
  {
    nome: 'Agente e memória × Cérebro',
    foco: `A tela Agente e memória tem "System Prompt" e "Preferências e Regras" por marca. (a) O que a pessoa edita ali que já existe no Cérebro? (b) QUANDO O PROJETO TEM FICHA SALVA, o System Prompt e as Preferências ainda chegam ao modelo? Em que ordem, antes ou depois da ficha? (c) O cérebro global só liga com ficha salva (isBrainActiveForBrand em backend/src/lib/designerBrain/savedProfile.ts): liste o que muda na geração entre projeto com ficha e sem ficha (trava de texto aprovado, status do texto, revisão final, regra de foto).`,
  },
  {
    nome: 'Biblioteca de mídia e Gastos',
    foco: `Biblioteca de mídia: liste TODAS as capacidades (upload, pastas, importar do Drive/Canva, Brandbook, exportar ao Canva, tags). Gastos de IA POR MARCA (frontend/src/app/[marca]/configuracoes/billing): que endpoint lê? É o mesmo dado da tela GLOBAL (frontend/src/app/configuracoes/billing)? O que o usuário vê quando a marca atinge o teto diário de tokens?`,
  },
  {
    nome: 'Equipe e quem aponta para as telas',
    foco: `Equipe (frontend/src/app/[marca]/configuracoes/equipe): liste membros, convidar, remover, papéis e quem usa. Depois liste TUDO que aponta para as telas de configuração da marca: menu lateral (frontend/src/lib/navigation.ts, BRAND_SETTINGS), cards da Visão geral (Identidade visual, Fotos e arquivos, Referências), Fábrica (BrandBundlePanel), links na Documentação, redirects (/configuracoes/memoria).`,
  },
]

phase('Mapear')
const mapas = (
  await parallel(
    GRUPOS.map((g) => () =>
      agent(`${REGRAS}\n\nSEU GRUPO: ${g.nome}\n\n${g.foco}`, {
        label: `mapa:${g.nome}`,
        phase: 'Mapear',
        schema: MAPA,
        effort: 'high',
      }),
    ),
  )
).filter(Boolean)

if (mapas.length < GRUPOS.length) {
  log(`Atenção: só ${mapas.length} de ${GRUPOS.length} mapas voltaram. O relatório fica incompleto e deve dizer isso.`)
}

phase('Consolidar')
const relatorio = await agent(
  `${REGRAS}\n\nVocê recebe os mapas dos leitores. Faça UM relatório para o PO. Não acrescente fatos que não estejam nos mapas; se precisar conferir algo, leia o código e cite arquivo:linha.\n\nMAPAS:\n${JSON.stringify(mapas, null, 1)}\n\nGrupos que não voltaram: ${GRUPOS.length - mapas.length}.`,
  {
    label: 'relatorio',
    phase: 'Consolidar',
    effort: 'high',
    schema: {
      type: 'object',
      properties: {
        inventario: { type: 'array', items: { type: 'string' }, description: 'capacidades por tela, para o PO transformar em conferências' },
        mapaDependencias: { type: 'array', items: { type: 'string' } },
        respostas: {
          type: 'object',
          properties: {
            duasFontesDeVerdade: { type: 'string', description: 'sim, nao ou nao-sei, seguido da evidência' },
            systemPromptComFicha: { type: 'string', description: 'sim, nao ou nao-sei, com ordem e evidência' },
            comSemFicha: { type: 'array', items: { type: 'string' } },
          },
          required: ['duasFontesDeVerdade', 'systemPromptComFicha', 'comSemFicha'],
        },
        conflitosParaDecisao: { type: 'array', items: { type: 'string' } },
        naoVerificado: { type: 'array', items: { type: 'string' } },
        mapasIncompletos: { type: 'boolean' },
      },
      required: ['inventario', 'mapaDependencias', 'respostas', 'conflitosParaDecisao', 'naoVerificado', 'mapasIncompletos'],
    },
  },
)

return { relatorio, mapasRecebidos: mapas.length, mapasEsperados: GRUPOS.length }
