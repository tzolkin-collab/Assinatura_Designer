# Handoff — competidor para geração independente de designs

**Data:** 2026-10-06  
**Estado:** proposta preparada; implementação aguarda aprovação de orçamento registrada na reunião de produto.

## Pedido e referência revisada

Criar no Designer uma experiência concorrente à geração independente de slides mostrada na conversa compartilhada: manter iguais as cores, os assets, a tipografia e o prompt/instruções de geração; cada página é produzida como arquivo separado. A experiência deve funcionar a partir desses insumos, sem precisar ver o design final pronto da referência.

A conversa compartilhada mostra um fluxo em lotes de 3 a 5 slides 16:9, normalmente 2560 × 1440, com paleta e fontes prescritas, texto exato, composições variadas, regras de uso de fotografias/logos reais, áreas reservadas quando faltam arquivos e revisão/correção de imagens antes de encerrar o lote. A resposta entrega arquivos individuais e aguarda o lote seguinte. A referência visual a replicar no sistema é o conjunto de insumos e regras, não a imagem final: a geração concorrente deve compor e renderizar suas próprias páginas sem consultar ou copiar o resultado pronto. O link do Canva não pôde ser lido nesta sessão.

## Diagnóstico do produto atual

- O Designer já usa o motor `html-design` para montar slides e tem resolução/geração de imagens no pipeline. Isso oferece base para uma experiência de Design em lote sem adicionar um segundo motor.
- A direção de produto registrada em `docs/PLANO-CONSOLIDACAO.md` já distingue Design de Apresentação pelo uso/formato, e não por um novo formato de documento.
- O caminho que renderiza o slide inteiro como imagem gerada tende a errar grafia, acentos e logotipos, e não preserva texto editável. Para competir no resultado operacional, o modelo deve compor o layout, enquanto o renderizador existente desenha o texto literal e aplica as fontes e cores.
- `docs/benchmark/README.md` descreve um benchmark de custo/tempo por geração, mas o arquivo de baseline ainda não existe. Não foi possível quantificar o custo atual nem prometer redução/equivalência nesta etapa.
- A conversa compartilhada foi aberta e lida em modo somente leitura. O Canva não ficou acessível pela visualização automatizada nesta sessão.

## Escopo proposto para aprovação

Adicionar ao fluxo existente uma opção de **Design em lote** com:

1. Entrada do mesmo briefing, moodboard e prompt/instruções da referência; lista ordenada de páginas, com função, texto literal, direção de composição, restrições e arquivos reais associados.
2. Reutilização da mesma paleta, tipografia, marca e conjunto de assets fornecidos, com validação de cores/fontes contra o briefing.
3. Geração de composições diferentes por página. Fotos geradas só quando o briefing permitir; preservar assets reais anexados e reservar áreas explícitas quando faltarem fotos/logos/QR Codes.
4. Revisão de cada página no editor já existente; ações de regenerar uma página e corrigir instruções sem refazer as demais.
5. Entrega/exportação de imagens separadas na resolução escolhida e encerramento do lote aguardando o próximo comando. O produto não precisa mostrar ou carregar o design final da referência para gerar o seu resultado.

Fora deste primeiro escopo: geração de mosaico/prancha, criação de pessoas ou marcas fornecidas por IA, publicação social, segundo editor, novo formato persistido ou mudança de arquitetura. Não remover nenhum fluxo existente.

## Critérios de aceite propostos

- O lote mantém a quantidade, a ordem e a proporção especificadas e exporta cada página como arquivo individual.
- Todo texto visível é proveniente do texto aprovado pelo usuário; a geração de imagem não reescreve texto, marcas, QR Codes ou números.
- As páginas compartilham o sistema visual da marca e variam a composição conforme a direção de cada página.
- Fotos, logos e códigos funcionais usam somente arquivos fornecidos ou áreas reservadas, de acordo com as instruções.
- Uma página pode ser corrigida/regenerada sem perda das outras páginas aprovadas.
- O benchmark registra custo, duração, número de páginas e intervenções/correções por lote; os resultados são comparados com o baseline existente ou um baseline medido antes do piloto.

## Medição necessária antes de fechar escopo/custo

