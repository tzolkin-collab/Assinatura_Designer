'use client';

import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Check, ChevronsUpDown, LogOut, Menu, Plus, X } from 'lucide-react';
import styles from '../sidebar/Sidebar.module.css';
import NotificationBell from '../notification/NotificationBell';
import { useAuth } from '@/hooks';
import type { Brand } from '@/types';
import { api } from '@/lib/api/client';
import { fetchBrandCached, subscribeBrandCache } from '@/lib/brand/brandFetchCache';
import { clearAuthSession } from '@/lib/api/authSession';
import {
  EXTRAS_NAV,
  GLOBAL_NAV,
  KNOWN_ROOT_SEGMENTS,
  brandKitNav,
  brandNav,
  isActivePath,
  type NavDef,
} from '@/lib/navigation/routes';

// Nome e cor da marca aberta: guardados em memória para não buscar de novo a cada navegação.
const brandMetaCache = new Map<string, { name: string; color: string | null }>();

const subscribeSidebarStorage = (cb: () => void) => {
  window.addEventListener('storage', cb);
  return () => window.removeEventListener('storage', cb);
};
const getSidebarStoredBrand = () => localStorage.getItem('sidebar_last_brand');
const getSidebarServerBrand = () => null;

function useBrandMeta(slug: string | null) {
  const [, bump] = useState(0);
  useEffect(() => {
    if (!slug) return;
    let vivo = true;
    const guardar = (b: { name?: string; color?: string | null }) => {
      if (!b?.name) return;
      brandMetaCache.set(slug, { name: b.name, color: b.color ?? null });
      if (vivo) bump((n) => n + 1);
    };
    if (!brandMetaCache.has(slug)) {
      fetchBrandCached(slug).then(guardar).catch(() => { /* sem nome, o título cai no slug */ });
    }
    const unsub = subscribeBrandCache((updatedSlug, b) => {
      if (updatedSlug === slug) guardar(b);
    });
    return () => {
      vivo = false;
      unsub();
    };
  }, [slug]);
  return slug ? (brandMetaCache.get(slug) ?? null) : null;
}

function BrandMark({ name, color, size = 24 }: { name: string; color?: string | null; size?: number }) {
  return (
    <span
      className={styles.brandMark}
      style={{ width: size, height: size, backgroundColor: color || 'var(--color-text)', fontSize: size * 0.46 }}
      aria-hidden="true"
    >
      {name.trim()[0]?.toUpperCase() ?? '·'}
    </span>
  );
}

/**
 * Seletor de marca no topo do menu. Trocar de marca era voltar à lista, achar o card e entrar:
 * três cliques para a ação mais comum de quem atende várias marcas. Aqui é abrir e escolher.
 */
