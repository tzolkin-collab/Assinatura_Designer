// Runtime da apresentação ao vivo do Designer.
//
// Roda SOZINHO dentro de um iframe sandbox="allow-scripts" (origem opaca, sem acesso ao app).
// O HTML dos slides chega sem script (o host sanitiza) e o movimento chega como DADOS em
// `live`: o que entra, com qual efeito, em que tempo e como um slide passa para o outro.
// Ninguém escreve JavaScript de animação: este arquivo é o único que anima, e as curvas são
// fixas (tabela EASE). Fala com a página que o hospeda só por postMessage.
(() => {
  'use strict';

  const data = JSON.parse(document.getElementById('deck-data').textContent);
  const W = data.width;
  const H = data.height;
  const live = data.live && Array.isArray(data.live.slides) ? data.live : { slides: [] };
  // Modo vídeo: o servidor abre este mesmo documento e pede quadro a quadro (ver setupRender).
  const render = data.render && typeof data.render === 'object' ? data.render : null;
  const reduce = !render && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const stage = document.getElementById('stage');
  const black = document.getElementById('black');
  if (render) stage.style.transition = 'none';
  stage.style.width = `${W}px`;
  stage.style.height = `${H}px`;

  // ── Tabela fixa de curvas e ritmo ─────────────────────────────────────────────
  const EASE = {
    out: 'expo.out', // entrada principal
    inout: 'expo.inOut', // cortina, troca de slide
    soft: 'power3.out', // apoio
    settle: 'power2.out', // foto assentando
    draw: 'power3.inOut', // traço sendo desenhado
  };
  // Atrasos que encolhem: o grupo lê como onda, não como fila.
  const WAVE = [0, 0.09, 0.16, 0.21, 0.25, 0.28];
  const waveAt = (i) => (i < WAVE.length ? WAVE[i] : WAVE[WAVE.length - 1] + (i - WAVE.length + 1) * 0.03);
  const CLIP = {
    left: 'inset(0% 100% 0% 0%)',
    right: 'inset(0% 0% 0% 100%)',
    top: 'inset(0% 0% 100% 0%)',
    bottom: 'inset(100% 0% 0% 0%)',
  };
  const OPEN = 'inset(0% 0% 0% 0%)';
  const clamp = (n, lo, hi, dflt) => (typeof n === 'number' && Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt);

  // ── Slides: cada um num shadow root, para o CSS de um não vazar no outro ───────
  const BASE_CSS =
    '*{margin:0;padding:0;box-sizing:border-box;}' +
    `.slide-root{width:${W}px;height:${H}px;position:relative;overflow:hidden;}` +
    '.ln{display:block;overflow:hidden;padding:.14em 0 .1em;margin:-.14em 0 -.1em;}.lni{display:block;}';
  const hostCss = (css) => String(css || '').replace(/:root\b/g, ':host');

  const slides = data.slides.map((sl, i) => {
    const host = document.createElement('section');
    host.className = 'slide';
    const root = host.attachShadow({ mode: 'open' });
    const own = live.slides[i] && typeof live.slides[i].css === 'string' ? live.slides[i].css : '';
    root.innerHTML = `<style>${BASE_CSS}${hostCss(sl.css)}${hostCss(own)}</style><div class="slide-root">${sl.html || ''}</div>`;
    stage.appendChild(host);
    return { host, root, sroot: root.querySelector('.slide-root'), i };
  });
  const N = slides.length;
  const sceneOf = (i) => live.slides[i] || {};

  const q = (s, sel) => {
    if (typeof sel !== 'string' || !sel.trim()) return [];
    try {
      return [...s.root.querySelectorAll(sel)];
    } catch {
      return []; // seletor inválido não derruba a apresentação: o efeito só não acontece
    }
  };
  const q1 = (s, sel) => q(s, sel)[0] || null;

  // Títulos com `lines` viram linhas mascaradas, uma vez, antes de guardar o estado original.
  function stepsOf(scene) {
    const all = [...(scene.enter || [])];
    (scene.builds || []).forEach((b) => all.push(...(b || [])));
    if (scene.in && Array.isArray(scene.in.steps)) all.push(...scene.in.steps);
    return all;
  }
  slides.forEach((s) => {
    stepsOf(sceneOf(s.i))
      .filter((st) => st && st.fx === 'lines')
      .forEach((st) =>
        q(s, st.target).forEach((el) => {
          if (el.dataset.ldLines) return;
          el.dataset.ldLines = '1';
          el.innerHTML = el.innerHTML
            .split(/<br\s*\/?>/i)
            .map((p) => `<span class="ln"><span class="lni">${p.trim()}</span></span>`)
            .join('');
        }),
      );
  });

  // Estado original de cada elemento: voltar a ele é como o slide "reseta" sem perder o
  // estilo inline que veio do próprio HTML.
  const original = new Map();
  slides.forEach((s) =>
    [s.host, ...s.root.querySelectorAll('*')].forEach((el) =>
      original.set(el, { style: el.getAttribute('style'), transform: el.getAttribute('transform') }),
    ),
  );
  function reset(s) {
    const els = [s.host, ...s.root.querySelectorAll('*')];
    gsap.killTweensOf(els);
    els.forEach((el) => {
      const o = original.get(el);
      if (!o) return;
      if (o.style === null) el.removeAttribute('style');
      else el.setAttribute('style', o.style);
      if (o.transform === null) el.removeAttribute('transform');
      else el.setAttribute('transform', o.transform);
    });
  }

  // ── Efeitos ───────────────────────────────────────────────────────────────────
  // Cada efeito diz de onde o elemento parte e para onde vai. A curva é do efeito.
  const amount = (st, d) => clamp(st.amount, 0, 400, d);
  const offset = (side, a) =>
    side === 'left' ? { x: -a } : side === 'right' ? { x: a } : side === 'top' ? { y: -a } : { y: a };
  const FX = {
    lines: {
      expand: (els) => els.flatMap((el) => [...el.querySelectorAll('.lni')]),
      from: () => ({ yPercent: 108 }),
      to: () => ({ yPercent: 0 }),
      dur: 1.05,
      ease: EASE.out,
      gap: 0.12,
    },
    rise: { from: (el, st) => ({ opacity: 0, y: amount(st, 18) }), to: () => ({ opacity: 1, y: 0 }), dur: 0.85, ease: EASE.soft },
    fade: { from: () => ({ opacity: 0 }), to: () => ({ opacity: 1 }), dur: 0.6, ease: EASE.soft },
    slide: {
      from: (el, st) => ({ opacity: 0, ...offset(st.from || 'left', amount(st, 48)) }),
      to: () => ({ opacity: 1, x: 0, y: 0 }),
      dur: 1.3,
      ease: EASE.out,
    },
    wipe: {
      from: (el, st) => ({ clipPath: CLIP[st.from] || CLIP.bottom, y: amount(st, 0) }),
      to: () => ({ clipPath: OPEN, y: 0 }),
      dur: 1.05,
      ease: EASE.inout,
    },
    // Coluna que nasce de baixo com folga no recorte (para glifos que passam da caixa).
    reveal: {
      from: () => ({ clipPath: 'inset(110% -10% -20% -10%)', scale: 1.1 }),
      to: () => ({ clipPath: 'inset(-20% -10% -20% -10%)', scale: 1 }),
      dur: 1.3,
      ease: EASE.out,
    },
    settle: { from: (el, st) => ({ scale: 1 + amount(st, 16) / 100 }), to: () => ({ scale: 1 }), dur: 2.4, ease: EASE.settle },
    bar: {
      from: (el, st) => ({ scaleX: 0, transformOrigin: st.from === 'right' ? '100% 50%' : '0% 50%' }),
      to: () => ({ scaleX: 1 }),
      dur: 0.8,
      ease: EASE.inout,
    },
    lift: { from: () => ({ yPercent: 120 }), to: () => ({ yPercent: 0 }), dur: 1.1, ease: EASE.out },
    draw: {
      from: (el) => {
        const len = typeof el.getTotalLength === 'function' ? el.getTotalLength() : 0;
        return { strokeDasharray: len, strokeDashoffset: len };
      },
      to: () => ({ strokeDashoffset: 0 }),
      dur: 0.9,
      ease: EASE.draw,
    },
    pop: {
      from: (el, st) =>
        el instanceof SVGElement && st.origin
          ? { opacity: 0, scale: 0, svgOrigin: st.origin }
          : { opacity: 0, scale: 0, transformOrigin: st.origin || '50% 50%' },
      to: () => ({ opacity: 1, scale: 1 }),
      dur: 1.3,
      ease: EASE.out,
    },
    // Letras que se abrem até o espaçamento original.
    track: {
      from: (el) => {
        const cs = getComputedStyle(el);
        const nat = parseFloat(cs.letterSpacing) || 0;
        return { opacity: 0, letterSpacing: `${nat + parseFloat(cs.fontSize) * 0.48}px` };
      },
      to: (el) => ({ opacity: 1, letterSpacing: `${parseFloat(getComputedStyle(el).letterSpacing) || 0}px` }),
      dur: 1.6,
      ease: EASE.out,
    },
    // Imagem de fundo (ou foto no glifo) que desliza até o enquadramento original.
    pan: {
      from: (el, st) => {
        const [x = '50%', y = '50%'] = getComputedStyle(el).backgroundPosition.split(' ');
        return { backgroundPosition: `${x} ${Math.min(100, (parseFloat(y) || 0) + amount(st, 50))}%` };
      },
      to: (el) => ({ backgroundPosition: getComputedStyle(el).backgroundPosition }),
      dur: 2.6,
      ease: EASE.settle,
    },
  };

  function targetsOf(s, st) {
    const fx = FX[st.fx];
    if (!fx) return [];
    let els = q(s, st.target);
    if (fx.expand) els = fx.expand(els);
    if (st.order === 'reverse') els.reverse();
    return els;
  }
  // `to` é lido ANTES do `from`: o estado natural tem de ser medido sem o estado de partida aplicado.
  function addStep(tl, s, st, base) {
    const fx = FX[st && st.fx];
    if (!fx) return;
    const at = base + clamp(st.at, 0, 10, 0);
    const dur = clamp(st.dur, 0.15, 4, fx.dur);
    const gap = st.each === 'wave' ? null : st.each === 'together' ? 0 : fx.gap || 0;
    targetsOf(s, st).forEach((el, i) => {
      const to = fx.to(el, st);
      const from = fx.from(el, st);
      const t = at + (gap === null ? waveAt(i) : i * gap);
      tl.fromTo(el, from, { ...to, duration: dur, ease: fx.ease }, t);
    });
  }
  function addSteps(tl, s, steps, base) {
    (steps || []).forEach((st) => addStep(tl, s, st, base));
  }
  // O que só aparece num build começa escondido no estado de partida do próprio efeito.
  function prehideBuilds(s, fromBuild) {
    (sceneOf(s.i).builds || []).slice(fromBuild).forEach((steps) =>
      (steps || []).forEach((st) => {
        const fx = FX[st && st.fx];
        if (fx) targetsOf(s, st).forEach((el) => gsap.set(el, fx.from(el, st)));
      }),
    );
  }

  // ── Transições entre slides ───────────────────────────────────────────────────
  let scale = 1;
  const bgEl = (s) => s.sroot.firstElementChild || s.sroot;
  const bgOf = (s) => {
    const c = getComputedStyle(bgEl(s)).backgroundColor;
    return c && c !== 'rgba(0, 0, 0, 0)' && c !== 'transparent' ? c : getComputedStyle(s.sroot).backgroundColor;
  };
  const center = (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, r };
  };

  // O elemento `from` do slide anterior atravessa até onde está o `to` do novo; o fundo
  // muda de cor por baixo e o que está em `exit` sai para o lado oposto.
  function carry(a, b, tr, tl) {
    const A = q1(a, tr.from);
    const B = q1(b, tr.to || tr.from);
    const toBg = bgOf(b); // lido antes de deixar o fundo novo transparente
    gsap.set(bgEl(b), { backgroundColor: 'transparent' });
    tl.to(bgEl(a), { backgroundColor: toBg, duration: 1.0, ease: 'power2.inOut' }, 0);
    let away = -60;
    if (A && B) {
      const ca = center(A), cb = center(B);
      const d = { x: (ca.x - cb.x) / scale, y: (ca.y - cb.y) / scale };
      away = d.x > 0 ? 60 : -60;
      tl.to(A, { x: -d.x, y: -d.y, duration: 1.15, ease: EASE.inout }, 0);
      tl.to(A, { opacity: 0, duration: 0.5, ease: 'power1.in' }, 0.05);
      tl.fromTo(B, { x: d.x, y: d.y }, { x: 0, y: 0, duration: 1.15, ease: EASE.inout }, 0);
      tl.fromTo(B, { opacity: 0 }, { opacity: 1, duration: 0.6, ease: 'power1.out' }, 0.45);
    }
    q(a, tr.exit).forEach((el) => tl.to(el, { opacity: 0, x: away, duration: 0.45, ease: 'power2.in' }, 0));
    addSteps(tl, b, tr.steps, 0);
    tl.add(() => gsap.set(bgEl(b), { clearProps: 'backgroundColor' }));
  }

  // O elemento `from` se recolhe num ponto de `into` no slide novo, e o slide nasce dali.
  function collapse(a, b, tr, tl) {
    const A = q1(a, tr.from);
    const I = q1(b, tr.into);
    const toBg = bgOf(b);
    gsap.set(bgEl(b), { backgroundColor: 'transparent' });
    tl.to(bgEl(a), { backgroundColor: toBg, duration: 0.9, ease: 'power2.inOut' }, 0);
    if (A && I) {
      const ca = center(A), ri = I.getBoundingClientRect();
      const [px, py] = Array.isArray(tr.point) ? tr.point : [0.5, 0.5];
      const tx = ri.left + ri.width * clamp(px, 0, 1, 0.5);
      const ty = ri.top + ri.height * clamp(py, 0, 1, 0.5);
      tl.to(A, { x: (tx - ca.x) / scale, y: (ty - ca.y) / scale, scale: 0.03, duration: 0.95, ease: 'expo.in' }, 0);
      tl.to(A, { opacity: 0, duration: 0.2 }, 0.8);
    }
    q(a, tr.exit).forEach((el) => tl.to(el, { opacity: 0, x: -60, duration: 0.45, ease: 'power2.in' }, 0));
    addSteps(tl, b, tr.steps, 0);
    tl.add(() => gsap.set(bgEl(b), { clearProps: 'backgroundColor' }));
  }

  // ── Estado e navegação ────────────────────────────────────────────────────────
  let cur = -1;
  let step = 0;
  let tl = null;
  let blackout = false;

  const show = (s, z) => {
    s.host.classList.add('on');
    s.host.style.zIndex = z;
  };
  const off = (s) => {
    s.host.classList.remove('on');
    reset(s);
  };
  function finish() {
    // Clique no meio de uma animação: ela pula para o fim antes da próxima começar.
    const t = tl;
    tl = null;
    if (t) {
      t.progress(1);
      t.kill();
    }
  }
  const buildsOf = (i) => (sceneOf(i).builds || []).filter(Array.isArray);
  // Estado pronto do slide i com k builds aplicados, sem animar.
  function renderState(i, k) {
    const s = slides[i];
    reset(s);
    const t = gsap.timeline({ paused: true });
    addSteps(t, s, sceneOf(i).enter, 0);
    prehideBuilds(s, k);
    buildsOf(i)
      .slice(0, k)
      .forEach((steps) => {
        const sub = gsap.timeline();
        addSteps(sub, s, steps, 0);
        t.add(sub);
      });
    t.progress(1);
    t.kill();
  }
  function post(type, extra) {
    try {
      parent.postMessage({ source: 'live-deck', type, ...extra }, '*');
    } catch {
      /* sem host: tudo bem */
    }
  }
  const announce = () => post('state', { slide: cur + 1, step, builds: buildsOf(cur).length, total: N });

  function go(to, { animate = true } = {}) {
    finish();
    if (to < 0 || to >= N || to === cur) return;
    const from = cur;
    const a = slides[from];
    const b = slides[to];
    const forward = to === from + 1;
    cur = to;
    step = 0;

    if (!animate || reduce || !forward || from < 0) {
      // Voltar, pular ou sem movimento: o slide aparece pronto, num corte suave.
      if (from < 0 && animate && !reduce) {
        reset(b);
        prehideBuilds(b, 0);
        show(b, 2);
        tl = gsap.timeline({ onComplete: () => { tl = null; } });
        addSteps(tl, b, sceneOf(to).enter, 0.15);
        announce();
        return;
      }
      step = forward || from < 0 ? 0 : buildsOf(to).length;
      renderState(to, step);
      show(b, 3);
      if (a) {
        tl = gsap.timeline({ onComplete: () => { off(a); tl = null; } });
        tl.fromTo(b.host, { opacity: 0 }, { opacity: 1, duration: 0.3, ease: 'power1.out' });
      }
      announce();
      return;
    }

    reset(b);
    prehideBuilds(b, 0);
    show(b, 3);
    a.host.style.zIndex = 2;
    tl = gsap.timeline({ onComplete: () => { off(a); tl = null; } });
    const tr = sceneOf(to).in || {};
    if (tr.kind === 'carry') carry(a, b, tr, tl);
    else if (tr.kind === 'collapse') collapse(a, b, tr, tl);
    else if (tr.kind === 'cut') {
      tl.fromTo(b.host, { opacity: 0 }, { opacity: 1, duration: 0.35, ease: 'power1.out' }, 0);
      addSteps(tl, b, sceneOf(to).enter, 0.1);
    } else {
      tl.fromTo(b.host, { clipPath: CLIP.right }, { clipPath: OPEN, duration: 1.0, ease: EASE.inout }, 0);
      tl.fromTo(a.host, { xPercent: 0 }, { xPercent: -14, duration: 1.0, ease: EASE.inout }, 0);
      addSteps(tl, b, sceneOf(to).enter, 0.32);
    }
    announce();
  }

  function next() {
    if (blackout) return toggleBlack();
    const builds = buildsOf(cur);
    if (step < builds.length) {
      finish();
      tl = gsap.timeline({ onComplete: () => { tl = null; } });
      addSteps(tl, slides[cur], builds[step], 0);
      step++;
      if (reduce) finish();
      announce();
      return;
    }
    go(cur + 1);
  }
  function prev() {
    if (blackout) return toggleBlack();
    if (step > 0) {
      finish();
      step--;
      renderState(cur, step);
      announce();
      return;
    }
    go(cur - 1);
  }
  function toggleBlack() {
    blackout = !blackout;
    gsap.to(black, { opacity: blackout ? 1 : 0, duration: 0.35, ease: 'power1.inOut' });
  }

  function fit() {
    scale = Math.min(innerWidth / W, innerHeight / H);
    stage.style.transform = `translate(-50%, -50%) scale(${scale})`;
  }
  addEventListener('resize', fit);
  fit();

  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key;
    if (['ArrowRight', ' ', 'PageDown', 'Enter', 'ArrowDown'].includes(k)) { e.preventDefault(); next(); }
    else if (['ArrowLeft', 'PageUp', 'Backspace', 'ArrowUp'].includes(k)) { e.preventDefault(); prev(); }
    else if (k === 'Home') go(0, { animate: false });
    else if (k === 'End') go(N - 1, { animate: false });
    else if (k === 'b' || k === 'B' || k === '.') toggleBlack();
    else if (k === 'f' || k === 'F') post('fullscreen');
    else if (k === 'Escape') post('escape');
  });
  document.addEventListener('click', (e) => {
    if (e.button === 0) next();
  });
  let touchX = null;
  addEventListener('touchstart', (e) => { touchX = e.touches[0].clientX; }, { passive: true });
  addEventListener('touchend', (e) => {
    if (touchX === null) return;
    const dx = e.changedTouches[0].clientX - touchX;
    touchX = null;
    if (Math.abs(dx) > 40) (dx < 0 ? next : prev)();
  });
  let idle;
  addEventListener('mousemove', () => {
    document.body.classList.remove('idle');
    clearTimeout(idle);
    idle = setTimeout(() => document.body.classList.add('idle'), 1800);
  });

  // Comandos da página que hospeda (setas da interface, controle remoto, testes).
  addEventListener('message', (e) => {
    if (e.source !== parent) return;
    const m = e.data;
    if (!m || m.source !== 'live-deck-host') return;
    if (m.cmd === 'next') next();
    else if (m.cmd === 'prev') prev();
    else if (m.cmd === 'go' && Number.isInteger(m.slide)) go(m.slide - 1, { animate: m.animate !== false });
    else if (m.cmd === 'black') toggleBlack();
  });

  // Exposto para depuração e testes.
  window.deck = {
    go: (n, o) => go(n - 1, o),
    next,
    prev,
    get state() {
      return { slide: cur + 1, step, builds: buildsOf(cur).length, total: N, animating: !!tl };
    },
  };

  // ── Modo vídeo ────────────────────────────────────────────────────────────────
  // Em vez de esperar cliques, a apresentação vira uma linha do tempo única: cada "clique"
  // (abrir, revelar um build, passar de slide) acontece sozinho, com uma pausa para leitura
  // depois. Quem grava chama window.__motion.seek(t) e fotografa: o relógio não corre, então
  // o vídeo sai igual em qualquer máquina. É o mesmo código de movimento da apresentação.
  function setupRender() {
    const HOLD = clamp(render.hold, 0.2, 10, 1.6);
    const LAST = clamp(render.lastHold, 0.2, 10, 2.4);
    let total = N; // abrir + uma passagem para cada slide seguinte
    for (let i = 0; i < N; i++) total += buildsOf(i).length;
    const act = (k) => (k === 0 ? go(0) : next());
    const restart = () => {
      finish();
      slides.forEach((s) => {
        off(s);
        s.host.style.zIndex = '';
      });
      cur = -1;
      step = 0;
    };

    // Ensaio: roda tudo uma vez, pulando para o fim de cada movimento, só para medir as durações.
    const durs = [];
    for (let k = 0; k < total; k++) {
      act(k);
      durs.push(tl ? tl.duration() : 0);
      finish();
    }
    restart();
    const starts = [];
    let clock = 0;
    durs.forEach((d, k) => {
      starts.push(clock);
      clock += d + (k === total - 1 ? LAST : HOLD);
    });
    const duration = clock;

    let done = -1;
    function seek(t) {
      const at = clamp(t, 0, duration, 0);
      if (done >= 0 && at < starts[done]) {
        restart();
        done = -1;
      }
      while (done + 1 < total && at >= starts[done + 1]) {
        finish();
        done++;
        act(done);
        if (tl) tl.pause();
      }
      if (tl) tl.time(Math.min(at - starts[done], tl.duration()));
    }
    seek(0);
    window.__motion = { duration, width: W, height: H, seek };
    document.documentElement.setAttribute('data-motion-ready', '1');
  }

  // Começa depois das fontes e das imagens: a capa não pode entrar com a fonte reserva.
  const faces = [];
  document.fonts.forEach((f) => faces.push(f.load().catch(() => null)));
  const imgs = slides.flatMap((s) =>
    [...s.root.querySelectorAll('img')].map((im) =>
      im.complete ? null : new Promise((r) => { im.onload = im.onerror = r; }),
    ),
  );
  const timeout = new Promise((r) => setTimeout(r, 6000));
  Promise.race([Promise.all([...faces, ...imgs]), timeout]).then(() => {
    document.body.classList.add('ready');
    if (render) return setupRender();
    const start = Number.isInteger(data.start) ? data.start : 1;
    if (start > 1 && start <= N) go(start - 1, { animate: false });
    else go(0);
    // Fonte que não carregou vira aviso para o host (a apresentação segue com a reserva).
    const failed = [];
    document.fonts.forEach((f) => { if (f.status === 'error') failed.push(`${f.family} ${f.weight}`); });
    post('ready', { total: N, fontsFailed: failed });
  });
})();
