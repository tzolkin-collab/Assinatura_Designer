# Designer: benchmarking e roteiro (02/12/2026)

> **Atualização do mesmo dia (02/12/2026):** depois desta pesquisa o Gustavo decidiu o escopo: **fechar a entrega da Gabriela e encerrar o Designer**, com motion como única adição. Vídeo, tema escuro e brandbook em um passo saíram. Na tela a unidade passou a se chamar "projeto" (termo dela), não "marca". O roteiro da seção 4 fica como registro da pesquisa; a lista viva do que falta é a checklist do projeto e `docs/aceite/propostas/aviso-gabriela.md`.

> Pesquisa de mercado feita em 02/12/2026 com busca na web, mais a auditoria das telas rodando localmente.
> As fontes são em boa parte blogs de fornecedores: trate versões, preços e rankings como direção, não como fato conferido. Marca 🟡 HIPÓTESE o que é leitura minha.

## 1. O que o mercado faz hoje

| Frente | Quem lidera | O padrão que importa para nós |
| --- | --- | --- |
| Apresentações | Gamma, Beautiful.ai, Canva, Copilot, Gemini | Gamma gera do zero; Beautiful.ai trava a consistência com layouts inteligentes; a queixa recorrente é o layout quebrar ao exportar para PowerPoint. |
| Design estático | Ideogram, GPT Image, Nano Banana, Seedream, Recraft | Não há modelo único: roteia-se por entrega. Ideogram para peça com texto, Recraft para vetor editável (SVG nativo), modelo geral para foto. Consistência de marca exige imagem de referência, não só prompt. |
| Marca | Canva Brand Kit (já dentro do ChatGPT e do Claude), Adobe GenStudio | Kit aplicado no momento da criação; admin liga e desliga a geração "na marca"; Adobe vende governança e aprovação para empresa grande. |
| Motion | Remotion, HyperFrames (HeyGen), Hera, Jitter, Higgsfield | Motion virou código: HTML ou React renderizado em Chrome sem tela. HyperFrames é HTML puro (Apache 2.0); Remotion é React com licença paga acima de 3 pessoas. Os dois publicam skills para agentes. |
| Vídeo | Descript (Underlord), CapCut, OpusClip | Edição pelo texto da transcrição, legenda automática e corte de vídeo longo em curtos. Quase todos já expõem MCP. |
| Agentes de design | Figma, Lovart, Firefly Boards | Canvas infinito com referências e moodboard ao lado da geração; aprovação em fluxo é rara fora do nível empresa. |

## 2. Onde o Designer está

Forte: ficha da marca (Cérebro) com regra de foto real e texto literal; MCP com 22 ferramentas e trava de rascunho; apresentação ao vivo com roteiro de movimento (PR 134).

Fraco, medido ou observado:

1. **O meio.** Um modelo de texto escreve HTML. O resultado é correto e repetitivo: variedade de composição 0,05 a 0,18 contra 0,12 a 0,47 do fluxo da Gabriela no GPT (15/10).
2. **Sem modelo de imagem para peça estática.** O mercado roteia por entrega; aqui só há HTML e foto de biblioteca.
3. **Duas fontes de identidade.** Identidade visual grava em `BrandConfig`, o Cérebro em `BrandProfile`, sem sincronizar. O artista recebe as duas.
4. **Revisor do mesmo modelo que gera.** Deu nota 82 a um slide com o título atravessando a divisão de cores.
5. **Vídeo não existe.** Há motor de animação (cinco bibliotecas) e nenhum fluxo de edição de vídeo.
6. **Trabalho em equipe é raso.** Todo usuário é membro de toda marca; não há comentário, aprovação nem papel por peça.

## 3. O que foi feito nesta rodada (branch `feat/designer-premium`, sobre o PR 134)

- **Sistema visual preto e branco**: sai o laranja, entra Inter, raios e campos no padrão de painel (OpenAI, ElevenLabs). Tudo por token em `globals.css`, então vale para as 36 telas.
- **Menu novo**: seletor de marca no topo; Início, Criar, Galeria, Publicadas; bloco "Marca" com Cérebro, Identidade visual e Biblioteca; Configurações e Documentação no rodapé. Saíram "Editor" e "Projetos da equipe" (os endereços continuam).
- **Configurações numa tela só**: conta e marca aberta lado a lado, com navegação fixa. Saíram as duas páginas de lista e os links "Voltar".
- **Corte do que não funcionava**: a coluna "Preferências e Regras" do agente (não chegava à geração com o cérebro ligado), trazida do PR 133.
- **Um nome por coisa**: "Marcas" em vez de projetos/galeria de projetos; título da página igual ao rótulo do menu.
- Skill do projeto em `.claude/skills/designer-ui/` com as regras do sistema.

