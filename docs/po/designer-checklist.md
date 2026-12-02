# Checklist do PO: Designer pós-auditoria (19/10/2026)

> Método: o do prompt reutilizável (`Kalidash/docs/po/prompt-po-reutilizavel.md`), adaptado ao Designer.
> Responsável: PO (Claude). Decisor do dono: Gustavo. Cliente: Gabriela.
> Registro oficial: Tzolkin Core, tenant "Assinatura Marca Própria", contratação "Designer" (prefixo `[Designer]` e `[Worker]`).
> Marca 🟡 HIPÓTESE o que não foi confirmado. Onde documento e código divergem, vale o código.

## 1. Objetivo e definição de pronto

**Objetivo:** o Designer atende o que a Gabriela pediu no documento "Cérebro de IA do Sistema Designer" e no Checklist Operacional dela, com a interface simplificada que o Gustavo decidiu em 19/10, pronto para homologação em 29/10 e aceite formal em 30/10.

**Pronto =** todos verdadeiros ao mesmo tempo:
1. Checklist Operacional preenchido com evidência (versão, ambiente) e os **8 testes** executados.
2. Amanda Coelho funciona como projeto-piloto.
3. Cérebro global vale em todos os projetos, sem vazar `[INTERNO]` e sem pessoa gerada.
4. As remoções decididas estão em produção, **anotadas arquivo a arquivo**.
5. O deploy do backend foi feito e a data consta no termo de aceite.
6. A Gabriela foi avisada das divergências e respondeu.
7. Existe manual de uso escrito a partir das telas finais e seguido do zero.

## 2. Estado de partida (19/10, manhã)

- `main` em `1456f55`; PRs #109 a #119 mergeados. **A produção roda o build de 16/10** (MCP ligado, 19 migrations aplicadas, último restart em 16/10 às 23h26 UTC, conforme os logs) e **não recebeu os PRs mergeados em 19/10** (deploy pendente).
- Abertos: #120 (login `rootSystem`), #121 (slug da documentação).
- Auditoria PO 1 a 5 e mapeamento de configurações feitos (por leitura de código; **não** validados em produção).
- Core com 56 atividades do Designer, todas sem responsável.

## 3. Pacotes de trabalho (WP)

| WP | O que é | Depende de | Arquivos que toca (conflito) | Estado |
| --- | --- | --- | --- | --- |
| 0 | Mapeamento das configurações (só leitura) | — | nenhum | **Aceito** |
| 1 | Remover Gestão de Tenants | — | `routes/settings.ts`, `configuracoes/page.tsx`, `configuracoes.module.css`, `next.config.ts` | Entregue, **PR #122** |
| 2 | Referências, Fase 1 (tirar a pesquisa de concorrentes) | — | `settings.ts`, `brands.ts`, `queue.ts`, `worker.ts`, `brandContext.ts`, `htmlDesign.ts`, **`pipeline.ts`**, `navigation.ts`, Visão geral | Entregue, **PR #123** |
| 3 | Cérebro global em todos os projetos | WP0 | **`pipeline.ts`**, `brain/index.ts`, `designerBrain/*`, tela do Cérebro | **PR #124** (3 rodadas; nota 8,4; não fazer deploy antes do teste com decks reais) |
| 4 | Login `rootSystem` (por `.env`) | — | `auth.ts`, `rootAdmin.ts`, `internalTeam.ts`, tela de login | **PR #120** |
| 5 | Retirar System Prompt e Preferências e Regras | WP3 | `brain/skills.ts`, `memory.ts`, `redis.ts`, tela Agente, **`pipeline.ts`** | Não iniciado |
| 6 | Consolidar configurações da marca (Cérebro + Visão geral) | WP0, WP2, WP5 | `navigation.ts`, `[marca]/page.tsx`, `cerebro/page.tsx`, `configuracoes/*` | Bloqueado (decisões tomadas; falta ordem) |
| 7 | Área Moodboard (Assets com tag `moodboard`) | WP2 | Biblioteca de mídia, Visão geral | Não iniciado |
| 8 | Telas globais: Gastos (teto de R$ 200), Perfil, Agente IA (rótulos) | WP1 | `configuracoes/*`, `settings.ts` | Não iniciado |
| 9 | Manual de uso e documentação | WP6, WP7 | `docsContent.ts` | Bloqueado |
| 10 | Deploy do backend e testes de aceite (2, 5, 8) | WP3 e **chave Gemini nova** (a antiga foi revogada em 19/10) | produção | **Dono (Gustavo)**: credenciais e produção |
| 11 | Comunicar a Gabriela | — | — | **Dono (Gustavo)** |

