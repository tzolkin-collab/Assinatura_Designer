# Modelo da arte por peça

## O que é

A janela de ativação da IA mostra os dois modelos do Gemini que podem fazer a arte, com um deles marcado como recomendado para aquela peça e uma frase com o motivo. A pessoa pode trocar antes de ativar. A janela abre uma vez por conversa (ver `08_ativacao_da_ia_por_conversa.md`); depois, o modelo se troca no controle "IA ativa", ao lado do campo de mensagem, que mostra a recomendação para a peça do momento. A opção escolhida vai junto com cada mensagem e vale para a geração que ela disparar.

Pedido do Gustavo em 03/12/2026: "Ele deve recomendar o modelo mais eficaz para cada apresentação."

| Opção | Modelo (padrão) | Variável de ambiente |
|---|---|---|
| `padrao` | `gemini-3.1-pro-preview` | `GEMINI_DESIGN_DOCUMENT_MODEL` |
| `alternativo` | `gemini-4-hydrogen` | `GEMINI_ARTIST_ALT_MODEL` |

## Regras

1. A tela manda a opção (`padrao` ou `alternativo`), nunca o nome de um modelo. O servidor valida e traduz para o modelo configurado.
2. Sem opção na mensagem, vale o modelo padrão. O servidor não troca de modelo sozinho.
3. A opção fica presa à peça. Retomar uma pausa (amostra de estilo, aprovação de imagens), ajustar slides e refazer após recusa usam o modelo em que a peça começou. Na pausa a janela mostra a opção travada.
4. A janela só mostra os modelos quando quem pergunta consegue mandar a opção (mensagem, "Pausar e enviar" e resposta a pergunta). Ela abre uma vez por conversa; trocar o modelo depois fica no controle "IA ativa", nunca numa pergunta nova. Nas outras ações ela continua como era.
5. Falha do modelo alternativo não cai para um modelo de chat: ele tem tier próprio em `geminiRetry.ts`, sem reserva, e o tempo limite longo da arte.
6. A opção fica gravada na conversa, que expira no Redis. Um ajuste feito depois que a conversa expirou usa o modelo padrão.

## A recomendação

Uma coisa só decide: quantos slides a peça tem. A contagem vem do roteiro da conversa quando ele existe; antes disso, do formato marcado na barra de formatos e, quando a barra não diz nenhum, do último formato que a conversa declarou.

Essa última volta existe porque a barra de formatos volta para "Livre" depois de cada envio. Só a primeira mensagem informa o formato: sem guardá-lo, a janela da mensagem seguinte dizia "ainda não dá para saber o tamanho da peça" e recomendava o modelo de deck — na conversa em que a pessoa acabara de pedir um post 4:5. O formato declarado vai junto da mensagem e fica na conversa (`declaredFormat`, em `studio/sessionStore.ts`); um formato novo marcado na barra vence o guardado, porque é uma escolha que a pessoa acabou de fazer.

| Peça | Recomendado | Por quê |
|---|---|---|
| Um slide (post único, story) | alternativo | Medido: mesmo texto aprovado, mais rápido, cerca de metade do custo |
| Vários slides (apresentação, carrossel, e-book) | padrão | Prudência: custo igual no teste, e o alternativo ainda não rodou num deck longo |
| Tamanho desconhecido (nunca declarado, Reels) | padrão | Sem informação, fica o modelo que o Designer já usa |

A regra está em `recommendArtistModel` (`backend/src/ai/artistModel.ts`), com as frases que a janela mostra.

## Medição de 03/12/2026

Método: `backend/scripts/medirModelosDaArte.ts` envia o mesmo pedido, com o prompt real do artista (`generateHtmlDesignBatched`), a cada modelo, com a mesma configuração do pipeline (JSON, raciocínio 12.288, saída 32.768). Marca fictícia, sem banco, sem fila. O custo é o da chamada da arte, calculado dos tokens que a API devolveu e do preço de tabela lido no mesmo dia.

