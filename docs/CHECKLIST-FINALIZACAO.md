# Checklist Completa de Finalização do Designer Assinatura

> **Este guia foi escrito sem "tecniquês".**  
> Cada caixa `[ ]` abaixo é uma tarefa concreta que precisa ficar pronta antes de dizer que o sistema está **100% finalizado, seguro, barato de rodar e pronto para produção**.  
> Siga na ordem dos blocos (**0 → 7**). Não pule o Bloco 0 nem o Bloco 1.

---

## Como usar esta lista (3 regras de ouro)

1. **Faça um bloco de cada vez, de cima para baixo.** Os blocos estão em ordem de urgência: primeiro o que protege senhas e dinheiro, depois o que conserta bugs visíveis, depois o que deixa rápido e fácil de manter.
2. **Só marque `[x]` depois de rodar o "Como conferir".** Não marque de cabeça.
3. **Se você for passar tarefas para uma IA ou outro dev**, copie 1 ou 2 caixas por vez junto com os caminhos dos arquivos citados — tudo aqui já aponta o lugar exato do problema.

---

## Bloco 0 — Urgente HOJE (antes de qualquer `git commit`)

> **Por que parar tudo para fazer isto primeiro?** Hoje há risco real de subir sua senha/chaves (`.env`) para o GitHub sem querer e o endereço do servidor do banco de produção já está escrito dentro da documentação.

- [x] **0.1 — Consertar o `.gitignore` para nunca enviar o `.env` para o GitHub**
  - **Qual é o perigo na vida real:** O arquivo `.env` está solto na raiz do projeto, e o `.gitignore` da raiz está corrompido (com codificação errada) e não bloqueia `.env`. Se alguém rodar `git add .` e `git push`, todas as chaves do Gemini, banco e Canva vão parar no GitHub.
  - **O que fazer:** Recriar o arquivo `.gitignore` da raiz em UTF-8 normal adicionando as linhas `.env`, `.env.*` e `!.env.example`.
  - **Onde mexer:** `.gitignore` (na raiz do projeto).
  - **Como conferir:** Rodar `git status` no terminal e confirmar que `.env` **sumiu** da lista de arquivos pendentes.

- [ ] **0.2 — Apagar o endereço do banco de produção de dentro da documentação**
  - **Qual é o perigo na vida real:** Qualquer pessoa com acesso ao repositório consegue ler o servidor e a porta do banco de produção (`easypanel.landcriativa.com:9000`).
  - **O que fazer:** Trocar o endereço real no manual de migrações por um exemplo genérico (`<HOST_DO_BANCO>:<PORTA>`).
  - **Onde mexer:** `backend/prisma/MIGRATIONS.md`.
  - **Como conferir:** Buscar por `easypanel` no projeto inteiro e dar zero resultados.

---

## Bloco 1 — Trancas de segurança obrigatórias (ninguém invade nem rouba dados)

> Se pular este bloco, qualquer desconhecido na internet pode criar conta, mexer nas marcas da empresa ou roubar o acesso de alguém logado.

- [x] **1.1 — Fechar o cadastro livre de novas contas (`POST /api/auth/register`)**
  - **Qual é o perigo na vida real:** Hoje a porta de "criar conta" é aberta para qualquer pessoa na internet. Assim que alguém se cadastra lá, o sistema coloca essa pessoa automaticamente como **EDITORA de todas as marcas da empresa**, podendo editar, apagar, exportar artes e gastar seus créditos do Gemini. Isso também viola a regra do projeto de ser uma ferramenta interna, sem cadastro livre.
  - **O que fazer:** Bloquear o `/api/auth/register` aberto em produção. Quem entrar no sistema só deve entrar por **convite** (`/convite/[token]`) ou pelo Google Login com e-mail autorizado na lista `GOOGLE_ALLOWED_EMAILS`.
  - **Onde mexer:** `backend/src/routes/auth.ts` (linhas 47–74) e `backend/src/auth/internalTeam.ts`.
  - **Como conferir:** Tentar chamar `POST /api/auth/register` com um e-mail qualquer e confirmar que ele responde bloqueado (`403`), enquanto convite (`/auth/invite/:token/accept`) continua funcionando.

- [x] **1.2 — Trancar a visualização de HTML para a IA não conseguir "roubar a sessão"**
  - **Qual é o perigo na vida real:** O navegador mostra os slides gerados pela IA dentro de uma janela (`iframe`). Na prévia ao vivo da Fábrica (`RealtimePreview`), essa janela não tem nenhuma tranca (`sandbox`), e no Editor (`HtmlSlideRenderer`) as duas trancas juntas (`allow-scripts allow-same-origin`) se anulam. Se algum HTML/SVG tiver código malicioso, ele lê a chave de login guardada no navegador (`localStorage`).
  - **O que fazer:**
    1. No `RealtimePreview`, trocar a escrita direta no HTML por `srcDoc` com `sandbox=""` (trancado total).
    2. No `HtmlSlideRenderer`, tirar `allow-same-origin` e deixar só `sandbox="allow-scripts"`, usando `DOMPurify` de verdade em vez de filtro simples de texto.
    3. No editor, conferir quem mandou a mensagem (`e.source`) antes de aceitar clique de elemento selecionado.
  - **Onde mexer:** `frontend/src/components/studio/RealtimePreview.tsx`, `frontend/src/components/design-document/HtmlSlideRenderer.tsx` e `frontend/src/app/[marca]/editor/[postId]/page.tsx`.
  - **Como conferir:** Abrir a Fábrica e o Editor, clicar nos elementos do slide para editar texto/foto normalmente, e confirmar no inspetor do navegador que nenhum `iframe` tem `allow-same-origin` junto com `allow-scripts`.

