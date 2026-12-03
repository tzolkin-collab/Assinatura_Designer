# Propostas: os limites do agente ao criar no Designer (MCP)

> PO: Claude. Origem: sessão de 25/10/2026, em que um agente real (Claude) criou peças pelo conector, e a pergunta "você se sente limitado?". Cada problema abaixo foi **conferido no código** e, quando possível, **testado**. Onde documento e código divergem, vale o código. 🟡 = não confirmado. Nenhuma linha de código de produto foi alterada para escrever este documento.
> Regras de dev: as de `docs/po/briefs-mcp-teste-real.md` (sem banco real, sem deploy, sem push, `git add` só dos próprios arquivos).

## Correções ao que eu disse antes

1. **"Nenhuma ferramenta mostra o resultado" estava errado.** O `start_frontend_session` (escopo `designer.preview`) já existe e já está registrado (`backend/src/mcp/tools/frontendSession.ts`, brief `docs/po/brief-sessao-de-navegador-mcp.md`). Esta conexão foi feita **sem** o escopo, e a chamada voltou "requires additional permissions". O problema é de consentimento e de alcance (ver P1), não de ferramenta ausente.
2. **A tentativa de exportar para o Canva apagou a conexão do Canva do usuário** (efeito colateral do código, ver P7): o `get_integrations_status` mudou de `connected: true` para `false` logo depois da falha. O acesso já estava vencido desde 22/07 e a renovação falhou, então a conexão não funcionava de qualquer jeito, mas é preciso **reconectar**.

## Resumo e ordem sugerida

| # | Problema | Já existe algo? | Proposta | Pri | Esforço 🟡 |
|---|---|---|---|---|---|
| P1 | O agente não vê a peça renderizada | Sim: sessão de navegador (`designer.preview`) | Reconectar com o escopo + `render_preview` (imagem direto na resposta, para agentes sem navegador) | **P0** | P (reconectar) + M |
| P2 | Logo vem com o fundo "queimado" no arquivo | Não | Registrar a cor exata do fundo de cada variante; gerar versões **transparentes** na importação | **P0** | P + M |
| P3 | Só dá para usar texto aprovado; o agente não propõe texto | Parcial: o status "em revisão" já existe, o MCP não o grava | `save_presentation` aceitar texto como **sugestão** (em revisão), que bloqueia exportar até aprovar | P1 | M |
| P4 | Foto: só enquadramento; entrada limitada por base64 | Parcial | `treatment` (P&B, contraste) no `set_slide_photo`; `import_asset` por link público; upload pelo app como caminho oficial | P2 | M |
| P5 | Não renomeia, move nem apaga peças | Planejado (`update_design_meta` P1, `delete_design` P2) | Antecipar `update_design_meta` | P1 | P |
| P6 | Brief com instruções que se contradizem | Não | Notas antigas viram "não vinculantes" + avisar conflito no brief e na tela | **P0** | M |
| P7 | Canva: erro genérico, "conectado" que engana, desconecta sem avisar | Parcial (`CanvaSessionExpiredError` existe e some no meio) | Erro com ação ("reconecte"), status honesto, não apagar token sem avisar | P1 | P |

**Ordem:** P6 e P2 primeiro (afetam a qualidade de toda peça e são baratos), depois P1 e P7 (destravam o teste real e a confiança), P5 e P3, por último P4.

---

## P1. O agente não vê a peça que criou

**Evidência.** O conector só devolve a conferência de texto. Para ver os slides, o PO precisou montar login e captura próprios. A ferramenta `start_frontend_session` existe, mas `start_frontend_session` → "This connector requires additional permissions" nesta conexão.

**Causa.** (a) O escopo `designer.preview` nasce **desligado** e só vale para conexões feitas depois do #126; (b) a sessão devolve um **link para um navegador**, e muitos clientes (chat do Claude, ChatGPT sem navegador) não têm um. O agente continua cego.

**Proposta.**
1. **Reconectar** o conector marcando `designer.preview` (ação do dono, sem código).
2. **`render_preview`** (já previsto em `docs/MCP-DESIGNER-PLANO-FERRAMENTAS.md`, linha `POST /posts/render-batch`, hoje P2; **subir para P0**): recebe `brandSlug`, `postId`, `slide` (1 a N, opcional) e devolve o slide como **imagem na própria resposta** (conteúdo `image`, PNG reduzido a ~1280 px). Reaproveita `renderHtmlToPng` e `resolveRenderableDeckWithFonts` (`routes/posts.ts`, `lib/htmlRaster.ts`).
3. Frase do `start_frontend_session` quando falta escopo: dizer **qual** escopo e **como** reconectar.

