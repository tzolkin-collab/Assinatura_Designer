// Slides montados à mão com o defeito visto no modelo padrão da arte (medição de 03/12/2026):
// o CSS estiliza um contêiner `.sN-root` (fundo, respiro, cor) que o HTML não tem. O conteúdo
// do slide é o de uma marca fictícia; nenhum dado de cliente.

/** Slide de lista: fundo e respiro só no contêiner órfão, texto escuro com cor própria. */
export const LISTA_COM_ROOT_ORFAO = {
  html:
    '<div class="s2-container"><div class="s2-left"><h2 class="s2-title" data-editable="true" data-role="headline">Por onde<br>começar</h2></div>' +
    '<div class="s2-right"><ul class="s2-list">' +
    '<li class="s2-item"><span class="s2-num">01</span><p class="s2-text" data-editable="true" data-role="body">Escolha um produto só</p></li>' +
    '<li class="s2-item"><span class="s2-num">02</span><p class="s2-text" data-editable="true" data-role="body">Ache um fornecedor</p></li>' +
    '<li class="s2-item"><span class="s2-num">03</span><p class="s2-text" data-editable="true" data-role="body">Teste antes de escalar</p></li>' +
    '</ul></div></div>',
  css:
    '.s2-root { background-color: #F4EFE6; width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; padding: 120px 100px; box-sizing: border-box; } ' +
    '.s2-container { display: flex; width: 100%; max-width: 1720px; gap: 120px; align-items: center; } ' +
    '.s2-left { flex: 0 0 45%; } ' +
    ".s2-title { font-family: 'Inter', sans-serif; font-size: 96px; font-weight: 300; line-height: 1; color: #0B0B0B; } " +
    '.s2-right { flex: 1; } ' +
    '.s2-list { list-style: none; display: flex; flex-direction: column; } ' +
    '.s2-item { display: flex; align-items: flex-start; border-top: 1px solid #8C8C8C; padding: 50px 0; } ' +
    '.s2-num { font-size: 20px; color: #6B6B6B; width: 80px; flex-shrink: 0; margin-top: 8px; } ' +
    ".s2-text { font-family: 'Inter', sans-serif; font-size: 40px; font-weight: 300; line-height: 1.2; color: #0B0B0B; }",
};

/** Capa: o contêiner órfão é quem dá fundo, coluna e respiro; o texto colaria na borda sem ele. */
export const CAPA_COM_ROOT_ORFAO = {
  html:
    '<div class="s1-content"><div class="s1-header">Estúdio Exemplo</div>' +
    '<h1 class="s1-title" data-editable="true" data-role="headline">Sua marca em 90 dias</h1>' +
    '<p class="s1-subtitle" data-editable="true" data-role="subtitle">Consultoria para quem quer vender com o próprio nome</p></div>',
  css:
    '.s1-root { background-color: #E9E4DC; display: flex; flex-direction: column; width: 100%; height: 100%; padding: 80px 100px; box-sizing: border-box; } ' +
    '.s1-content { flex: 1; display: flex; flex-direction: column; } ' +
    '.s1-header { font-size: 20px; font-weight: 500; letter-spacing: 4px; text-transform: uppercase; color: #0B0B0B; margin-bottom: auto; } ' +
    ".s1-title { font-family: 'Inter', sans-serif; font-size: 130px; font-weight: 300; line-height: 0.95; color: #0B0B0B; max-width: 1400px; } " +
    '.s1-subtitle { font-size: 32px; font-weight: 300; line-height: 1.4; color: #0B0B0B; max-width: 800px; margin-top: 60px; margin-bottom: auto; }',
};

/** Fundo escuro e cor clara declarados só no contêiner órfão: o texto herda a cor padrão (preta). */
export const COR_HERDADA_DO_ROOT_ORFAO = {
  html:
    '<div class="s3-wrap"><h2 class="s3-title" data-editable="true" data-role="headline">O que muda em 90 dias</h2>' +
    '<p class="s3-body" data-editable="true" data-role="body">Um produto testado, um fornecedor fechado e a primeira venda feita.</p></div>',
  css:
    '.s3-root { background: #101820; color: #F5F2EB; width: 100%; height: 100%; padding: 120px 140px; box-sizing: border-box; } ' +
    '.s3-root .s3-wrap { display: flex; flex-direction: column; gap: 48px; } ' +
    ".s3-title { font-family: 'Inter', sans-serif; font-size: 88px; font-weight: 600; line-height: 1.05; } " +
    '.s3-body { font-size: 36px; line-height: 1.4; max-width: 1200px; }',
};

export const FIXTURES = {
  lista: LISTA_COM_ROOT_ORFAO,
  capa: CAPA_COM_ROOT_ORFAO,
  corHerdada: COR_HERDADA_DO_ROOT_ORFAO,
};
