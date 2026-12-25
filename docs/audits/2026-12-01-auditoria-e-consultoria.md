# Auditoria Técnica 360° e Consultoria de Arquitetura — Designer Assinatura

**Data:** 2026-12-01  
**Escopo:** Auditoria técnica completa (*read-only*) em 4 pilares após a reorganização estrutural do repositório:
1. Pipeline de IA, Agentes (`Designer Brain` / Fábrica), MCP Server e Custos de LLM (`backend/src/{agents,designerBrain,ai,mcp,studio}`)
2. Performance, Escala, Redis/BullMQ, Puppeteer Cluster e Banco de Dados (`backend/prisma`, `backend/src/{infra,export,media,routes}`)
3. Frontend (`frontend/` — Next.js 16 App Router, React 19, UX/Performance, Estado, Acessibilidade e Lint)
4. Prontidão para Produção, Segurança e DevOps (`Dockerfile`, `docker-compose.yml`, `.gitignore`, `.env*`, logging, graceful shutdown, headers e CI/CD)

> **Contexto do Produto (`GEMINI.md`):** Ferramenta corporativa interna do contrato Assinatura — **não é um SaaS** (sem planos, cobrança nem self-service), sem publicação social direta, tendo o Canva Connect API como entrega final estática (`html-design`).

---

## 1. Resumo Executivo e Matriz de Maturidade

O **Designer Assinatura** possui uma base técnica madura em seus módulos centrais de produto — especialmente o controle de congestão AIMD com circuit breaker para o Gemini, a arquitetura em camadas determinísticas do `Designer Brain`, o servidor MCP em OAuth 2.1 + RBAC dinâmico no banco, a sanitização de SVG em pool `piscina` e uma suíte sólida de **1.979 testes automatizados passando** (**1.732** no backend / **247** no frontend) com **0 erros de TypeScript** (`tsc` e `next build` limpos).

Entretanto, a auditoria revelou **lacunas críticas de segurança, vazamentos de memória/conexões, gargalos severos de custo de IA e fragilidades de operação em produção** que impedem escalar com previsibilidade ou expor o ambiente sem estancamento imediato (*Sprint 0*).

### Scorecard por Pilar

| Pilar | Nota | Diagnóstico Resumido |
|---|---:|---|
| **1. IA, Agentes (Fábrica/Brain), MCP & Custos** | **6.5 / 10** | Base sólida (AIMD, Lua advice, Designer Brain puro, MCP PKCE/RBAC). Penalizada por bugs P0 no Style Proof, fallback Unsplash morto (UUID vs slug), loop 36× de retry, `dataBase64` sem limpeza e regras MCP em `constants.ts` ainda não aplicadas. |
| **2. Performance, Escala, Redis, Puppeteer & Banco** | **5.5 / 10** | Boa separação em worker BullMQ e projeção JSONB da galeria, porém risco real de OOM/indisponibilidade: 1 conexão Redis por espectador no SSE público, caches em RAM sem eviction, buffering integral de ZIP/PPTX, scans JSONB sem índice e falta de paginação. |
| **3. Frontend (Next.js 16 / React 19, UX, A11y & Lint)** | **5.0 / 10** | 0 erros de `tsc` e bom sistema de tokens CSS + `UnpublishDialog` exemplar. Porém: XSS via iframe sem sandbox (`RealtimePreview`) / `allow-same-origin` (`HtmlSlideRenderer`), pastas quebradas em `midia`, `memo` do chat anulado no streaming, **37 erros de ESLint**, lacunas de RBAC na UI e WCAG incompleta em 9+ modais. |
| **4. Prontidão para Produção, Segurança & DevOps** | **4.0 / 10** | Boot fail-fast e logs JSON com `AsyncLocalStorage` existem, mas `/api/auth/register` público dá `EDITOR` em todas as marcas, JWT em `localStorage`, zero CI/CD, banco compartilhado com tabelas LGPD no schema `public`, `Dockerfile` single-stage rodando como `root` sem `HEALTHCHECK`, e zero Sentry/métricas. |

### Top 10 Riscos P0 Consolidados (Ação Imediata)

| # | Risco / Vulnerabilidade | Pilar(es) | Impacto | Esforço |
|---|---|---|---|---|
| **1** | **Auto-registro público concede `EDITOR` em TODAS as marcas** (`routes/auth.ts:47-74` → `internalTeam.ts:17-40`) | Segurança / Prod | Qualquer externo cria conta e edita/exporta todas as marcas e queima cota Gemini | Baixo (1–2h) |
| **2** | **XSS → roubo de JWT de 7d em `localStorage`** (`RealtimePreview.tsx:52,75-85`, `HtmlSlideRenderer.tsx:204`, `authSession.ts:8-12`, `auth.ts:397`) | Frontend / Prod | HTML/SVG gerado por IA executa no origin pai e captura o token de sessão | Médio (1–2d) |
| **3** | **SSE público abre 1 conexão Redis (`redis.duplicate()`) por espectador** (`publicPresentations.ts:114-168`, `presentationChat.ts:24-26`) | Escala / Infra | Uma única apresentação pública com 100–500 acessos esgota `maxclients` do Redis | Baixo (2–4h) |
| **4** | **Style Proof corrompe decks e queima custo cheio** (`pipeline.ts:522,773,798-802,995,1253`, `postHelper.ts:153-206`) | IA / Produto | Gera 14 slides sem skeleton no proof e sobrescreve a capa aprovada (Slide 0) no resume | Baixo (0.5d) |
| **5** | **Acúmulo de `dataBase64` pós-R2 em chat, Redis, Postgres e `PostVersion`** (`chatAttachments.ts:16-26`, `brain/index.ts:723-733,856-873`, `pipeline.ts:1193`, `postVersions.ts:80-95`) | IA / Custos / DB | Explosão quadrática de tokens no Gemini + inchaço de 20× ~4MB+ no Postgres | Médio (1–2d) |
| **6** | **Bypass de RBAC no Canva Sync + WS sem checar dono/marca + UI `VIEWER`** (`routes/canva.ts:201-264`, `websocket.ts:147-172`, `brain/index.ts:392,495`, `editor/branding/galeria`) | Segurança / RBAC | Qualquer usuário autenticado lê stream/aprova sessão ou sincroniza post alheio | Baixo–Médio (1d) |
| **7** | **Caches e buffers sem limite → OOM garantido** (`imageCache` em `htmlToPptx.ts:255`, `bytesCache` em `customFonts.ts:108`, `deckExport.ts:108-131` ZIP em RAM, `generationTracing.ts:27,56`) | Performance / Infra | Vazamento contínuo de heap e picos de 600MB–1.2GB RAM por exportação grande | Médio (1–2d) |
| **8** | **Banco de produção compartilhado com tabelas LGPD no schema `public` + Zero CI/CD** (`backend/prisma/MIGRATIONS.md:1-19`, `Dockerfile:56`, ausência de `.github/workflows/`) | Prod / Dados | Risco de `db push`/migração apagar tabelas de outro app; deploys sem gate de teste/lint | Médio (1–2d) |
| **9** | **Fallback Unsplash morto (`brandId` UUID vs `brandSlug`) + Retry storm 36× + Streaming sem metering** (`imageResolver.ts:364-382,442`, `htmlDesign.ts:697-718`, `geminiRetry.ts:418-425,676-716`) | IA / Custos | Custo de imagens sem freio, até 36 tentativas por lote e abort/pause não contabilizados no budget | Baixo–Médio (1–2d) |
| **10** | **Pastas quebradas em Mídia (`res?.data` + `useMemo`), `React.memo` do chat anulado e `useStudioWs` race** (`midia/page.tsx:101-187,354-365`, `fabrica/page.tsx:617-624`, `useStudioWs.ts:514-740`) | Frontend / UX | Filtro de pastas inoperante, travamento de digitação no streaming e perda/queda de socket | Baixo–Médio (1–2d) |