- [ ] **1.3 — Impedir que usuário veja ou mexa em marca/arte que não é dele (RBAC)**
  - **Qual é o perigo na vida real:** Quatro portas ficaram destrancadas:
    1. Duas rotas de sincronização com o Canva não conferem se o usuário pertence àquela marca.
    2. O WebSocket da Fábrica entrega o que a IA está escrevendo para qualquer pessoa logada que souber o código da sessão, e duas ações (`review:approve` e `mode:set`) não conferem se quem clicou é o dono da sessão.
    3. No frontend, um usuário que só pode **ver** (`VIEWER`) ainda vê botões de editar/apagar/arrastar no Editor, no Branding e na lista da Galeria (clica, tenta, e só depois toma erro do servidor).
  - **O que fazer:**
    1. Colocar a checagem `brandMemberFilter` nas rotas do Canva.
    2. No WebSocket, conferir no Redis se o usuário conectado é dono da sessão (ou membro da marca) e checar dono em `review:approve` e `mode:set`.
    3. Usar `useBrandPermissions()` no Editor, no Branding e na lista/arrastar da Galeria para esconder/desabilitar ações de quem é `VIEWER`.
  - **Onde mexer:** `backend/src/routes/canva.ts` (linhas 201–264), `backend/src/infra/websocket.ts` (linhas 147–172), `backend/src/agents/brain/index.ts` (linhas 392, 495), `frontend/src/app/[marca]/editor/[postId]/page.tsx`, `frontend/src/app/[marca]/configuracoes/branding/page.tsx` e `frontend/src/app/[marca]/galeria/page.tsx`.
  - **Como conferir:** Logar com uma conta `VIEWER`: não pode aparecer botão de edição/exclusão, e tentar chamar o Canva Sync ou WebSocket de outra marca precisa dar bloqueio (`403` / recusa).

- [ ] **1.4 — Tirar a chave de login da barra de endereço (URL) e guardar em cookie seguro (`HttpOnly`)**
  - **Qual é o perigo na vida real:** Depois do login com Google, o sistema manda o passe de 7 dias direto no endereço do navegador (`?token=...`), onde ele fica gravado no histórico e nos logs do servidor. E guardar esse passe no `localStorage` deixa ele exposto se acontecer qualquer falha de script na página.
  - **O que fazer:** No retorno do Google Login, devolver um código descartável de 1 minuto (igual já é feito no preview do MCP) e trocar esse código por um cookie `HttpOnly` + `Secure` (onde o JavaScript da página nunca consegue ler o passe).
  - **Onde mexer:** `backend/src/routes/auth.ts` (linha 397), `frontend/src/app/auth/callback/page.tsx` e `frontend/src/lib/api/authSession.ts`.
  - **Como conferir:** Fazer login pelo Google e olhar a barra de endereço e o console: o token não pode aparecer na URL nem ficar visível via `document.cookie` / `localStorage`.

- [ ] **1.5 — Impedir que HTML ou links externos acessem a rede interna do servidor (SSRF)**
  - **Qual é o perigo na vida real:** O navegador invisível (Puppeteer) que transforma HTML em imagem e alguns `fetch()` do backend aceitam endereços sem checar se apontam para dentro do próprio servidor (`localhost`, `127.0.0.1`, rede do Docker ou `169.254.169.254`).
  - **O que fazer:** Ligar `page.setRequestInterception` no Puppeteer para bloquear IPs internos/privados e passar todos os downloads externos pelo validador `isPublicHttpUrlResolved` que já existe no projeto (com limite de tamanho). Também não confiar cegamente no cabeçalho `x-forwarded-host` ao montar links de OAuth.
  - **Onde mexer:** `backend/src/export/htmlRaster.ts` (linha 105), `backend/src/export/htmlToPptx.ts` (linha 264), `backend/src/media/imageResolver.ts` (linha 84), `backend/src/brand/logoEnrich.ts` (linha 39) e `backend/src/infra/url.ts` (linhas 15–19).
  - **Como conferir:** Tentar gerar ou exportar um slide com `<img src="http://127.0.0.1:4000/api/health">` e confirmar que a requisição é bloqueada.

---

## Bloco 2 — Bugs que estão quebrando telas e fluxos hoje

> Coisas que o usuário já tenta usar hoje e falham, estragam a arte ou travam a tela.

- [x] **2.1 — Consertar as pastas da Biblioteca de Mídia**
  - **O que está quebrado hoje:** Na tela `/{marca}/configuracoes/midia`, as pastas nunca carregam/atualizam direito por dois erros simples: (1) o código faz `res?.data` sendo que o `api/client.ts` já tira o `.data` sozinho (então vira `undefined`); (2) clicar numa pasta na barra lateral não filtra as fotos porque esqueceram de avisar o React para recalcular o filtro quando `activeFolder` muda.
  - **O que fazer:** Ler a resposta direta sem `.data` nas 4 chamadas de pasta e adicionar `activeFolder` no array de dependências do `useMemo` de `filteredAssets`.
  - **Onde mexer:** `frontend/src/app/[marca]/configuracoes/midia/page.tsx` (linhas 101–187 e 354–365).
  - **Como conferir:** Criar uma pasta em Mídia, recarregar a página, mover uma imagem para lá e clicar na pasta: a imagem tem que aparecer filtrada na hora.