**Conflitos de arquivo medidos (`git merge-tree`, 19/10):** WP1 × WP3 sem conflito; WP1 × WP4 sem conflito; WP2 × WP1 e WP2 × WP4 sem conflito; **WP2 × WP3 conflitam** em `backend/src/__tests__/pipelineAdviceInterrupt.test.ts` (`pipeline.ts` e `.env.example` mesclam sozinhos). Pacotes de código que tocam `pipeline.ts` rodam **um por vez**.

## 4. Aceite por pacote (testável)

**WP1 Tenants**
- [ ] Nenhum link, menu ou texto aponta para a tela; endereço antigo redireciona.
- [ ] Criar projeto continua possível (Galeria, "Novo Projeto").
- [ ] Remoção listada arquivo a arquivo. Telas globais seguem abrindo.

**WP2 Referências (Fase 1)**
- [ ] Nenhuma linha de banco apagada; nenhuma migration.
- [ ] Sem sobra de texto de concorrentes ou benchmark na interface e nos prompts.
- [ ] A moodboard anexada no chat continua chegando à geração.
- [ ] **Efeito na arte medido** num deck da Amanda, antes e depois (exige autorização do Gustavo).

**WP3 Cérebro global**
- [ ] Teste **pelo caminho do chat**: `[INTERNO]` não chega ao planner, ao `pendingPlan` nem ao enqueue, com e sem ficha.
- [ ] Regenerar tudo depois de recusar o resultado funciona em projeto sem ficha.
- [ ] Falha de leitura da ficha para a geração com erro visível; "tabela inexistente" (P2021) segue como sem ficha.
- [ ] Saída de emergência `DESIGNER_BRAIN_GLOBAL=off` devolve o comportamento anterior (teste).
- [ ] API e worker leem a **mesma** função. Texto sem marca passa byte a byte.
- [ ] Docs e `aceiteCerebro.ts` deixam de afirmar o que é falso.

**WP4 `rootSystem`**
- [ ] Desligado sem `ROOT_ADMIN_PASSWORD_HASH`. Senha errada dá 401. Hash nunca em código.
- [ ] Root fora da equipe interna. 🟡 Root ainda aparece em `GET /brands/:slug/members`.

**WP5 a WP9:** aceite escrito quando o pacote for aberto (as expectativas já estão nas tarefas do Core).

## 5. Regras para todo worker

- **Nunca escrever em banco real, rodar migration, seed, deploy ou push.** O backend local aponta para o banco e o Redis reais: tratar como produção, **só leitura**. Fila local isolada: `BULLMQ_PREFIX=dev-local`.
- Nunca ler nem repetir o `.env` real ou credenciais. Nenhuma geração com IA paga sem autorização do Gustavo (cerca de US$ 0,40 por deck; teto de R$ 200/mês).
- `git status` antes; `git add` só dos próprios arquivos (nunca `git add -A`); commits pequenos (`feat(...)`/`fix(...)`).
- **Nunca rodar `pnpm` em worktree com `node_modules` ligado por atalho** (junction): ele tenta reinstalar e remover a pasta. Rodar `node node_modules/vitest/vitest.mjs` e `node node_modules/typescript/bin/tsc` direto.
- "Compila" não é aceite: provar com testes **e** na tela quando houver tela.
- Se faltar decisão de produto, **parar e perguntar** no relatório. Não decidir sozinho.
- Não editar este checklist.
- Território: 🟡 confirmar se a fila de PRs automáticos do Jules ainda está ativa antes de abrir PR (memória de 08/2026).

## 6. Régua de nota (0 a 10)

| Critério | Peso |
| --- | --- |
| Funciona de verdade (testes **e** tela, conferidos pelo PO) | 40% |
| Aderência ao checklist e ao escopo (sem inventar, sem faltar) | 25% |
| Segurança e integridade de dados (nada vaza, produção intocada) | 15% |
| Qualidade do código e dos testes | 10% |
| Documentação e relatório honesto (admite o que não fez) | 10% |

