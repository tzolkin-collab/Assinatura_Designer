# Briefing por campos

## O que é

O painel "Briefing", ao lado do campo de mensagem, recebe o pedido em campos em vez de um texto só. O status de cada texto é o campo em que ele foi escrito: `composeBriefing` (`frontend/src/lib/studio/briefing.ts`) monta a partir deles as marcas que o backend já lê (`backend/src/designerBrain/copyBlocks.ts`), então a pessoa nunca vê nem digita `[APROVADO]`, `[CONTEXTO]`, `[INTERNO]`.

O painel nasce fechado e é opcional: sem nenhum campo preenchido, a mensagem do chat vai intacta para o servidor. Com qualquer campo preenchido, a mensagem do chat passa a valer como `[APOIO]` — orientação — porque sem marca ela viraria texto da arte.

## Os campos

Seis campos em cada tipo de peça: três de texto longo, iguais nos três tipos, e três curtos, próprios do tipo.

| Campo | Vira | Aparece na arte? |
|---|---|---|
| Texto aprovado (por slide / exato / por página) | `[APROVADO]` | Sim, palavra por palavra |
| Observações | `[CONTEXTO]` | Não: orienta a IA |
| Informações internas ou proibidas | `[INTERNO]` | Não, e nem é enviado à IA como orientação |

Os curtos, por tipo de peça:

| Apresentação | Imagem avulsa | E-book A4 |
|---|---|---|
| Objetivo | Objetivo | Objetivo |
| Número total de slides | Fotos e elementos | Estrutura / capítulos |
| Fotos e elementos | Elementos proibidos | Fotos e elementos |

Todo campo curto entra como `[CONTEXTO]`, numa linha com o rótulo em maiúsculas (`OBJETIVO: abrir o evento`). "Elementos proibidos" é o único com redação própria — `ELEMENTOS PROIBIDOS (não usar na peça): ...` — porque a IA precisa conhecer a proibição para obedecê-la; proibição escrita no campo interno não é obedecida, já que esse campo não é enviado.

## O corte de 04/12/2026

Pedido do Gustavo: "Enxugar os campos". A apresentação tinha onze campos, e vários pediam decisão de direção de arte antes de a pessoa conseguir qualquer peça.

O critério do corte: **um campo para cada decisão que muda a arte** — para que serve a peça, o que precisa aparecer nela e, quando é estrutural, o tamanho (slides, capítulos). O resto não virou campo porque já cabia nas observações, que sempre foram contexto.

| Peça | Antes | Depois |
|---|---|---|
| Apresentação | 11 | 6 |
| Imagem avulsa | 9 | 6 |
| E-book A4 | 10 | 6 |

Para onde foi cada campo que saiu:

| Campo do modelo dela (§12) | Onde está agora |
|---|---|
| Público | Dentro do exemplo de "Objetivo": "o que a peça precisa conseguir, e quem vai ver" |
| Ocasião | Observações (exemplo no campo) |
| Quem apresenta | Observações (exemplo no campo) |
| Observações de ritmo / destaque | Observações — o exemplo do campo traz "Slide 3: impacto, uma frase só" |
| Fotos reais disponíveis + Logos / QR / gráficos / prints | Um campo só: "Fotos e elementos" |
| Canal / uso (imagem) | Dentro do exemplo de "Objetivo": "e onde vai ser usada" |
| CTA, se houver (imagem) | "Texto exato", que já é o texto da arte palavra por palavra |
| Trechos de destaque (e-book) | Observações (exemplo no campo) |
| Tabelas / dados / QR / links + Elementos obrigatórios (e-book) | Um campo só: "Fotos e elementos" |

Nada deixou de chegar ao modelo: o que era campo rotulado virou prosa no mesmo bloco `[CONTEXTO]`. O que se perdeu é o rótulo em maiúsculas dessas linhas e o convite de um campo vazio com nome próprio. Por isso o texto de exemplo das observações muda conforme o tipo de peça: é ele que mostra que ritmo por slide cabe ali.

Com o `CTA` fora, o tipo `visible` de `DetailKind` deixou de existir: só o campo de texto aprovado vira texto da peça.

## O que isso abre com a Gabriela

Os rótulos eram os do §12 do documento dela, de propósito e sem alteração. O corte sai do modelo dela, e a pergunta de `docs/aceite/CHECKLIST-ACEITE.md` — "o painel de 3 campos basta, ou ela quer o formulário completo (§12)?" — continua sem resposta dela. A decisão de 04/12 é um meio: nem três campos, nem o formulário inteiro.

Voltar é barato: a tabela acima diz exatamente qual campo tinha qual rótulo, e `DETAIL_FIELDS` é uma lista por tipo de peça.

## Como mudar

- Campos de um tipo de peça: `DETAIL_FIELDS` em `frontend/src/lib/studio/briefing.ts`, com os testes em `briefing.test.ts` (a lista de rótulos é travada por teste, então campo novo falha lá primeiro).
- Texto de exemplo das observações: `CONTEXT_PLACEHOLDER` em `frontend/src/components/studio/BriefingPanel.tsx`.
- Para onde um campo vai no texto enviado: `kind` do campo (`guidance` ou `forbidden`) e `composeBriefing`.
