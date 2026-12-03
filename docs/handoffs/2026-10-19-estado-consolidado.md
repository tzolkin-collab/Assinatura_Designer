# Handoff consolidado do Designer (19/10/2026)

Para quem continuar (Gustavo, Lucas, Saleco, outra sessão). Complementa `docs/HANDOFF-DESIGNER-2026-10-17.md`; **onde divergem, vale este**. Checklist, notas e decisões numeradas: `docs/po/designer-checklist.md`. Registro oficial: Tzolkin Core, contratação "Designer".

## 1. Em uma frase

O Designer está sendo simplificado e alinhado ao pedido da Gabriela (cérebro global em todos os projetos, sem Tenants, sem pesquisa de concorrentes, configurações dentro do Cérebro). **Quatro PRs abertos** (#120 `rootSystem`, #122 Tenants, #123 Referências, #124 Cérebro global) e nenhum mergeado; **a produção roda o build de 16/10** (MCP ligado, 19 migrations aplicadas, último restart em 16/10 às 23h26 UTC, pelos logs de 19/10) e não recebeu os PRs mergeados em 19/10.

## 2. Onde está cada coisa

| O quê | Onde | Estado |
| --- | --- | --- |
| Remover Gestão de Tenants | PR #122, branch `feat/remove-gestao-tenants` | **Aceito, nota 9,0.** Suíte rodada pelo PO |
| Login `rootSystem` por `.env` | PR #120, branch `feat/root-system-login` | Aberto. Desligado por padrão. **Não é "único admin"** |
| Slug duplicado da documentação | PR #121 | Aberto, trivial |
| Referências, Fase 1 | **PR #123**, branch `feat/remove-pesquisa-concorrentes` (`f6f5a4a`) | **Aceito com correções, nota 8,4.** PR aberto em 19/10 |
| Cérebro global, 1ª rodada | branch **local** `feat/cerebro-global-todos-projetos` (`77c445a`) | **Recusada, nota 5,5** (base da 2ª rodada) |
| Cérebro global, 2ª e 3ª rodadas | **PR #124**, branch `feat/cerebro-global-correcoes-3` (`63eec3b`, **nota 8,4**), com as três rodadas empilhadas | **Aceito para PR, não para deploy.** Suíte rodada pelo PO: backend 1697, frontend 235, `tsc` limpo. Falta o teste com decks reais (autorização do Gustavo) |
| Painel "Briefing da peça" | `main` (PR #119) | Mergeado; **risco enquanto o cérebro global não entrar** (ver 4) |

As branches locais vivem em worktrees em `.claude/worktrees/` (não versionadas). O trabalho parcial de uma tentativa interrompida está em `scratchpad/cerebro-correcoes-parcial.patch` na pasta temporária da sessão.

## 3. Workflows (como os workers rodam)

Arquivos em `.claude/workflows/` (não commitados): `po-mapeamento-configuracoes.js` (só leitura), `po-pacote-worker.js` (implementa em branch isolada, 2 revisores independentes, **sem push, banco ou deploy**; aceita `args.base`) e `po-conferencia-expectativas.js` (confere cada expectativa por fatos).

**Armadilhas:**
- Execute pelo **caminho do arquivo** (`scriptPath`). O nome deixou de ser resolvido no meio da sessão.
- Subagentes dividem o **limite de uso da conta**: uma rodada caiu por isso (reinicia no horário avisado). Tenha o brief salvo.
- **Nunca rode `pnpm` numa worktree cuja `node_modules` seja um atalho (junction) para a do projeto principal.** Em 19/10 ele tentou reinstalar e remover a pasta (abortou sozinho por falta de terminal; nada foi apagado, conferido). Use `node node_modules/vitest/vitest.mjs run` e `node node_modules/typescript/bin/tsc --noEmit`.
- Um teste de `svgSanitize` dá timeout de 5 s sob carga e passa sozinho (60 de 60). Não é regressão.

## 4. Riscos abertos

1. **Painel Briefing + projeto sem ficha:** o parser de marcas só roda com o cérebro ligado; sem ficha, o texto de `[INTERNO]` sai cru para o artista (🟡 HIPÓTESE, não testada). **Não faça o deploy antes de o cérebro global entrar.**
2. **Cérebro global muda o dia a dia:** ninguém mais gera deck só com briefing (decisão D7). Comunicar à equipe e à Gabriela.
3. **Referências:** as referências analisadas saem do contexto do artista; **a arte pode mudar** e não foi medida. Medir exige gerar um deck da Amanda (autorização do Gustavo).
4. **Redis:** jobs antigos na fila `reference-sync`, se houver, ficam sem consumidor. Variável `APIFY_API_TOKEN` pode sair da produção.
5. **MCP continua dependendo de ficha** (`getDesignerBrief`, `savePresentation`, `getBrandKit`): a regra "global em todos" não vale nos agentes externos.
6. **Equipe:** remover membro na tela não é duradouro (`internalTeam.ts` só cria vínculos, nunca remove). Root aparece em `GET /brands/:slug/members` (🟡 não testado).
7. **Segurança local:** `OAUTH_SECRET` e `ADMIN_SESSION_SECRET` do `.env` de dev contêm o mesmo valor de uma senha que circulou numa conversa. Trocar. Trocar também as senhas das contas do seed (pendência de 16/10).
8. **Conflito na junção:** Referências × Cérebro global conflitam em `backend/src/__tests__/pipelineAdviceInterrupt.test.ts`. Ordem proposta (D13): #122, #120, Referências, Cérebro global.
9. **Chave Gemini revogada (19/10):** a equipe revogou todas as chaves por causa de um gasto de Gemini que ainda não foi explicado (R$ 200 em 18–19/10, modelo `gemini-4-argon`, que nada no código usa). A chave era **compartilhada** por Designer e bot-gabi. **Gerações reais do Designer, em produção e no backend local, vão falhar com `API_KEY_INVALID` até haver uma chave nova**, e o teste com decks reais do Cérebro global depende disso. O bot da Gabi já está sem transcrição de áudio e **imprime a chave inteira no log** de erro (tarefa `[Bot Gabi] URGENTE` no Core). Adotar **uma chave por aplicação**, com teto próprio.

## 5. O que depende do Gustavo (não é do PO nem de worker)

- Aprovar abrir os PRs de Referências e do Cérebro global (quando aceito).
- **Autorizar** o teste com decks reais da Assinatura e da Rúbrica e a medição na Amanda (grava na conta, cerca de US$ 0,40 por deck).
- **Deploy do backend** e variáveis de produção (`DESIGNER_BRAIN_GLOBAL` em API **e** worker, mesmo valor, ambos reiniciados).
- **Avisar a Gabriela** (texto pronto na tarefa de acompanhamento): divergências de estrutura, Referências, Tenants, cérebro global, teto de R$ 200 e as três perguntas abertas. Nada foi enviado.
- Ratificar a exceção à regra "tudo atrás de flag desligada": o cérebro global nasce **ligado**.
- Decidir categoria do Core (software ou assessoria) e responsáveis (nenhuma atividade tem dono).

## 6. Como rodar localmente sem tocar nos dados reais

- O backend local (`backend-local` em `.claude/launch.json`, **não commitado**) usa **banco e Redis reais** com fila isolada `BULLMQ_PREFIX=dev-local`. Trate como produção: só leitura. Os servidores locais foram **parados pelo app** durante a pausa; é preciso subir de novo.
- Login `rootSystem`: gerar o hash (`ROOT_ADMIN_PASSWORD='...' node -e` via `scripts/hashRootAdminPassword.ts`) e colocar `ROOT_ADMIN_PASSWORD_HASH='$2b$...'` no `backend/.env` entre aspas simples. A senha nunca vai no código.
- No Windows, PowerShell não aceita `&&`; use `;` e `$env:VAR='x'`.

## 7. Arquivos soltos no repositório (não commitados)

`.claude/launch.json` (entradas `backend-local` e `frontend-tenants`), `.claude/workflows/`, `backend/scripts/hashRootAdminPassword.ts` (limite de senha reduzido por você, correção do `await`), `docs/po/`, este handoff, e `handoff.md` na raiz (proposta de Design em lote de 06/10, **anterior a tudo isto**).
