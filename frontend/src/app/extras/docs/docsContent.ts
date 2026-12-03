export type DocItem = {
  slug: string;
  title: string;
  description: string;
  emoji?: string;
  markdown: string;
};

export const DOCS: DocItem[] = [
  {
    slug: 'manual-do-usuario',
    emoji: '👥',
    title: 'Manual de uso',
    description: 'Passo a passo do Designer, tela por tela: projeto novo, regras, collab, briefing, editor e entrega.',
    markdown: `# Manual de uso do Designer

Este manual segue as telas como elas estão hoje. O que está marcado com 🟡 ainda não foi conferido numa geração real: funciona no código e nos testes, mas vale conferir no primeiro uso.

---

## 1. Como o Designer se organiza

Tudo fica dentro de um **projeto** (Amanda Coelho, Farmácia Indiana, e assim por diante). O Designer abre no último projeto em que você trabalhou.

- **Trocar de projeto:** clique no nome do projeto, no topo do menu à esquerda, e escolha outro. O botão **Novo projeto** fica na mesma lista.
- **Projeto novo nasce privado:** só entra quem criou e quem for convidado.

O menu à esquerda, de cima para baixo:

- **Visão geral:** começar uma peça e ver as mais recentes.
- **Criar:** conversar com o Designer e gerar a peça.
- **Materiais:** todas as peças do projeto, com uma aba só de Instagram.
- **Publicadas:** as peças que têm link público.
- **Cérebro da IA:** a ficha do projeto, com quem é a marca, as regras e o que não pode.
- **Identidade visual:** cores, fontes e logo.
- **Fotos e arquivos:** fotos reais, logos e referências do projeto.

No rodapé do menu ficam **Configurações** (equipe, gastos e conta) e **Documentação** (este manual).

---

## 2. Criar um projeto novo

Você mesma cadastra os projetos. Ninguém da equipe técnica precisa entrar.

1. Clique no nome do projeto, no topo do menu, e em **Novo projeto**. Dê o nome e crie.
2. Abra **Cérebro da IA** e preencha a ficha. As seções são as mesmas para qualquer projeto:
   - Essência e posicionamento
   - Tom e direção de escrita
   - Paleta (código e função de cada cor)
   - Tipografia (fonte e função)
   - Logo e assinatura
   - Manual visual
   - Direção de arte
   - Fotografia real
   - Elementos gráficos
   - O que nunca fazer
   - Critério de aprovação
3. Se já existe um manual de marca em arquivo, use **Importar de um manual de marca**: o Designer lê e propõe o preenchimento. Confira antes de salvar. Essa leitura usa a IA do Designer.
4. Abra **Identidade visual** e confira cores, fontes e logo.
5. Abra **Fotos e arquivos** e suba as fotos reais, os logos e as peças de referência (moodboard, manual visual, fonte ou paleta). As referências aparecem no bloco **Referências** da Visão geral e servem só de direção: nunca entram como imagem na peça.

Sem ficha o Designer ainda funciona, mas trabalha só com as regras gerais.

**Regra de foto real:** o Designer só usa foto que está em Fotos e arquivos ou anexada no pedido. Ele não inventa pessoa. Se a foto não existe, ele deixa a área preparada para ela entrar depois.

---

## 3. Mudar uma regra

- **Regra de um projeto** (cor, fonte, tom, o que nunca fazer): abra **Cérebro da IA** ou **Identidade visual** desse projeto, altere e salve. Vale a partir da próxima peça. As peças já feitas não mudam sozinhas.
- **Regra de um desdobramento:** abra o desdobramento e altere só o que é dele. O resto continua vindo do projeto-base.
- **Regras gerais do Designer** (fidelidade de texto, foto real, revisão antes de entregar): valem para todos os projetos e só a equipe técnica altera. Elas aparecem, para leitura, em **Cérebro da IA**, no bloco "Regras fixas do Designer".

---

## 4. Desdobramentos e collabs

Um desdobramento herda tudo do projeto-base e guarda só o que muda. Use para uma parceria (Amanda + Estadão) ou para um contexto interno (Mentoria Amanda).

1. Na Visão geral do projeto-base, clique em **Novo collab**.
2. Preencha o nome, o tipo (interno ou parceria) e o contexto e objetivo.
3. Em parceria, escolha a marca parceira e o **protagonismo** do projeto-base. Protagonismo é força de narrativa e de identidade, não divisão exata de área.
4. O desdobramento aparece na seção **Desdobramentos** da Visão geral. Abra e crie as peças dentro dele.

Ao sair do desdobramento, as regras dele não valem mais: o projeto-base volta ao que era.

---

## 5. Criar uma peça

1. Na **Visão geral**, o bloco **Criar** lista os formatos: **Post**, **Carrossel**, **Story** e **Reels com movimento** (Instagram), **Apresentação** e **E-book**. O botão **Nova apresentação** fica no topo. A tela **Criar** abre já no formato certo, e dá para trocar na barra de formatos.
2. Abra **Briefing** e preencha. Os campos mudam com o tipo de peça:
   - **Apresentação:** objetivo, público, ocasião, quem apresenta, número total de slides, fotos reais disponíveis, logos / QR / gráficos / prints e observações de ritmo / destaque.
   - **Imagem** (post, carrossel, story, reels): objetivo, canal / uso, foto real, logo / elementos obrigatórios, elementos proibidos e CTA.
   - **E-book A4:** objetivo, público, estrutura / capítulos, trechos de destaque, fotos reais disponíveis, tabelas / dados / QR / links e elementos obrigatórios.
3. Os três campos longos existem em todo tipo de peça:
   - **Texto aprovado** (por slide, na apresentação): o texto exato. O Designer não muda nenhuma palavra.
   - **Fala / contexto não visível:** roteiro de fala, cenário, tom. Orienta o Designer, mas não aparece na arte.
   - **Informações internas ou proibidas:** o que não pode aparecer nem ser citado.
4. Envie. O Designer monta um roteiro, mostra, e só depois gera.

**Sem texto aprovado o Designer não gera.** Ele para e pede o texto, em vez de escrever um por conta própria.

### Marcas de texto

Se preferir colar tudo num texto só, marque cada bloco numa linha própria:

- **[APROVADO]:** Vai para a peça, palavra por palavra
- **[EM REVISÃO]:** Vai para a peça, mas ela fica como rascunho
- **[APOIO], [FALA], [CONTEXTO]:** Orienta o Designer, não aparece na arte
- **[INTERNO], [NÃO EXIBIR]:** Não é enviado ao Designer

Texto sem marca nenhuma vale como aprovado.

### Quando a peça fica como rascunho

O Designer avisa e não deixa publicar nem exportar como final quando:

- há texto marcado como **[EM REVISÃO]**;
- chegaram **duas versões do mesmo trecho**. Ele mostra as duas e pede que você diga qual vale. 🟡

Você pode resolver e gerar de novo, ou confirmar que quer entregar mesmo assim, como rascunho.

Outros avisos não travam a entrega, só pedem conferência: fonte oficial que o sistema não tem, quantidade de slides diferente da pedida, texto que não coube com folga.

---

## 6. E-book A4

1. Na Visão geral, no bloco **Criar**, clique em **E-book**.
2. Mande o texto aprovado, página por página, como numa apresentação.
3. O Designer monta páginas A4 em pé (de 6 a 12, em geral): capa, abertura de seção, conteúdo, destaque, exercício ou tabela, fechamento. 🟡
4. No editor, em **Baixar**, escolha **PDF em A4**. O arquivo sai em 210 × 297 mm, pronto para imprimir ou enviar. Também há **ZIP com PNGs**, uma imagem por página.

O e-book não tem movimento nem vídeo: é material de leitura.

---

## 7. Editor

Abra qualquer peça para cair no editor.

- **Trocar um texto:** dois cliques no texto, escreva, clique fora. Salva sozinho.
- **Trocar ou colocar uma foto:** no painel de fotos do slide, **Trocar foto** ou **Escolher foto**. Não gera de novo e não gasta IA.
- **Pedir uma mudança** (cor, fonte, logo, composição): escreva no campo ao lado ("Slide 3: o que mudar?") e aplique. Essa mudança refaz só aquele slide e usa IA. Para mirar numa parte só, use **Selecionar elemento** acima do slide e clique nela.
- **Desfazer e refazer:** as setas no topo.
- **Duplicar, mover e excluir slide:** os botões ao lado das setas.
- **Histórico de versões:** volta a peça a um ponto anterior.
- **Animação:** escolhe como cada slide entra no vídeo e na apresentação animada. É aqui que um Reels ou um Story ganha movimento; depois, em **Baixar**, escolha **Vídeo MP4**.

Se duas pessoas editarem a mesma peça ao mesmo tempo, quem salvar por último recebe um aviso e não apaga o trabalho da outra.

---

## 8. Entregar

No editor, dois botões:

**Baixar**
- **PDF do deck**, **PPTX editável** e **ZIP com PNGs**.
- **Vídeo MP4** da peça em movimento. O vídeo é montado no servidor e pode levar alguns minutos.

**Enviar**
- **Link público:** página navegável, sem login, para mandar a quem vai ver. Dá para despublicar depois.
- **Canva:** um design só, com o texto ainda editável. 🟡

Se a peça está como rascunho, o Designer diz o motivo antes de baixar ou enviar e pergunta se você quer seguir assim mesmo.

---

## 9. Usar pelo Claude

Quem trabalha no Claude pode ligar o conector do Designer. O Claude lê a ficha, a identidade e as regras do projeto, monta a peça e salva no Designer, onde ela abre no editor como qualquer outra. Nesse caminho não há gasto de IA do Designer: quem gera é o seu Claude.

---

## 10. Gasto de IA

A IA do próprio Designer é ligada a cada uso, e a tela mostra uma estimativa antes de gerar. O gasto do mês aparece em Gastos, na tela de configurações.

O combinado é um teto de R$ 200 por mês: acima disso, a geração precisa de aprovação antes. O sistema não bloqueia sozinho nesse valor; acompanhe em Gastos.

As chaves de voz e de vídeo (ElevenLabs, Higgsfield) são de cada pessoa: cada designer cadastra a sua em Integrações.

---

## 11. Quando algo dá errado

- **"Não consegui ler a ficha deste projeto":** Espere um instante e envie de novo. Nada foi gerado nem cobrado.
- **O Designer pede o texto aprovado:** Mande o texto de cada slide, sem marca ou com [APROVADO].
- **A peça saiu como rascunho:** Leia o motivo no aviso do topo do editor e resolva, ou confirme a entrega como rascunho.
- **"O texto não coube com folga no slide N":** Corte trechos, divida em mais slides ou diminua o texto. A decisão é sua.
- **Outra pessoa salvou antes de você:** Recarregue a peça e refaça só a sua mudança.
- **O vídeo demora:** É normal levar alguns minutos: ele é montado numa fila no servidor.
`,
  },
  {
    slug: 'documentacao-tecnica',
    emoji: '🛠️',
    title: 'Documentação Técnica',
    description: 'Guia arquitetural, modelo de dados, segurança RBAC, agentes de IA, Brandbook Inteligente e integração Canva.',
    markdown: `# Documentação Técnica — Designer Assinatura

Editar criativos gerados por IA exige segurança. O Designer Assinatura conta com mecanismos para você testar ideias sem medo de perder o progresso.

### Co-criação com o Chat de IA (Patches)
Caso você queira modificar os slides usando inteligência artificial no editor:
1. Abra o chat de IA lateral dentro do editor do post.
2. Peça alterações textuais ou visuais específicas.
   - *Exemplos:* \`"IA, mude o título do slide 3 para vermelho"\` ou \`"Escreva um texto mais curto para o slide 1"\`.
3. A IA analisará o seu pedido e aplicará modificações (patches) direcionadas aos slides indicados, sem alterar os demais elementos que você já organizou manualmente.

### Histórico de Versões
Toda alteração feita por você no editor (ou modificações sugeridas pelo Chat de IA) gera um registro histórico.
- **Undo/Redo Local:** Utilize os atalhos de teclado comuns (\`Ctrl + Z\` para desfazer, \`Ctrl + Y\` para refazer) ou as setas no topo do painel do editor para desfaçamentos rápidos durante a sessão.
- **Painel de Versões (Versões Salvas no Banco):** No painel de histórico, você pode ver um registro cronológico de salvamentos automáticos e alterações feitas pela IA.
  - Cada versão detalha a data, o autor (seu nome ou a indicação "IA") e uma breve descrição.
  - Se você ou a IA cometerem um erro, basta selecionar uma versão anterior no painel e clicar em **Restaurar Versão** para voltar a apresentação exatamente ao estado que ela estava naquele momento.

---

## 6. Exportação para o Canva

A exportação para o Canva é o passo de entrega final do seu design. A Canva Connect API é integrada para disponibilizar o conteúdo gerado direto no seu painel do Canva como artes prontas.

### Como exportar:
1. **Conecte sua Conta Canva:** A primeira vez que tentar exportar, você será redirecionado para autorizar o Designer Assinatura a acessar sua conta Canva (fluxo seguro OAuth).
2. **Solicite a Exportação:** No editor de design ou na galeria, clique em **Exportar para o Canva**.
3. **Processamento Assíncrono:** A exportação roda em segundo plano. Nosso servidor renderizará cada slide como uma imagem estática de altíssima definição (preservando perfeitamente todas as fontes e layouts que você vê no editor) e enviará o pacote para o seu Canva.
4. **Pronto para Postar:** O sistema notificará quando terminar e disponibilizará um link direto. Ao abrir o Canva, o deck completo estará lá, organizado como um novo design pronto para download ou publicação pelo seu time.

---

## 7. Transparência de Custos de IA ("IA hoje")

Para manter o controle financeiro do contrato, o Designer Assinatura possui contabilidade transparente de tokens consumidos pela IA por cada marca.

- **Indicador "IA hoje":** Exibido na Fábrica e na Galeria de posts. Ele mostra em tempo real quantos tokens de geração a sua marca consumiu no dia e qual é o limite diário configurado para evitar surpresas no final do mês.
- **Aba "Gastos de IA":** Localizada em **Configurações** > **Gastos de IA**. Mostra relatórios analíticos do consumo em dinheiro estimado e tokens divididos **por modelo de IA** (como Gemini Pro e Gemini Flash) mês a mês.
- **Bloqueio Automático:** Se a marca atingir o teto orçamentário diário ou mensal contratado, a geração de novos designs é pausada temporariamente para evitar cobranças excedentes não autorizadas, sendo restabelecida automaticamente no ciclo seguinte ou por liberação administrativa do Owner.
- **Mensagem de Créditos Esgotados:** Se a conta corporativa global do Gemini estiver sem saldo, um aviso no topo do app indicará que novas criações estão suspensas até a recarga. As funções de edição e visualização de designs salvos continuam liberadas normalmente.
`,
  },
  {
    slug: 'documentacao-tecnica-completa',
    emoji: '🛠️',
    title: 'Documentação Técnica (versão completa)',
    description: 'Guia arquitetural, modelo de dados, segurança RBAC, agentes de IA, otimização e integração Canva.',
    markdown: `# Documentação Técnica — Designer Assinatura

Este documento detalha as decisões de engenharia, arquitetura de sistemas, modelagem de segurança (RBAC) e padrões de desenvolvimento que regem o ecossistema do **Designer Assinatura**. Ele serve como guia de referência para engenheiros, desenvolvedores e administradores de infraestrutura do projeto.

---

## 1. Arquitetura e Stack Tecnológica

O sistema é estruturado como um monorepo modular composto por duas partes principais integradas por APIs REST e WebSockets, utilizando serviços externos de banco de dados, cache e armazenamento:

\`\`\`
                  ┌─────────────────────────────┐
                  │          FRONTEND           │
                  │   Next.js (React 19, TS)    │
                  └──────────────┬──────────────┘
                                 │
                         HTTPS / WebSockets
                                 │
                                 ▼
                  ┌─────────────────────────────┐
                  │           BACKEND           │
                  │     Node.js Express ESM    │
                  └──────────────┬──────────────┘
                                 │
         ┌───────────────────────┼──────────────────────┐
         ▼                       ▼                      ▼
┌─────────────────┐     ┌─────────────────┐    ┌─────────────────┐
│ BANCO DE DADOS  │     │ CACHE & QUEUES  │    │ OBJECT STORAGE  │
│  PostgreSQL     │     │  Redis / BullMQ │    │  Cloudflare R2  │
│  (Prisma ORM)   │     └─────────────────┘    └─────────────────┘
└─────────────────┘
\`\`\`

### Tecnologias Core:
1. **Frontend (\`/frontend\`):** Next.js (utilizando o App Router, TypeScript, React 19 e CSS Modules). Gerenciamento de estado local para interações em tempo real com o Canvas e reidratação do chat via WebSocket.
2. **Backend (\`/backend\`):** Node.js rodando com suporte nativo a ESM (ECMAScript Modules), Express e TypeScript.
3. **Persistência de Dados:** PostgreSQL orquestrado com o Prisma ORM.
4. **Cache & Filas:** Redis e BullMQ para processamento de filas assíncronas (como renderização massiva e exportação para o Canva).
5. **Storage:** Cloudflare R2 (API S3 compatível) para armazenamento durável de mídias de marcas (Assets) e arquivos temporários.
6. **Renderização Gráfica:** Cluster gerenciado do Puppeteer (Chromium headless) no servidor para rasterização de imagens.

---

## 2. Modelo de Segurança e Isolamento (RBAC)

O Designer é um sistema **multitenant** corporativo de uso interno. Para evitar vazamentos de dados entre inquilinos (*cross-tenant data leaks*), o isolamento de acessos no banco e nas rotas de API segue regras estritas.

### O Modelo \`BrandMember\`
A propriedade direta de marcas pelo campo legado \`Brand.userId\` foi **totalmente descontinuada**. Todo o controle de acesso é baseado na tabela pivot \`BrandMember\` e no respectivo enum de privilégios \`BrandRole\`:

- **\`OWNER\`**: Dono absoluto. Possui controle de faturamento, exclusão de marca e controle de equipe.
- **\`ADMIN\`**: Administrador de equipe. Pode convidar novos membros, mudar privilégios e gerenciar mídias/designs.
- **\`EDITOR\`**: Usuário operacional (designer). Cria novos posts, edita o canvas e exporta para o Canva.
- **\`VIEWER\`**: Acesso de leitura (cliente). Visualiza designs e galerias, aprova ou solicita revisões, mas é impedido de realizar edições diretas ou modificações destrutivas.

### Middleware Unificado de Autorização
Toda rota no backend que interage sob o escopo de uma marca deve obrigatoriamente validar o acesso usando o middleware \`requireBrandRole\`.
- O middleware extrai a relação do usuário com a marca (\`brandId\` / \`brandSlug\`).
- Qualquer requisição feita por um usuário sem relacionamento ativo com a marca retornará HTTP \`403 Forbidden\`.
- O ID da marca resolvido pelo middleware é repassado estritamente para as queries do Prisma:
  \`\`\`typescript
  // Exemplo de isolamento obrigatório em consultas
  const posts = await prisma.post.findMany({
    where: {
      brandId: currentBrandId, // Isolamento estrito
    }
  });
  \`\`\`

### Segurança em Convites
O fluxo de convite de equipe utiliza tokens criptográficos de uso único, com data de expiração rápida, armazenados na tabela \`BrandInvite\`. O link gerado exige o aceite explícito do convidado no frontend antes de vincular a conta na tabela \`BrandMember\`.

---

## 3. Formato Intermediário de Design (DesignIR) e Editor

Para evitar a manipulação instável de HTML/CSS cru pela IA e no frontend, o sistema implementa um formato declarativo chamado **DesignIR** (Design Intermediate Representation).

### Estrutura Declarativa
O \`DesignIR\` define um slide como um array de elementos posicionados estruturalmente (composto por caixas de texto, formas geométricas, imagens e vetores).
- Cada elemento possui propriedades específicas de transformação (\`x\`, \`y\`, \`width\`, \`height\`, \`rotation\`), estilos (\`fill\`, \`stroke\`, \`opacity\`, \`shadow\`) e conteúdo.
- O frontend consome essa especificação reativamente no componente \`IRSlideRenderer\` (\`frontend/src/components/DesignDocument/IRSlideRenderer.tsx\`), desenhando as caixas correspondentes e anexando os controles de manipulação e redimensionamento interativos.

### Mutação por Patches
Ao invés de trafegar o JSON completo do deck a cada movimento no editor, as edições são compiladas em **patches de mutação incrementais** (\`frontend/src/lib/designIR/patcher.ts\`).
- Modificações de posição, cor ou texto geram um patch direcionado contendo as novas propriedades do elemento.
- No backend, o motor \`lib/designIR/aiPatch.ts\` aplica o patch ao modelo principal e incrementa o histórico.
- Isso viabiliza:
  1. Operações de **Undo/Redo** locais em memória rápidos.
  2. Salvamento histórico persistente de grandes alterações no banco usando \`PostVersion\`.
  3. Previews de "Aceitar/Descartar" modificações propostas via IA.

---

## 4. Pipeline de Agentes de IA (Manager-Worker) e Custo

A geração e modificação inteligente de designs no Designer Assinatura utiliza um modelo estruturado de orquestração de IA para reduzir latência e custos computacionais.

### Funcionamento do Pipeline Manager-Worker
A geração de decks extensos é dividida em dois papéis distintos:
1. **Manager (Gemini Pro):** É o cérebro conceitual. Ele lê o briefing (prompt), aplica as diretrizes visuais do *Brand Book* e planeja a estrutura global da apresentação em formato JSON estruturado (Slide Skeleton).
2. **Worker (Gemini Flash):** Executa o trabalho de layout em segundo plano. Ele consome a fila no Redis e popula os slides um a um, aplicando cópias de texto detalhadas, estilos e posicionamento de elementos sob o padrão \`DesignIR\`.

### Mecanismos de Resiliência da IA
Para evitar travamento de filas de processamento devido a instabilidades na API do Google Gemini, o backend adota:
- **Controle de Timeout por Modelo:** Timeouts estritos são definidos por tentativa baseando-se no peso do modelo (25s para modelos Flash, 150s para modelos Pro).
- **Mecanismo de Circuit Breaker (Disjuntor):** Monitora falhas consecutivas de rede ou lentidão extrema dos modelos de IA. Se duas tentativas falharem consecutivas em uma janela de 5 minutos, o modelo entra em cooldown de 3 minutos, promovendo um fallback automático para o próximo modelo disponível.
- **Retry com Fallback:** Se uma requisição de IA falha por instabilidade (ex: erro 503 do Gemini), o pipeline tenta novamente promovendo a chamada de forma transparente.

### Guardrails e Auditoria de Custos de IA
- Cada chamada à API do Gemini tem seu consumo em tokens exato persistido no banco de dados (\`AiUsage\`).
- O backend monitora o teto diário de tokens permitidos por marca. Se a marca atinge o limite diário de tokens, novas solicitações na Fábrica de IA são bloqueadas.
- O frontend busca essas métricas estruturadas pelo endpoint \`GET /brands/:slug/ai-usage\` para plotar os dashboards de faturamento por modelo em tempo real.

---

## 5. Otimização de Sessões de Chat (Redis)

Nas versões anteriores do projeto, toda mensagem de chat causava tráfego excessivo ao ler e salvar dados brutos em uma única chave de string do Redis. Para decks gigantescos (acima de 200 slides), o payload de tráfego de rede estourava a CPU do Redis.

### Fatiamento de Chaves de Sessão
O backend implementa o **Fatiamento de Sessão de Chat**. Cada sessão de chat ativa possui chaves divididas no Redis (prefixadas com \`:v2\` para evitar colisão com chaves incompatíveis legadas):
1. **\`:meta\` (Redis HASH):** Metadados curtos da sessão (título, marca dona, status, configurações).
2. **\`:messages\` (Redis LIST):** Linha do tempo de mensagens. Adições utilizam operações \`RPUSH\` atômicas de complexidade \$O(1)\$.
3. **\`:design\` (Redis STRING):** O payload completo do design (\`DesignIR\`). Esta chave só é lida ou gravada quando há uma mudança estrutural nas caixas ou slides.

### Reidratação Automática
Para evitar o consumo persistente de RAM do Redis, as chaves de sessão possuem um tempo de vida (TTL) de 24 horas. Se uma sessão expira do cache Redis, o backend intercepta a conexão e reidrata a sessão a partir do banco PostgreSQL de forma transparente ao usuário.

---

## 6. Fila de Exportação Canva e Renderização

A Canva Connect API não aceita estruturas flexíveis criadas elemento por elemento. A única entrega de arte suportada pela API do Canva de forma consistente é a injeção de imagens estáticas renderizadas de alta qualidade.

\`\`\`
┌──────────────┐     ┌──────────────┐     ┌──────────────┐     ┌──────────────┐
│  Solicitação │ ──► │ Fila BullMQ  │ ──► │  Puppeteer   │ ──► │ Cloudflare R2│
│  no Editor   │     │   (Redis)    │     │  (raster.ts) │     │ (Storage S3) │
└──────────────┘     └──────────────┘     └──────┬───────┘     └──────┬───────┘
                                                 │                    │
                                                 ▼                    ▼
                                          ┌──────────────┐     ┌──────────────┐
                                          │ Canva API    │ ──► │ Design Pronto│
                                          │ OAuth/Upload │     │  no Canva    │
                                          └──────────────┘     └──────────────┘
\`\`\`

### Processamento por Fila (BullMQ)
Toda a renderização e upload das páginas é delegada para os workers do BullMQ. O request HTTP de exportação encerra imediatamente após colocar o Job na fila, devolvendo um ID para o frontend acompanhar o progresso via canal WebSocket.

### Cluster de Puppeteer e Rasterização (\`raster.ts\`)
A geração das imagens estáticas ocorre no servidor:
- O módulo \`raster.ts\` utiliza **Puppeteer Cluster** com isolamento por contexto (\`CONCURRENCY_CONTEXT\`). Isso evita a sobrecarga de iniciar múltiplos browsers Chromium na mesma CPU.
- A concorrência máxima de renderizações simultâneas é regulada dinamicamente com base na memória disponível no servidor (\`RASTER_CONCURRENCY\`).
- São definidos timeouts estritos por página no Puppeteer para evitar travamento de slots por scripts órfãos.
- As imagens geradas são salvas no Cloudflare R2 e enviadas para o Canva Connect API através de requests autenticados pelo token OAuth 2.0 PKCE do usuário logado.

---

## 7. Padrões de Desenvolvimento e Governança

Ao dar manutenção no código-fonte, os seguintes padrões arquiteturais devem ser mantidos sem exceção:

1. **Importações ESM no Backend:**
   - O backend roda estritamente sob módulos ECMAScript (ESM). Todos os caminhos de importação locais internos **devem obrigatoriamente incluir a extensão do arquivo** (ex: \`import { prisma } from './lib/prisma.js';\`).
2. **Qualidade de Tipagem TypeScript:**
   - É proibido desligar validações do linter ou utilizar declarações de tipo \`any\` / \`@ts-ignore\` para contornar verificações do compilador. O build de produção deve rodar limpo (\`tsc --noEmit\`).
3. **Gerenciamento de Banco e Migrations:**
   - Nunca utilize \`prisma db push\` em ambientes de desenvolvimento que reflitam alterações globais ou de produção. Todas as modificações no \`schema.prisma\` devem gerar uma migration estruturada na pasta \`prisma/migrations\` via \`prisma migrate dev\` para manter a integridade dos schemas do banco e evitar drift.
4. **Isolamento de Testes:**
   - Sempre execute a suíte de testes de integração (\`npm test\` no frontend e backend) após qualquer refatoração para garantir a integridade do isolamento cross-tenant e rotas RBAC.
`,
  },
];

export const getDocBySlug = (slug: string) => DOCS.find((d) => d.slug === slug);