- [x] **2.2 — Consertar a geração com "Prova de Estilo" (Style Proof) que apaga a capa e gera slides sobrando**
  - **O que está quebrado hoje:** Quando a Fábrica pausa para aprovar a primeira capa (Style Proof), ela manda gerar só 1 esqueleto mas diz ao gerador que existem todos os 15 slides — fazendo a IA inventar 14 slides extras sem roteiro. Depois, quando você aprova a capa e manda continuar o resto, o salvamento grava o slide 2 por cima da posição 0 e **apaga a capa que você acabou de aprovar**.
  - **O que fazer:** Na etapa da prova, passar `slideCount: 1`. Ao retomar depois da aprovação, juntar a capa aprovada (posição 0) na frente dos novos slides antes de chamar `syncPostSlides`.
  - **Onde mexer:** `backend/src/agents/pipeline.ts` (linhas 522, 773, 798–802, 995, 1253), `backend/src/design/htmlDesign.ts` e `backend/src/design/postHelper.ts`.
  - **Como conferir:** Rodar um fluxo com Prova de Estilo de 5 slides: na pausa só pode existir 1 slide; após aprovar e concluir, o deck final precisa ter os 5 slides completos com a capa aprovada intacta na posição 1.

- [x] **2.3 — Consertar o visualizador público (`PresentationViewer`): digitação no chat e link SSE quebrado**
  - **O que está quebrado hoje:** (1) Quando um cliente está assistindo a uma apresentação pública e digita uma pergunta no chat, apertar **Espaço** ou a letra **F** troca de slide ou abre tela cheia no meio da frase; (2) o chat ao vivo chama `/api/public/...` relativo sem o endereço do backend (`API_BASE`), quebrando sempre que frontend e backend ficam em domínios/portas diferentes.
  - **O que fazer:** No ouvinte de teclado (`keydown`), ignorar eventos quando o cursor estiver dentro de `INPUT` ou `TEXTAREA`; e prefixar a URL do `EventSource` com `API_BASE`.
  - **Onde mexer:** `frontend/src/components/presentation-viewer/PresentationViewer.tsx` (linhas 148 e 245–256).
  - **Como conferir:** Abrir `/apresentacao/[slug]`, clicar no campo de pergunta, digitar `"Falar sobre futuro"` com espaços e letra F: os slides não podem mexer e o chat atualiza em tempo real.

- [x] **2.4 — Parar o chat da Fábrica de travar ao escrever e consertar reconexão do WebSocket**
  - **O que está quebrado hoje:** (1) A tela passa funções novas dentro do `.map()` de mensagens, fazendo **todas as mensagens antigas da conversa serem redesenhadas a cada letra** que a IA escreve; (2) quando o WebSocket reconecta, o socket antigo fecha depois e dispara outra reconexão em cima do novo; (3) se você enviar mensagem num milissegundo em que caiu a internet, a mensagem aparece na tela com bolinha girando para sempre e nunca chega no servidor.
  - **O que fazer:** Estabilizar `onApproveImage`/`onRegenerateImage` com `useCallback`, agrupar tokens de streaming por quadro (`requestAnimationFrame`), ignorar `onclose` de sockets antigos (`wsRef.current !== socket`), usar backoff exponencial e avisar/enfileirar se tentar enviar desconectado.
  - **Onde mexer:** `frontend/src/app/[marca]/fabrica/page.tsx` (linhas 613–625) e `frontend/src/hooks/useStudioWs.ts`.
  - **Como conferir:** Em uma conversa longa (20+ mensagens), pedir algo novo e digitar no campo enquanto a IA responde: zero engasgos; simular queda de Wi-Fi por 3s e confirmar que não fica travado nem reconectando em duplicidade.

- [x] **2.5 — Corrigir detalhes de edição e pontuação de texto no Backend/Frontend**
  - **O que fazer:**
    1. Em `backend/src/designerBrain/textCheck.ts:81` + `correction.ts:87`: calcular o total de palavras erradas **antes** de cortar em 12 (`.slice(0, 12)`), senão quando a IA corrige de 20 palavras erradas para 13 o sistema acha que nada melhorou e joga a correção no lixo.
    2. Em `backend/src/agents/brain/index.ts:1009`: enviar `ok: false` no `agent:tool_result` quando uma ferramenta falhar (hoje sempre manda `ok: true` como se tivesse dado certo).
    3. Em `backend/src/agents/brain/index.ts:347`: liberar anexos `.txt`/`.md`/`.csv` em `normalizeAttachments` (ou remover o código morto de leitura de texto).
    4. Em `frontend/src/app/[marca]/configuracoes/branding/page.tsx:313`: corrigir a comparação de "alterações não salvas" (`isDirty`) ao aplicar sugestões da logo.
  - **Como conferir:** Rodar `pnpm test` no backend após ajustar `textCheck`/`correction` com um caso de >12 palavras e validar no Branding que "Salvar" acende corretamente após aplicar sugestões da logo.

