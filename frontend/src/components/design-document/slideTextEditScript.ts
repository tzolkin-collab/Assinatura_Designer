/**
 * Script que roda DENTRO do iframe do palco e deixa editar um texto do slide com dois cliques.
 *
 * O iframe tem origem opaca (sandbox sem allow-same-origin): este script não alcança cookie, token
 * nem a página do app. Ele só avisa o pai, por postMessage, ONDE estava o elemento (caminho de
 * índices a partir da raiz do slide), o texto que havia e o miolo novo. Quem grava é o servidor.
 *
 * Bloco de texto = o elemento mais alto cujo conteúdo é só texto e marcação de linha (span, strong,
 * br...). Assim "Título <span>dourado</span>" é editado inteiro, e um cartão com vários parágrafos
 * não vira um campo só.
 */
export const TEXT_EDITED_MESSAGE = 'SLIDE_TEXT_EDITED';

export interface SlideTextEditedData {
  path: number[];
  before: string;
  html: string;
}

export const SLIDE_TEXT_EDIT_SCRIPT = `
(function () {
  var INLINE = { BR: 1, SPAN: 1, STRONG: 1, EM: 1, B: 1, I: 1, U: 1, SMALL: 1, SUP: 1, SUB: 1, A: 1, MARK: 1 };
  var root = document.querySelector('.slide-root');
  if (!root) return;
  var editing = null, original = '', originalText = '', hovered = null;

  function inlineOnly(el) {
    for (var i = 0; i < el.children.length; i++) if (!INLINE[el.children[i].tagName]) return false;
    return true;
  }
  function blockOf(t) {
    if (t && t.nodeType !== 1) t = t.parentElement;
    if (!t || t === root || !root.contains(t) || t.closest('svg') || t.closest('[data-photo-slot]')) return null;
    if (!inlineOnly(t) || !t.textContent.trim()) return null;
    while (t.parentElement && t.parentElement !== root && inlineOnly(t.parentElement)) t = t.parentElement;
    return t;
  }
  function pathOf(el) {
    var path = [];
    for (var cur = el; cur && cur !== root; cur = cur.parentElement) {
      path.unshift(Array.prototype.indexOf.call(cur.parentElement.children, cur));
    }
    return path;
  }
  function mark(el, on, solid) {
    if (!el) return;
    el.style.outline = on ? (solid ? '2px solid rgba(47,107,255,.95)' : '2px dashed rgba(127,127,127,.9)') : '';
    el.style.outlineOffset = on ? '4px' : '';
    el.style.cursor = on ? 'text' : '';
  }
  function finish(commit) {
    var el = editing;
    if (!el) return;
    editing = null;
    el.removeAttribute('contenteditable');
    el.removeAttribute('spellcheck');
    mark(el, false);
    var html = el.innerHTML;
    if (!commit || html === original || !el.textContent.trim()) {
      el.innerHTML = original;
      return;
    }
    window.parent.postMessage({ type: '${TEXT_EDITED_MESSAGE}', data: { path: pathOf(el), before: originalText, html: html } }, '*');
  }

  document.addEventListener('mouseover', function (e) {
    if (editing) return;
    var b = blockOf(e.target);
    if (b === hovered) return;
    mark(hovered, false);
    hovered = b;
    mark(hovered, true, false);
  });
  document.addEventListener('mouseleave', function () {
    if (editing) return;
    mark(hovered, false);
    hovered = null;
  });
  document.addEventListener('click', function (e) {
    // Link dentro do slide não navega o palco.
    if (e.target && e.target.closest && e.target.closest('a')) e.preventDefault();
  }, true);
  document.addEventListener('dblclick', function (e) {
    if (editing) return;
    var b = blockOf(e.target);
    if (!b) return;
    e.preventDefault();
    editing = b;
    hovered = null;
    original = b.innerHTML;
    originalText = b.textContent;
    b.setAttribute('contenteditable', 'true');
    b.setAttribute('spellcheck', 'false');
    mark(b, true, true);
    b.focus();
  });
  document.addEventListener('keydown', function (e) {
    if (!editing) return;
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); finish(false); }
    else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); editing.blur(); }
    else if (e.key === 'Enter') { e.preventDefault(); document.execCommand('insertLineBreak'); }
  }, true);
  document.addEventListener('paste', function (e) {
    if (!editing) return;
    e.preventDefault();
    var text = (e.clipboardData || window.clipboardData).getData('text/plain');
    document.execCommand('insertText', false, text);
  });
  document.addEventListener('focusout', function (e) {
    if (editing && e.target === editing) finish(true);
  });
})();
`;