**Aceite testável.**
- [ ] `render_preview` de um slide devolve uma imagem com as dimensões esperadas em menos de ~5 s 🟡 (medir).
- [ ] Escopo `designer.read` basta; marca fora da conexão é recusada com a mesma mensagem das outras ferramentas.
- [ ] Limite de taxa por conexão (render gasta CPU) e teto de slides por chamada (ex.: 6).
- [ ] A imagem **não** inclui conteúdo que o usuário não poderia ver (mesma regra de marca e papel do registro central).
- [ ] Testes automáticos de escopo, marca, limite e slide inexistente; suíte do MCP verde.
- [ ] **Na tela:** um agente sem navegador cria uma peça e descreve o slide a partir da imagem.

**Risco.** Resposta com imagem grande pesa no contexto do agente: limitar tamanho e quantidade.

---

## P2. O logo tem o fundo "queimado" no arquivo

**Evidência (medida).** Os 14 logos da Amanda são PNG **RGB, sem canal alfa**. O fundo do arquivo é `(65,11,28)` e a paleta oficial é `#410C1C` = `(65,12,28)`: **um nível de diferença**, que aparece como uma linha fraca na capa do manifesto quando o logo é posto sobre o fundo da paleta. No creme, `(251,248,235)` contra `#FCF9EB` = `(252,249,235)`. Além disso, o logo só combina com o fundo para o qual foi desenhado; para qualquer outro fundo o agente precisa omitir ou pôr uma faixa (`logoRule`).

**Experimento (viabilidade).** Os arquivos são de **duas cores** (fundo + tinta). Derivei a versão transparente por projeção entre as duas cores (alfa = cobertura da tinta) e recompus em fundos **novos** (vermelho sobre creme, vinho sobre azul-gelo): o resultado fica **limpo**. Erro médio por pixel: **0,05 a 0,7 de 255**. Detalhe: sobrou uma linha de 1 px na borda de um dos testes, resolvido com corte de 1 px (🟡 confirmar no código final).

**Causa.** A ficha guarda cada logo como um arquivo por fundo (`profile.logo.files`), sem metadado da cor do fundo e sem versão transparente.

**Proposta.**
1. **Rápido (P):** ao importar o logo, amostrar o canto e gravar `bgHex` exato; `get_designer_brief` passa a trazer `logoVariants[].bgHex` e a `logoRule` manda usar **esse** hex como fundo da área do logo (ou a faixa com essa cor). Elimina a linha fraca.
2. **Estrutural (M):** na importação, se o arquivo tem 2 cores dominantes, gerar `*-transparente.png` (sharp, já dependência do backend) com a cor da tinta e o corte de 1 px; expor `transparentUrl` e `ink`. Regra nova: sobre fundo diferente, usar a versão transparente (a mesma tinta) ou outra variante pré-tingida. Logo com 3 ou mais cores ou degradê: **não** derivar (marcar e avisar).
3. Nunca permitir inversão ou redesenho (regra existente continua).

**Aceite testável.**
- [ ] Para os 14 logos da Amanda, `bgHex` bate com o pixel do canto (teste com a imagem real).
- [ ] A versão transparente recomposta sobre o fundo original difere do original por no máximo ~1 nível por canal em média e sem borda visível (teste de imagem).
- [ ] Logo com 3+ cores não gera derivada e o brief avisa.
- [ ] Peça de teste com o logo sobre os 4 fundos da paleta: nenhum retângulo visível (conferir com `render_preview`/captura).
- [ ] O fluxo atual (variantes por fundo) continua funcionando para quem não tem derivada.

**Risco.** Logos com realces ou texturas perdem detalhe na derivação: por isso só com 2 cores e com revisão visual na importação 🟡.

---

## P3. O agente só pode usar texto aprovado, então não propõe texto

**Evidência.** As regras proíbem acrescentar texto (numeração, legenda, rótulo, frase de apoio). Isso protege a fidelidade (o verificador acusou o "11h" plantado), mas faz o agente **reaproveitar** texto de peça antiga em vez de propor conteúdo. O modelo de texto já tem o status `in-review` ("diagramar como rascunho, mas a peça não pode ser chamada de final", `designerBrain/textStatus.ts`) e o app trava a exportação (`finalGate`).

**Causa.** O `save_presentation` **não grava** `content.finalGate`; só o pipeline interno (`agents/pipeline.ts`) grava. Logo uma peça salva pelo MCP nunca fica "em revisão" e o agente não tem como dizer "este texto é sugestão".