## 4. Roteiro proposto, em ordem

| # | Entrega | Por quê | Tamanho |
| --- | --- | --- | --- |
| 1 | **Uma identidade só**: Identidade visual e Cérebro viram uma tela "Marca" com abas, gravando num lugar | Resolve a configuração repetida de verdade (hoje só o menu foi arrumado) | médio, mexe em backend |
| 2 | **Brandbook em um passo**: enviar PDF, site ou Canva e sair com a ficha preenchida, paleta, fontes e logos para revisar | A ingestão já existe (`BrandbookUploaderModal`); falta virar o começo da marca e gerar um brandbook exportável | médio |
| 3 | **Referências (moodboard)**: quadro por marca com imagens e peças aprovadas, usado como referência de estilo na geração | É o que dá consistência nos modelos de imagem e o que os agentes de design têm e nós não | médio |
| 4 | **Estático com modelo de imagem**: rota "peça com imagem" (Ideogram ou GPT Image para a arte, texto por cima em HTML editável) | Ataca o ponto fraco nº 1 sem perder o texto literal. 🟡 A tentativa anterior (`nanoBanana.ts`, removida em 21/07) falhou por motivo não registrado: reler antes | grande |
| 5 | **Direção de arte por slide**: campo de composição por slide no briefing e biblioteca de arquétipos da marca | O teste de 15/10 indicou que a variedade do GPT vinha da direção escrita, não do modelo | médio |
| 6 | **Revisor com checagens objetivas**: sobreposição, margem, contraste e texto fora da área, medidos no render | Para de aprovar slide quebrado | médio |
| 7 | **Motion como produto**: uma aba só no editor, exportar MP4. Avaliar HyperFrames no lugar das cinco bibliotecas | Cinco motores é manutenção sem ganho; HTML é o que o artista já escreve | grande |
| 8 | **Vídeo**: cortar por transcrição e legendar, via API de terceiro ou MCP (Descript, OpusClip) antes de construir | Construir editor de vídeo próprio não se paga para este porte | pesquisa primeiro |
| 9 | **Equipe**: papel por marca de verdade, comentário na peça e aprovação (rascunho, em revisão, aprovado) | É o que separa ferramenta de uso próprio de produto para empresa | grande |
| 10 | **Tema escuro** | Os tokens já permitem; faltam os brancos fixos em botões | pequeno |

## 5. O que não foi verificado

- As capas da Galeria e o palco do editor saem em branco na captura de tela (iframes isolados). O HTML está lá; não confirmei a olho que renderizam.
- O backend local em uso é o do checkout principal (branch mais antiga que o PR 134). Telas que dependem de rota nova do PR 134 não foram exercitadas.
- Nenhuma geração real foi feita. Nada foi visto em celular nesta rodada.

## Fontes

- https://gamma.app/explore/content/guides/best-ai-presentation-makers
- https://www.presentations.ai/compare/beautiful-ai-vs-gamma-vs-presentations-ai
- https://tech-insider.org/ca/gamma-5-vs-copilot-vs-canva-ai-presentation-makers-2026/
- https://lumalabs.ai/news/ai-image-generators-graphic-designers
- https://img.ly/ai-benchmarks/use-cases/text-heavy-designs.md
- https://www.eachlabs.ai/blog/best-ai-image-models-for-text-and-typography-2026
- https://hyperframes.heygen.com/guides/hyperframes-vs-remotion
- https://github.com/heygen-com/hyperframes
- https://www.woshipm.com/ai/6408883.html
- https://oakgen.ai/blog/hera-alternatives-ai-motion-graphics
- https://www.opus.pro/blog/best-ai-video-editing-agents
- https://descript.com/underlord
- https://mb.com.ph/2026/02/10/canva-integrates-brand-kits-into-chatgpt-and-claude-to-solve-ais-off-brand-problem
- https://www.computerworld.com/article/4161631/adobe-builds-an-agentic-content-supply-chain-for-the-ai-era.html
- https://www.forrester.com/blogs/canva-recasts-itself-as-an-ai-platform-for-enterprise-work/
- https://img.ly/blog/vibe-design-tools-compared/
- https://www.figma.com/resource-library/ai-design-tools/