**>= 9** aceito. **7 a 8,9** aceito com correções, devolvido ao mesmo worker. **< 7** refazer o ponto fraco. Item de segurança ❌ limita a nota a **6**. Autoavaliação do worker não vale como nota.

## 7. Registro de entregas

| Pacote | Entrega | O que o PO conferiu | Nota | Descontos | Decisão |
| --- | --- | --- | --- | --- | --- |
| WP0 Mapeamento | `wf_d763bfff-cd3` | 3 afirmações no código | n/a (só leitura) | Várias conclusões são inferência (marcadas no relatório) | Aceito |
| WP1 Tenants | branch `feat/remove-gestao-tenants` (`2d37fc8`), PR #122 | `git diff`, `git grep`; **suíte rodada por mim**: backend 1616, frontend 235, `tsc` limpo nos dois; **na tela**: 4 cards, redirect, botão "Novo Projeto" | **9,0** | Sem teste do redirect (-3 em qualidade). Linha do plano do MCP cita a rota removida (-2). Criar marca não executado de ponta a ponta (-4 em "funciona") | **Aceito** |
| WP2 Referências | branch `feat/remove-pesquisa-concorrentes` (`f6f5a4a`) | `git diff`, `git grep`, prisma intocado; **suíte rodada por mim**: frontend 238 e `tsc` limpo; backend 1575 de 1576, o que falhou é o `svgSanitize` (arquivo não tocado), **timeout de 5 s sob carga, passa sozinho (60 de 60)** | **8,4** | **App não aberto** e efeito na geração **não medido** (-12 em "funciona"). Card Moodboard pendente (previsto). Conflito com WP3 em um arquivo de teste | **Aceito com correções:** abrir o app; medir o efeito (autorização); resolver o conflito na junção |
| WP3 Cérebro global, 1ª rodada | branch `feat/cerebro-global-todos-projetos` (`77c445a`) | Revisão independente: **2 achados ALTOS reproduzidos** (`[INTERNO]` ainda chega ao planner pelo chat; regenerar tudo quebra sem ficha) | **5,5** | Vazamento de texto marcado como interno = item de segurança ❌ | **Recusada**; correção em `wf_bc3f2c35-092` |
| WP3 Cérebro global, 2ª rodada (correção) | branch `feat/cerebro-global-correcoes-2` (`b83cc14`, base `77c445a`) | Os 3 pontos conferidos **no código** (limpeza do briefing no chat em ponto único; `regenerarTudo` leva copy e roteiro; `loadBrainLayersStrict` com P2021); MCP só com comentários; **suíte rodada por mim**: backend 1691, frontend 235, `tsc` limpo nos dois | **7,7** | Limpeza por bloco apaga texto **sem marca** escrito depois de um `[INTERNO]` (-4 em "funciona"). Docs ainda falsas em `CHECKLIST-CEREBRO-DESIGNER.md` (linhas 54, 60, 63, 121) e comentário em `pipeline.ts:594` (-3). `aceiteCerebro.ts` apaga `DESIGNER_BRAIN_GLOBAL` em silêncio (-1). Roteiro guardado pode ficar velho no fallback "Planner indisponível" e falta teste da aprovação manual (-2). Sem geração real nem tela (-6) | **Aceito com correções listadas** (ver 8, D15 e D16) |
| WP3 Cérebro global, 3ª rodada (5 correções pequenas) | branch `feat/cerebro-global-correcoes-3` (`63eec3b`, base `b83cc14`); o workflow `wf_23b27e19-bf6` **parou com a sessão** depois do commit, **sem relatório do worker e sem revisão independente** | As 5 correções **no código** (checklist e comentário sem os termos falsos; `.env.example` com o aviso da D15; `aceiteCerebro.ts` respeita a variável; testes da aprovação manual, do reset e do fallback; P2021 e P2022 tratados e outros erros continuam parando); **suíte rodada por mim**: backend **1697**, frontend 235, `tsc` limpo | **8,4** | Sem relatório do worker nem revisão (-5). Sem geração real e sem tela (-7). `git add -A` no commit, contra a regra (-2); commit limpo (9 arquivos). MCP segue com o leitor tolerante, aceito (-1) | **Aceito para abrir PR, não para deploy.** O que impede 9 não é do worker: exige o teste com decks reais, que depende da autorização do Gustavo |

## 8. Decisões do PO e do Gustavo