O repositório documenta uma consulta somente leitura para produzir `docs/benchmark/BASELINE-DESIGNER.md`. O baseline foi gerado em 06/10/2026 com duas gerações concluídas desde 04/10; a amostra ainda é pequena. Antes de aprovar escala/custos, executar um piloto representativo, comparando:

- custo estimado por página e por lote;
- mediana e p90 do tempo de geração;
- proporção de páginas aceitas sem correção e quantidade de regenerações;
- erros de texto, uso incorreto de assets e aderência a cores/fontes;
- tempo total do designer até a entrega.

Sem essas medições, não há evidência para afirmar vantagem de custo, velocidade ou qualidade sobre a referência.

## Ações de alteração registradas

**Adições executadas:** nenhuma alteração de código ou produto. Este handoff registra a proposta, os critérios e o benchmark necessário.  
**Remoções executadas:** nenhuma.  
**Dependência para iniciar implementação:** aprovação do orçamento do ambiente de design, conforme decisão registrada na análise da reunião de produto. Após essa aprovação, confirmar os critérios acima e implementar sobre o pipeline `html-design`, sem criar um motor paralelo.

## Próximos passos

1. Aprovar o orçamento do ambiente de design.
2. Gerar e revisar o baseline do Designer usando o procedimento documentado em `docs/benchmark/README.md`.
3. Selecionar um lote representativo para piloto e comparar o desempenho com os critérios de aceite.
4. Se aprovado, ligar o modo de lote à Fábrica/editor existentes e registrar neste handoff cada adição, alteração ou remoção realizada.

## Registro operacional — tentativa na Fábrica

**Data:** 2026-10-06  
**Modo:** Auto  
**Marca:** Amanda Coelho

- **Adicionados à conversa:** `Moodboard para apresentações.png` e `Moodboard Editorial da Marca AMANDACOELHO.png`; prompt do primeiro lote, com cinco slides; aprovação do roteiro proposto pela Fábrica.
- **Anexo tentado, mas não persistido:** `Logos e variações PDF.pdf`. A interface mostrou o PDF antes do envio, mas a sessão reidratada reteve somente as duas imagens; o fluxo atual de anexos da Fábrica aceita imagens para o contexto do modelo.
- **Removidos:** nenhum arquivo ou mensagem.
- **Resultado:** a Fábrica aceitou o briefing e propôs o roteiro de cinco slides. O roteiro foi aprovado, mas nenhum slide foi gerado; a sessão chegou a `ready/running` com zero designs. A fila `pipeline` não mostrou job correspondente e o backend registrou `ECONNRESET` no Redis remoto. Depois de encerrar o estado de espera e recarregar a sessão, ela voltou a `listening/idle`, ainda sem design.
- **Consumo observado:** as chamadas de texto e planejamento registraram custo estimado total de US$ 0,0654; não há chamada de geração de imagem concluída.
- **Execução local:** API iniciada com `RUN_WORKER_IN_PROCESS=false`; nenhum worker local foi iniciado porque a fila usa o Redis remoto compartilhado. Não foi feita alteração de código.
- **Conclusão:** a geração não chegou ao pipeline; a tentativa terminou bloqueada por falha de conexão/enfileiramento do Redis. O preview final não foi aberto nem inspecionado.

## Escopo proposto — correções necessárias para a Fábrica

**Estado:** diagnóstico e proposta; ainda não aprovado para implementação. Sem alteração de código nesta revisão.

### Evidências revisadas

