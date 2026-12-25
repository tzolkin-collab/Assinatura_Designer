'use client';

import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Loader2, Plus, RotateCcw, Save, Trash2 } from 'lucide-react';
import { LIVE_FX, type LiveDeck, type LiveFx, type LiveStep } from '@/lib/live-deck/spec';
import {
  FX_LABEL,
  TRANSITION_LABEL,
  addBuild,
  addStep,
  groupsOf,
  isScriptedTransition,
  moveStep,
  removeStep,
  selectorsOf,
  setSimpleTransition,
  updateStep,
  type StepGroup,
} from '@/lib/live-deck/edit';
import styles from './LiveMotionPanel.module.css';

/**
 * Painel "Animação" de uma peça que tem ROTEIRO de movimento.
 *
 * O palco "Animado" toca o roteiro (content.live), mas a aba Animação só editava a animação
 * genérica do vídeo: a pessoa mexia e nada mudava no que estava vendo. Aqui ela ajusta o próprio
 * roteiro do slide ativo, e o palco toca o rascunho antes de gravar.
 */
export interface LiveMotionPanelProps {
  value: LiveDeck;
  slideIndex: number;
  /** HTML do slide ativo: de onde saem os elementos que podem ser animados. */
  slideHtml: string;
  onChange: (next: LiveDeck) => void;
  onReplay: () => void;
  onSave: () => void;
  onDiscard: () => void;
  dirty: boolean;
  saving: boolean;
  /** Seletores que não acharam nada no slide, devolvidos pelo servidor na última gravação. */
  issues?: Array<{ slide: number; selector: string }>;
}

const groupKey = (g: StepGroup) => (g.kind === 'build' ? `build-${g.n}` : g.kind);

function parseSeconds(raw: string): number | undefined {
  if (!raw.trim()) return undefined;
  const n = Number(raw.replace(',', '.'));
  return Number.isFinite(n) ? n : undefined;
}