### Pontos Fortes Confirmados na Arquitetura Atual

- **Resiliência AIMD e Circuit Breaker (`ai/geminiRetry.ts`, `ai/aiThrottle.ts`):** Separa corretamente 429 (reduz janela de concorrência no mesmo modelo preservando direção de arte), 503/timeout (failover no mesmo tier estético), erro de rede e falta de créditos.
- **Designer Brain Puro e Testável (`designerBrain/`):** Módulos puros (`assemble.ts`, `copyBlocks.ts`, `textStatus.ts`, `finalGate.ts`, `fontNotice.ts`), remoção determinística de blocos `[INTERNO]`/`[NÃO EXIBIR]` e proteção server-side de `content.finalGate`.
- **Coordenação em Tempo Real via Redis Lua (`studio/adviceRedisStore.ts`, `studio/sessionStore.ts`):** Sessões fatiadas (`:meta`, `:messages`, `:design`) e fila de orientações atômicas em Lua evitam condições de corrida entre lotes paralelos.
- **Sanitização e Segurança Avançadas em Pontos-Chave:** Sanitização SVG em worker threads (`piscina` + `AbortSignal.timeout(5000)` em `media/svgSanitize.ts`), SSRF DNS-resolved em `infra/validate.ts:26-90` (`logoTransparency.ts`), OAuth 2.1 PKCE S256 no MCP com interseção dinâmica de `BrandMember` em toda tool call (`mcp/tools/authorization.ts`), projeção JSONB leve em `?view=gallery` (`routes/brands.ts:330-364`), tabela relacional `Slide` e deduplicação SHA-256 em `PostVersion`.

---

## 2. Pilar 1 — Pipeline de IA, Agentes (Designer Brain / Fábrica), MCP e Custos de LLM

### Achados Críticos (P0)

1. **Fluxo Style Proof corrompe decks e queima custo total da geração**
   - **Onde:** `backend/src/agents/pipeline.ts:522, 773, 798-802, 832-833, 995, 1002, 1253`; `backend/src/design/htmlDesign.ts:620`; `backend/src/design/postHelper.ts:153-206`.
   - **Causa raiz:** Em `generateStyleProofOnly`, `pipeline.ts:798-799` fatia `skeleton` para 1 item (`enrichedSkeleton.slice(0, 1)`), mas passa `slideCount: skeleton.length` (ex.: `15`) na linha 773. `generateHtmlDesignBatched` (`htmlDesign.ts:620`) usa `input.slideCount` como `total` e gera 14 slides extras sem esqueleto. No `resumeFromStyleProof`, `design.slides` contém apenas os slides `1..N-1` (sem o Slide 0 aprovado), e `syncPostSlides` (`postHelper.ts:153-182`) grava `slides[0]` na `position: 0`, **sobrescrevendo e destruindo a capa aprovada** e deslocando todos os índices em `-1`.
   - **Recomendação:** Passar `slideCount: 1` no `generateStyleProofOnly` e, ao retomar em `resumeFromStyleProof`, prefixar o Slide 0 já persistido (ou iniciar `syncPostSlides` com offset + merge explícito do slide 0) com `slideCount` total corrigido.

2. **Fallback econômico para Unsplash (`shouldPreferUnsplashForCost`) está morto**
   - **Onde:** `backend/src/media/imageResolver.ts:364-382, 442`.
   - **Causa raiz:** `resolvePhoto` (linha 442) passa `brandId` (UUID) como argumento `explicitBrandSlug`. Na linha 371, `prisma.brand.findUnique({ where: { slug: brandSlug } })` nunca encontra nada (ignorando `ignoreAiCostLimit`), e na linha 377 `getUsage(brandSlug)` consulta a chave Redis `ai:usage:YYYY-MM-DD:brand:<UUID>` enquanto `recordUsage` grava sob `<SLUG>`.
   - **Impacto:** Marcas acima de 80% do orçamento diário continuam disparando imagens geradas por IA ($0.067–$0.30/imagem) em vez de migrar para Unsplash.