| # | Decisão | Quem | Data |
| --- | --- | --- | --- |
| D1 | **A ficha do Cérebro é a fonte de verdade** de cores, fontes e logo. Branding deixa de ter campos próprios para isso | Gustavo | 19/10 |
| D2 | **Aposentar o System Prompt** por marca (copiar uma vez para as notas da ficha) | Gustavo | 19/10 |
| D3 | **Retirar Preferências e Regras** (a lista que o chat grava) | Gustavo | 19/10 |
| D4 | **Cérebro global em todos os projetos**, com ou sem ficha, com saída de emergência | Gustavo | 19/10 |
| D5 | Limpar o `[INTERNO]` do briefing também em projetos **com** ficha | Gustavo | 19/10 |
| D6 | Falha de leitura da ficha: **parar com erro visível**. Exceção do PO: tabela inexistente (P2021) segue como sem ficha, para não quebrar produção sem a migration | Gustavo + PO | 19/10 |
| D7 | Ninguém gera deck só com briefing (sem texto aprovado). **A comunicar à equipe e à Gabriela** | Gustavo | 19/10 |
| D8 | **Referências:** sai a pesquisa de concorrentes; fica o Moodboard (Assets da marca com tag `moodboard`). Apagar dados só com backup conferido e aprovação por escrito | Gustavo + PO | 19/10 |
| D9 | Remover Gestão de Tenants | Gustavo | 19/10 |
| D10 | Gastos no Cérebro, Equipe na Visão geral, Branding e Mídia dentro do Cérebro sem blocos separados. **Diverge do desenho da Gabriela e ela ainda não sabe** | Gustavo | 19/10 |
| D11 | O PO aceita, como provisório, o resumo do cadastro como "memória do projeto" quando não há ficha, agentPrompt nem seed (a alternativa é erro em todo projeto novo). Defensável no doc dela: "sinalizar o campo faltante, não inventar" | PO | 19/10 |
| D12 | **Workers são workflows** (`.claude/workflows/po-*.js`), não sessões separadas: já existiam e rodam em branch isolada sem push | PO | 19/10 |
| D13 | **Ordem de junção:** #122 (Tenants), depois #120, depois Referências, depois Cérebro global (resolve o conflito de teste ao juntar) | PO | 19/10 |
| D14 | Homologação em **29/10** e Revisão do designer em **30/10** | Gustavo | 19/10 |
| D15 | Com `DESIGNER_BRAIN_GLOBAL=off`, a falha de leitura da ficha **também** para a geração (consequência de D6). A "saída de emergência" devolve o comportamento anterior **exceto** nesse caso. Documentar em `.env.example` | PO (consequência de D6), a confirmar pelo Gustavo | 19/10 |
| D16 | A limpeza do briefing remove o **bloco marcado** até a próxima marca. Texto sem marca escrito logo depois de um `[INTERNO]` sai junto. **Aceito** porque o painel Briefing monta `[APOIO]` antes de `[APROVADO]`, `[CONTEXTO]` e `[INTERNO]`, então o pedido do usuário vem antes. Fica anotado como limitação para quem digitar marcas à mão | PO | 19/10 |
| D17 | A regeneração após recusa reaproveita o roteiro aprovado. Se a recusa for por motivo **estrutural** ("junte os slides 3 e 4"), a estrutura não muda. Limitação conhecida; replanejar é decisão futura | PO | 19/10 |

**Correções pedidas ao worker da 2ª rodada antes do PR (todas pequenas; entregues na 3ª rodada, conferidas pelo PO):** (1) corrigir as 4 linhas falsas do `CHECKLIST-CEREBRO-DESIGNER.md` e o comentário de `pipeline.ts:594`; (2) `aceiteCerebro.ts` não pode apagar `DESIGNER_BRAIN_GLOBAL` quando já definida; (3) teste da regeneração depois de aprovação **manual** e do reset do roteiro no fluxo direto; (4) tratar P2022 (coluna inexistente) como P2021, ou justificar por escrito; (5) zerar ou atualizar o roteiro guardado no fallback "Planner indisponível".

**A ratificar pelo Gustavo:** o prompt reutilizável manda "tudo novo atrás de flag **desligada** por padrão". A D4 faz o contrário (ligado por padrão, com saída de emergência). Foi decisão dele; registrar que é exceção consciente à regra.