- A geração aprovada deixou a sessão em `ready/running`, sem design persistido e sem job correspondente visível na fila `pipeline`; o processo local registrou `ECONNRESET` no Redis remoto.
- A API local foi iniciada com `RUN_WORKER_IN_PROCESS=false`, e não havia worker local. O Redis configurado é compartilhado/remoto; não é seguro iniciar nele um consumidor amplo que possa retirar jobs de outros usuários.
- Nos erros de `enqueuePipeline`, o backend emite `ws.error`, mas não redefine o `workerStatus` persistido (`brain/index.ts`, ramo de aprovação do roteiro). No cliente, o evento genérico `error` encerra o streaming, mas mantém `workerStatus`; como `isSessionBusy` retorna ocupado enquanto esse valor é `running`, uma falha de fila pode manter o campo/preview presos em geração.
- O seletor da Fábrica aceita `image/*,.pdf`, mas `normalizeAttachments()` descarta silenciosamente qualquer MIME que não comece com `image/`. Além disso, a normalização aceita até 6 anexos e `buildMessageParts()` encaminha no máximo 4 imagens por mensagem. A API Gemini aceita PDF inline, sujeito aos limites de entrada do provedor; validar tamanho/páginas antes de ampliar o contrato.
- A Fábrica Brain é opt-in por marca (`DESIGNER_BRAIN_BRANDS=amanda-coelho`) tanto na API quanto no worker. Essa flag não estava configurada no ambiente local desta tentativa. A checklist também registra que Queens/Aeonik não têm upload de fonte customizada; o commit de aviso informa substituição, mas não instala a fonte.
- O modo Auto ainda apresentou a pergunta de aprovação do roteiro (`planAndAskApproval()` sempre cria uma pergunta). Isso não impediu a aprovação manual, mas o significado de Auto deve ficar coerente e explícito.

### Correções propostas, por prioridade

1. **P0 — ambiente de geração isolado:** fornecer Redis de desenvolvimento isolado e iniciar API + worker de pipeline nele. Adicionar uma verificação de prontidão que mostre API, Redis, worker de `pipeline` e flag da marca antes de permitir uma geração. Não apontar um worker local para a fila compartilhada.
2. **P0 — fim de estado ocupado em falha:** falha de conexão/enfileiramento deve persistir `phase=error` e um estado não ocupado, emitir mensagem acionável, preservar o briefing/anexos e permitir retentativa. O cliente deve limpar/normalizar `workerStatus` ao receber erro, e a reconexão deve restaurar o estado de falha sem mostrar “Gerando…” para sempre.
3. **P1 — contrato de anexos sem descarte silencioso:** alinhar seleção, limite e tipos aceitos de ponta a ponta. Para este uso, encaminhar o PDF de logos como `application/pdf` inline com limites locais explícitos e validar no modelo; ou rejeitá-lo imediatamente com mensagem clara e exigir uma imagem oficial. Registrar quais anexos chegaram ao modelo. O limite visual e o limite do backend não podem divergir.
4. **P1 — configuração do piloto Amanda:** ligar o Brain explicitamente para `amanda-coelho` na API e no worker de desenvolvimento; conferir cores, assets reais e fonte disponível. Para Queens/Aeonik, usar arquivos oficiais ou mostrar a substituição antes da geração; não alegar fidelidade tipográfica enquanto a fonte não estiver instalada.
5. **P1 — semântica Auto/Manual:** definir se Auto também aprova o roteiro copy-first. Se sim, automatizar essa etapa; se não, indicar que Auto só controla a revisão posterior e que o roteiro exige aprovação.
6. **P2 — verificação ponta a ponta:** em ambiente isolado, confirmar job específico criado/consumido, progresso persistente, 5 páginas salvas, texto/ordem preservados, anexos presentes e encerramento sem spinner após sucesso ou falha. Depois medir tempo e custo reais.

### Limite do escopo e gates

- Reutilizar o pipeline `html-design` existente; não criar outro motor, formato, tela de lote ou segunda fila.
- A última série de commits endureceu fotos reservadas, fontes ausentes, nomes de decks, texto literal e correção; o checklist declara que as mudanças recentes ainda não foram verificadas numa geração real do app. Isso é o principal gate de validação.
- `docs/benchmark/BASELINE-DESIGNER.md` foi gerado em 06/10/2026 por consulta somente leitura. Este escopo permanece proposto até executar um piloto representativo e resolver as decisões abertas em `docs/CHECKLIST-CEREBRO-DESIGNER.md`; duas gerações não bastam para aprovar escala ou afirmar vantagem de custo/qualidade.
- **Adições nesta revisão:** somente este escopo documental e a análise das evidências. **Remoções:** nenhuma. **Código:** inalterado.

## Registro de execução — correções e nova tentativa na Fábrica

**Data:** 2026-10-06  
**Autorização:** pedido do usuário para resolver as correções levantadas e testar novamente.  
**Escopo:** correções do fluxo da Fábrica; não altera o gate de orçamento do produto concorrente descrito no restante deste handoff.

