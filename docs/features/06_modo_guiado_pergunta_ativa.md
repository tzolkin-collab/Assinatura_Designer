# Modo guiado e pergunta ativa — as regras

> Escrito em 2026-12-03, depois de o comportamento anterior ser reprovado em uso real
> ("respondo no chat e a pergunta volta; o pop-up reaparece; o bot não lembra de nada").
> Este documento é a regra; o código do cérebro e do pipeline obedece a ele.

## O que é

A **pergunta ativa** é um cartão na própria thread do chat da Fábrica, com a pergunta,
de 2 a 4 opções clicáveis, um campo "outro caminho" e (às vezes) "pular". Quem a emite
é o Agente Cérebro, pela tag `[QUESTION:{...}]`, ou o próprio sistema, nas pausas do
pipeline. O **modo guiado** é o modo em que o sistema pergunta antes de gerar; no **modo
automático** ele decide sozinho.

## As sete regras

### 1. Quando o sistema pode perguntar

- Só **antes da primeira geração da conversa**, e só o que ainda não foi decidido.
- **Nunca** enquanto a geração está em curso (`running`, `reviewing`, `revising`).
- **Nunca** depois de a conversa já ter gerado uma peça: dali em diante o pedido vira
  ajuste, e ajuste não se pergunta — se faz, e a pessoa corrige o que não gostou.
- **Peça pronta não deixa pergunta ativa.** O antigo "O que achou do resultado?" saiu:
  a decisão sobre o resultado já tem lugar próprio — o aviso "Pronto"/"Revisar" (com
  Aprovar e Refazer) e o próprio chat. Duas formas de pedir a mesma coisa é uma a mais.
- Se a pessoa pediu modo automático, ou disse "pula", o sistema **não pergunta mais
  nada nesta conversa** e decide como diretor criativo.

### 2. Quantas perguntas

- **Uma por vez.** Existe no máximo uma pergunta ativa por sessão; uma nova substitui a
  anterior, nunca empilha.
- **No máximo 2 perguntas do modelo por conversa** antes da primeira geração. Alcançado
  o teto, o sistema decide o resto sozinho e gera. Perguntar bem é perguntar pouco.
- As **pausas do sistema** (amostra de estilo, candidatos de imagem da biblioteca,
  regra de foto real, aprovação do roteiro) **não entram nesse teto**: não são dúvidas
  do modelo, são pontos de decisão do pipeline, com resposta determinística.

### 3. O que conta como resposta

Vale como resposta **qualquer** coisa que a pessoa mande enquanto há pergunta ativa:

- clicar numa opção;
- escrever no campo "outro caminho";
- clicar em "pular";
- **digitar uma mensagem normal no chat** — este é o caso que estava quebrado. Quem
  responde conversando respondeu. O sistema não exige o clique no botão;
- mandar um anexo (a foto é a resposta de "que imagem você quer?").

#### Nas pausas do pipeline

As pausas (roteiro, amostra de estilo, regra de foto real, candidatos de imagem) decidem
se uma geração começa ou continua, e geração custa dinheiro. Por isso a resposta digitada
é lida no servidor, sem modelo, e cai em um de três casos:

- **Aprovação clara aprova.** "sim", "pode seguir", "tá ótimo, pode gerar", um joinha.
  Só vale quando a mensagem inteira é feita de palavras de aprovação: qualquer ressalva
  ("sim, mas…"), número, pedido de mudança ou ponto de interrogação impede. Mensagem com
  anexo nunca aprova. Na dúvida, não aprova.
- **Dúvida não é decisão.** "quantos slides são?" — o modelo responde e o **mesmo** cartão
  continua na tela, com o mesmo roteiro. A pessoa aprova depois sem replanejar nada. Se o
  modelo, em vez de só responder, dispara uma geração, a pausa antiga é descartada
  inteira: nunca existe pausa viva sem o cartão dela.
- **O resto encerra a pausa**, como sempre foi: pedido de mudança, recusa, outro assunto.
  O modelo recebe uma nota dizendo diante de que pausa a pessoa estava — a pergunta de uma
  pausa é um cartão, não uma mensagem, e não está no histórico.

