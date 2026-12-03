'use client';

import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import { api, ApiError } from '@/lib/api/client';
import type { Brand } from '@/types';
import modal from '@/styles/modal.module.css';
import styles from './NewCollabModal.module.css';

interface NewCollabModalProps {
  /** Projeto-base de onde o desdobramento nasce. */
  parent: { slug: string; name: string };
  onClose: () => void;
  /** Chamado depois que o desdobramento foi criado (a tela recarrega a lista). */
  onCreated: () => void;
}

/**
 * Novo desdobramento (interno ou parceria) de um projeto-base. O desdobramento herda a
 * identidade da base: aqui se informa só o que muda (Cérebro de IA, §1.1.3 e §9).
 */
export default function NewCollabModal({ parent, onClose, onCreated }: NewCollabModalProps) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'INTERNAL' | 'PARTNERSHIP'>('INTERNAL');
  const [context, setContext] = useState('');
  const [partner, setPartner] = useState('');
  // Parceiro que já é um projeto: escolhe da lista e o collab usa o logo e a identidade que já
  // estão cadastrados lá. '' = outra marca, com o nome digitado.
  const [partnerSlug, setPartnerSlug] = useState('');
  const [projects, setProjects] = useState<Brand[] | null>(null);
  const [protagonism, setProtagonism] = useState(70);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (kind !== 'PARTNERSHIP' || projects) return;
    let vivo = true;
    api.get<Brand[]>('/brands')
      .then((all) => {
        if (!vivo) return;
        // Só projeto-base e nunca a própria base: desdobramento não vira parceiro.
        setProjects((all ?? []).filter((b) => (b.kind ?? 'BASE') === 'BASE' && b.slug !== parent.slug));
      })
      .catch(() => { if (vivo) setProjects([]); });
    return () => { vivo = false; };
  }, [kind, projects, parent.slug]);

  const linked = projects?.find((b) => b.slug === partnerSlug) ?? null;
  const partnerReady = linked ? true : !!partner.trim();

  const close = () => {
    if (!saving) onClose();
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    setError('');
    try {
      const ctx = context.trim() ? { context: context.trim() } : {};
      const details =
        kind === 'PARTNERSHIP'
          ? {
              ...ctx,
              partner: linked ? { name: linked.name ?? linked.slug, brandSlug: linked.slug } : { name: partner.trim() },
              baseProtagonism: protagonism,
            }
          : ctx;
      await api.post(`/brands/${parent.slug}/collabs`, { name: name.trim(), kind, details });
      onCreated();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível criar o desdobramento.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      onClose={close}
      disableClose={saving}
      ariaLabelledBy="new-collab-modal-title"
      overlayClassName={modal.overlay}
      contentClassName={modal.card}
    >
        <div className={modal.header}>
          <h2 id="new-collab-modal-title" className={modal.title}>Novo desdobramento de {parent.name}</h2>
          <button className={modal.closeBtn} onClick={close} type="button" aria-label="Fechar">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={submit} className={styles.form}>
          <p className={styles.intro}>
            O desdobramento herda a identidade do projeto-base. Aqui você informa só o que muda.
          </p>

          <div className={styles.formGroup}>
            <label className={styles.formLabel}>Nome</label>
            <input
              className={styles.formInput}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex: Mentoria, Amanda + Estadão"
              required
              autoFocus
            />
          </div>

          <div className={styles.formGroup}>
            <label className={styles.formLabel}>Tipo</label>
            <div className={styles.radioRow}>
              <label className={styles.radioLabel}>
                <input type="radio" name="collab-kind" checked={kind === 'INTERNAL'} onChange={() => setKind('INTERNAL')} />
                Interno
              </label>
              <label className={styles.radioLabel}>
                <input type="radio" name="collab-kind" checked={kind === 'PARTNERSHIP'} onChange={() => setKind('PARTNERSHIP')} />
                Parceria com outra marca
              </label>
            </div>
          </div>

          <div className={styles.formGroup}>
            <label className={styles.formLabel}>Contexto e objetivo</label>
            <textarea
              className={styles.formInput}
              value={context}
              onChange={(e) => setContext(e.target.value)}
              rows={3}
              maxLength={2000}
              placeholder="Para que serve este desdobramento"
            />
          </div>

          {kind === 'PARTNERSHIP' && (
            <>
              <div className={styles.formGroup}>
                <label className={styles.formLabel} htmlFor="collab-partner">Marca parceira</label>
                {projects && projects.length > 0 && (
                  <select
                    id="collab-partner"
                    className={styles.formInput}
                    value={partnerSlug}
                    onChange={(e) => setPartnerSlug(e.target.value)}
                  >
                    <option value="">Outra marca (digitar o nome)</option>
                    {projects.map((b) => (
                      <option key={b.slug} value={b.slug}>{b.name ?? b.slug}</option>
                    ))}
                  </select>
                )}
                {linked ? (
                  <span className={styles.hint}>
                    O collab usa o logo e a identidade já cadastrados em {linked.name ?? linked.slug}, e acompanha quando eles mudarem.
                  </span>
                ) : (
                  <input
                    className={styles.formInput}
                    value={partner}
                    onChange={(e) => setPartner(e.target.value)}
                    placeholder="Nome do parceiro"
                    aria-label="Nome do parceiro"
                    required
                  />
                )}
              </div>
              <div className={styles.formGroup}>
                <label className={styles.formLabel}>
                  Protagonismo de {parent.name}: {protagonism}%
                </label>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={protagonism}
                  onChange={(e) => setProtagonism(Number(e.target.value))}
                />
                <span className={styles.hint}>
                  É a força da narrativa e da identidade, não uma divisão exata de área.{linked ? '' : ' Logo e guia visual do parceiro entram depois, em Fotos e arquivos.'}
                </span>
              </div>
            </>
          )}

          {error && (
            <p role="alert" className={styles.error}>
              {error}
            </p>
          )}

          <div className={modal.actions}>
            <Button type="button" variant="secondary" size="sm" onClick={close} disabled={saving}>
              Cancelar
            </Button>
            <Button type="submit" size="sm" disabled={saving || !name.trim() || (kind === 'PARTNERSHIP' && !partnerReady)}>
              {saving ? 'Criando...' : 'Criar desdobramento'}
            </Button>
          </div>
        </form>
    </Modal>
  );
}
