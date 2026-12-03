---
name: designer-ui
description: Sistema visual e de navegação do Designer (preto e branco, padrão painel OpenAI / ElevenLabs). Use antes de criar ou alterar qualquer tela, componente, menu ou configuração do frontend do Designer.
---

# Designer UI

Vale para `frontend/`. A regra geral: a interface é preto e branco e a única cor na tela é a do conteúdo (a arte, a paleta da marca, erro e sucesso).

## Antes de escrever

1. Leia `frontend/src/app/globals.css` (tokens) e `frontend/src/lib/navigation/routes.ts` (fonte única do menu).
2. Leia `frontend/AGENTS.md`: o Next deste projeto difere do conhecido; consulte `node_modules/next/dist/docs/`.
3. Abra a tela no navegador logado antes e depois da mudança. Compilar não é aceite.

## Tokens (nunca escreva hex novo numa tela)

- Superfícies: `--color-bg` (branco), `--color-bg-secondary` (menu, fundo calmo), `--color-surface-hover`, `--color-bg-tertiary` (item ativo).
- Texto em três níveis: `--color-text`, `--color-text-secondary`, `--color-text-tertiary`. Ênfase por contraste e peso, não por tamanho.
- Linha: `--color-border` (1px). Estrutura vem de linha fina e espaço; sombra só em menu, popover e modal.
- Destaque = preto (`--color-accent`, e `--color-brand*` aponta para ele). Não existe cor de acento. Texto sobre preto: `--color-on-accent`.
- Raio: controle `--radius-md` (8), campo e cartão `--radius-lg` (10), painel `--radius-xl` (12).
- Fonte: Inter (`--font-sans`). Títulos com peso 600 e `letter-spacing: -0.02em`. Mono só para código e número tabular.
- Título de página: `--text-2xl` a `--text-3xl`. Corpo: `--text-sm` a `--text-base`. Nada abaixo de 12px.

## Padrões

- Rótulo de campo e de seção em caixa normal. Não use `text-transform: uppercase`.
- Sem cartão dentro de cartão e sem grade de cartões iguais com ícone. Agrupe com espaço e linha fina; liste em linhas.
- Um botão primário (preto) por tela. O resto é secundário (borda) ou fantasma.
- Ícone Lucide de 16 a 17px, traço 1.8. Sem ícone dentro de círculo colorido.
- Movimento só explica estado (abrir, trocar aba), até 200ms. Nada em laço.
- Um nome por coisa: o título da página é o mesmo rótulo do menu. Na tela a unidade é "projeto" (termo da Gabriela), mesmo que o código diga "marca" ou "brand".

## Navegação

- Menu lateral: seletor de marca no topo, Visão geral, Criar, Materiais e Publicadas (a lista de projetos fica dentro do seletor; o app abre no último projeto), depois "Projeto" (Cérebro da IA, Identidade visual, Fotos e arquivos), e no rodapé Configurações e Documentação.
- Configurações é uma tela só (`components/settings/SettingsShell.tsx`): "Conta" e "Projeto aberto" na navegação lateral. Seção nova entra em `ACCOUNT_SETTINGS` ou `BRAND_SETTINGS`, nunca como página solta com "Voltar".
- Item novo de menu só com página própria; `routes.test.ts` confere isso.

## Verificação

```powershell
cd frontend; node node_modules/typescript/bin/tsc --noEmit; node node_modules/vitest/vitest.mjs run
```

Em worktree no Windows, instale com `pnpm install --frozen-lockfile --config.node-linker=hoisted`: o layout padrão do pnpm estoura o limite de caminho e o Turbopack não acha módulos.