**Proposta.** Em `save_presentation`, por slide: `textStatus: 'approved' | 'in-review'`.
- `approved` (padrão quando há `approvedText`): como hoje.
- `in-review`: o texto da arte **não** é conferido contra um aprovado; a peça grava `finalGate.blocking` com o slide, fica `DRAFT` e a exportação é recusada com `draft_not_final` até o usuário aprovar. O texto sugerido aparece no editor marcado "em revisão", e o usuário aprova ou troca.
- Regra no brief: o agente pode sugerir texto **só** nesse status, e deve dizer ao usuário que é sugestão.

**Decisão do dono (fechada em opções).** (a) Manter a regra atual (só aprovado); (b) permitir sugestão em revisão como acima; (c) sugestão só para slides que o dono marcar. **Recomendo (b).**

**Aceite testável.**
- [ ] Slide `in-review` salva sem acusar divergência, a peça fica `DRAFT` e `finalGate.blocking` lista o slide.
- [ ] `export_file` e `export_to_canva` recusam com `draft_not_final`; com `confirmarRascunho: true` passam (como hoje).
- [ ] O editor mostra o estado e permite aprovar (a tela da Fábrica já lê `finalGate`: 🟡 conferir se o Editor também mostra) e, aprovado, a trava some e o histórico guarda a versão.
- [ ] Slide `approved` continua com a conferência literal (teste de regressão).

**Risco.** Afrouxar a fidelidade: mitigado porque o texto sugerido **nunca** sai como final sem aprovação humana.

---

## P4. Foto: o agente só enquadra, e a entrada tem limites

**Evidência.** `set_slide_photo` só aceita `position` e `fit` (`lib/photoSlot.ts` grava `object-fit` e `object-position`). Não há P&B nem ajuste de contraste, que a marca da Amanda valoriza ("P&B é permitido e valorizado"). A entrada `upload_asset` leva a imagem em **base64 dentro da chamada**, teto de 10 MB; um agente de chat não alcança um arquivo colado na conversa. Nesta sessão só funcionou com um script que grava **direto** no banco (fora do caminho oficial).

**Proposta.**
1. **`treatment`** em `set_slide_photo`: `none` | `bw` | `contrast` | `warm` | `cool`, aplicado como CSS `filter` **não destrutivo** no `<img>` do espaço (o arquivo original não muda; a regra de foto real permite tratamento). 🟡 Confirmar que o sanitizador de HTML aceita `filter` no `style` e que o PPTX exportado o preserva (senão, rasterizar o recorte).
2. **`import_asset` fonte `url`** (já prevista no plano para canva/drive/asana): aceitar um **link público https** (usar o funil `isPublicHttpUrl`, tetos de tamanho e tipo), para quem tem a foto numa URL.
3. **Caminho oficial para foto colada no chat:** upload pelo app (já existe) e o agente usa pelo nome ou etiqueta. Não construir URL assinada de upload agora (agentes de chat não conseguem enviar bytes).
4. O script de upload (`loadAmandaPhotos.ts`) vira **ferramenta de operação** documentada, com simulação por padrão (já é).

**Aceite testável.**
- [ ] `set_slide_photo` com `treatment: bw` produz `filter:grayscale(1)` no `<img>` e o PNG exportado fica em P&B; `none` remove o filtro.
- [ ] O tratamento sobrevive a trocar a foto, mudar o enquadramento e restaurar versão (testes).
- [ ] `import_asset` por URL recusa endereço interno/privado (SSRF), tipo não imagem e arquivo acima do teto.
- [ ] Documentação diz qual caminho usar em cada situação.

---

## P5. O conector não renomeia, move nem apaga

**Evidência.** As peças criadas ficaram com "(para aprovação)" no nome e o conector não consegue tirar o sufixo; renomear exigiria reenviar o deck inteiro. Não existe `update_design_meta`, `delete_design` nem `manage_folder` entre as 22 ferramentas registradas (`backend/src/mcp/tools/`). O plano os lista (`update_design_meta` P1, `delete_design` P2 com escopo `designer.delete`, `manage_folder` P2/P3).

**Proposta.** **Antecipar `update_design_meta`** (nome, pasta; `status` só com `edit_all`) como P1 (barato: a rota `PUT /posts/:id` já existe). Manter `delete_design` com escopo próprio, `destructiveHint` e confirmação, e **só** para peças criadas pela conexão ou com `edit_all`.

**Aceite testável.**
- [ ] `update_design_meta` renomeia a peça criada pela conexão, grava no histórico e recusa peça de outra origem sem `edit_all`.
- [ ] Mover para pasta de **outra marca** é recusado.
- [ ] Teste de papel: VIEWER não renomeia.
- [ ] `delete_design` (se entrar): exige escopo `designer.delete`, não apaga peça publicada sem despublicar antes, e o aceite inclui o que acontece com os arquivos da biblioteca (não são apagados).