3. **Tempestade de retries (até 36×) e engolimento de cancelamento/orçamento em `generateHtmlDesignBatched`**
   - **Onde:** `backend/src/design/htmlDesign.ts:697-718, 767-770, 786-789`; `backend/src/agents/pipeline.ts:747`.
   - **Causa raiz:** `runBatch` envolve `generateWithRetry` em um loop externo `MAX_BATCH_RETRIES = 3` (`htmlDesign.ts:699`) que captura **qualquer** erro — inclusive `'Generation cancelled by user'` (`pipeline.ts:747`), `429` de orçamento esgotado (`aiBudget.ts:300`) e `isCreditsDepleted` (`geminiRetry.ts:159`). No pior caso ocorrem `3 × 2 modelos × 6 tentativas = 36` chamadas por lote, e ao cancelar ou estourar orçamento o batch cai silenciosamente em `buildFallbackSlide()` (`htmlDesign.ts:788`), salvando placeholders corrompidos no deck.

4. **Streaming sem controle real de concorrência nem contabilização de aborts (`generateStreamWithRetry`)**
   - **Onde:** `backend/src/ai/geminiRetry.ts:418-425, 438-441, 676-716, 743-756`.
   - **Causa raiz:** `acquireSlot(model)` é liberado no `finally` de `runWithFallback` (`geminiRetry.ts:423`) assim que os cabeçalhos do stream chegam — **antes do consumo dos chunks**. Já em `meterStream` (`geminiRetry.ts:688-716`), `recordUsage` e `recordStep` ficam após o `for await` sem `try/finally`: quando o usuário clica em *"Pausar e enviar"* (`break` em `brain/index.ts:928`) ou há erro no meio do stream, tokens de entrada e saída parcial **nunca são contabilizados no `aiBudget` nem no `GenerationStep`**.

5. **Acúmulo quadrático de `dataBase64` de anexos em Redis, WebSocket, Postgres e `PostVersion`**
   - **Onde:** `backend/src/studio/chatAttachments.ts:16-26`; `backend/src/agents/brain/index.ts:723-733, 856-873`; `backend/src/studio/chatMessageParts.ts:16-26`; `backend/src/agents/pipeline.ts:1193`; `backend/src/design/postVersions.ts:13, 80-95`.
   - **Causa raiz:** `uploadChatAttachments` sobe o arquivo para o R2 e preenche `a.url`, mas **não remove `a.dataBase64`**. O payload base64 completo fica retido no Redis (`:messages`), é reenviado no evento WS `session:state`, é reenviado integralmente ao `gemini-2.5-pro` em **todo turno seguinte e em cada iteração do loop de 3 ferramentas**, e é persistido em `Post.content.chatHistory` (multiplicado por até 20 snapshots no `PostVersion`).

6. **Controles de segurança OAuth do MCP declarados em `constants.ts`, porém inativos em `store.ts` e `provider.ts`**
   - **Onde:** `backend/src/mcp/auth/constants.ts:23-81` vs `backend/src/mcp/store.ts:293-302, 364-379, 416-428, 470-475` e `backend/src/mcp/auth/provider.ts:234-255`.
   - **Gaps:**
     - **DoS de DCR:** `store.ts:293-302` salva todo cliente `/register` não autenticado com `TTL.client` (180 dias), ignorando `TTL.clientUnused` (24h) e despejo de `DEFAULT_MAX_UNUSED_CLIENTS = 100`. Atingir 500 clientes trava novos registros por 180 dias.
     - **Revogação falso-positiva de refresh token:** `REUSE_LEEWAY_SEC = 15` (`constants.ts:51`) não está implementado em `provider.ts:234-239`. Um retry de rede paralelo do ChatGPT/Claude dispara `consumed.status === 'reused'` e derruba toda a conexão do usuário.
     - **Vida útil infinita e isolamento de log:** `DEFAULT_CONNECTION_MAX_AGE_DAYS = 90`, `DEFAULT_MAX_CONNECTIONS_PER_USER = 10` e `CALL_LOG_MAX_PER_BRAND_USER` não são aplicados (`store.ts:470-475` mistura logs de todos os usuários numa única lista de 500 itens por marca).

### Achados Altos e Médios (P1 / P2)

- **P1 — Gasto desnecessário de LLM + Google Search em todo run (`brandResearch`):** `studio/brandResearch.ts:13-72` (chamado em `agents/pipeline.ts:482`) dispara 2 chamadas LLM (uma com Google Search grounding pago) em **toda** execução, mesmo quando `approvedSkeleton` já foi informado (`pipeline.ts:503` pula `runPlanner`, jogando o resultado fora), ao retomar de Style Proof/Image Approval, ou quando a marca já possui `BrandProfile` salvo. Falta cache em Redis por marca e bypass explícito.
- **P1 — Reenvio repetitivo de Moodboards sem Gemini Context Caching:** `agents/pipeline.ts:733-752` envia até 5 imagens de referência (até 8MB cada) inline em **todo** lote de `generateHtmlDesignBatched`. Em um deck de 30 slides (10 lotes), o mesmo manual/moodboard e ~4.000 tokens de system prompt são reenviados e cobrados 10 vezes.
- **P1 — Padrões caros e `thinkingConfig` sem teto:**
  - `agents/brain/index.ts:198, 900-914` usa `gemini-2.5-pro` + `thinkingBudget: 6000` para toda mensagem trivial sem truncar histórico.
  - `brain/index.ts:1395`, `pipeline.ts:918` e `reviewer/index.ts:85` chamam `gemini-3.1-pro-preview` sem `thinkingConfig: { thinkingBudget: config.geminiThinkingBudget }`, arriscando gasto irrestrito e truncamento `MAX_TOKENS` em JSON.
