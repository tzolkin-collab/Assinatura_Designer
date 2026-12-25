# Criatividade do agente que desenha pelo MCP

> 02/12/2026. Plano aprovado pelo Gustavo depois do deck "O Empreendedor que Cresce" (Amanda Coelho).

## Diagnóstico

O MCP do Designer ajuda o agente a ser **fiel** à marca. Para ser **criativo**, ajuda quase nada.

No deck da Amanda, o Antigravity chamou o MCP 18 vezes: brief, brand kit, perfil, assets, espaços de foto, leitura e gravação.

- **Do MCP vieram:** paleta, fontes próprias com `@font-face`, fotos reais, regras da marca, a conferência do texto aprovado (sem divergências), versões e exportação.
- **De fora vieram:** o roteiro de 18 slides (escrito noutra sessão), os prints do template "Minimal Business" que serviram de referência, a ideia da letra recortada com foto e as faixas crescentes.
- **O motion bem feito também veio de fora.** O painel de animação só aplica entradas prontas, iguais em todo slide. A versão ao vivo (letra que atravessa as seis forças, radar nascendo do "E") foi escrita à mão, fora do contrato, porque ele proíbe script e isola cada slide num iframe.

O que trava a criatividade hoje:

1. **O agente desenha às cegas.** Nenhuma ferramenta devolve o slide renderizado. Ele escreve HTML e recebe só texto de volta.
2. **Não há repertório visual.** O brief traz regras em texto, sem referências, sem as composições que a marca já aprovou e sem vocabulário de layout.
3. **O contrato fecha portas.** Sem script, slides isolados e numeração de seção contada como "texto acrescentado".
4. **O deck não tem visão de conjunto.** O brief é por slide; fio narrativo, seções e ritmo não têm onde ser ditos.

## Plano

A referência de vídeo trazida pelo Gustavo (extração de frames, biblioteca de assets, tabela de curvas, memória fixa, roteiro estruturado, QA visual separado) foi adaptada para apresentações. Cada item diz onde o agente mais erra e como travar o erro.

### 1. Ver o que desenhou e conferir separado (QA visual) — **em andamento**

- **Onde o agente erra:** confia que "salvou sem erro = ficou bom". Texto cortado na margem, sobreposição e foto cortando rosto passam despercebidos.
- **Como travar:**
  - Ferramenta `render_slides` devolve a imagem de cada slide e uma conferência objetiva medida no próprio Chromium: texto fora do canvas, texto cortado pela caixa, texto sobreposto, letra pequena demais.
  - O agente recebe junto um checklist visual para responder olhando a imagem.
  - Quem confere não é quem desenhou: a conferência objetiva é código. O checklist é para o agente se corrigir, mas a aprovação final depende de a lista objetiva sair vazia.

### 2. Referências decompostas, não "copie esse estilo"

- **Onde o agente erra:** amostragem rasa. "Copia o estilo" vira estilo genérico, com cara de IA.
- **Como travar:** cada referência aprovada da marca vira um registro estruturado (`style_guide`), com paleta em HEX, espessura de filete, regra de camadas (ex.: foto recortada no glifo sobre fundo chapado), tipos de enquadramento e o que cada referência ensina ("letra gigante com foto: para sequências"). O brief entrega esse registro, não a imagem solta.

### 3. Biblioteca de composições (reuso, nada inline)

- **Onde o agente erra:** recria tudo do zero a cada slide. Isso gasta token, quebra a consistência entre slides e deixa o deck impossível de manter.
- **Como travar:** composições aprovadas (letra com foto, split bordô/creme, faixas crescentes, radar) viram peças registradas num catálogo visual da marca. Regra no contrato: se a composição existe no catálogo, use a do catálogo; se faltar, proponha primeiro como peça nova do catálogo.

### 4. Motion declarativo com tabela fixa de curvas — **runtime e ferramenta prontos**