function BrandSwitcher({ marca, meta }: { marca: string | null; meta: { name: string; color: string | null } | null }) {
  const [open, setOpen] = useState(false);
  const [brands, setBrands] = useState<Brand[] | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const pathname = usePathname();

  useEffect(() => {
    if (!open || brands) return;
    let vivo = true;
    api.get<Brand[]>('/brands')
      .then((data) => { if (vivo) setBrands(data ?? []); })
      .catch(() => { if (vivo) setBrands([]); });
    return () => { vivo = false; };
  }, [open, brands]);

  useEffect(() => {
    if (!open) return;
    const fora = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', fora);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', fora);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  // Navegou: o menu fecha (o clique num item já trocou a página).
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    if (open) setOpen(false);
  }

  const titulo = marca ? (meta?.name ?? decodeURIComponent(marca)) : 'Todos os projetos';

  return (
    <div className={styles.switcher} ref={ref}>
      <button
        type="button"
        className={styles.switcherButton}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        {marca ? <BrandMark name={titulo} color={meta?.color} /> : <span className={styles.switcherGlyph} aria-hidden="true">D</span>}
        <span className={styles.switcherText}>
          <span className={styles.switcherCaption}>{marca ? 'Projeto atual' : 'Designer'}</span>
          <span className={styles.switcherName} title={titulo}>{titulo}</span>
        </span>
        <ChevronsUpDown size={14} className={styles.switcherChevron} aria-hidden="true" />
      </button>

      {open && (
        <div className={styles.switcherMenu} role="menu">
          <div className={styles.switcherList}>
            {brands === null && <span className={styles.switcherEmpty}>Carregando projetos…</span>}
            {brands?.length === 0 && <span className={styles.switcherEmpty}>Nenhum projeto ainda.</span>}
            {brands?.map((b) => (
              <Link key={b.id} href={`/${b.slug}`} role="menuitem" className={styles.switcherItem}>
                <BrandMark name={b.name ?? b.slug} color={b.color} size={20} />
                <span className={styles.switcherItemName}>{b.name ?? b.slug}</span>
                {b.slug === marca && <Check size={14} aria-label="Projeto aberto" />}
              </Link>
            ))}
          </div>
          <div className={styles.switcherFooter}>
            {GLOBAL_NAV.map((item) => (
              <Link key={item.href} href={item.href} role="menuitem" className={styles.switcherItem}>
                <item.icon size={16} aria-hidden="true" />
                <span className={styles.switcherItemName}>{item.label}</span>
              </Link>
            ))}
            <Link href="/onboarding" role="menuitem" className={styles.switcherItem}>
              <Plus size={16} aria-hidden="true" />
              <span className={styles.switcherItemName}>Novo projeto</span>
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}

function NavLink({ item, pathname, exact = false }: { item: NavDef; pathname: string; exact?: boolean }) {
  const Icon = item.icon;
  const isActive = isActivePath(pathname, item.href, exact);
  return (
    <Link
      href={item.href}
      className={[styles.navLink, isActive ? styles.navLinkActive : ''].join(' ')}
      aria-current={isActive ? 'page' : undefined}
    >
      <span className={styles.navIcon}><Icon size={17} strokeWidth={isActive ? 2.1 : 1.8} /></span>
      <span className={styles.navLabel}>{item.label}</span>
    </Link>
  );
}

export default function Sidebar() {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const { user, loading: authLoading } = useAuth();

  // Estamos dentro de uma marca ([marca]/...) ou numa rota GLOBAL? A lista de segmentos conhecidos
  // precisa cobrir TODO primeiro nível fora de [marca] em src/app/: com um faltando, o menu tratava
  // "projetos" como slug e montava links para /projetos/galeria (bug de 20/07/2026).
  const segments = pathname.split('/').filter(Boolean);
  const urlMarca = segments.length > 0 && !(KNOWN_ROOT_SEGMENTS as readonly string[]).includes(segments[0]) ? segments[0] : null;

  // A marca aberta não some do menu ao visitar uma página global (Configurações, Documentação):
  // fica a última visitada, guardada no navegador.
  const storedLastBrand = useSyncExternalStore(subscribeSidebarStorage, getSidebarStoredBrand, getSidebarServerBrand);
  useEffect(() => {
    if (urlMarca) localStorage.setItem('sidebar_last_brand', urlMarca);
  }, [urlMarca]);

  // Na lista de marcas não há marca "aberta": mostrar o menu de uma delas ali confundia.
  const marca = urlMarca ?? (pathname === '/galeria' ? null : storedLastBrand);
  const meta = useBrandMeta(marca);

  const nome = user?.name || user?.email || (authLoading ? 'Carregando…' : 'Sessão indisponível');

  return (
    <>
      {/* Mobile: faixa fixa no topo. Sem ela o botão flutuava sobre o texto ao rolar a página. */}
      <div className={styles.mobileBar} aria-hidden />
      <button
        className={styles.mobileToggle}
        onClick={() => setMobileOpen(!mobileOpen)}
        aria-label={mobileOpen ? 'Fechar menu' : 'Abrir menu'}
        aria-expanded={mobileOpen}
      >
        {mobileOpen ? <X size={20} /> : <Menu size={20} />}
      </button>

      {mobileOpen && (
        <div className={styles.overlay} role="presentation" aria-hidden="true" onClick={() => setMobileOpen(false)} />
      )}

      <aside className={[styles.sidebar, mobileOpen ? styles.sidebarOpen : ''].join(' ')}>
        <div className={styles.top}>
          <BrandSwitcher marca={marca} meta={meta} />
        </div>

        <nav className={styles.nav} aria-label="Navegação principal">
          {marca && (
            <>
              <div className={styles.navSection}>
                {brandNav(marca).map((item) => (
                  // "Visão geral" é a raiz do projeto: por prefixo ficaria ativo em todas as páginas dela.
                  <NavLink key={item.href} item={item} pathname={pathname} exact={item.href === `/${marca}`} />
                ))}
              </div>
              <div className={styles.navSection}>
                <span className={styles.navSectionLabel}>Projeto</span>
                {brandKitNav(marca).map((item) => (
                  <NavLink key={item.href} item={item} pathname={pathname} />
                ))}
              </div>
            </>
          )}
        </nav>

        <div className={styles.bottom}>
          <div className={styles.navSection}>
            {EXTRAS_NAV.map((item) => {
              // Com marca aberta, "Configurações" também acende nas configurações dela.
              const noBrandSettings = !!marca
                && item.href === '/configuracoes'
                && isActivePath(pathname, `/${marca}/configuracoes`)
                && !brandKitNav(marca).some((k) => isActivePath(pathname, k.href));
              return noBrandSettings
                ? <NavLink key={item.href} item={{ ...item, href: `/${marca}/configuracoes` }} pathname={pathname} />
                : <NavLink key={item.href} item={item} pathname={pathname} />;
            })}
          </div>

          <div className={styles.user}>
            <div className={styles.avatar}>{user?.name?.[0]?.toUpperCase() || user?.email?.[0]?.toUpperCase() || 'U'}</div>
            <div className={styles.userInfo}>
              <span className={styles.userName} title={nome}>{nome}</span>
              <span className={styles.userRole}>{user?.role === 'ADMIN' ? 'Administrador' : 'Designer'}</span>
            </div>
            <NotificationBell />
            <button
              className={styles.logoutBtn}
              title="Sair"
              aria-label="Sair da conta"
              onClick={() => {
                clearAuthSession();
                window.location.href = process.env.NODE_ENV === 'development' ? '/login?manual=1' : '/login';
              }}
            >
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}