### Ações realizadas

1. **Adicionado tratamento comum de falha ao enfileirar** em `backend/src/agents/brain/index.ts`. Os despachos de geração, aprovação/retomada e regeneração passam pelo mesmo tratamento. Se a fila falhar, persiste `phase=error`, `workerStatus=error`, zera o progresso, publica o novo estado e mostra orientação para tentar de novo.
2. **Adicionada persistência de falha final do worker** em `backend/src/lib/queue.ts`. Depois de esgotar os retries, a sessão deixa de ficar ocupada também após uma reconexão.
3. **Adicionada semântica automática ao roteiro copy-first.** No modo Auto, o roteiro é encaminhado diretamente como estrutura aprovada. No Manual, a pausa e a aprovação continuam. O texto inicial do fluxo agora corresponde ao modo selecionado.
4. **Adicionado suporte a PDF como contexto multimodal do Gemini** em `backend/src/agents/brain/index.ts` e `backend/src/lib/chatMessageParts.ts`; o limite do backend foi alinhado aos 5 anexos da interface. PDF não é tratado como URL de imagem na montagem dos assets do pipeline: para inserir uma logo exatamente no slide, ainda é necessário fornecer PNG/SVG oficial, ou um asset raster/SVG já cadastrado na marca.
5. **Adicionada configuração `BULLMQ_PREFIX`** a todas as filas e workers BullMQ, com padrão `bull` para preservar o namespace existente. Isso permite testar com um namespace exclusivo sem consumir jobs compartilhados.
6. **Adicionado controle `ZOMBIE_POST_SWEEP_ENABLED`**. O padrão mantém a varredura existente habilitada; pode ser desligada no processo de teste para que sua inicialização não marque posts antigos de outras sessões como falhos.
7. **Adicionada cobertura automatizada** para falha de fila, fluxo Auto e envio de PDF/limite de anexos, em `backend/src/__tests__/brainAdviceInterrupt.test.ts` e `backend/src/__tests__/brainMessageParts.test.ts`.
8. **Corrigido o cliente WebSocket** em `frontend/src/hooks/useFabricaWs.ts` para tratar o evento genérico de erro como estado não ocupado e limpar o rótulo de progresso.
9. **Adicionada redação de credenciais Redis nos logs** em `backend/src/config.ts`, `backend/src/server.ts` e `backend/src/worker.ts`: os logs agora mostram somente host e porta; `backend/src/__tests__/config.test.ts` cobre URI com usuário/senha e entrada inválida.

### Custos e benchmark

- O app já registra automaticamente tokens de entrada, saída e raciocínio informados pelo `usageMetadata` do Gemini e estima o custo por modelo; os testes de `geminiTracing` e `generationCost` cobrem esse caminho. Isso não é fatura da Google: preços vêm da tabela configurada no Designer.
- **Adicionado** `docs/benchmark/BASELINE-DESIGNER.md`, gerado pelo script somente leitura sobre 2 gerações concluídas desde 04/10. Mediana observada: 3min37s e US$ 0,4257 estimados por apresentação de 7 slides. Amostra pequena; não serve como garantia de custo/qualidade.

### Verificação antes do teste ao vivo

- Backend: 846 testes aprovados, TypeScript aprovado. O lint completo falha com 111 ocorrências; o lint dos quatro arquivos de backend editados mostra apenas 10 erros em regiões preexistentes não alteradas de `brain/index.ts`.
- Frontend: build e 128 testes aprovados. Lint global continua com falhas preexistentes (65 erros/70 avisos em arquivos do projeto); o hook alterado passou no lint isolado ao excluir a regra antiga `react-hooks/set-state-in-effect`, já violada no efeito de montagem existente.
- **Remoções:** nenhuma. As modificações locais preexistentes em `.claude/launch.json` e `backend/scripts/tmpAmanda.ts` não foram alteradas.