- **Feito:**
  - O roteiro mora em `content.live` (validado em `frontend/src/lib/live-deck/spec.ts`) e roda em `frontend/public/live-deck/runtime.js`, com todos os slides num iframe `sandbox="allow-scripts"` de origem opaca.
  - O editor tem o botão "Ao vivo", e a apresentação pública usa o mesmo player quando a peça tem roteiro.
  - O deck da Amanda (cópia) já está nesse formato.
  - Ferramenta MCP `set_live_motion` (`backend/src/mcp/tools/setLiveMotion.ts`): schema estrito (`backend/src/design/liveDeck.ts`) que recusa curva, duração em ms e callback; confere cada seletor contra o HTML real de cada slide e devolve `issues`; guarda versão antes de gravar.
  - `save_presentation` mantém o roteiro ao refazer o deck; `get_design` com `includeSource` devolve o roteiro.
- **Falta:** testar com o Antigravity como cliente real.

- **Onde o agente erra:** movimento robótico (linear, `ease-in-out` genérico) e preset igual em todo slide, a tal "animação de Canva".
- **Como travar:**
  - O agente descreve papéis e relações (lead, apoio, decoração; "carrega a letra do slide anterior"; builds por clique), sem escrever script.
  - Um runtime único interpreta, como o `deck.js` do deck da Amanda: máscara de linha, cortina, assentar foto, desenhar traço, levar elemento de um slide para o outro.
  - As curvas e durações vêm de uma tabela fixa (expo.out para entrada, expo.inOut para cortina, power2.out para assentar foto); o agente não inventa curva.

### 5. Fonte da verdade fixa (sem autorreferência)

- **Onde o agente erra:** usa a última peça que ele mesmo fez como referência para a próxima, e os desvios se acumulam até a marca perder a identidade.
- **Como travar:** a regra no cérebro da marca diz que a fonte da verdade são as referências aprovadas e os tokens do `style_guide`, nunca as peças geradas antes. Peça gerada só entra no repertório depois de aprovada por uma pessoa.

### 6. Roteiro estruturado antes do HTML

- **Onde o agente erra:** escreve slide por slide sem arco. Fica sem clímax, com composições repetidas e sem fio entre seções.
- **Como travar:**
  - Antes do HTML, o agente entrega o roteiro em JSON: `slide_id`, `secao`, `papel` (abertura, tese, sequência, clímax, fechamento), `composicao` (do catálogo), `motivo` (o fio, ex.: a letra), `builds` e `duracao_fala_seg`.
  - O `save_presentation` confere o HTML contra esse roteiro.
  - Para vídeo (export WebM), a duração vem do áudio real (TTS com timestamps), nunca de estimativa por palavras por minuto.

### 7. Regras estruturais sem perder fidelidade

Numeração e rótulos de seção (01, 02, "Passo 3") passam a ser permitidos quando marcados como estruturais, sem contar como texto acrescentado. O texto aprovado continua literal.

## Ordem

1. `render_slides` + conferência objetiva (itens 1 e 6 da referência).
2. Roteiro estruturado e conferência contra ele (item 6 deste plano).
3. `style_guide` das referências + catálogo de composições (itens 2 e 3).
4. Motion declarativo com a tabela de curvas (item 4), partindo do `deck.js` do deck da Amanda.
5. Regra de fonte da verdade e regras estruturais (itens 5 e 7), que são texto no cérebro e no contrato.

Cada etapa é testada com o Antigravity como cliente real do MCP, refazendo slides do deck da Amanda.

## Pendente de decisão

Em 22/11/2026 ficou registrado que o app do Canva no ChatGPT cobre a promessa central do Designer, e o escopo ficou para decidir. Os itens 1 a 3 e 5 a 7 melhoram o Designer como ele é. O item 4 (apresentação ao vivo com motion de verdade e fidelidade à marca) é o que o Canva não entrega e pode ser o motivo de o Designer existir.