---

## Bloco 3 — Parar de queimar dinheiro à toa na IA (Gemini)

> Aqui está o maior retorno financeiro rápido. Só estes ajustes cortam fácil **40% a 70%** da conta mensal do Gemini sem piorar a qualidade das artes.

- [x] **3.1 — Apagar os arquivos base64 do chat logo após salvar no R2**
  - **Qual é o desperdício hoje:** Quando você sobe uma foto ou PDF no chat da Fábrica, o sistema já salva no Cloudflare R2 e gera uma URL. Só que ele **esquece o arquivo base64 inteiro** dentro da mensagem. Resultado: o mesmo PDF/foto de vários megabytes é guardado no Redis, enviado em TODO evento WebSocket, salvo no Postgres em até **20 versões repetidas**, e **reenviado para o Gemini em toda mensagem nova da conversa**.
  - **O que fazer:** Assim que `uploadChatAttachments` obtiver `a.url` do R2, limpar `a.dataBase64`; limitar o histórico enviado ao Gemini a uma janela recente (ex.: últimas mensagens, e mídia pesada só nos últimos 1–2 turnos); e não gravar `chatHistory` pesado dentro das cópias do `PostVersion`.
  - **Onde mexer:** `backend/src/studio/chatAttachments.ts`, `backend/src/studio/chatMessageParts.ts`, `backend/src/agents/brain/index.ts`, `backend/src/agents/pipeline.ts` (linha 1193) e `backend/src/design/postVersions.ts`.
  - **Como conferir:** Subir 2 imagens no chat, conversar 5 turnos e inspecionar o tamanho do `chatHistory` salvo no banco: só deve ter texto e `url`, sem `dataBase64` gigante.

- [x] **3.2 — Religar o freio de custo de imagens (Fallback para Unsplash)**
  - **Qual é o desperdício hoje:** Existe uma trava que deveria parar de gerar imagens pagas por IA quando a marca chega perto do limite diário e usar fotos reais do Unsplash. Mas o código passa o **ID numérico/UUID** da marca para uma função que espera o **slug** (`ex: amanda-coelho`). A conta dá sempre zero e a trava nunca dispara.
  - **O que fazer:** Passar `brandSlug` para `shouldPreferUnsplashForCost` em `resolvePhoto`. Também colocar timeout (`AbortSignal.timeout`), fila e retry em `generatePhotoBuffer` para uma geração de foto travada não congelar o worker para sempre.
  - **Onde mexer:** `backend/src/media/imageResolver.ts` (linhas 274–282, 364–382, 442).
  - **Como conferir:** Criar teste unitário com `brandSlug` estourando 80% da cota e confirmar que `shouldPreferUnsplashForCost` retorna `true`.

- [x] **3.3 — Parar de tentar 36 vezes e parar na hora quando usuário cancelar ou acabar o limite**
  - **Qual é o desperdício hoje:** O loop `runBatch` envolve todas as tentativas de modelo em **mais 3 tentativas externas** e captura até *"usuário cancelou"* e *"acabou o orçamento"*. Quando alguém cancela ou o saldo acaba, o sistema continua insistindo até 36 vezes e ainda salva slides quebrados de fallback.
  - **O que fazer:** Se o erro for cancelamento do usuário, orçamento diário estourado (429) ou falta de créditos, abortar imediatamente sem retentar. Só retentar loop externo se for erro de formatação JSON/HTML da resposta.
  - **Onde mexer:** `backend/src/design/htmlDesign.ts` (linhas 697–789) e `backend/src/agents/pipeline.ts` (linha 747).
  - **Como conferir:** Simular cancelamento durante o lote no teste: deve abortar em <1s sem gerar chamada extra ao Gemini nem criar slide placeholder.

- [x] **3.4 — Parar de rodar pesquisa web paga (Google Search) à toa em todo deck**
  - **Qual é o desperdício hoje:** Toda geração dispara `brandResearch` (2 chamadas de IA + busca Google paga) mesmo quando o roteiro já veio pronto/aprovado (ou seja, o resultado da pesquisa é jogado no lixo na linha seguinte!), ou quando é retomada após Style Proof, ou quando a marca já tem Ficha completa salva.
  - **O que fazer:** Pular `researchBrand` quando já houver `approvedSkeleton`, quando for retomada de geração ou quando a marca já tiver ficha completa; e guardar pesquisas em cache no Redis (ex.: 7 dias) por marca.
  - **Onde mexer:** `backend/src/agents/pipeline.ts` (linha 482) e `backend/src/studio/brandResearch.ts`.
  - **Como conferir:** Gerar um deck com `approvedSkeleton` e ver nos logs que `brandResearch` não foi chamado nenhuma vez.

