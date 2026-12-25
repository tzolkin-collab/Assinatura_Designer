# Teste real do MCP (checklist de execução)

> Decisão de 24/10/2026: o único teste real do aceite é o do **MCP com um agente real** (Claude ou ChatGPT). Pelo MCP o agente desenha sozinho, então **nenhuma chamada passa pelo Gemini do servidor**: a chave Gemini nova não bloqueia este teste.
> Roteiro de origem: [prompts/P16-integrar-mcp.md](prompts/P16-integrar-mcp.md). Referência técnica: [../MCP-DESIGNER.md](../MCP-DESIGNER.md). Marque `[x]` só com evidência (comando, resposta, print).
> **Quem executa o deploy e conecta o agente é o Gustavo.** Marca de teste, **nunca a da Gabi**. Não construir ferramentas novas (lotes 2 a 4 estão fora; a sessão de navegador, item 9, já está implementada: ver 5.1).

## 0. Decisão antes de subir

A produção roda o build de 16/10. O `main` inclui o MCP completo (22 ferramentas, trava de rascunho, sessão de navegador somente leitura) **e** os PRs #120 a #124, entre eles o **cérebro global (#124), que não foi testado com decks reais**.

- [x] Escolher: **(a)** subir o `main` inteiro, aceitando o #124 sem teste de geração; ou **(b)** subir um corte só com o MCP. **Decisão do Gustavo em 24/10/2026: opção (a)**, `main` inteiro com o #124, sem teste de geração (saída de emergência: `DESIGNER_BRAIN_GLOBAL=off`).
- [ ] Se (a): `DESIGNER_BRAIN_GLOBAL` com o mesmo valor na API **e** no worker, ambos reiniciados. Saída de emergência: `DESIGNER_BRAIN_GLOBAL=off`.
- [ ] Sem a chave Gemini nova, **a geração do app (Fábrica) continua falhando** em produção. Não afeta o MCP.

## 1. Antes de subir

- [ ] Backup do banco.
- [ ] `pnpm db:status` (rodar dentro de `backend/`, que é onde o script existe): nenhuma migration pendente (o container roda `prisma migrate deploy` ao iniciar).
- [ ] Versão do Redis anotada. O código do MCP **não usa `GETDEL`**: o consumo de uso único é `MULTI GET + DEL` (`backend/src/mcp/store.ts`, `takeOnce`), que serve a partir do Redis 2.6.12. O "6.2 ou maior" do manual `docs/MCP-DESIGNER.md` está desatualizado. 🟡 Outros usos do Redis no app (fila, limite de taxa) não foram conferidos.
- [ ] `RedisMcpStore` nunca foi exercitado contra Redis real (só emulação em memória): este é o primeiro contato.
- [ ] Senhas das contas do seed trocadas (pendência de 16/10, 🟡 não sei se foi feita).
- [ ] Suíte do conector verde no commit que vai subir:

```powershell
cd backend; node node_modules/typescript/bin/tsc --noEmit; node node_modules/vitest/vitest.mjs run src/__tests__/mcp
```

## 2. Variáveis de produção

| Variável | Valor |
| --- | --- |
| `MCP_ENABLED` | `true` |
| `PUBLIC_BASE_URL` | https, sem caminho (ex.: `https://api.exemplo.com`) |
| `FRONTEND_URL` e `CORS_ORIGIN` | origem do frontend |
| `MCP_CLIENT_PRESETS` | `chatgpt,claude` |
| `MCP_ALLOW_LOCALHOST_REDIRECT` | `false` |
| `MCP_ALLOW_ANY_HTTPS_REDIRECT` | `false` |
| `R2_*` e `CANVA_*` | já existentes (necessárias para `upload_asset` e `export_to_canva`) |

- [ ] Variáveis conferidas. Sem aviso de loopback no log de inicialização.

## 3. Depois de subir (sem agente)

- [ ] Log: "MCP: conector montado", sem erro.
- [ ] `GET <PUBLIC_BASE_URL>/.well-known/oauth-protected-resource` responde.
- [ ] `GET <PUBLIC_BASE_URL>/.well-known/oauth-authorization-server` responde.
- [ ] `POST <PUBLIC_BASE_URL>/mcp` sem token dá **401 com `WWW-Authenticate`**.
- [ ] `<FRONTEND_URL>/mcp/consent` abre.

## 4. Conectar o agente