### Reteste real da Fábrica (2026-10-06)
- O usuário ligou o modo Auto e autorizou retomar. Aprovei o roteiro pendente `VAREJO+ PIUMHI` e iniciei o lote completo de cinco slides.
- Evidência visível na interface: `5 slides · gerando…`, indicador inicial 30%, custo estimado US$ 0,14; API criou o post `48c4b263-a0c6-455a-ad3f-079b9c853f09` e registrou chamadas Gemini no pipeline.
- Estado no último acompanhamento: ainda `gerando`; não abri nem analisei o preview/design. Manter o lote no estado atual até o worker concluir e verificar apenas status/contagem/custo.

### Correção visual do deck VAREJO+ PIUMHI (2026-10-06)
- A pedido do usuário, usei o chat da Fábrica para editar o deck existente, sem gerar uma nova apresentação.
- Removidas as imagens de pessoas/mercado geradas por IA nos slides 1 e 3; adicionadas áreas limpas para inserir fotos reais posteriormente (não havia foto real anexada).
- Ajustados os slides 4 e 5 conforme revisão: texto mais legível e composição editorial assimétrica no 4; removidas as barras de gráfico genérico e reorganizados os elementos com campos/linhas no 5.
- Copy aprovada mantida. UI confirmou conclusão e salvamento; custo estimado mostrado na interface: US$ 0,41. Não abri o preview para inspeção visual.
- A interface ainda exibe a revisão anterior como “Peça reprovada”; essa avaliação é anterior às edições e não foi rerodada automaticamente. Não aprovei o deck pelo usuário.

## Moodboards multimodais e reteste comparativo — 2026-10-06

**Autorização:** “Pode seguir”, após a proposta de corrigir a passagem dos moodboards, revisar o estado do deck e repetir a geração para comparação. O usuário também pediu não abrir/ver o design pronto.

### Alterações adicionadas

1. **Preservação dos anexos no copy-first:** `pendingPlan` agora armazena imagens anexadas com papel (`style-reference` ou `content-asset`); o modo Auto e a aprovação manual encaminham a mesma lista até o pipeline. Nomes como moodboard/mood board/referência visual recebem papel de referência visual.
2. **Entrada multimodal no artista HTML:** moodboards são buscados do R2 da mesma marca, limitado ao caminho `brands/<slug>/chat-attachments/`, no máximo 3 arquivos e 8 MB cada, somente JPEG/PNG/WebP. Seus pixels são anexados às chamadas Gemini como referências de estilo, com instrução explícita para nunca colocar o moodboard no slide. Eles deixam de ser listados como fotos/assets para inserção.
3. **Diagnóstico:** log separado `visualMoodboardCount` distingue moodboards de referências cadastradas da marca.
4. **Regressão coberta:** teste em `brainAdviceInterrupt.test.ts` confirma que uma referência visual sobrevive à pausa do roteiro e chega ao job após aprovação manual.
5. **Remoções:** nenhuma. Nenhum arquivo de fonte comercial foi baixado, adicionado ou embutido. Queens/Aeonik ainda dependem dos binários licenciados e de direitos de uso na apresentação; nesta geração o sistema substituiu por Playfair Display/Manrope.

### Verificação

- `pnpm run build` do backend: passou.
- `pnpm test -- brainAdviceInterrupt.test.ts`: 16/16 passaram. (A execução inicial do novo caso usou uma mensagem menor que o limiar de copy-first; o fixture foi ajustado e a execução final passou.)
- Geração real pela Fábrica: post novo `80e9a387-863f-4126-bf9e-489487bebfb1`; entrada do pipeline registrou `visualMoodboardCount=2`, worker concluiu, UI mostrou **5 slides**, **US$ 0,37 estimados**, **Salvo** e revisão **Aprovada** (nota 68). Não abri o botão Preview nem fiz inspeção visual.
- O revisor anterior de 45 pontos foi substituído pela avaliação aprovada do novo post; não editei nem substituí o deck anterior `48c4b263-a0c6-455a-ad3f-079b9c853f09`.
- Limite da comparação: a conversa compartilhada do GPT informa entrega de cinco imagens e reserva de áreas de foto/logo, mas os arquivos das imagens não estavam acessíveis para inspeção e não há custo equivalente visível. Portanto há comparação verificável de processo, especificação, contagem e revisão; qualidade visual lado a lado/custo GPT não foram medidos nesta rodada.
