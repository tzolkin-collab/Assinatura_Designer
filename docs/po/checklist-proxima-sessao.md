# Checklist da próxima sessão: teste real do MCP (24/10/2026)

> PO: Claude. Decisão do Gustavo (24/10): deploy opção (a), `main` inteiro com o #124, sem teste de geração. Briefs: [briefs-mcp-teste-real.md](briefs-mcp-teste-real.md). 🟡 = não confirmado.

## 1. Objetivo e definição de pronto
Provar o MCP com um agente real (Claude ou ChatGPT) numa marca de teste, até 29/10.
- [ ] Deploy do `main` feito pelo Gustavo, data e commit anotados em `docs/aceite/MCP-EVIDENCIAS.md`.
- [ ] Verificações pós-deploy (4 chamadas sem credencial) com resultado esperado.
- [ ] Fases A, B e C do roteiro executadas; 14 passos preenchidos (✅/❌/➖) com a resposta exata.
- [ ] Falhas registradas com o ajuste; resultado lançado no Core.
- [ ] Rollback e revogação conferidos; peças de teste apagadas.
Evidência de cada item: a tabela da seção 6 do `MCP-EVIDENCIAS.md`. Hoje nenhum item está feito.

## 2. Estado
**Passou (conferido por mim):** `tsc` backend limpo; suíte `src/__tests__/mcp` 387/387. **Relatado pelo WP-A, não repetido por mim:** backend completo 1670/1670, frontend 238/238, `tsc` do frontend limpo.
**Não passou / aberto:**
- Passo 11 (trava de rascunho) não é executável por MCP: `save_presentation` não grava `content.finalGate` (só o pipeline do app grava). Precisa de um deck existente gerado pelo app, com texto em revisão; senão fica ➖ (só há o teste automático).
- B5 (teto diário de criações por MCP) segue aberto; só há limite de 240 chamadas/min por usuário.
- B6 mitigado, não resolvido: o dono da peça continua em `content.mcp.userId`, protegido em `PUT /posts/:id`. 🟡 outras rotas que regravam `content` não foram varridas.
**Não verificado:** produção (variáveis, Redis, onde roda o worker), tela `/mcp/consent`, cliente OAuth real, exportação real, efeito do `DELETE /api/mcp/connections/:id`. `RedisMcpStore` nunca rodou contra Redis real.

## 3. Pendente de revisão
| Pacote | Correção exata | Nota-alvo |
| --- | --- | --- |
| Docs MCP | Feito em `f4610c7`. Restam: `MCP-DESIGNER.md` linhas 38 e 53 (`https://<PUBLIC_BASE_URL>/mcp`, repete o esquema) e linha 361 ("Ordem" ainda lista B3, B4 e B6 como pendentes). | 9 |
| WP-B | Nenhuma obrigatória. Revalidar o kit depois da primeira execução real (3 pontos 🟡: HTTP do `/mcp/consent`, cabeçalho do 401, ampliar escopo sem recriar o conector). | 9 após execução |

## 4. Decisões abertas do Gustavo
1. **B5:** subir sem teto diário de criações (recomendo sim para o teste, abrir tarefa para depois) ou exigir antes do deploy.
2. **Passo 11:** deixar ➖ (recomendo) ou usar um deck existente com texto em revisão.
3. **Segurança:** o MCP pode criar peça exportável sem a trava de texto em revisão. Registrar como risco conhecido ou abrir correção (fora do escopo atual).
4. Onde roda o worker em produção (mesmo processo da API ou separado), para reiniciar o que for preciso ao trocar `DESIGNER_BRAIN_GLOBAL`.
5. ~~Marca de teste~~ **Decidido em 24/10 pelo Gustavo: `assinatura`** (ele é Owner; ficha com 12 cores, Inter e Rubik, logo). Exceção consciente ao kit: as diretrizes citam "Assinatura de Amanda Coelho", então é marca ligada a cliente. As peças de teste dos passos 4 a 8 são apagadas pelo app ao final. Biblioteca de arquivos não conferida (passo 8 pode cair no SVG de fallback).

## 5. Bloqueios
- **Gustavo:** deploy, backup do banco, conexão do agente, escolha da marca de teste.
- **Chave Gemini nova:** não bloqueia o MCP, mas a Fábrica segue falhando em produção; o #124 sobe sem teste de geração (saída: `DESIGNER_BRAIN_GLOBAL=off` na API e no worker).
- Autorizações de custo só quando abrir a geração real (fora desta sessão).

## 6. Próxima sessão
1. Gustavo: deploy, seção 2 e 3 do kit. 2. Fase A, B, C com o prompt do kit. 3. PO: confere cada linha da tabela com a resposta colada, dá a nota e lança no Core. Medida: 14 passos com resultado e zero falha sem registro.

## 7. Riscos e registro de entregas
Riscos: Redis real nunca exercitado; produção 8 dias atrás do `main`; cérebro global ligado por padrão sem teste de geração; D7 (sem deck só com briefing) a comunicar à equipe e à Gabi.