- Claude: Configurações > Conectores > personalizado > `<PUBLIC_BASE_URL>/mcp` (o `PUBLIC_BASE_URL` já começa com `https://`; ex.: `https://api.exemplo.com/mcp`).
- ChatGPT: modo desenvolvedor > Conectores > Criar.
- [ ] Tela de consentimento mostra **quem pede** (`client.name`, host do redirect) e **o que será liberado**.
- [ ] 1º teste com escopo mínimo (`designer.read`); escrita no 2º; exportar só depois.
- [ ] O que falhar na conexão (redirect, escopo, DCR) fica registrado: o manual admite que nunca houve teste contra cliente real.

## 5. Roteiro (dados de teste, marca de teste)

| # | Passo | Esperado | Resultado |
| --- | --- | --- | --- |
| 1 | `list_brands` | só as marcas autorizadas na conexão | [ ] |
| 2 | `get_brand_kit` | kit da marca de teste | [ ] |
| 3 | `get_designer_brief` | brief com texto aprovado | [ ] |
| 4 | `save_presentation`, 2 slides, com `approvedText` e um texto divergente | `issues` acusa a divergência; peça fica `DRAFT` | [ ] |
| 5 | `save_presentation` corrigido, **com o `postId` do passo 4** | `READY`, `created: false`; `versionId` preenchido (a versão de antes). Sem `postId` criaria outra peça e `versionId` viria vazio | [ ] |
| 6 | `update_slide` | slide muda; a resposta traz `versionNote` (não traz `versionId`); `list_versions` mostra a versão nova | [ ] |
| 7 | `list_versions` + `restore_version` (com o `versionId` de antes do passo 6) | volta ao estado anterior; devolve `restoredVersionId` | [ ] |
| 8 | `upload_asset` + `get_photo_slots` + `set_slide_photo` | foto no slide | [ ] |
| 9 | `export_file` (PDF) + `get_export_status` | link de download | [ ] |
| 10 | `export_to_canva` + `get_canva_export_status` (com Canva conectado) | design criado | [ ] |
| 11 | Peça com texto "em revisão": `export_file` | **recusado** (`draft_not_final`). Só dá para testar com um deck **que já exista** com `content.finalGate.blocking` (gerado pelo app). Peça salva pelo MCP nunca tem essa trava; sem deck assim, marcar **não verificável** | [ ] |
| 12 | Conexão sem escopo de escrita: `save_presentation` | **recusado** com HTTP 403 `insufficient_scope` (o agente pode mostrar como erro do conector) | [ ] |
| 13 | Marca fora da conexão: `get_design` de outra marca | **recusado** com "Marca indisponível para esta conexão..." (igual a marca inexistente) | [ ] |
| 14 | `get_integrations_status` | status sem token | [ ] |

Para cada falha: a ferramenta, a mensagem exata, o ajuste feito. **Kit de preenchimento, comandos prontos e prompt para o agente: [MCP-EVIDENCIAS.md](MCP-EVIDENCIAS.md).**

### 5.1 Item 9: sessão de navegador somente leitura (IMPLEMENTADO, ainda não testado com agente real)

Total de ferramentas: **22** (`start_frontend_session`, `end_frontend_session` são as novas; escopo `designer.preview`, desligado por padrão).
Na tela de consentimento marque "Navegador (somente leitura)". Sem variável nova.

| # | Passo | Esperado | Resultado |
| --- | --- | --- | --- |
| 15 | Conexão SEM o quadro marcado: `start_frontend_session` | recusado (`insufficient_scope`) | [ ] |
| 16 | Conexão com o quadro: `start_frontend_session` | URL `.../mcp/entrar#code=...`, validade 2 h, marcas da conexão | [ ] |
| 17 | Abrir a URL em até 60 s num navegador | cai na galeria; editor abre em modo leitura (sem botões de edição) | [ ] |
| 18 | Abrir a mesma URL de novo | "link incompleto ou já foi aberto" | [ ] |
| 19 | Tentar salvar/apagar/exportar na tela | 403, nada muda | [ ] |
| 20 | Marca fora da conexão pelo endereço | não encontrada | [ ] |
| 21 | `end_frontend_session`, recarregar a tela | volta ao login | [ ] |
| 22 | Revogar a conexão em Integrações com sessão aberta | a tela cai para o login | [ ] |

## 6. Limites do teste (dizer no relatório)

- Prova que o conector funciona e respeita escopo, marca e trava de rascunho. **Não mede a qualidade visual** da arte, nem compara com o lote 1 da Gabi.
- O MCP depende de ficha (`getDesignerBrief`, `savePresentation`, `getBrandKit`): **projeto sem ficha não é exercitado**. A regra "cérebro global em todos" não vale nos agentes externos.
- `docs/MCP-DESIGNER.md`, seção "Bloqueadores": a tabela ainda lista B3 e B4 como abertos, mas `save_presentation` já chama `snapshotPost` e grava `DRAFT` quando há `issues`. **B5** (teto diário de criações por MCP) e **B6** (dono da peça dentro do JSON `content.mcp.userId`) não foram verificados.

