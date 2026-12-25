# Ativação da IA uma vez por conversa

## O que é

A IA do Designer tem custo e só roda quando a pessoa ativa, depois de ver a expectativa de gasto (commit 2944a6b, 02/12/2026). Na conversa da Fábrica, a janela "Usar a IA do Designer nesta conversa?" abre uma vez. Depois do "sim", as mensagens, as respostas em cartão, o "Pausar e enviar" e a recusa da peça da mesma conversa seguem sem perguntar.

Decisão do Gustavo em 03/12/2026: "Uma vez por conversa".

## Regras

1. A primeira ação da conversa que usa a IA abre a janela, com o gasto esperado por mensagem e por geração da peça e, quando a ação pode gerar a peça, o modelo da arte com o recomendado marcado.
2. Com o "sim", a conversa fica ativa. As ações seguintes dela mandam `nativeAi: true` sem perguntar, com o modelo escolhido.
3. Conversa nova pergunta de novo: "Nova", pedir peça nova e abrir outra conversa pela galeria.
4. Enquanto a conversa está ativa, o controle "IA ativa" fica ao lado do campo de mensagem, com o nome do modelo da arte. Ele abre um painel para trocar o modelo, com o recomendado para a peça do momento, e para desligar.
5. Desligar faz a próxima mensagem perguntar de novo. O que já está rodando continua.
6. "Não usar" não envia nada e deixa o texto no campo.
7. A ativação fica na aba (`sessionStorage`), como a conversa aberta nela: recarregar a página não pergunta de novo; outra aba pergunta.
8. Nas ações fora da conversa (edição de slide pela API, leitura de brandbook, fotos), a janela continua perguntando a cada uso, com o título "nesta ação".

## Foco da janela

O foco começa no título da janela, não num botão. Um Enter dado por hábito, o mesmo que enviou a mensagem, não faz nada: antes ele caía em "Não usar", cancelava o envio e a mensagem ficava no campo. Tab leva às opções de modelo e aos botões; Esc fecha sem ativar.

## O servidor

Não mudou. Ele continua recusando (428) qualquer ação de IA que chegue sem `nativeAi: true`. Quem guarda a ativação da conversa é a tela.

## Onde está

- Registro da ativação por conversa: `frontend/src/lib/api/nativeAiConversation.ts` (`ensureConversationAi`).
- Janela: `frontend/src/components/ai/NativeAiGate.tsx` e `NativeAiPrompt.tsx`.
- Controle "IA ativa": `frontend/src/components/ai/NativeAiConversationControl.tsx`.
- Modelo da arte: `docs/features/07_modelo_da_arte.md`.
