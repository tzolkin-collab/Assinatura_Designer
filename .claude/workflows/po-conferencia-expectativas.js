export const meta = {
  name: 'po-conferencia-expectativas',
  description: 'Confere por fatos, uma a uma, as expectativas escritas pelo PO contra uma branch entregue',
  whenToUse: 'Depois que um worker entrega e antes de aceitar a tarefa. Sem métrica inventada: cada expectativa vira sim, não ou não-verificável, com evidência.',
  phases: [
    { title: 'Conferir', detail: 'um agente por expectativa, cada um tentando refutar' },
  ],
}

// args esperado:
// {
//   tarefaCore: 'uuid da tarefa',
//   branch: 'nome da branch entregue',
//   expectativas: ['texto de cada expectativa, como está no Core'],
//   termosProibidos: ['termos que não podem sobrar'],
//   baseline: 'main'
// }

const RAIZ = 'D:/Códigos/Tzolkin/Projetos/projeto-assinatura/designer'

if (!args || !args.branch || !Array.isArray(args.expectativas) || args.expectativas.length === 0) {
  return { erro: 'args incompleto: precisa de branch e expectativas (lista).' }
}

const base = args.baseline || 'main'

const REGRAS = `REGRAS (valem para você):
- Somente leitura: não edite, não faça push, não mexa em banco, não chame IA paga.
- Projeto: ${RAIZ}. Veja a entrega com: git diff ${base}...${args.branch} e, quando precisar do arquivo inteiro, git show ${args.branch}:caminho.
- Responda SIM só se você mesmo viu a evidência (arquivo:linha ou saída de comando). Sem evidência = "nao-verificavel". Se tiver dúvida, não é SIM.
- Não crie nota, percentual nem métrica. Só fatos.
- O que depende de abrir o app logado, de dado real ou de decisão humana é "nao-verificavel": diga o que falta para verificar.`

const VEREDITO = {
  type: 'object',
  properties: {
    expectativa: { type: 'string' },
    veredito: { type: 'string', description: 'sim, nao ou nao-verificavel' },
    evidencia: { type: 'string', description: 'arquivo:linha ou comando e saída' },
    comoVerificarDepois: { type: 'string', description: 'só quando nao-verificavel' },
  },
  required: ['expectativa', 'veredito', 'evidencia'],
}

phase('Conferir')
const termos = Array.isArray(args.termosProibidos) ? args.termosProibidos : []

const itens = args.expectativas.map((texto) => ({ texto }))
if (termos.length > 0) {
  itens.push({
    texto: `Nenhum destes termos sobra na interface, no chat ou na documentação da branch: ${termos.join(', ')}. Busque em frontend/src e backend/src/agents/brain/prompts.ts na branch ${args.branch} e liste cada ocorrência com arquivo:linha.`,
  })
}

const vereditos = (
  await pipeline(itens, (item, _orig, i) =>
    agent(
      `${REGRAS}\n\nConfira UMA expectativa. Tente refutá-la primeiro; só concorde se não conseguir.\n\nEXPECTATIVA ${i + 1}: ${item.texto}`,
      { label: `exp-${i + 1}`, phase: 'Conferir', schema: VEREDITO, effort: 'high' },
    ),
  )
).filter(Boolean)

const faltaram = itens.length - vereditos.length
if (faltaram > 0) log(`${faltaram} expectativa(s) sem resposta: contam como não conferidas.`)

const conta = (v) => vereditos.filter((x) => x.veredito === v).length

return {
  tarefaCore: args.tarefaCore,
  branch: args.branch,
  vereditos,
  resumo: {
    sim: conta('sim'),
    nao: conta('nao'),
    naoVerificavel: conta('nao-verificavel'),
    semResposta: faltaram,
  },
  podeAceitar: vereditos.length === itens.length && conta('nao') === 0 && conta('nao-verificavel') === 0,
  observacao: 'Aceitar exige zero "nao" e zero "nao-verificavel". O que não deu para verificar vai para o PO conferir no app logado.',
}
