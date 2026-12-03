'use client';

import React, { useEffect, useState } from 'react';
import { api, ApiError } from '@/lib/api/client';
import styles from './ProviderKeysSection.module.css';

interface ProviderKeyStatus {
  provider: string;
  label: string;
  purpose: string;
  connected: boolean;
  hint: string | null;
  verified: boolean;
  updatedAt: string | null;
}

const ONDE_PEGAR: Record<string, string> = {
  elevenlabs: 'No painel da ElevenLabs, em Developers, crie uma chave de API e cole aqui.',
  higgsfield: 'No console da Higgsfield, crie uma chave e cole aqui no formato id:segredo.',
};

/**
 * Chaves próprias do designer (ElevenLabs, Higgsfield). A chave é da pessoa, não da empresa: o
 * gasto cai na conta dela no fornecedor. Depois de salva, a chave não volta para a tela; aparece
 * só o final, para reconhecer qual é.
 */
export default function ProviderKeysSection() {
  const [items, setItems] = useState<ProviderKeyStatus[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let vivo = true;
    api.get<ProviderKeyStatus[]>('/integrations/keys')
      .then((data) => { if (vivo) setItems(data ?? []); })
      .catch(() => { if (vivo) setLoadError('Não foi possível carregar as chaves. Recarregue a página.'); });
    return () => { vivo = false; };
  }, []);

  const replace = (next: ProviderKeyStatus) =>
    setItems((prev) => (prev ?? []).map((i) => (i.provider === next.provider ? next : i)));

  const abrir = (provider: string) => {
    setEditing(provider);
    setValue('');
    setError('');
  };

  const salvar = async (e: React.FormEvent, provider: string) => {
    e.preventDefault();
    if (!value.trim()) return;
    setBusy(true);
    setError('');
    try {
      replace(await api.put<ProviderKeyStatus>(`/integrations/keys/${provider}`, { key: value.trim() }));
      setEditing(null);
      setValue('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível salvar a chave.');
    } finally {
      setBusy(false);
    }
  };

  const remover = async (item: ProviderKeyStatus) => {
    setBusy(true);
    setError('');
    try {
      await api.delete(`/integrations/keys/${item.provider}`);
      replace({ ...item, connected: false, hint: null, verified: false, updatedAt: null });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível remover a chave.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={styles.section} aria-labelledby="chaves-proprias">
      <h2 id="chaves-proprias" className={styles.title}>Suas chaves de geração</h2>
      <p className={styles.intro}>
        A chave é sua, não da equipe: só você usa, e o gasto cai na sua conta no fornecedor. Ela fica guardada
        cifrada e não volta a aparecer aqui depois de salva.
      </p>

      {loadError && <p role="alert" className={styles.error}>{loadError}</p>}
      {!items && !loadError && <p className={styles.muted}>Carregando…</p>}

      {items && (
        <ul className={styles.list}>
          {items.map((item) => (
            <li key={item.provider} className={styles.row}>
              <div className={styles.info}>
                <span className={styles.name}>{item.label}</span>
                <span className={styles.purpose}>{item.purpose}</span>
                <span className={styles.status}>
                  {item.connected ? (
                    <>
                      Chave cadastrada <code className={styles.hint}>{item.hint}</code>
                      {item.verified ? ' · conferida' : ' · será testada no primeiro uso'}
                    </>
                  ) : (
                    'Nenhuma chave cadastrada'
                  )}
                </span>
              </div>

              {editing === item.provider ? (
                <form className={styles.form} onSubmit={(e) => void salvar(e, item.provider)}>
                  <label className={styles.label} htmlFor={`chave-${item.provider}`}>
                    Chave da {item.label}
                  </label>
                  <input
                    id={`chave-${item.provider}`}
                    type="password"
                    autoComplete="off"
                    spellCheck={false}
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    placeholder="Cole a chave"
                    autoFocus
                  />
                  <span className={styles.muted}>{ONDE_PEGAR[item.provider]}</span>
                  {error && <span role="alert" className={styles.error}>{error}</span>}
                  <div className={styles.actions}>
                    <button type="button" className={styles.ghost} onClick={() => setEditing(null)} disabled={busy}>
                      Cancelar
                    </button>
                    <button type="submit" className={styles.primary} disabled={busy || !value.trim()}>
                      {busy ? 'Salvando…' : 'Salvar chave'}
                    </button>
                  </div>
                </form>
              ) : (
                <div className={styles.actions}>
                  {item.connected && (
                    <button type="button" className={styles.ghost} onClick={() => void remover(item)} disabled={busy}>
                      Remover
                    </button>
                  )}
                  <button type="button" className={styles.secondary} onClick={() => abrir(item.provider)} disabled={busy}>
                    {item.connected ? 'Trocar chave' : 'Cadastrar chave'}
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {error && !editing && <p role="alert" className={styles.error}>{error}</p>}
    </section>
  );
}