- **P1 — Loops LLM seriais (latência de minutos) e imagem sem timeout:** `designerBrain/correction.ts:76-96` (até 2 rodadas × N slides seriais no Pro), `brain/index.ts:1403-1438` (`applySlideEdits` serial) e `media/imageResolver.ts:566-626` (até 6 fotos seriais). Além disso, `generatePhotoBuffer` (`imageResolver.ts:274-282`) chama `ai.models.generateContent` diretamente sem `AbortSignal.timeout`, sem throttle e sem retry — uma chamada travada congela o worker BullMQ.
- **P1 — Orçamento apenas em tokens (distorção de até 1.200×) e imprecisões de custo:** `ai/aiBudget.ts:290-321` limita apenas soma bruta de tokens (`$0.50` em 5M de `flash-lite` input vs `$600` em 5M de `pro-image` output) e possui corrida TOCTOU em lotes paralelos. O cálculo de preço (`config.ts:23-38`, `generationCost.ts:147-150`) não modela faixa `>200k` contexto (2×), `cachedContentTokenCount` nem cobrança por consulta de grounding, e `geminiRetry.ts:624` atribui `role` por reverse-lookup em `config.models` (erra em fallbacks ou quando modelos coincidem).
- **P1 — Corrida `recordStep` vs `closeRun` e vazamento no Tracing:** `ai/generationTracing.ts:160-209` dispara `recordStep` sem `await` enquanto `closeRun` agrega imediatamente `prisma.generationStep` (subestimando totais do run); `ensureRun()` cria runs implícitos concorrentes nunca fechados, vazando `stepSequences` (`linha 56`) e `postsConhecidos` (`linha 27`), além de `extractPromptText` (`geminiRetry.ts:565-580`) serializar até 100KB de JSON com base64 em prompts não-array.
- **P1 — Desvios no Brain e Autorização:** `applySlideEdits` (`brain/index.ts:1412-1424`) edita slides ignorando `loadBrainLayersStrict` e `ownFonts`; `brain/prompts.ts:18-65, 80-98` injeta instruções legadas diretamente contraditas por `DESIGNER_BRAIN_CHAT_NOTE` logo abaixo (~1.200 tokens perdidos/turno); `mcp/auth/consent.ts:206` valida `WRITE_SCOPE` para editores mas esquece `BRAND_SCOPE` (`designer.brand`).
- **P2 — Bugs pontuais:** `textCheck.ts:81` + `correction.ts:87` truncam `missing`/`extra` com `.slice(0, 12)` antes de calcular o peso (correção que reduz 20→13 palavras é descartada pois `12 < 12` é falso); `decodeTextAttachment` (`brain/index.ts:206`) é código inalcançável porque `normalizeAttachments` (`linha 347`) aceita só `image/*` e `application/pdf`; `agent:tool_result` (`brain/index.ts:1009`) emite sempre `ok: true` mesmo quando `executeSkill` retorna `success: false`; `MODEL_TIERS.rapido` (`geminiRetry.ts:31`) prioriza `gemini-3.5-flash` (que leva ~70s por thinking padrão segundo `config.ts:126`) antes de timeout de 25s; `generateWithRetry` (`geminiRetry.ts:616`) e `acquireSlot` (`aiThrottle.ts:88`) ignoram `abortSignal`.

---

## 3. Pilar 2 — Performance, Escala, Redis/BullMQ, Puppeteer e Banco (Prisma/Postgres)

### Achados Críticos (P0)

1. **SSE público abre 1 conexão Redis dedicada (`redis.duplicate()`) por visitante**
   - **Onde:** `backend/src/routes/publicPresentations.ts:114-168`; `backend/src/export/presentationChat.ts:24-26`.
   - **Risco:** Endpoint sem rate limit. 200 espectadores assistindo à mesma apresentação criam 200 conexões TCP simultâneas no Redis e derrubam `maxclients`. Desconexões antes de resolver `subClient.subscribe()` também vazam o `heartbeat` e o cliente.
   - **Correção:** Multiplexar `presentation:chat:*` no `EventBus` único (`infra/eventBus.ts`), aplicar rate limit por IP e teto de conexões por `slug`.

2. **Caches em memória sem eviction (vazamento contínuo até OOM)**
   - **Onde:** `backend/src/export/htmlToPptx.ts:255-278` (`imageCache` guarda buffers base64 completos para sempre); `backend/src/brand/customFonts.ts:108, 126-142` (`bytesCache` guarda buffers de fontes de até 8MB para sempre, exposto em `/api/public/fonts/:assetId` sem rate limit); `backend/src/ai/generationTracing.ts:27, 56` (`postsConhecidos` e `stepSequences`).

3. **Buffering integral de exportações e uploads em RAM + falta de proteção contra Zip-Bomb**
   - **Onde:** `backend/src/export/deckExport.ts:108-131` (`exportarZip` acumula `pedacos: Buffer[]` + `Buffer.concat`, consumindo 600MB–1.2GB RAM em um deck de 200 slides); `backend/src/export/htmlToPptx.ts:321-426` + `htmlRaster.ts:121-128` (`scanshot` serializa PNG→base64→JSON→Buffer→base64 em RAM); `backend/src/routes/brands.ts:42-43` (`multer.memoryStorage` aceita até `15×25MB = 375MB`/req); `backend/src/brand/brandbookIngestion.ts:182-204` (`AdmZip` sem limite de entradas nem de bytes descomprimidos); `backend/src/routes/asana.ts:214-236` (proxy sem teto de tamanho inclusive para vídeos).

4. **Bypass de RBAC nas rotas de Sync do Canva + WebSocket sem verificação de sessão/marca**
   - **Onde:** `backend/src/routes/canva.ts:201-264` (`/sync/:postId/fetch` e `/toggle` fazem `prisma.post.findUnique` sem `brandMemberFilter`/`requireBrandRole`); `backend/src/infra/websocket.ts:147-172` (valida apenas se o JWT é autêntico e inscreve o socket em qualquer `sessionId`, expondo prompts/designs de outras marcas); `backend/src/agents/brain/index.ts:392, 495` (`review:approve` e `mode:set` não verificam `session.userId !== userId`).

5. **Full-table scans JSONB em `Post.content->>'sessionId'`**
   - **Onde:** `backend/src/agents/brain/index.ts:453, 590, 1340`; `backend/prisma/schema.prisma:237-273`.
   - **Risco:** As 3 consultas quentes varrem e descomprimem TOAST de toda a tabela `"Post"` por não existir coluna indexada ou índice funcional em `sessionId`.