export default function LiveMotionPanel({
  value,
  slideIndex,
  slideHtml,
  onChange,
  onReplay,
  onSave,
  onDiscard,
  dirty,
  saving,
  issues = [],
}: LiveMotionPanelProps) {
  const slide = value.slides[slideIndex];
  const groups = groupsOf(slide);
  const selectors = useMemo(() => selectorsOf(slideHtml), [slideHtml]);
  const [novo, setNovo] = useState<Record<string, string>>({});
  const [novoClique, setNovoClique] = useState('');
  const scripted = isScriptedTransition(slide?.in?.kind);
  const quebrados = new Set(issues.filter((i) => i.slide === slideIndex + 1).map((i) => i.selector));

  const apply = (next: LiveDeck) => {
    onChange(next);
  };

  const row = (group: StepGroup, step: LiveStep, i: number, total: number) => (
    <li key={`${groupKey(group)}-${i}`} className={styles.step}>
      <div className={styles.stepHead}>
        <code className={[styles.target, quebrados.has(step.target) ? styles.targetBroken : ''].join(' ')} title={step.target}>
          {step.target}
        </code>
        <div className={styles.stepActions}>
          <button type="button" className={styles.icon} disabled={i === 0} onClick={() => apply(moveStep(value, slideIndex, group, i, -1))} aria-label="Subir na ordem" title="Subir na ordem">
            <ArrowUp size={13} />
          </button>
          <button type="button" className={styles.icon} disabled={i === total - 1} onClick={() => apply(moveStep(value, slideIndex, group, i, 1))} aria-label="Descer na ordem" title="Descer na ordem">
            <ArrowDown size={13} />
          </button>
          <button type="button" className={styles.icon} onClick={() => apply(removeStep(value, slideIndex, group, i))} aria-label="Tirar este movimento" title="Tirar este movimento (o elemento passa a aparecer parado)">
            <Trash2 size={13} />
          </button>
        </div>
      </div>
      {quebrados.has(step.target) && <p className={styles.warn}>Este elemento não existe mais no slide: o movimento não acontece.</p>}
      <div className={styles.stepFields}>
        <label className={styles.field}>
          <span>Efeito</span>
          <select value={step.fx} onChange={(e) => apply(updateStep(value, slideIndex, group, i, { fx: e.target.value as LiveFx }))}>
            {LIVE_FX.map((fx) => (
              <option key={fx} value={fx}>{FX_LABEL[fx]}</option>
            ))}
          </select>
        </label>
        <label className={styles.fieldNarrow}>
          <span>Começa em (s)</span>
          <input
            type="number"
            min={0}
            max={10}
            step={0.05}
            value={step.at ?? 0}
            onChange={(e) => apply(updateStep(value, slideIndex, group, i, { at: Math.min(10, Math.max(0, parseSeconds(e.target.value) ?? 0)) || undefined }))}
          />
        </label>
        <label className={styles.fieldNarrow}>
          <span>Duração (s)</span>
          <input
            type="number"
            min={0.15}
            max={4}
            step={0.05}
            placeholder="padrão"
            value={step.dur ?? ''}
            onChange={(e) => {
              const n = parseSeconds(e.target.value);
              apply(updateStep(value, slideIndex, group, i, { dur: n === undefined ? undefined : Math.min(4, Math.max(0.15, n)) }));
            }}
          />
        </label>
      </div>
    </li>
  );

  return (
    <div className={styles.root}>
      <div className={styles.header}>
        <div>
          <h3 className={styles.title}>Movimento do slide {slideIndex + 1}</h3>
          <p className={styles.subtitle}>É o que toca no modo Animado e em Apresentar. O palco mostra o rascunho antes de salvar.</p>
        </div>
        <button type="button" className={styles.btn} onClick={onReplay}>
          <RotateCcw size={13} /> Repetir
        </button>
      </div>

      <div className={styles.section}>
        <span className={styles.label}>Como o slide entra</span>
        {scripted ? (
          <p className={styles.note}>
            {TRANSITION_LABEL[slide!.in!.kind]}. Esta transição liga dois slides e foi montada pelo agente; para trocá-la, peça a ele.
          </p>
        ) : slideIndex === 0 ? (
          <p className={styles.note}>O primeiro slide abre a apresentação: não tem transição de entrada.</p>
        ) : (
          <div className={styles.segmented} role="group" aria-label="Transição de entrada">
            {(['wipe', 'cut'] as const).map((kind) => (
              <button
                key={kind}
                type="button"
                className={[styles.seg, (slide?.in?.kind ?? 'wipe') === kind ? styles.segOn : ''].join(' ')}
                onClick={() => apply(setSimpleTransition(value, slideIndex, kind))}
              >
                {TRANSITION_LABEL[kind]}
              </button>
            ))}
          </div>
        )}
      </div>

      {groups.map(({ group, label, hint, steps }) => {
        const key = groupKey(group);
        const usados = new Set(steps.map((s) => s.target));
        const livres = selectors.filter((s) => !usados.has(s));
        return (
          <div key={key} className={styles.section}>
            <span className={styles.label}>{label}</span>
            <p className={styles.note}>{hint}</p>
            {steps.length === 0 ? (
              <p className={styles.empty}>Nenhum elemento animado: o slide aparece inteiro de uma vez.</p>
            ) : (
              <ol className={styles.steps}>{steps.map((s, i) => row(group, s, i, steps.length))}</ol>
            )}
            {livres.length > 0 && (
              <div className={styles.addRow}>
                <select value={novo[key] ?? ''} onChange={(e) => setNovo((p) => ({ ...p, [key]: e.target.value }))} aria-label="Elemento do slide">
                  <option value="">Animar outro elemento…</option>
                  {livres.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
                <button
                  type="button"
                  className={styles.btn}
                  disabled={!novo[key]}
                  onClick={() => {
                    apply(addStep(value, slideIndex, group, novo[key]!));
                    setNovo((p) => ({ ...p, [key]: '' }));
                  }}
                >
                  <Plus size={13} /> Adicionar
                </button>
              </div>
            )}
          </div>
        );
      })}

      {selectors.length > 0 && (slide?.builds?.length ?? 0) < 8 && (
        <div className={styles.section}>
          <span className={styles.label}>Revelar com mais um clique</span>
          <p className={styles.note}>O elemento fica escondido até o próximo clique, no mesmo slide.</p>
          <div className={styles.addRow}>
            <select value={novoClique} onChange={(e) => setNovoClique(e.target.value)} aria-label="Elemento a revelar no clique">
              <option value="">Escolha o elemento…</option>
              {selectors.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
            <button
              type="button"
              className={styles.btn}
              disabled={!novoClique}
              onClick={() => {
                apply(addBuild(value, slideIndex, novoClique));
                setNovoClique('');
              }}
            >
              <Plus size={13} /> Novo clique
            </button>
          </div>
        </div>
      )}

      <div className={styles.actions}>
        <button type="button" className={styles.btn} onClick={onDiscard} disabled={!dirty || saving}>
          Descartar
        </button>
        <button type="button" className={styles.primary} onClick={onSave} disabled={!dirty || saving}>
          {saving ? <><Loader2 size={14} className={styles.spin} /> Salvando…</> : <><Save size={14} /> {dirty ? 'Salvar movimento' : 'Salvo'}</>}
        </button>
      </div>
    </div>
  );
}