Post único (1 slide, 1080x1350), uma amostra por modelo:

| Modelo | Tempo | Custo | Resultado |
|---|---|---|---|
| gemini-3.1-pro-preview | 42,6 s | US$ 0,088 | Texto aprovado inteiro, sem texto inventado |
| gemini-4-hydrogen | 26,0 s | US$ 0,043 | Texto aprovado inteiro, sem texto inventado |
| gemini-4-neon | 74,8 s | US$ 0,136 | Texto aprovado inteiro, sem texto inventado |
| gemini-3.8-flash | 63,9 s | US$ 0,043 | Inventou textos ("Vagas limitadas", "Exclusivo para criadoras") |
| gemini-4-carbon | sem resposta em 240 s | n/d | n/d |

Deck de 3 slides (1920x1080, um lote):

| Modelo | Amostras | Tempo | Custo | Resultado |
|---|---|---|---|---|
| gemini-3.1-pro-preview | 2 | 30,5 s e 35,8 s | US$ 0,062 e US$ 0,071 | Uma limpa. Na outra, estilizou um contêiner que não escreveu no HTML: 2 dos 3 slides saíram com texto escuro sobre o fundo escuro do raster |
| gemini-4-hydrogen | 2 | 44,2 s e 38,9 s | US$ 0,077 e US$ 0,066 | As duas limpas, com o mesmo sistema visual nos 3 slides |
| gemini-4-neon | 1 | 90,1 s | US$ 0,175 | Limpa |
| gemini-3.8-flash | 1 | 62,2 s | US$ 0,036 | Inventou textos em todos os slides ("Programa executivo", "Estrutura comprovada") |
| gemini-4-carbon | 1 | sem resposta em 240 s | n/d | n/d |

O que a medição não cobre:

- É a primeira versão que o modelo devolve. No pipeline, a revisão medida (`measuredQa.ts`) e o revisor visual rodam depois e podem corrigir um slide ilegível. Não foi testado se corrigem o defeito visto no 3.1 Pro.
- Deck de mais de um lote (4 slides ou mais), slides com imagem, e-book, Reels.
- Uma ou duas amostras por caso. O raciocínio varia de uma chamada para outra, e o custo junto.
- Nenhuma geração real foi feita: gravaria no banco de produção.

🟡 HIPÓTESE: num deck longo o alternativo mantém o resultado do teste de 3 slides. Um deck real nele é o que falta para decidir se a recomendação de vários slides muda.

## Por que não há valor em dinheiro por opção

A expectativa de gasto da janela vem da mediana das últimas gerações, que são todas do modelo padrão. A medição não sustenta um número para o outro modelo: ele custou metade num post e o mesmo num deck de 3 slides, porque escreve e raciocina mais por slide apesar do preço menor por token. O que foi medido aparece na frase do motivo.

## Outros achados da medição

- `gemini-2.5-pro` e `gemini-2.5-flash` foram desligados em 01/12/2026. Conferido por chamada real: `gemini-2.5-pro` é respondido por `gemini-3.8-flash` e `gemini-2.5-flash` por `gemini-3.5-flash-lite`. O chat (`config.models.brain`) e o roteiro (`config.models.fast`) ainda apontam para esses nomes.
- A reserva do tier da arte é `gemini-2.5-pro`, hoje respondida pelo `gemini-3.8-flash`, o modelo que inventou texto nas duas amostras.
- `gemini-4-carbon` não respondeu em 240 s em nenhuma das duas chamadas. O tempo limite da arte no pipeline é de 150 s.

## Como mudar

- Trocar o modelo de uma opção: variável de ambiente da tabela acima (no EasyPanel, e Deploy em seguida).
- Trocar a regra ou as frases: `recommendArtistModel`, com os testes em `backend/src/__tests__/ai/artistModel.test.ts`.
- Refazer a medição: o script acima, com chave por variável de ambiente e teto de gasto obrigatório. Gasta API de verdade.
