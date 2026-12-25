# Designer — instruções para agentes

## Branches, worktrees e sessões: não crie por conta própria

**Trabalhe na branch que já está em pé.** Não crie branch, worktree nem sessão paralela a menos que o Gustavo peça com essas palavras. Não ofereça cartão de sessão para trabalho pequeno.

Isto não é preferência de estilo. Em 04/12/2026 o repositório estava assim, e o custo foi medido:

| | Estado |
|---|---|
| Branches locais | 77, das quais **57 já inteiras no `main`** |
| Worktrees abertas | 14, duas delas quebradas |
| Base da worktree em uso | **42 commits atrás** do `origin/main` |

Os três estragos, na ordem em que doem:

1. **Trabalho em base velha.** Uma worktree criada e esquecida fica para trás. Editar nela significa mexer num arquivo sem o código que entrou depois — e o teste passa, porque o teste também é velho.
2. **"Subi a versão mais atualizada" virando mentira**, porque há outras branches do mesmo dia com o trabalho picado em pedaços que ninguém juntou.
3. **Custo de leitura.** Cada branch órfã é algo que alguém vai pagar para um agente ler depois, para descobrir que era redundante.

Não existe configuração no app que desligue worktree por sessão — `worktree_location` só diz onde ela nasce. A trava é esta instrução.

## Antes de escrever qualquer código

```bash
git fetch origin
git rev-list --count HEAD..origin/main   # 0 = em dia
```

Se não for 0, **diga quantos commits a base está atrás e alinhe antes de começar.** Não descubra isso no meio do trabalho.

Antes de afirmar que subiu algo, procure trabalho relacionado que já exista:

```bash
git for-each-ref --format='%(refname:short)' refs/heads/
git worktree list
```

## Push nesta máquina

`git push` **trava**: o `credential.helper` é o `manager`, que tenta abrir uma janela gráfica que não existe numa sessão de agente. Leitura do remoto funciona; só a escrita fica pendurada. O `gh` está autenticado, e isto funciona sem alterar a configuração salva:

```bash
GIT_TERMINAL_PROMPT=0 git -c credential.helper= -c "credential.helper=!gh auth git-credential" push -u origin <branch>
```

A `main` não é protegida: mudança pequena de documentação ou instrução vai direto nela, sem PR. Uma sessão que roda numa worktree é barrada por hook ao tentar escrever no checkout principal — isso é proteção, não obstáculo a contornar; peça ao Gustavo ou deixe a mudança seguir no PR que já estiver aberto.

## Limpeza segura

```bash
git branch -d <b>     # recusa sozinho se não estiver mergeada
git worktree prune    # só remove entrada cujo diretório já não existe
```

Uma branch com `git rev-list --count origin/main..<b>` igual a `0` está inteira no `main` e pode sair. **Branch que começa com `backup/` não se apaga sem perguntar** — é rede de segurança que um humano nomeou.

## Verificação

As partes instalam separadas (não é workspace pnpm):

```bash
cd backend  && pnpm install --frozen-lockfile && npx prisma generate
cd frontend && pnpm install --frozen-lockfile
```

Testes com `npx vitest run`, tipos com `npx tsc --noEmit`, lint com `npx eslint`. O backend tem ~2184 testes e o frontend ~330; as duas suítes passam no `main`.

Rodar as duas ao mesmo tempo pode gerar `EnvironmentTeardownError` de teardown do vitest. É instabilidade do runner sob carga, não regressão: repita a suíte sozinha antes de culpar a sua mudança.

## Frontend

`frontend/AGENTS.md` avisa que a versão do Next.js deste projeto tem mudanças que quebram o que você aprendeu. Leia o guia em `node_modules/next/dist/docs/` antes de usar API do Next.

O endereço do backend vem de **`API_URL`**. `NEXT_PUBLIC_API_URL` é ignorada neste projeto: se você a vir em código, é resquício.
