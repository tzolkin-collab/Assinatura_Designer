'use client';

import { useId, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import {
  APPROVED_LABEL,
  DETAIL_FIELDS,
  INTERNAL_LABEL,
  filledFields,
  totalFields,
  type Briefing,
  type BriefingMode,
} from '@/lib/studio/briefing';
import s from './BriefingPanel.module.css';

interface Props {
  value: Briefing;
  onChange: (next: Briefing) => void;
  disabled?: boolean;
  /** Tipo de peça: decide quais campos do template do §12 aparecem. */
  mode?: BriefingMode;
}

const MODE_TITLE: Record<BriefingMode, string> = {
  presentation: 'Briefing da apresentação',
  image: 'Briefing da imagem',
  ebook: 'Briefing do e-book A4',
};

const APPROVED_PLACEHOLDER: Record<BriefingMode, string> = {
  presentation: 'Slide 1: título e texto exatos\nSlide 2: ...',
  image: 'O texto exato da peça',
  ebook: 'Página 1: título e texto exatos\nPágina 2: ...',
};

// As observações recebem o que deixou de ser campo próprio do template dela: ocasião, quem apresenta,
// ritmo por slide, trechos de destaque. O exemplo mostra que esse nível de direção cabe aqui.
const CONTEXT_PLACEHOLDER: Record<BriefingMode, string> = {
  presentation: 'Ocasião, quem apresenta, tom.\nSlide 3: impacto, uma frase só\nSlide 7: comparação lado a lado',
  image: 'Ocasião, tom, o que deve dominar na peça...',
  ebook: 'Tom, ritmo, trechos que merecem página ou caixa própria...',
};

/**
 * Briefing da peça em campos: o status do texto é o campo em que ele foi escrito. Quem monta a mensagem
 * para o backend é `composeBriefing`; aqui a pessoa só preenche. Os campos curtos são os do template
 * dela para o tipo de peça escolhido, enxugados a um campo por decisão que muda a arte.
 */
export default function BriefingPanel({ value, onChange, disabled, mode = 'presentation' }: Props) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const filled = filledFields(value, mode);
  const details = value.details ?? {};
  const setDetail = (key: string, text: string) => onChange({ ...value, details: { ...details, [key]: text } });

  const longFields: ReadonlyArray<{ key: 'approved' | 'context' | 'internal'; label: string; hint: string; placeholder: string }> = [
    {
      key: 'approved',
      label: APPROVED_LABEL[mode],
      hint: 'Aparece na arte, palavra por palavra.',
      placeholder: APPROVED_PLACEHOLDER[mode],
    },
    {
      key: 'context',
      label: 'Observações',
      hint: 'Orientam a IA, mas nunca aparecem na arte.',
      placeholder: CONTEXT_PLACEHOLDER[mode],
    },
    {
      key: 'internal',
      label: INTERNAL_LABEL[mode],
      hint: 'Não entra na arte nem na orientação da IA.',
      placeholder: 'O que não pode aparecer nem ser citado...',
    },
  ];

  return (
    <section className={s.root} aria-label="Briefing da peça">
      <button
        type="button"
        className={s.head}
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={panelId}
      >
        <span>Briefing</span>
        {filled > 0 && <span className={s.headCount}>{filled}/{totalFields(mode)}</span>}
        {open ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
      </button>
      {open && (
        <div className={s.body} id={panelId}>
          <p className={s.title}>{MODE_TITLE[mode]}</p>
          <div className={s.grid}>
            {DETAIL_FIELDS[mode].map((f) => (
              <label key={f.key} className={`${s.field} ${f.long ? s.fieldWide : ''}`}>
                <span className={s.label}>{f.label}</span>
                {f.hint && <span className={s.hint}>{f.hint}</span>}
                {f.long ? (
                  <textarea
                    className={`${s.area} ${s.areaShort}`}
                    value={details[f.key] ?? ''}
                    onChange={(e) => setDetail(f.key, e.target.value)}
                    placeholder={f.placeholder}
                    disabled={disabled}
                  />
                ) : (
                  <input
                    type="text"
                    className={s.input}
                    value={details[f.key] ?? ''}
                    onChange={(e) => setDetail(f.key, e.target.value)}
                    placeholder={f.placeholder}
                    disabled={disabled}
                  />
                )}
              </label>
            ))}
          </div>
          {longFields.map((f) => (
            <label key={f.key} className={s.field}>
              <span className={s.label}>{f.label}</span>
              <span className={s.hint}>{f.hint}</span>
              <textarea
                className={s.area}
                value={value[f.key]}
                onChange={(e) => onChange({ ...value, [f.key]: e.target.value })}
                placeholder={f.placeholder}
                disabled={disabled}
              />
            </label>
          ))}
        </div>
      )}
    </section>
  );
}