| Pacote | Branch / commit | O que conferi | Nota | Decisão |
| --- | --- | --- | --- | --- |
| WP-A revisão | só leitura | `tsc` e suíte MCP rodados por mim; resto pelo relatório e amostras no código | 9,0 | Aceito. Não verifiquei produção; relatório honesto e achado do passo 11 |
| Docs MCP | `docs/mcp-teste-real` (`f4610c7`) | `git diff` linha a linha: Redis 2.6.12, 20 ferramentas, B3/B4 resolvidos, B6 mitigado, finalGate, URL do P16; só os 2 arquivos; mesma base do `store.ts` que confirmei antes | 9,0 | Aceito. Sobras acima; sem Redis real, sem testes (só docs) |
| WP-B kit | `docs/mcp-teste-real` (`2687bd4`) | Li as 241 linhas; confirmei no código `GETDEL` ausente e `finalGate` só no pipeline | 8,6 (provisória) | Aceito; sobe a 9 só após execução real. Nada foi rodado de ponta a ponta |

## 8. Execução parcial do roteiro pelo PO via MCP (24/10, marca `assinatura`, conexão com escrita)
Prod: `https://assinatura-designer.rzkso2.easypanel.host` (URL achada no bundle público do front). `.well-known` x2 = 200, `POST /mcp` sem token = 401 com `WWW-Authenticate`, `/api/health` = 200. 🟡 commit no ar não confirmado (uptime ~195 s).
Passos 1 a 9, 13 e 14 ✅ (postId `c8917d03-40d9-4555-acc6-6524c0b4bcdd`, job de PDF `32` = done, link 200 `application/pdf`, 75 KB). Passo 4: `issues` no slide 2 + `DRAFT`; passo 5: `READY` + `versionId`; passo 7 conferido com `get_design`. ➖ Passo 10 (token do Canva venceu em 22/07/2026), 11 (precisa de deck do app) e 12 (a conexão tem escrita; refazer com conexão só de leitura).
**Não vi nenhum slide renderizado** (editor exige login): sem nota de UI/UX. Achados: a conexão enxerga 5 marcas e tem escrita (não é o escopo mínimo); biblioteca da `assinatura` sem foto real (29 arquivos: logos, ícones, PNGs de slides do Canva); o servidor injeta marcador diagonal no espaço de foto vazio.

## 9. Lista de limpeza (dados de teste criados por MCP; apagar só com autorização)
| Marca | Peça | postId | Observação |
| --- | --- | --- | --- |
| `assinatura` | TESTE MCP (apagar) | `c8917d03-40d9-4555-acc6-6524c0b4bcdd` | tem foto de teste no slide 2 (PNG de slide do Canva) e versões; exportação PDF no R2 (job 32) |
| `assinatura` | [TESTE] passo 12 (apagar) | `47440cc3-a3d5-48ca-bf1e-3364a0ae5753` | criada em 25/10 ao tentar o passo 12: a conexão ainda tem escrita, então não houve recusa. **Gustavo: não apagar nada por enquanto.** |
| `tzolkin` | Demo: Designer conectado ao agente | `ca35ebc9-f03d-4671-b033-bf441a6259d3` | demo de nível a pedido do Gustavo; **fora da regra de nome `[TESTE ...]`**, renomear antes de apagar ou manter |
Desvios da regra de MCP, **autorizados pelo Gustavo em 24/10**: escrita em marca ligada à cliente; peça demo sem prefixo `[TESTE]`; nada registrado no Core ainda (precisa de autorização).

## 10. Sessão de navegador do agente (`designer.preview`), entregue em 25/10
Branch local `worktree-agent-aadafa136abde5b1b` (worktree em `.claude/worktrees/agent-aadafa136abde5b1b`), 4 commits (`905a859`, `6d77cd2`, `fa72c90`, `3191508`), **sem push, sem deploy**. 22 ferramentas (eram 20), escopo novo, rota `POST /api/mcp/preview/exchange`, página `/mcp/entrar`, trava por lista permitida (`middleware/previewSession.ts`).
**Conferi:** `tsc` limpo no backend; suíte `src/__tests__/mcp` 422/422 (antes 387); li `previewSession.ts` e os diffs de `auth.ts` e `brands.ts`: lista permitida, só GET/HEAD, trailing slash e `%2f` negados, marca fora da conexão = 404, papel próprio `MCP_PREVIEW`. Relatado pelo dev, não repetido por mim: backend completo 1705/1705, frontend 244/244.
**Não verificado (nota travada em 6,7):** nada na tela (consentimento com o quadro, entrada pela URL, editor em modo leitura); nada contra Redis real nem agente real. 🟡 O editor sem botões é suposição (`myRole=VIEWER`); telas fora da lista dão 403.
**Decisões do Gustavo (abertas):** (1) segundo `start` encerra o anterior (recomendo, como feito); (2) telas extras na lista depois de ver o editor; (3) sessão vencida sem uso não gera `.ended` (aceito); (4) banner "modo leitura do agente até HH:MM" (recomendo, pequeno); (5) abrir o link num navegador já logado troca o login pela sessão de leitura, deslogando o dono (recomendo aviso ou janela anônima).
**Riscos:** token em localStorage fica exposto ao XSS por SVG já conhecido; `GET /api/brands/:slug` devolve membros com e-mail; não auditei campos sensíveis do `config`.
**Para fechar:** merge só com sua autorização, deploy do backend e do front, depois verificar na tela e dar nota final.

