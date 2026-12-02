'use client';

import React, { useSyncExternalStore } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/hooks';
import {
  ACCOUNT_SETTINGS,
  BRAND_SETTINGS,
  BRAND_SETTINGS_GROUP,
  KNOWN_ROOT_SEGMENTS,
  brandKitNav,
  isActivePath,
} from '@/lib/navigation/routes';
import styles from './SettingsShell.module.css';

const subscribe = (cb: () => void) => {
  window.addEventListener('storage', cb);
  return () => window.removeEventListener('storage', cb);
};
const getStored = () => localStorage.getItem('sidebar_last_brand');
const getServer = () => null;

/**
 * UMA tela de configurações. Antes eram duas listas de links ("Configurações gerais" e
 * "Configurações" da marca), cada uma levando a páginas soltas com um "Voltar". Agora a conta e a
 * marca aberta aparecem lado a lado numa navegação fixa, e cada seção abre ao lado.
 *
 * Identidade visual e Biblioteca de mídia moram no mesmo endereço (/configuracoes/...), mas são
 * material de trabalho da marca e têm entrada própria no menu: nelas esta moldura não aparece.
 */
export default function SettingsShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { user } = useAuth();
  const stored = useSyncExternalStore(subscribe, getStored, getServer);

  const first = pathname.split('/').filter(Boolean)[0];
  const urlMarca = first && !(KNOWN_ROOT_SEGMENTS as readonly string[]).includes(first) ? first : null;
  const marca = urlMarca ?? stored;

  if (urlMarca && brandKitNav(urlMarca).some((k) => isActivePath(pathname, k.href))) {
    return <>{children}</>;
  }

  const isAdmin = user?.role === 'ADMIN';
  const conta = ACCOUNT_SETTINGS.filter((s) => !s.adminOnly || isAdmin).map((s) => ({
    href: `/configuracoes/${s.key}`,
    label: s.label,
    icon: s.icon,
    exact: false,
  }));
  const daMarca = marca
    ? [
        { href: `/${marca}/configuracoes`, label: BRAND_SETTINGS_GROUP.label, icon: BRAND_SETTINGS_GROUP.icon, exact: true },
        ...BRAND_SETTINGS.map((s) => ({ href: `/${marca}/configuracoes/${s.key}`, label: s.label, icon: s.icon, exact: false })),
      ]
    : [];

  const grupo = (titulo: string, itens: typeof conta) => (
    <div className={styles.group}>
      <span className={styles.groupLabel}>{titulo}</span>
      {itens.map((i) => {
        const ativo = isActivePath(pathname, i.href, i.exact);
        return (
          <Link key={i.href} href={i.href} className={styles.link} data-active={ativo} aria-current={ativo ? 'page' : undefined}>
            <i.icon size={16} strokeWidth={1.8} aria-hidden="true" />
            <span>{i.label}</span>
          </Link>
        );
      })}
    </div>
  );

  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <h1 className={styles.title}>Configurações</h1>
      </header>
      <div className={styles.body}>
        <nav className={styles.nav} aria-label="Seções de configuração">
          {grupo('Conta', conta)}
          {daMarca.length > 0 && grupo('Projeto aberto', daMarca)}
        </nav>
        <div className={styles.content}>{children}</div>
      </div>
    </div>
  );
}