---

## P6. O brief traz instruções que se contradizem

**Evidência (tzolkin).** `get_designer_brief` devolveu, dentro de `rules`, "use fotos do Unsplash", "Space Grotesk" e cores `#0A0E1A`/`#7C5CFF`, enquanto o contrato do HTML e a regra de foto proíbem banco de imagem e o kit da marca é Montserrat e Inter em preto e branco.

**Causa (conferida).** A marca não tem ficha salva (`derived: true`, 21% completa). Na migração, as "Instruções do agente" antigas foram para `legacyNotes` ("Instruções do agente (antes da ficha)") e `buildPipelineBrainContext` as injeta **inteiras** no `rules` como se fossem regras vinculantes. Ninguém checa se contradizem as regras globais.

**Proposta.**
1. **Dados (imediato, dono):** preencher a ficha da tzolkin e remover do texto antigo o que contradiz (Unsplash, Space Grotesk, cores fora da paleta).
2. **Produto:** tratar `legacyNotes` como **não vinculante**: o brief as traz num bloco próprio ("Notas antigas, não são regras") **depois** das regras vinculantes, e diz explicitamente que as regras globais prevalecem.
3. **Linter de conflito:** ao montar o brief e ao salvar a ficha, detectar padrões que contrariam regras globais (banco de imagem, fonte fora da tipografia, hex fora da paleta, "gerar pessoa") e devolver `warnings[]` no brief e um aviso na tela do Cérebro e em "Agente e memória".

**Aceite testável.**
- [ ] Para a tzolkin, o `rules` não apresenta "Unsplash" como regra; aparece como nota antiga com aviso.
- [ ] `warnings[]` lista cada conflito com o trecho e a regra violada.
- [ ] Marca sem notas antigas: brief **idêntico** ao de hoje (regressão).
- [ ] Teste unitário do linter com os 4 padrões acima e com texto limpo (sem falso positivo).

---

## P7. Canva: erro genérico, "conectado" que engana e desconexão silenciosa

**Evidência (reproduzida).**
1. `get_integrations_status` mostrava `canva.connected: true` com `expiresAt: 2026-07-22` (vencido há 3 meses).
2. `export_to_canva` falhou com "A exportação falhou no servidor. Tente de novo; se repetir, avise o usuário."
3. Em seguida o status passou a `connected: false`, `expiresAt: null`: o código de renovação (`canvaClient.getValidAccessToken`) **apaga os tokens** quando a renovação falha e lança `CanvaSessionExpiredError`, mas o MCP troca qualquer falha de job por uma frase única (`exportTools.ts`, `publicFailure`).

**Proposta.**
1. `publicFailure`: reconhecer a expiração e responder com ação: "O acesso ao Canva expirou. Reconecte em Configurações > Integrações e tente de novo", com código `canva_reconnect`.
2. `get_integrations_status`: quando `expiresAt` já passou, devolver `connected: false` com `reason: 'expired'` (ou tentar renovar) em vez de `true`.
3. Não limpar os tokens sem registrar o motivo e sem avisar o usuário na tela de Integrações ("seu acesso ao Canva expirou").

**Aceite testável.**
- [ ] Com token expirado e renovação falha: o job termina `failed` com `canva_reconnect` e a mensagem acima.
- [ ] `get_integrations_status` nunca devolve `connected: true` para token vencido.
- [ ] Integrações mostra o estado "expirado" depois da falha.
- [ ] Erro de rede ou do Canva (não de sessão) mantém a mensagem genérica e **não** apaga o token.

---

## Decisões que são do dono (opções fechadas)

| # | Decisão | Opções | Recomendação |
|---|---|---|---|
| D1 | Escopo `designer.preview` | (a) reconectar agora; (b) esperar o `render_preview` | (a) e (b) |
| D2 | Texto sugerido pelo agente (P3) | (a) manter só aprovado; (b) sugestão "em revisão"; (c) só em slides marcados | (b) |
| D3 | Tratamento de foto (P4) | (a) não; (b) só P&B e contraste; (c) conjunto maior | (b) |
| D4 | Apagar peças pelo agente (P5) | (a) nunca; (b) só as criadas pela conexão | (b), depois |
| D5 | Fotos geradas por IA que já estão na biblioteca da Amanda | (a) manter; (b) apagar | (b), com você confirmando arquivo a arquivo |

## Fora do escopo (de propósito)

Geração de imagem ou de pessoas, banco de imagem, mudar o contrato de segurança (escopos, marca, papel), nova versão do cérebro, e as ferramentas dos lotes 2 a 4 que não estão acima.