Nos **candidatos de imagem** a resposta é uma escolha entre dois caminhos ("usa as da
biblioteca" / "gera novas"). A peça já está pela metade, então quem não escolheu não perde
a pausa: só uma desistência dita com todas as letras ("cancela") a encerra. Negar um
caminho não escolhe o outro — "essas não" não gera foto nova por dedução.

A mensagem que aprova uma pausa é resposta de controle: aparece no chat, mas fica fora do
briefing das próximas gerações.

#### A resposta precisa chegar

Nada disso vale se a mensagem não sai da tela como mensagem. Com a IA "ocupada" o Enter
manda uma **orientação**, e orientação sem geração rodando o servidor devolve ao campo: a
resposta digitada nem chega a ser lida. Por isso:

- **Quem fala fora do turno fecha o que abriu.** A tela liga o estado "respondendo" a cada
  trecho de texto que chega e só o desliga no fim do stream. Roteiro proposto, aviso,
  resumo de edição, confirmação de aprovar, refazer ou parar: toda fala do servidor fora
  do turno do modelo termina com o fim do stream (`narrar`). Sem isso a tela ficava
  "ocupada" sem nada rodando. Na pausa do roteiro acontecia sempre, porque o próprio
  roteiro é uma fala dessas.
- **Com pergunta na tela, a tela nunca está ocupada.** Pergunta gravada é o servidor
  parado, à espera. O Enter responde a ela (`isSessionBusy`).

### 4. Quando a pergunta está respondida — e nunca volta

No instante em que a resposta chega:

1. a pergunta ativa é **fechada** (sai da tela e da sessão);
2. o par pergunta → resposta é **registrado** no histórico de decisões da sessão;
3. a partir daí, **o sistema recusa** re-emitir uma pergunta já respondida. Se o modelo
   insistir, a tag é descartada no servidor e a resposta anterior é lembrada a ele.

Uma pergunta respondida é uma decisão tomada. Decisão tomada não se repergunta — nem
na mensagem seguinte, nem depois de um F5, nem depois de uma queda de rede.

### 5. Sem pop-up repetido

- A pergunta é **um cartão na thread**, no fluxo normal da conversa — não uma caixa que
  interrompe.
- O cartão só puxa a tela para si **na primeira vez** que aquela pergunta aparece.
- Reemissão da mesma pergunta não existe (regra 4), então não há como o cartão voltar.
- Pausa mantida não é pergunta repetida: quando a pessoa tira uma dúvida em vez de decidir
  (regra 3), o que continua na tela é a mesma decisão, ainda aberta, no mesmo cartão.
- Reconexão não ressuscita pergunta: o estado que o servidor manda ao reconectar é o
  mesmo que ele tem, e pergunta respondida já não está nele.
- **Pergunta gravada é pergunta mostrada.** Todo `session:state` leva a pergunta ativa
  que a sessão tem. Nunca se grava uma pergunta sem mandá-la para a tela: era assim que
  uma pergunta ficava escondida e brotava minutos depois, numa reconexão de socket.

### 6. O que a próxima chamada do modelo recebe

Toda chamada ao modelo recebe, além do pedido atual:

- **O diálogo da janela recente** (user + assistant), com as perguntas que o assistente
  fez **preservadas em texto legível**. Nenhuma mensagem de assistente vazia vai para o
  histórico: quando a resposta do modelo era só a tag `[QUESTION]`, o que fica registrado
  é a pergunta que ele fez, com as opções que ofereceu.
- **A ligação explícita** entre a pergunta ativa e a resposta que acabou de chegar
  ("a pergunta X foi respondida com Y"), para a resposta não chegar como uma palavra solta.
- **O bloco "Já decidido nesta conversa"**, com todas as perguntas já respondidas e o que
  foi respondido. Este bloco é a memória da sessão sobre o modo guiado e é autoritativo:
  o que está nele está fechado.

### 7. Quem manda é o servidor

O modelo pode pedir uma pergunta; quem decide se ela aparece é o servidor, pelas regras
1, 2 e 4. Um modelo que esquece não pode transformar esquecimento em pop-up.

## Onde isso vive no código

| Regra | Lugar |
|---|---|
| Registro de decisões, chave e semelhança | `backend/src/studio/questionLedger.ts` |
| Campos da sessão (`answeredQuestions`, contador) | `backend/src/studio/sessionStore.ts` |
| Portão da tag `[QUESTION]`, fechamento e nota ao modelo | `backend/src/agents/brain/index.ts` |
| Perguntas do sistema (pausas do pipeline) | `backend/src/agents/pipeline.ts` |
| Resposta digitada nas pausas (aprovou, dúvida, recusou) | `backend/src/studio/pauseReply.ts` |
| Texto das regras para o modelo | `backend/src/agents/brain/prompts.ts` |
| Cartão na thread | `frontend/src/app/[marca]/fabrica/page.tsx` |
| Fim do stream nas falas do servidor (`narrar`) | `backend/src/agents/brain/index.ts` |
| O que o Enter faz diante da pergunta (`isSessionBusy`) | `frontend/src/lib/studio/advice.ts` |