- [x] **3.5 — Contabilizar gasto real no streaming, colocar teto em dólar (USD) e limitar `thinkingBudget`**
  - **Qual é o desperdício hoje:**
    1. Quando o usuário pausa uma resposta da IA no meio ("Pausar e enviar"), os tokens já consumidos somem da conta diária (`aiBudget`) porque a soma só acontecia depois do fim do stream. E o slot de fila era liberado antes do stream terminar.
    2. O limite diário conta só "quantidade de tokens" sem diferenciar preço: 1 token de imagem/Pro chega a custar **1.200× mais** que 1 token de entrada do Flash-Lite.
    3. Edições cirúrgicas e o revisor visual rodam `gemini-3.1-pro-preview` sem teto de `thinkingBudget` (arriscando gasto alto e corte de resposta) e prompts do chat repetem regras legadas contraditórias (~1.200 tokens/turno perdidos).
    4. Moodboards (até 5 fotos grandes) são reenviados e recobrados em todos os lotes sem Gemini Context Caching; e `correctTextDivergences` + `applySlideEdits` + `resolveSlideImages` rodam em fila indiana (1 por vez), além de `MODEL_TIERS.rapido` tentar primeiro o `gemini-3.5-flash` (que estoura o timeout de 25s).
  - **O que fazer:**
    1. Segurar o slot de `aiThrottle` até o stream acabar e envolver `meterStream` num `try/finally` para registrar gasto mesmo em abort.
    2. Criar teto diário em **USD** no `aiBudget`, modelar preço `>200k` contexto/cache/grounding e corrigir o rastreamento (`await` de `recordStep` antes de `closeRun` e fechar runs implícitos).
    3. Definir `thinkingBudget` explícito no `editHtmlSlide` e `reviewer`, passar a camada do `Designer Brain` também nas edições cirúrgicas (`applySlideEdits`), limpar instruções contraditórias em `prompts.ts`, ativar Context Caching nos moodboards repetidos e paralelizar edições/fotos em grupos de 2–3.
  - **Onde mexer:** `backend/src/ai/{geminiRetry.ts,aiThrottle.ts,aiBudget.ts,generationCost.ts,generationTracing.ts}`, `backend/src/agents/brain/{index.ts,prompts.ts}`, `backend/src/agents/reviewer/index.ts`, `backend/src/agents/pipeline.ts` e `backend/src/designerBrain/correction.ts`.
  - **Como conferir:** Pausar uma resposta no meio e conferir em *Gastos de IA* que a chamada aparece registrada; verificar que o tempo de correção de múltiplos slides caiu pela metade+.

---

## Bloco 4 — Impedir o servidor de cair, travar ou estourar memória (Escala)

> Tudo aqui resolve problemas que fazem o sistema funcionar bem com 1 pessoa testando, mas cair (OOM / falta de conexões) quando entra mais gente ou um deck de 80–200 slides.

- [x] **4.1 — Parar de abrir 1 conexão de Redis por visitante na apresentação pública (SSE)**
  - **Qual é o perigo na vida real:** Cada pessoa que abre um link `/apresentacao/[slug]` faz o servidor abrir uma nova conexão exclusiva no Redis (`redis.duplicate()`). 200 pessoas vendo uma apresentação ao vivo podem derrubar o Redis de toda a empresa por limite de conexões.
  - **O que fazer:** Usar um único canal compartilhado no `EventBus` (que já existe) e distribuir os avisos em memória no Node para os visitantes daquela apresentação, colocando também limite de acessos por IP (rate limit) e limpeza garantida ao fechar a aba.
  - **Onde mexer:** `backend/src/routes/publicPresentations.ts` (linhas 114–168), `backend/src/export/presentationChat.ts` e `backend/src/infra/eventBus.ts`.
  - **Como conferir:** Abrir 20 abas em `/apresentacao/[slug]` e rodar `INFO clients` no Redis: o número de conexões do backend ao Redis não pode subir por aba aberta.

- [x] **4.2 — Colocar limite em caches e exportações gigantes para o servidor não estourar a RAM (OOM)**
  - **Qual é o perigo na vida real:**
    1. Três caches em memória (`imageCache` no PPTX, `bytesCache` nas fontes e `postsConhecidos`/`stepSequences` no tracing) guardam arquivos para sempre e nunca apagam nada até acabar a memória RAM.
    2. Exportar um deck de 200 slides em ZIP junta todas as imagens na RAM antes de subir; uploads de brandbook aceitam 375MB em RAM de uma vez e descompactam ZIP sem checar se é uma "zip-bomb"; downloads do Asana/Drive não têm limite de peso.
  - **O que fazer:** Transformar os caches globais em LRU com tamanho máximo (e tornar `imageCache` local de cada exportação); enviar o ZIP direto para o R2 em fluxo contínuo (*stream*) com `@aws-sdk/lib-storage`; pôr limite de número de arquivos e tamanho descompactado em `AdmZip`; e limitar tamanho no proxy do Asana/Drive.
  - **Onde mexer:** `backend/src/export/{htmlToPptx.ts,deckExport.ts}`, `backend/src/brand/{customFonts.ts,brandbookIngestion.ts}`, `backend/src/ai/generationTracing.ts`, `backend/src/routes/{brands.ts,asana.ts,google.ts}`.
  - **Como conferir:** Exportar um deck grande (50+ slides) em ZIP e PPTX acompanhando o uso de RAM do processo: a memória volta ao normal depois que termina.

