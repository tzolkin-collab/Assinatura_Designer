# Rascunho do aviso à Gabriela (atualizado em 03/12/2026)

> Rascunho para o Gustavo revisar e enviar. **Nada foi enviado.** Os trechos entre colchetes dependem de decisão dele (ver a nota no fim).

## Mensagem (WhatsApp)

Oi, Gabi! Reorganizei o Designer seguindo o seu documento do Cérebro e os prints que você desenhou. Antes de te pedir para testar, quero te contar o que mudou e tirar três dúvidas rápidas.

**O que ficou como você desenhou**
- Tudo organizado por projeto: dentro de cada um, Visão geral, Criar, Cérebro da IA, Identidade visual e Fotos e arquivos. O Designer já abre no último projeto em que você trabalhou, e você troca de projeto por um seletor no topo do menu.
- Menos botões: equipe, gastos e configurações ficaram numa tela só, separada.
- Na Visão geral há um bloco "Criar" com cada tipo de peça: para Instagram, Post, Carrossel, Story e Reels com movimento; e Apresentação e E-book A4. Os materiais recentes aparecem com a capa.
- O bloco "Referências" está na Visão geral, com as peças que você subiu como referência de estilo.
- Briefing em formulário, com os campos do seu documento para cada tipo de peça (apresentação, imagem avulsa e e-book A4): objetivo, público, ocasião, fotos disponíveis, observações de ritmo e destaque, e os demais.
- E-book A4: você manda o texto página por página e baixa um PDF em A4 (210 × 297 mm).
- Quando chegam duas versões do mesmo trecho, o Designer não escolhe sozinho: mostra as duas, pede que você diga qual vale e deixa a peça como rascunho até lá.
- Projeto novo nasce privado: só entra quem criou ou quem for convidado.

**O que ficou diferente do seu documento**
- As peças são montadas com texto editável, e não como imagem gerada pelo Nano Banana. Foi o jeito de garantir o texto exatamente como aprovado e a edição depois no Canva.
- Não há uma tela inicial de galeria de projetos como no seu print: com poucos projetos, ela virava um passo a mais. A lista completa continua acessível pelo seletor.

**Dúvidas (pode responder em uma linha cada)**
1. A regra de foto real vale também para Assinatura e Rúbrica, igual à Amanda?
2. Quem deve ter acesso aos projetos Amanda Coelho e Farmácia Indiana? Hoje as 8 contas entram nos dois.

[O e-book A4 tem custo adicional de R$ ___.] O custo de IA segue dentro do teto de R$ 200 por mês que combinamos. [Também coloquei movimento nas apresentações, sem custo para vocês.] [Consigo te liberar para testar em ___.]

## Nota para o Gustavo, antes de enviar

**Decidir**
- **Data de liberação para teste.** Depende do deploy do backend, que não foi feito. O backend de produção está fora do ar desde a junção de 02/12 e o que foi feito em 03/12 está na branch `feat/entrega-gabriela`, ainda sem deploy.
- **Valor do e-book A4.** Em 06/10 ficou combinado avisar o custo antes, e ele foi construído em 03/12 sem esse aviso. Decida se cobra e quanto, ou tire a frase. Para referência: o gasto de IA estimado é de R$ 3 a R$ 6 por e-book de 10 a 12 páginas pela IA do Designer (estimativa a partir da medição de outubro, não medido), e zero quando ela gera pelo Claude dela. Não há custo fixo novo de servidor.
- **Mencionar o motion ou não.** É adição sua, fora do briefing dela.
- **Como tratar o Claude + Canva.** Ela diz que os dois já fazem tudo. A mensagem não toca no assunto. Se quiser, vale uma frase reconhecendo isso e dizendo o que o Designer acrescenta: o texto conferido contra o aprovado e a regra de foto real.
- **O atraso.** O prazo falado em 02/10 era a segunda ou terça seguinte. A mensagem não comenta.

**Conferir antes de afirmar**
- "Ninguém gera apresentação só com briefing, precisa de texto aprovado" constava como decisão em 19/10. Não reconferi no código, então deixei fora da mensagem. Se ainda valer, ela precisa saber, porque muda o dia a dia.
- "Dentro do teto de R$ 200": a medição que existe é de outubro (cerca de R$ 2 a R$ 3 por apresentação). O gasto de R$ 200 de 18 e 19/10 seguia sem explicação nos documentos.
- A privacidade de projeto novo só vale depois do deploy.

**O que a mensagem não promete**
Prazo. E-book A4, Referências e aviso de conflito agora aparecem como entrega: confira a nota abaixo antes de afirmar.

**O que foi conferido e o que não foi (03/12)**
- E-book A4: o PDF sai em A4 exato e o editor abre as páginas, conferido com páginas de exemplo. Um e-book gerado pela IA de verdade ainda não foi visto, porque não rodei geração paga.
- Referências: conferido na tela, com as 4 referências reais da Amanda Coelho.
- Conflito de versões: conferido por teste automático. Só dispara quando o texto vem com as marcas ([APROVADO], [EM REVISÃO]).
- Nada disso está em produção.