6. **Envenenamento do Cluster Puppeteer e superestimativa de RAM em container**
   - **Onde:** `backend/src/export/htmlRaster.ts:44-53, 55-184`; `backend/src/server.ts:60-69`; `backend/src/worker.ts:39-46`.
   - **Risco:** Se `Cluster.launch()` falhar uma vez, `clusterPromise` fica rejeitada para sempre até reiniciar o container; `os.totalmem()` lê a memória do **host físico** em Docker/Kubernetes em vez do cgroup, alocando até 4 contextos Chromium (~1.4GB+) em containers menores; `closeBrowser()` registra listener próprio de `SIGTERM` que compete com `process.exit(0)` e deixa zumbis.

### Achados Altos e Médios (P1 / P2)

- **P1 — `pg.Pool` sem `error` handler e shutdown incompleto:** `backend/src/infra/prisma.ts:10` cria `pg.Pool` sem `max`, `idleTimeoutMillis`, `connectionTimeoutMillis` nem `pool.on('error', ...)` — em `node-postgres`, queda de conexão ociosa emite evento `error` não tratado e derruba o processo Node.js. `prisma.$disconnect()` também não é chamado no shutdown.
- **P1 — N+1 e DOMPurify síncrono na thread principal:** `design/postHelper.ts:129-207` (`syncPostSlides`) executa `N` updates sequenciais fora de transação (mesmo sem mudanças) rodando `JSDOM` + `DOMPurify` síncronos na API, e `mergeSlidesIntoPost` (`linha 46`) faz `JSON.parse(JSON.stringify(post))` em blobs multi-MB.
- **P1 — BullMQ e `redis.ts`:** `infra/queue.ts:30-144` abre 8 conexões Redis dedicadas por processo combinado sem fechá-las em `closeQueue()`; workers não definem `lockDuration: 120_000` (stalls >30s reexecutam exports do Canva); `generation:cancel` (`brain/index.ts:532`) tenta `job.remove()` em job ativo; `infra/redis.ts:13` desiste de reconectar após `times > 20` (`return null`), matando sessões até restart.
- **P1 — Ausência de paginação e over-fetching:** `GET /api/brands/:slug/posts`, `GET /api/brands/:slug/assets` (`assets.ts:33-45`) e `GET /api/brands` (`brands.ts:203-253`) não têm `take`/cursor; `mcp/tools/listDesigns.ts:41-46` lê `content` inteiro de 50 posts só para testar `Boolean(r.content?.mcp)`; `posts.ts:230,282` lêem todos os slides para rotas de 1 slide.
- **P1 — Bloqueios de escala horizontal:** `agents/brain/turnRegistry.ts:17` é em memória (impede abortar turnos se WS e HTTP baterem em réplicas distintas); `websocket.ts` não possui ping/pong heartbeat e assina `session:*` globalmente; `withSessionLock` (`sessionStore.ts:261-283`) é fail-open se o lock expirar em 3s; `consumeRateLimit` (`middleware/rateLimit.ts:28-31`) faz `INCR` + `EXPIRE` não atômicos (risco de lockout permanente se cair entre os comandos).
- **P1 — Índices faltantes e redundantes (`prisma/schema.prisma`):**
  - *Faltam:* `Slide @@unique([postId, position])`, `Post.sessionId`, `Post([brandId, createdAt])`, `Post([brandId, updatedAt])`, `Post([brandId, publishedAt])`, `Post([status, updatedAt])` (varredura de zumbis), `Asset([brandId, createdAt])`, `Asset([brandId, url])`, índice GIN em `Asset.tags`, `Folder([brandId, type])`, `Folder([parentId])`, `Notification([userId, createdAt/read])` e `GenerationRun([status, startedAt])`.
  - *Redundantes (remover):* `Post.publicSlug` (duplica `@unique`), `User.googleId` (duplica `@unique`) e `AccessRequest([userId])` (coberto por `@@unique([userId, brandId])`).
- **P2:** `snapshotPost` (`postVersions.ts:42-78`) carrega, faz merge e calcula SHA-256 de megabytes **antes** de verificar o debounce de 5 minutos; `GET /posts/:id/export` renderiza síncrono na API sem rate limit; `DELETE /brands/:slug` não apaga ativos no R2 de collabs filhas em cascata; `ensureInternalTeamMemberships()` carrega produto cartesiano `O(U×B)` em memória; `assertNoCycle` (`routes/folders.ts:52-69`) não tem teto de profundidade; `memoryStore.ts` grava chaves sem TTL ou validação de tamanho; `assetCapture.ts:15` não casa `image/svg+xml` e fixa `1024×1024`.

---

## 4. Pilar 3 — Frontend (Next.js 16 / React 19, UX, Estado, Acessibilidade e Lint)

### Achados Críticos (P0)

1. **XSS em preview de IA com acesso direto ao JWT em `localStorage`**
   - **Onde:** `frontend/src/components/studio/RealtimePreview.tsx:52, 75-85` (ativo em `fabrica/page.tsx:955`), `frontend/src/components/design-document/HtmlSlideRenderer.tsx:38-44, 202-208`, `frontend/src/app/[marca]/editor/[postId]/page.tsx:126-135`, `frontend/src/lib/api/authSession.ts:8-12`.
   - **Causa raiz:** `RealtimePreview` injeta HTML bruto em streaming via `doc.body.innerHTML = partialHtml` dentro de um `<iframe>` **sem atributo `sandbox`**. No editor, `HtmlSlideRenderer` usa `sandbox="allow-scripts allow-same-origin"` quando `inspectorMode` está ativo — combinação que anula o sandbox na especificação HTML e torna trivial o bypass da sanitização por regex (ex.: `</style><img/src=x/onerror=...>`) para roubar `auth_token` de `localStorage` e o cookie não-`HttpOnly`. Além disso, `editor/[postId]` escuta `message` sem validar `e.source`.

2. **Pastas quebradas na Biblioteca de Mídia**
   - **Onde:** `frontend/src/app/[marca]/configuracoes/midia/page.tsx:101-102, 133-135, 151-154, 183-187, 354-365`.
   - **Bugs reais:** (a) `api/client.ts:121-123` já faz unwrap automático de `response.data`, mas `midia/page.tsx` acessa `res?.data` nas 4 chamadas de pastas (resultando sempre em `undefined`/`[]`); (b) `filteredAssets` em `useMemo` filtra por `activeFolder`, mas omite `activeFolder` do array de dependências `[assets, filterSource, filterTag]` — clicar em pastas não atualiza os arquivos exibidos.