- [x] **4.3 — Blindar o Banco (Pool + Índices + Paginação), Redis, Fila BullMQ e Puppeteer**
  - **O que está frágil hoje:**
    1. `pg.Pool` não trata `pool.on('error')` (se uma conexão ociosa cai no banco, o servidor Node fecha inteiro sozinho).
    2. `infra/redis.ts` desiste de reconectar após 20 tentativas (se o Redis reiniciar por 1 minuto, a aplicação trava até reiniciar manual).
    3. `htmlRaster.ts` usa a memória da máquina física em vez do limite do container para decidir quantas abas do Chrome abre; se falhar uma vez ao abrir o Chrome, nunca mais tenta abrir; e o desligamento (`shutdown`) briga com os sinais do servidor deixando Chromes zumbis.
    4. Buscas por `sessionId` varrem o JSON do banco inteiro por falta de índice; listagens de posts/ativos/marcas devolvem **tudo** sem paginação; `syncPostSlides` faz dezenas de idas ao banco uma por uma fora de transação.
    5. `rateLimit.ts` faz `INCR` e `EXPIRE` separados (se falhar no meio, bloqueia um usuário para sempre).
  - **O que fazer:**
    1. Configurar limites, timeouts e `pool.on('error')` em `prisma.ts` + `prisma.$disconnect()` ao desligar.
    2. Tirar o teto de 20 tentativas em `redis.ts`, corrigir `clusterPromise` e leitura de memória em `htmlRaster.ts`, e centralizar o desligamento limpo em `server.ts` / `worker.ts` (com timeout de saída).
    3. Criar migração no Prisma adicionando índices (`Post.sessionId`, `Slide @@unique([postId, position])`, índices compostos em `Post`, `Asset`, `Folder`, `Notification`, `GenerationRun`) e apagando os 3 índices repetidos; colocar paginação (`take`/cursor) em posts, mídia e marcas; otimizar `syncPostSlides` e `snapshotPost` (checar debounce de 5 min antes de buscar slides).
    4. Tornar `consumeRateLimit` atômico com Lua no Redis e ajustar `lockDuration: 120_000` nos workers da fila para evitar duplicar exportação.
  - **Onde mexer:** `backend/prisma/schema.prisma`, `backend/src/infra/{prisma.ts,redis.ts,queue.ts,websocket.ts}`, `backend/src/export/htmlRaster.ts`, `backend/src/middleware/rateLimit.ts`, `backend/src/design/{postHelper.ts,postVersions.ts}`, `backend/src/routes/{brands.ts,assets.ts,posts.ts}`, `backend/src/{server.ts,worker.ts}`.
  - **Como conferir:** Simular queda breve do Redis (5s) e confirmar retorno automático; rodar `EXPLAIN ANALYZE` no Postgres em busca por `sessionId` confirmando uso do índice; testar paginação na galeria/mídia.

- [x] **4.4 — Ativar as travas de segurança do MCP que só existem no papel (`constants.ts`)**
  - **O que está incompleto hoje:** O arquivo `constants.ts` já define tempo de expiração curto para cliente não usado (`24h`), tolerância de `15s` para evitar erro de rede dupla no `refresh_token`, validade máxima de conexão (`90 dias`) e limite de logs por usuário — mas `store.ts` e `provider.ts` não usam essas regras ainda.
  - **O que fazer:** Ligar essas regras em `store.ts` e `provider.ts`, isolar logs por `(marca, usuário)` e adicionar checagem do escopo `designer.brand` na tela de consentimento (`consent.ts:206`).
  - **Onde mexer:** `backend/src/mcp/{store.ts,auth/provider.ts,auth/consent.ts}`.
  - **Como conferir:** Rodar a suíte `backend/src/__tests__/mcp/` após adicionar testes para retry duplo de refresh dentro de 15s e limpeza de clientes não usados.

---

## Bloco 5 — Deixar pronto para produção de verdade (Deploy, Banco, CI/CD e Alarmes)

> Sem isto, cada atualização em produção depende de sorte, e se algo quebrar à noite ninguém fica sabendo até o cliente reclamar.

- [ ] **5.1 — Separar o banco compartilhado com outro aplicativo (LGPD)**
  - **Qual é o perigo na vida real:** Hoje o banco `assinatura_designer` divide o mesmo schema `public` com outra aplicação (`Gabriela-apresentação`, inclusive com tabelas de exclusão de dados LGPD). Rodar comandos normais do Prisma tenta apagar as tabelas do outro sistema.
  - **O que fazer:** Migrar o outro aplicativo para um banco próprio (ou outro schema PostgreSQL isolado) antes de rodar novas migrações estruturais, tirar o `prisma migrate deploy` de dentro do `CMD` automático de cada réplica (rodar em etapa separada pré-deploy) e ativar backup diário automático testado.
  - **Onde mexer:** Infra do banco (Easypanel / Postgres), `backend/Dockerfile` (linha 56) e `backend/prisma/MIGRATIONS.md`.
  - **Como conferir:** `prisma migrate status` passa limpo sem detectar tabelas estranhas no schema do Designer.

