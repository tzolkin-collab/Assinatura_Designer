# Briefs: teste real do MCP (24/10/2026)

> PO: Claude. Decisão do Gustavo (24/10): deploy opção **(a)**, `main` inteiro com o #124, sem teste de geração (saída de emergência `DESIGNER_BRAIN_GLOBAL=off`). Quem faz o deploy e conecta o agente é o Gustavo.
> Cada brief funciona sozinho. Leia primeiro `docs/aceite/README.md` e `docs/aceite/TESTE-MCP-REAL.md`. Onde documento e código divergem, vale o código. Marque 🟡 HIPÓTESE o que não confirmar.

## Regras para os dois pacotes
- Nunca escrever em banco real, rodar migration, seed, deploy ou push. O backend local aponta para banco e Redis reais: não subir, não consultar. Nunca ler nem repetir o `.env` real ou credenciais.
- Nenhuma geração com IA paga. Nenhuma ferramenta nova no MCP (lotes 2 a 4 e itens 8 e 9 do TESTE-MCP-REAL estão fora).
- `git status` antes; `git add` só dos seus arquivos (nunca `git add -A`); commit pequeno, sem push.
- Rodar testes direto: `node node_modules/vitest/vitest.mjs run ...` e `node node_modules/typescript/bin/tsc --noEmit`. Nunca `pnpm` em worktree com junction.
- "Compila" não é aceite. Faltou decisão de produto: pare e pergunte no relatório.
- Relatório (formato): (1) o que mudou e o que não mudou; (2) evidência: comando e resultado; (3) o que não foi verificado e por quê; (4) decisões que faltam ao dono; (5) adições e remoções, arquivo a arquivo.

## WP-A: Revisão pré-deploy do MCP (só leitura, nenhum arquivo editado)
**Objetivo:** dizer ao Gustavo, com evidência, se o `main` pode subir com o MCP ligado e o que ele precisa conferir antes.
**Aceite (cada item: sim / não / não verificável, com evidência):**
1. `tsc --noEmit` do backend e do frontend limpos; suíte `src/__tests__/mcp` do backend e suíte completa do backend e do frontend: contagem de passou/falhou. Falha de timeout em `svgSanitize` é conhecida: rodar sozinho antes de reportar.
2. Todas as 20 ferramentas registradas; a lista bate com `docs/MCP-DESIGNER.md`.
3. Escopos: ferramentas de escrita exigem escopo de escrita; ferramenta de exportação exige escopo de exportação; leitura de outra marca é recusada (testes que provam, ou 🟡).
4. Trava de rascunho: `export_file` e `export_to_canva` recusam peça com texto em revisão (teste que prova).
5. Variáveis: `backend/.env.example` lista `MCP_ENABLED`, `PUBLIC_BASE_URL`, `MCP_CLIENT_PRESETS`, `MCP_ALLOW_LOCALHOST_REDIRECT`, `MCP_ALLOW_ANY_HTTPS_REDIRECT`, `DESIGNER_BRAIN_GLOBAL`; a lista da seção 2 do TESTE-MCP-REAL bate com o que o código lê (`config.ts`).
6. `GETDEL` e Redis: onde o código usa, qual versão mínima; `RedisMcpStore` tem teste contra Redis real? (esperado: não, só memória).
7. Bloqueadores B3 a B6 de `docs/MCP-DESIGNER.md`: quais já estão resolvidos no código e quais seguem abertos (B5 teto diário de criações por MCP; B6 dono da peça em `content.mcp.userId`).
8. Cérebro global ligado por padrão (#124): confirmar no código o valor padrão, que API e worker leem a mesma função, e o efeito de `DESIGNER_BRAIN_GLOBAL=off`.
9. Migrations: lista das existentes e o que o `Dockerfile` roda na inicialização (sem executar nada).
10. Rollback: `MCP_ENABLED=false` remove as rotas (teste ou leitura do código).
**Entregável:** o relatório. Não editar arquivos.

## WP-B: Kit de execução do teste real (edita só `docs/aceite/TESTE-MCP-REAL.md` e cria `docs/aceite/MCP-EVIDENCIAS.md`)
**Objetivo:** o Gustavo executa o teste em uma sessão, sem precisar decidir nada no caminho, e sai com evidência registrável no Core.
**Fazer:**
1. Registrar em `TESTE-MCP-REAL.md` seção 0 a decisão (a) e a data, sem alterar o resto.
2. Corrigir apenas o que o código contradisser no checklist (ex.: nome de variável, caminho de rota); cada correção listada no relatório com a linha de código que a prova.
3. Criar `MCP-EVIDENCIAS.md`: tabela de preenchimento, uma linha por passo 1 a 14 do roteiro, colunas: ferramenta, entrada usada (dado de teste), resposta esperada, resposta obtida, ok?, ajuste feito. Mais as seções de pré-deploy, pós-deploy (4 chamadas curl sem credencial, com o comando pronto em PowerShell), conexão do agente e rollback.
4. Incluir um **prompt pronto para colar no agente** (Claude/ChatGPT) que executa o roteiro passo a passo, pede para parar e relatar a mensagem exata em cada falha, proíbe digitar senha, proíbe usar a marca da Gabi e proíbe gerar imagem.
5. Dados de teste: definir (sem criar nada no banco) como o Gustavo escolhe a marca de teste e que texto aprovado usar nos passos 4 e 5 (um texto correto e um divergente), em linguagem simples.
**Não fazer:** criar marca, escrever em banco, tocar em código, mexer nos itens 8 e 9 do TESTE-MCP-REAL, enviar nada à Gabi.
**Aceite do PO:** consigo seguir o kit sem perguntar nada; todo comando roda (PowerShell, sem `&&`); nenhuma credencial aparece; cada passo tem resultado esperado verificável.

## Régua do PO (resumo, do prompt da sessão)
Resultado 30%, resolução 25%, UX 20%, UI 20%, técnica e relatório honesto 5%. Trava: segurança reprovada limita a 6; funcionalidade principal não verificada na tela limita resultado e UX a 6. Para estes dois pacotes, "UI" mede legibilidade do documento; "UX", se o Gustavo executa sem ajuda.