3. **`React.memo` de `ChatMessageRow` anulado a cada token de streaming**
   - **Onde:** `frontend/src/app/[marca]/fabrica/page.tsx:613-625`; `frontend/src/components/studio/ChatMessageRow.tsx:3-16, 212`; `frontend/src/hooks/useStudioWs.ts:187-227, 792`.
   - **Impacto:** `fabrica/page.tsx` passa arrow functions inline para `onApproveImage` e `onRegenerateImage` dentro do `.map()` de mensagens, invalidando o `memo` em **todas** as mensagens a cada token (30–60×/s) e a cada tecla digitada no input, disparando re-parse `O(mensagens)` do `ReactMarkdown`. Somado a `setMsgs` sem batching por `requestAnimationFrame` em `useStudioWs.ts`.

4. **Condições de corrida e quedas silenciosas no WebSocket (`useStudioWs.ts`)**
   - **Onde:** `frontend/src/hooks/useStudioWs.ts:514-676, 727-740`.
   - **Bugs:** `connectWs` fecha o socket antigo sem verificar `wsRef.current === socket` dentro do `onclose` (o socket antigo dispara reconexão e derruba a nova conexão); `send()` falha silenciosamente offline após o estado já ter adicionado a mensagem otimista e ligado `isStreaming(true)`; loop infinito de reconexão a cada 1.5–3s mesmo em erro definitivo de auth/sessão (4001/4404); `resetSession` sem `AbortController` e usando `fetch` fora de `api/client.ts`.

5. **Lacunas de RBAC na interface (`VIEWER` vê botões proibidos)**
   - **Onde:** `frontend/src/app/[marca]/editor/[postId]/page.tsx` e `frontend/src/app/[marca]/configuracoes/branding/page.tsx` não consomem `useBrandPermissions()`; `frontend/src/app/[marca]/galeria/page.tsx:817, 916, 971, 1064-1071` omite `canEdit` nas ações de lista (Renomear/Excluir) e mantém `draggable` ativo.

6. **Lint quebrado: 37 erros e 68 warnings (`npx eslint .`)**
   - **Detalhamento:** **32 erros** de `react-hooks/set-state-in-effect` (React 19), **4 erros** de `react/no-unescaped-entities` (`configuracoes/agent/page.tsx:217` ×2, `BrandbookUploaderModal.tsx:285` ×2), **1 erro** de `react-hooks/immutability` (`app/projetos/page.tsx:17`), além de 35 warnings de variáveis não usadas, 22 `@next/next/no-img-element` e 8 `exhaustive-deps`. Viola a regra de qualidade do `GEMINI.md`.

### Achados Altos e Médios (P1 / P2)

- **P1 — SPA 100% client-side, cascatas de rede e ausência de cache:** 32 de 36 páginas usam `'use client'` (as outras 4 são apenas `redirect()`). Navegar numa marca dispara **`GET /brands/:slug` 3× em paralelo** (`Sidebar.tsx`, `BrandPermissionsProvider`, e cada página), além de 2× `GET /settings/:slug/config`. Hooks usam `deferLoad` (`setTimeout(fn, 0)`) sem `AbortController` (risco de corrida ao trocar de marca). Rotas públicas/estáticas como `/apresentacao/[slug]` e `/extras/docs/[slug]` perdem SSR, SEO/OpenGraph e LCP por rodarem inteiramente no cliente.
- **P1 — Páginas monolíticas e duplicação restante:** `fabrica/page.tsx` (1.095 linhas + `useStudioWs.ts` com 803 linhas e 17 `useState`), `[marca]/galeria/page.tsx` (1.080 linhas, `filteredPosts` sem `useMemo`), `branding/page.tsx` (764 linhas, bug de `isDirty` em `applyLogoSuggestions` linha 313, e carregamento de Google Fonts a **cada tecla digitada** na linha 578) e `midia/page.tsx` (749 linhas replicando árvore/DnD de pastas da galeria).
- **P1 — Explosão de iframes nos modais:** `PreviewModal.tsx:98-105` e `CanvaExportModal.tsx:60-67` renderizam **todos os slides simultaneamente** como iframes e recriam `{ ...htmlContent, slides: [slide] }` inline, recarregando todos os iframes ao clicar em qualquer checkbox do painel; `galeria` usa `unoptimized` no `<Image>` e há 35 `<img>` crus sem otimização/lazy-loading.
- **P1 — Acessibilidade (WCAG 2.1 AA):** Apenas `UnpublishDialog` implementa `Escape`, focus trap e ARIA completo; 9+ outros modais (`PreviewModal`, `CanvaExportModal`, `FolderModal`, `ChatHistoryModal`, `BrandbookUploaderModal`, `ConnectorPopupShell`, `NewCollabModal`, etc.) não têm focus trap nem fecham com `Escape`; 19 `<div>` clicáveis sem suporte a teclado; `PresentationViewer.tsx:245-256` captura `Space` e `f` enquanto o espectador digita no chat; `<main>` duplicados dentro de `AppShell`; `--color-brand-fill` (`#ea580c`) no branco tem contraste `3.56:1` (< `4.5:1`).
- **P1 — Ausência de Error Boundaries e bug de SSE em origem separada:** Zero `error.tsx`/`global-error.tsx`/`not-found.tsx` em `src/app/`. `PresentationViewer.tsx:148` usa `new EventSource('/api/...')` relativo (sem `API_BASE` nem rewrite no `next.config.ts`), quebrando sempre que frontend e backend rodam em origens/portas distintas.
- **P2:** `api/client.ts` (`304` retornando `[]`, `uploadFile` sem tratamento de 401 e `data?.data`), mismatch de hidratação (`navigator.platform` em `editor/[postId]/page.tsx:478`), timer de `Toast` reiniciado por `onClose` instável, `NotificationBell` fazendo polling com aba oculta, 15+ `alert()`/`confirm()` nativos, 409 `style={{ ... }}`, middleware validando só presença de cookie (sem expiração) e zero testes de componente/hook (`@testing-library/react`).

---

