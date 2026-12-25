# Brief: sessão de navegador para o agente (MCP `designer.preview`)

> PO: Claude. Decisão do Gustavo (25/10/2026): **tem que ter**. Origem: item 9 de `docs/aceite/TESTE-MCP-REAL.md`. Fora do escopo de 19/10 ("sem features novas"), aprovado agora como exceção pelo Gustavo. 🟡 = não confirmado.
> Regras de dev: `docs/po/briefs-mcp-teste-real.md` (sem banco real, sem deploy, sem push, sem ler `.env`, `git add` só dos próprios arquivos, nunca `pnpm` em worktree com junction).

## Problema
O editor exige login e o agente não digita senha. Ele salva a peça e não a vê renderizada; a nota de UI/UX fica em aberto. Hoje o PO contorna exportando ZIP de PNGs e baixando (funciona, mas não mostra o editor nem a interação).

## Objetivo
Uma ferramenta MCP que, com o token OAuth do próprio conector, devolve um acesso ao front **somente leitura**, que expira sozinho em **2 horas** (ou é encerrado antes), para o agente abrir o editor e a galeria num navegador.

## Desenho (decidido; não reabrir sem pedir)
| Ponto | Regra |
| --- | --- |
| Ferramentas | `start_frontend_session` (devolve URL de entrada e hora de expiração) e `end_frontend_session`. |
| Autenticação | O bearer do conector que já chega ao `/mcp`. Sem token válido, sem sessão. |
| Escopo novo | `designer.preview`, na tela de consentimento, **desligado por padrão**. Quem concede é o dono. |
| Duração | 2 h fixas, sem renovação. Revogar a conexão em `/api/mcp/connections` encerra as sessões abertas. |
| Papel | O da conexão, **nunca maior**, e **somente leitura** no front (ver, não editar, não exportar, não apagar). |
| Entrega | A ferramenta devolve um **código de uso único**, vida de ~60 s. O front troca o código por cookie de sessão. O token **nunca** vai na URL de forma reutilizável, nem em log. |
| Marcas | Só as autorizadas na conexão. |
| Limites | Uma sessão ativa por conexão; limite de taxa na ferramenta. |
| Rastro | Registrar quem pediu, quando, de qual conexão, e quando foi usada e encerrada (mesmo registro de chamadas do MCP). |

## Aceite testável
- [ ] Sem `designer.preview` no consentimento, `start_frontend_session` é recusada (403 `insufficient_scope`).
- [ ] Código usado duas vezes: a segunda falha. Código com mais de 60 s: falha.
- [ ] A sessão não escreve: `PUT`/`POST`/`DELETE` no app com o cookie dela recebem 403.
- [ ] A sessão só enxerga as marcas da conexão (outra marca: 403/404).
- [ ] Depois de 2 h, ou de `end_frontend_session`, ou de revogar a conexão, o cookie deixa de valer.
- [ ] O token do conector e o código não aparecem em log, em resposta de erro nem na URL depois da troca.
- [ ] Segunda chamada de `start_frontend_session` na mesma conexão encerra ou recusa a primeira (decidir e documentar).
- [ ] Testes automáticos para cada item acima; `tsc` limpo; suíte do MCP verde.
- [ ] **Na tela:** consentimento com o quadro novo; entrada pela URL; editor aberto em modo leitura; print.
- [ ] `docs/MCP-DESIGNER.md` e `TESTE-MCP-REAL.md` atualizados (21 ferramentas ou o número real; escopo novo).

## Arquivos prováveis (🟡 confirmar)
`backend/src/mcp/tools/` (duas ferramentas e registro), `backend/src/mcp/auth/` (escopo e consentimento), rota de troca de código no backend, `frontend/src/app/mcp/consent/`, middleware do front, `docs/MCP-DESIGNER.md`. Conflito com outros pacotes: nenhum aberto hoje.

## Fora do escopo
Edição pela sessão, renovação deslizante, mais de uma sessão por conexão, geração de imagem, ferramentas dos lotes 2 a 4.

## Riscos a tratar no relatório
Quem tem o cookie **é** o usuário no front por 2 h (por isso leitura apenas); o fluxo substitui "agente digita senha" por credencial emitida pelo Designer; cookie e CSRF; interação com o login `rootSystem`; reuso do código em corrida.

## Decisões do dono ainda abertas
1. Duas ferramentas ou uma só com `action`? (recomendo duas, como acima).
2. Posso baixar exportações (ZIP/PDF) e imagens da marca para o PO ver de perto: **autorizado pelo Gustavo em 25/10** (pasta de scratchpad, nada commitado, nada reenviado).