## 7. Aceite e rollback

- [ ] Backend em produção com os PRs decididos, sem erro no log.
- [ ] Um agente real completou o roteiro; **registrado no Core** com o que falhou e o ajuste feito.
- [ ] Rollback conhecido: `MCP_ENABLED=false` e reiniciar (as rotas somem, 404). Revogar uma conexão: `DELETE /api/mcp/connections/:id`.
- [ ] A Gabi avisada de que o MCP existe como extensão fora do contrato (depende do envio do aviso, P15; fora deste teste).

## 8. Ponto de revisão (24/10/2026): geração de imagem e vídeo pelo agente

Hoje o MCP não tem ferramenta de geração: o agente desenha o HTML e só usa fotos reais da biblioteca (`list_assets`). Decisão do Gustavo, **a revisar**:

- O agente passa a poder usar **todas as galerias** (bibliotecas das marcas, Drive, Canva) e o **Nano Banana** (geração de imagem do Gemini), e o **editor de vídeo do Gemini**, quando precisar.
- **Regra de aviso e custo:** antes de usar qualquer geração paga, o agente **avisa que vai usar** e **busca os valores** (custo estimado e gasto do mês da marca, ver `get_ai_usage` / teto de R$ 200) e só segue com a confirmação.
- **Conflito a resolver na revisão:** as regras do Designer proíbem pessoa ou foto gerada por IA (`rules` do `get_designer_brief`, regra de foto real, D7). O Nano Banana só pode entrar onde a ficha da marca permitir (ex.: elementos gráficos, fundos), nunca pessoas, e a peça deve marcar a origem.
- **Pendente de construir (fora do escopo atual, lotes 2 a 4 e novas ferramentas):** ferramenta de geração, ferramenta de custo (`get_ai_usage`), acesso às galerias de todas as marcas (hoje a conexão enxerga 5 marcas por papel) e chave Gemini nova com teto próprio.
- Até lá, o agente **não gera imagem**: usa só ativos reais e áreas reservadas.

## 9. Ponto de revisão (24/10/2026): sessão de navegador para o agente acompanhar o front

**Problema:** o editor exige login e o agente não digita senha. Resultado: ao testar via MCP, o agente não vê a peça renderizada (aconteceu no teste de 24/10: salvou, mas não conseguiu abrir o editor).

**Pedido do Gustavo:** uma **ferramenta MCP** em que o agente se autentica com o **token OAuth do próprio conector** (o que o Gustavo concede na tela de consentimento) e recebe um **token de sessão do front** que **expira sozinho em 2 horas** (ou é morto antes), para passar pela tela de login e acompanhar no navegador.

**Desenho proposto (a validar na revisão; não construído):**

| Ponto | Proposta |
| --- | --- |
| Ferramenta | `start_frontend_session` (devolve a URL de entrada e a hora de expiração) e `end_frontend_session` (mata antes das 2 h). |
| Autenticação | O bearer do conector que já chega ao `/mcp`. Sem token válido, sem sessão. |
| Escopo novo | `designer.preview`, na tela de consentimento, desligado por padrão. Quem concede é o Gustavo. |
| Duração | 2 horas fixas, sem renovação deslizante. Revogar a conexão em `/api/mcp/connections` também mata as sessões abertas. |
| Papel | O mesmo da conexão, nunca maior. Sugestão: **somente leitura** no front (ver sem editar), por ser acompanhamento. |
| Entrega | A ferramenta devolve um **código de uso único** de vida curta (ex.: 60 s) que o front troca por cookie de sessão. O token **nunca vai na URL** de forma reutilizável nem para o log. |
| Marcas | Só as marcas autorizadas na conexão. |
| Rastro | Registrar quem pediu, quando, de qual conexão, e quando foi usada e encerrada (mesmo registro de chamadas do MCP). |
| Limites | Uma sessão ativa por conexão; limite de taxa na ferramenta. |

**Riscos a decidir:** quem tem o token de sessão **é** o usuário no front durante 2 h; por isso o escopo separado, a leitura apenas, o uso único do código e o encerramento ao revogar a conexão. O agente continua **proibido de digitar senha**: este fluxo substitui isso por credencial emitida pelo próprio Designer.

**Fora do escopo atual** (não é lote 1 a 1C): exige mudança no backend (ferramenta e troca de código), no front (rota de troca e cookie) e no consentimento. Não construir sem decisão do Gustavo.