## 5. Pilar 4 — Prontidão para Produção, Segurança & DevOps

### Achados Críticos (P0)

1. **`POST /api/auth/register` público concede acesso `EDITOR` a TODAS as marcas internas**
   - **Onde:** `backend/src/routes/auth.ts:47-74`; `backend/src/auth/internalTeam.ts:17-40`.
   - **Gravidade máxima:** Diferente do login Google (que exige `GOOGLE_ALLOWED_EMAILS` nas linhas 350–364), o endpoint `/api/auth/register` é público, não exige convite nem restrição de domínio e executa `ensureInternalTeamMemberships()`, criando vínculo `EDITOR` para o recém-chegado em **todas as marcas do banco** e emitindo JWT de 7 dias — contradizendo diretamente o `GEMINI.md` (*"Não é um SaaS... sem fluxos de self-service"*).

2. **Sessão vulnerável em `localStorage` + vazamento de JWT na URL do OAuth**
   - **Onde:** `frontend/src/lib/api/authSession.ts:8-12`; `backend/src/routes/auth.ts:397`.
   - **Causa raiz:** JWT de 7 dias fica acessível via JS (`localStorage` + cookie sem `HttpOnly`/`Secure`), e o callback do Google OAuth envia o token em query string (`?token=...`), ficando em histórico do navegador, logs de proxy e cabeçalhos `Referer`.

3. **Zero pipeline de CI/CD**
   - Não existe `.github/workflows/` ou automação de PR/merge validando lint, testes (Vitest), build (`tsc`/`next build`), `prisma validate` ou vulnerabilidades de dependências (`pnpm audit`) antes do deploy.

4. **Banco de produção compartilhado no schema `public` com outra aplicação + host exposto + `migrate deploy` no boot**
   - **Onde:** `backend/prisma/MIGRATIONS.md:1-19, 50-57`; `backend/Dockerfile:56`.
   - **Riscos:** `assinatura_designer` divide o schema `public` com outro app (`Gabriela-apresentação`, incluindo `diagnostic_responses` e tabelas LGPD `data_deletion_requests`), impedindo ferramentas padrão do Prisma sem risco de queda; o host/porta de produção (`easypanel.landcriativa.com:9000`) está versionado no Git; e o container executa `prisma migrate deploy` no `CMD` a cada inicialização (corrida entre réplicas/workers e loop de crash).

### Achados Altos e Médios (P1 / P2)

- **P1 — `backend/Dockerfile` inchado, rodando como `root`, com sinal `SIGTERM` quebrado e sem `HEALTHCHECK`:**
  - Build single-stage com `pnpm install --prod=false` (embarca `src/`, Vitest, ESLint, TypeScript, `tsx`, além de `playwright` **e** `puppeteer` juntos);
  - Executa como `root` enquanto Chromium roda com `--no-sandbox`;
  - `CMD ["sh", "-c", "... && node dist/server.js"]` mantém `/bin/sh` como PID 1 sem `exec`/`tini`, comprometendo o encaminhamento de `SIGTERM`;
  - Sem `HEALTHCHECK` e com `docker-compose.yml` contendo apenas Postgres (`postgres:postgres`, sem Redis/serviços).
- **P1 — Graceful Shutdown e Probes incompletos:** `server.ts:60-71` e `worker.ts:39-48` não aguardam `server.close()`, descartam a instância `WebSocketServer`, não chamam `prisma.$disconnect()`/`pool.end()`, não têm timeout de saída forçada e não registram `unhandledRejection`/`uncaughtException`. `/api/health` (`routes/health.ts:5-11`) sempre devolve `200` sem testar Postgres ou Redis.
- **P1 — Lacunas de SSRF além de `logoTransparency.ts`:** `htmlRaster.ts:105` executa HTML no Puppeteer sem `setRequestInterception` bloqueando IPs privados/metadata (`169.254.169.254`, localhost, rede Docker interna); `htmlToPptx.ts:264`, `imageResolver.ts:84` e `logoEnrich.ts:39` fazem `fetch()` sem `isPublicHttpUrlResolved`; `infra/url.ts:15-19` confia em `x-forwarded-host` sem allowlist.
- **P1 — Ausência de Security Headers (Frontend), Body Limit global de 25MB e Vazamento de Erro 500:** `frontend/next.config.ts` e `vercel.json` não definem CSP, HSTS, `X-Frame-Options`, `X-Content-Type-Options` nem `Referrer-Policy`. No backend, `app.ts:60` aplica `express.json({ limit: '25mb' })` globalmente até em rotas de login/públicas; `middleware/errorHandler.ts:16-27` usa `console.error` e devolve `err.message` cru em erros 500; e `oauth_login_state` (`auth.ts:270`) não tem flag `Secure`, além de `parseCookies` (`auth.ts:243`) chamar `decodeURIComponent` sem `try/catch`.
- **P1 — Zero observabilidade externa:** Sem Sentry (frontend/backend), sem métricas Prometheus/OpenTelemetry (latência p95, fila BullMQ, pool Chromium/PG) e **49 chamadas `console.*` cruas** em 17 arquivos do backend fora do `logger.ts`.
- **P2:** `.gitignore` na raiz possui corrupção UTF-16LE e **não ignora `.env`** (risco real de commit acidental do `.env` presente na raiz); `infra/tokenCrypto.ts:10-17` executa `crypto.pbkdf2Sync(..., 100_000)` síncrono em toda chamada sem cache de chave e cai em `JWT_SECRET` quando `CANVA_TOKEN_ENCRYPTION_KEY` falta; JWTs de 7 dias não possuem `jti`/revogação; 3 `pnpm-lock.yaml` separados sem workspace unificado na raiz.

---

## 6. Roadmap Estratégico de Consultoria (Impacto × Esforço)

### Sprint 0 — Estancamento Imediato (Semana 1 · 3–5 dias)
*Objetivo: fechar brechas críticas de segurança, perda de dados e bugs visíveis em produção.*