- [x] **5.2 — Enxugar e proteger a imagem Docker do Backend + Healthcheck real**
  - **O que melhorar:** O `Dockerfile` atual é único (leva ferramentas de desenvolvimento, testes e até o pacote duplicado `playwright` para produção), roda como usuário `root`, não encaminha o sinal de desligamento direito (`sh -c` como PID 1) e não tem `HEALTHCHECK`. Além disso, `/api/health` sempre responde OK mesmo se o banco ou o Redis tiverem caído.
  - **O que fazer:**
    1. Fazer `Dockerfile` multi-stage (etapa de build separada da etapa enxuta de produção), instalar dependências de sistema do Chromium sem embarcar `playwright` nas dependências de produção, usar `tini` + `USER node` + `HEALTHCHECK`.
    2. Criar `/api/health/ready` que testa `SELECT 1` no Postgres e `PING` no Redis.
  - **Onde mexer:** `backend/Dockerfile`, `backend/package.json` e `backend/src/routes/health.ts`.
  - **Como conferir:** Construir a imagem (`docker build`), rodar como usuário comum (`whoami` != `root`), e testar `/api/health/ready` retornando `503` se o Redis estiver desligado.

- [x] **5.3 — Criar esteira automática no GitHub Actions (CI)**
  - **O que melhorar:** Hoje ninguém impede um código com erro de teste ou lint de entrar no `main`.
  - **O que fazer:** Criar `.github/workflows/ci.yml` que roda automaticamente em todo Push/PR: lint + build + testes do backend, typecheck + lint + build + testes do frontend, `prisma validate` e `pnpm audit --audit-level=high`.
  - **Onde mexer:** `.github/workflows/ci.yml` (novo arquivo).
  - **Como conferir:** Abrir um PR (ou rodar em push) no GitHub e ver o check verde obrigatório passando antes do merge.

- [x] **5.4 — Instalar alarme de erros (Sentry), padronizar logs e adicionar headers de segurança**
  - **O que melhorar:** Se um usuário tomar erro 500 hoje, `errorHandler.ts` escreve via `console.error` (fora do logger JSON) e às vezes devolve a mensagem interna do erro ao usuário; há 49 `console.*` soltos; não existe Sentry/métricas; o Next.js não envia headers de segurança (CSP, HSTS, `X-Frame-Options`); e o backend aceita JSON de até 25MB até na rota de login.
  - **O que fazer:** Ligar Sentry no backend e no frontend, trocar todos os `console.*` pelo `logger` (e esconder mensagens internas no erro 500 em produção), baixar limite padrão do `express.json` para `1–2mb` (deixando `25mb` só em rotas de upload/edição) e configurar security headers no `frontend/next.config.ts`.
  - **Onde mexer:** `backend/src/middleware/errorHandler.ts`, `backend/src/app.ts`, arquivos com `console.*` em `backend/src/`, `frontend/next.config.ts`.
  - **Como conferir:** Forçar um erro de teste num ambiente de homologação e vê-lo chegar no Sentry com contexto sem vazar stack/SQL para a tela do usuário.

---

## Bloco 6 — Acabamento do Frontend (Qualidade, Velocidade e Acessibilidade)

> Deixa o aplicativo leve, sem erros de lint, acessível no teclado/leitor de tela e com código gostoso de manter.

- [x] **6.1 — Zerar os 37 erros de ESLint do Frontend**
  - **O que é:** Apesar de o TypeScript passar zerado, `pnpm run lint` no frontend falha hoje com 37 erros (32 de estado síncrono dentro de `useEffect`, 4 aspas sem escape no JSX e 1 função chamada antes de ser declarada em `projetos/page.tsx`) além de 68 avisos.
  - **O que fazer:** Corrigir todos os 37 erros e limpar avisos de imports/variáveis não usadas até `pnpm run lint` sair com código 0.
  - **Onde mexer:** `frontend/src/app/projetos/page.tsx`, `frontend/src/app/[marca]/configuracoes/agent/page.tsx`, `frontend/src/components/brandbook/BrandbookUploaderModal.tsx` e os demais hooks/páginas apontados no `npx eslint .`.
  - **Como conferir:** Rodar `cd frontend && pnpm run lint` e obter `0 errors`.

- [x] **6.2 — Parar de buscar os dados da mesma marca 3 vezes seguidas + criar telas de erro amigáveis**
  - **O que acontece hoje:** Ao abrir qualquer tela da marca, a barra lateral, o controle de permissões e a página pedem `GET /brands/:slug` 3 vezes ao mesmo tempo; hooks usam `setTimeout(0)` (`deferLoad`) sem `AbortController` (se você trocar de marca rápido, a resposta da marca antiga pode aparecer na tela da nova); e não existe nenhum `error.tsx` nem `not-found.tsx` (qualquer bug de render derruba a página inteira).
  - **O que fazer:** Centralizar os dados da marca num único contexto/provider ou adotar `@tanstack/react-query` com `AbortController`, aposentar o `deferLoad` e adicionar `error.tsx`, `global-error.tsx` e `not-found.tsx` em `frontend/src/app/`.
  - **Onde mexer:** `frontend/src/app/[marca]/layout.tsx`, `frontend/src/hooks/`, `frontend/src/components/sidebar/Sidebar.tsx`, `frontend/src/app/{error,global-error,not-found}.tsx`.
  - **Como conferir:** Abrir a aba Network do navegador ao entrar em `/[marca]/galeria`: `GET /brands/:slug` só pode aparecer **1 vez**.