1. **Fechar auto-registro público (`routes/auth.ts`):** bloquear `/api/auth/register` aberto em produção (somente convite `/auth/invite/:token/accept` ou e-mail em `GOOGLE_ALLOWED_EMAILS`).
2. **Corrigir XSS no preview/editor (`RealtimePreview.tsx`, `HtmlSlideRenderer.tsx`, `editor/[postId]/page.tsx`):** usar `srcDoc` + `sandbox=""` no `RealtimePreview`, remover `allow-same-origin` do `HtmlSlideRenderer`, sanitizar HTML com `DOMPurify` e validar `e.source` no `postMessage`.
3. **Multiplexar SSE público via `EventBus` (`publicPresentations.ts`, `presentationChat.ts`):** eliminar `redis.duplicate()` por espectador + adicionar rate limit por IP.
4. **Corrigir RBAC no Canva Sync e WS (`routes/canva.ts:201-264`, `websocket.ts:147-172`, `brain/index.ts:392,495`, UI `editor`/`branding`/`galeria`).**
5. **Corrigir Style Proof + Fallback Unsplash + `midia/page.tsx` + `PresentationViewer`:**
   - `slideCount: 1` no proof + preservar Slide 0 no resume (`pipeline.ts`, `postHelper.ts`);
   - Passar `brandSlug` para `shouldPreferUnsplashForCost` (`imageResolver.ts:442`);
   - Remover `res?.data` duplicado e incluir `activeFolder` no `useMemo` de `midia/page.tsx`;
   - Ignorar `INPUT`/`TEXTAREA` nos atalhos de teclado e usar `${API_BASE}` no `EventSource` de `PresentationViewer.tsx`.
6. **Corrigir `.gitignore` na raiz (UTF-8 limpo ignorando `.env*`!) e criar `.github/workflows/ci.yml`** rodando lint, build e testes (backend + frontend).

### Sprint 1 — Estabilidade, Corte de Custo de IA e Escala Base (Semanas 2–3)
*Objetivo: cortar 40–70% do desperdício de tokens, impedir OOM/travamentos e estabilizar banco/infra.*

1. **Cortar bloat de base64 e retries de IA:** remover `dataBase64` de `ChatAttachment` assim que `a.url` for gravada no R2 (`chatAttachments.ts`, `brain/index.ts`, `pipeline.ts`, `postVersions.ts`); impedir `runBatch` (`htmlDesign.ts`) de retentar cancelamento/429/sem-crédito; segurar slot de `aiThrottle` até fim do stream e contabilizar aborts no `try/finally` de `meterStream` (`geminiRetry.ts`).
2. **Pular `brandResearch` redundante + aplicar regras MCP (`constants.ts`):** cachear pesquisa em Redis e pular quando já houver `approvedSkeleton`/`BrandProfile`; implementar `clientUnused`, `REUSE_LEEWAY_SEC = 15`, idade máxima 90d, isolamento do log em `mcp/store.ts` e `BRAND_SCOPE` em `consent.ts`.
3. **Hardening de memória, PG Pool e Puppeteer:** substituir `imageCache` por cache por exportação, limitar `bytesCache` com LRU, resetar `clusterPromise` em falha, usar limite cgroup em `htmlRaster.ts`, adicionar `pool.on('error')` + timeouts em `prisma.ts`, remover corte `times > 20` em `redis.ts`, unificar graceful shutdown com `tini` + `Dockerfile` multi-stage não-`root` + `/api/health/ready`.
4. **Migração de índices e isolamento do Postgres:** mover tabelas de outros apps para fora do schema `public` (ou outro DB), remover host de prod de `MIGRATIONS.md`, criar índices (`Post.sessionId`, `Slide @@unique([postId, position])`, compostos de `Post`/`Asset`/`Folder`/`Notification`) e apagar os 3 redundantes.
5. **Streaming fluído no Chat:** memorizar callbacks de `ChatMessageRow` + batch `rAF` em `useStudioWs` + corrigir race condition no `onclose`.

### Sprint 2 — Arquitetura Moderna, Observabilidade e Acessibilidade (Semanas 4–5)
*Objetivo: visibilidade em produção, cookies `HttpOnly`, lint zerado e fluxo de custos reais.*

1. **Autenticação `HttpOnly` + Segurança de Rede:** migrar sessão para cookies `HttpOnly; Secure; SameSite=Lax`, trocar `?token=` no Google OAuth por código de uso único (como no MCP), adicionar security headers em `next.config.ts`, `setRequestInterception` contra SSRF no Puppeteer e cache da chave PBKDF2 em `tokenCrypto.ts`.
2. **Observabilidade:** integrar Sentry (backend + frontend), métricas Prometheus/OTel e migrar os 49 `console.*` (começando por `errorHandler.ts`) para `logger.ts`.
3. **Otimização de IA e Streaming de Exportação:** teto de orçamento em **USD** + modelo de preços com >200k/cache/grounding; `thinkingConfig` no `editHtmlSlide`/`reviewer`; Gemini Context Caching para moodboards; paralelizar `correctTextDivergences`/`applySlideEdits`/fotos com concorrência 2–3 e `AbortSignal.timeout`; streaming de ZIP para R2 (`@aws-sdk/lib-storage`) e proteção contra zip-bomb.
4. **Frontend Cache, Lint Zero e WCAG:** adotar `@tanstack/react-query` + `BrandContext` no `[marca]/layout.tsx` (eliminando 3× `/brands/:slug` e `deferLoad`), zerar os 37 erros de ESLint, criar `<Modal>` acessível único, adicionar `error.tsx`/`not-found.tsx` e otimizar imagens com `next/image`.

### Sprint 3 — Escala Horizontal e Refinamento (Semanas 6+)
*Objetivo: múltiplas réplicas sem afinidade frágil e páginas modulares.*

1. Decompor páginas monolíticas (`fabrica`, `galeria`, `branding`, `midia`) e extrair componente compartilhado `FolderTree`; converter `/apresentacao/[slug]` e `/extras/docs/[slug]` para Server Components com `generateMetadata`.
2. Coordenar abort de turnos de IA via `EventBus` entre réplicas, otimizar `syncPostSlides` (diff + `$transaction`), criar job periódico de retenção para `GenerationRun`/`GenerationStep` (>60–90 dias) e adicionar testes de componente/hook (`@testing-library/react`).