- [x] **6.3 — Unificar janelas (modais) acessíveis e trocar `alert()`/`confirm()` do navegador**
  - **O que melhorar:** Hoje só `UnpublishDialog` respeita `Esc`, foco travado dentro do modal (`focus trap`) e leitor de tela (`role="dialog"`). Outros 9+ modais não têm isso, há 19 `<div>` clicáveis que não funcionam com `Tab`/`Enter`, `Toast` perde o timer ao re-renderizar, há `<main>` dentro de `<main>`, e o laranja `--color-brand-fill` tem pouco contraste no fundo branco.
  - **O que fazer:** Criar um componente `<Modal>` único acessível (ou usar `@radix-ui/react-dialog`) para todos os modais; trocar `div` clicável por `<button>`; trocar `alert()`/`confirm()` por Toast/diálogo de confirmação; tirar `<main>` duplicados; e ajustar contraste no `globals.css`.
  - **Onde mexer:** `frontend/src/components/` (`PreviewModal`, `CanvaExportModal`, `FolderModal`, `ChatHistoryModal`, `BrandbookUploaderModal`, `ConnectorPopupShell`, `NewCollabModal`, `Toast`), páginas que usam `alert()`/`confirm()` e `frontend/src/app/globals.css`.
  - **Como conferir:** Navegar por qualquer tela e abrir/fechar qualquer modal usando apenas `Tab`, `Shift+Tab`, `Enter` e `Esc`.

- [x] **6.4 — Otimizar carregamento de prévia de slides, fontes e páginas públicas**
  - **O que melhorar:**
    1. Em `PreviewModal` e `CanvaExportModal`, todos os slides abrem como iframes simultâneos e recarregam inteiros quando você marca uma caixinha.
    2. Na tela de Branding, digitar no campo de fonte dispara uma requisição ao Google Fonts **a cada letra digitada**.
    3. `/apresentacao/[slug]` carrega só no cliente (não gera prévia bonito ao colar o link no WhatsApp/Slack).
  - **O que fazer:** Memorizar o objeto `content` por slide (ou renderizar sob demanda); aplicar debounce na busca de fonte no Branding; remover `unoptimized` das imagens da Galeria; e carregar dados iniciais + `generateMetadata` no servidor para `/apresentacao/[slug]`.
  - **Onde mexer:** `frontend/src/components/gallery/{PreviewModal,CanvaExportModal}.tsx`, `frontend/src/app/[marca]/configuracoes/branding/page.tsx`, `frontend/src/app/[marca]/galeria/page.tsx` e `frontend/src/app/apresentacao/[slug]/page.tsx`.
  - **Como conferir:** Marcar/desmarcar autoplay no preview sem piscar os slides; colar o link público no testador de OpenGraph e ver título da apresentação.

---

## Bloco 7 — Teste Final (O "Carimbo de Pronto")

Antes de dar o projeto como encerrado, rode **todos** estes comandos e testes manuais numa sequência limpa:

### 7.1 — Checagens automáticas (todas devem passar com 0 erros)

```bash
# 1. Backend completo
cd backend
pnpm run lint
pnpm run build
pnpm test

# 2. Frontend completo
cd ../frontend
pnpm run lint
pnpm exec tsc --noEmit
pnpm run build
pnpm test

# 3. Banco e Git
cd ../backend
pnpm exec prisma validate
cd ..
git status
```

- [x] `backend`: `lint` = 0 erros, `build` = 0 erros, `test` = 100% passando.
- [x] `frontend`: `lint` = 0 erros, `tsc --noEmit` = 0 erros, `build` = 0 erros, `test` = 100% passando.
- [ ] `prisma validate` = válido e sem tabelas estranhas no banco.
- [x] `git status` = nenhum arquivo `.env` ou segredo rastreado.

### 7.2 — Teste manual clicando na tela (fumaça de ponta a ponta)

- [ ] **Login / Convite:** Tentativa de auto-cadastro livre bloqueada; login com Google autorizado e aceite de convite novo funcionando normalmente.
- [ ] **Permissão `VIEWER`:** Conta somente-leitura não vê botões de apagar/editar/subir mídia nem consegue chamar rotas de edição.
- [ ] **Biblioteca de Mídia:** Criar pasta, entrar na pasta, mover imagem, apagar pasta e importar do Google Drive / Canva funcionam e filtram corretamente.
- [ ] **Fábrica + Style Proof:** Gerar apresentação de teste com 4+ slides, aprovar capa 1 na pausa, pausar/enviar uma orientação durante o chat sem travar digitação e conferir que a capa 1 continuou intacta no final e o gasto apareceu no painel de IA.
- [ ] **Editor Visual:** Abrir apresentação no Editor, editar um texto, trocar uma foto no slot, desfazer/refazer, conferir histórico de versões e validar que não há erro no Console do navegador.
- [ ] **Exportação e Entrega Canva:** Baixar PDF, ZIP e PPTX de um deck e concluir exportação para o Canva acompanhando o progresso até abrir o link criado.
- [ ] **Apresentação Pública:** Publicar link, abrir em aba anônima sem login, navegar com setas/teclado, escrever frase com espaços e letra `f` no chat ao vivo e ver atualizar em tempo real.
- [ ] **MCP Externo:** Conectar no agente externo (Claude/ChatGPT/Cursor), listar marcas/designs e consultar o Kit da Marca sem desconectar sozinho.
- [ ] **Saúde em Produção:** `/api/health/ready` respondendo `200`, container rodando sem `root`, erros de teste chegando no Sentry e CI verde no GitHub.
