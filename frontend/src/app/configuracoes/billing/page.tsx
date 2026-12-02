'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { ArrowLeft, Loader2, TrendingUp, AlertCircle } from 'lucide-react';
import type { AiBilling } from '@/types';
import { api } from '@/lib/api/client';
import { formatTokensFull, prettyModel } from '@/lib/format/aiUsage';
import PageHeader from '@/components/ui/PageHeader';
import Card from '@/components/ui/Card';
import styles from '../configuracoes.module.css';

export default function GlobalBillingPage() {
  const [report, setReport] = useState<AiBilling | null>(null);
  const [selectedMonth, setSelectedMonth] = useState('');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    let cancelled = false;
    api
      .get<AiBilling>('/settings/billing')
      .then((data) => {
        if (cancelled) return;
        setReport(data);
        setSelectedMonth((prev) => prev || data.month);
      })
      .catch((err) => {
        if (cancelled) return;
        console.error(err);
        setErrorMsg('Não foi possível obter o faturamento de IA global.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleMonthChange = async (month: string) => {
    setSelectedMonth(month);
    setLoading(true);
    setErrorMsg('');
    try {
      const data = await api.get<AiBilling>(`/settings/billing?month=${month}`);
      setReport(data);
    } catch (err) {
      console.error(err);
      setErrorMsg('Não foi possível obter o faturamento de IA global.');
    } finally {
      setLoading(false);
    }
  };

  if (loading && !report) {
    return (
      <div className={styles.container} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '60vh' }}>
        <Loader2 size={32} className={styles.spin} style={{ color: 'var(--color-brand)' }} />
        <p style={{ marginTop: '16px', color: 'var(--color-text-secondary)' }}>Carregando faturamento global...</p>
      </div>
    );
  }

  const symbol = report?.currency === 'BRL' ? 'R$' : 'US$';

  return (
    <div className={styles.container}>
      <Link href="/configuracoes" className={styles.backLink} style={{ display: 'flex', alignItems: 'center', gap: '4px', textDecoration: 'none', marginBottom: '16px', color: 'var(--color-text-secondary)', fontSize: '13px' }}>
        <ArrowLeft size={14} />
        <span>Voltar para Configurações Gerais</span>
      </Link>

      <PageHeader
        title="Uso de IA"
        description="Faturamento consolidado, chamadas à API e custos estimados das operações do sistema."
        actions={
          report?.availableMonths && report.availableMonths.length > 1 ? (
            <select
              value={selectedMonth}
              onChange={(e) => handleMonthChange(e.target.value)}
              className={styles.input}
              style={{ width: '150px', height: '40px', padding: '0 8px' }}
            >
              {report.availableMonths.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          ) : undefined
        }
      />

      {errorMsg && <div className={styles.msgError}>{errorMsg}</div>}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '24px', marginTop: '24px' }}>
        {/* KPI Row */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px' }}>
          <Card variant="section" padding="md">
            <span style={{ fontSize: '12px', color: 'var(--color-text-secondary)' }}>Gasto total</span>
            <p style={{ margin: '4px 0 0 0', fontSize: '24px', fontWeight: 600, color: 'var(--color-brand)' }}>
              {symbol} {(report?.totals.cost.total ?? 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </p>
            <span style={{ fontSize: '11px', color: 'var(--color-text-tertiary)' }}>Inclui tributação sobre tokens</span>
          </Card>

          <Card variant="section" padding="md">
            <span style={{ fontSize: '12px', color: 'var(--color-text-secondary)' }}>Consumo de tokens</span>
            <p style={{ margin: '4px 0 0 0', fontSize: '24px', fontWeight: 600 }}>
              {formatTokensFull(report?.totals.totalTokens ?? 0)}
            </p>
            <span style={{ fontSize: '11px', color: 'var(--color-text-tertiary)' }}>Prompt + Output + Raciocínio</span>
          </Card>

          <Card variant="section" padding="md">
            <span style={{ fontSize: '12px', color: 'var(--color-text-secondary)' }}>Total de chamadas</span>
            <p style={{ margin: '4px 0 0 0', fontSize: '24px', fontWeight: 600 }}>
              {formatTokensFull(report?.totals.calls ?? 0)}
            </p>
            <span style={{ fontSize: '11px', color: 'var(--color-text-tertiary)' }}>Requisições completadas com sucesso</span>
          </Card>
        </div>

        {/* Cost Breakdown Table */}
        <Card variant="section" padding="md">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '16px' }}>
            <TrendingUp size={16} style={{ color: 'var(--color-brand)' }} />
            <h3 style={{ fontSize: '15px', fontWeight: 600, margin: 0 }}>Gasto por modelo</h3>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table className={styles.tenantTable}>
              <thead>
                <tr>
                  <th>Modelo</th>
                  <th>Chamadas</th>
                  <th>Tokens de entrada</th>
                  <th>Tokens de saída</th>
                  <th>Gasto estimado</th>
                </tr>
              </thead>
              <tbody>
                {report?.models.map((row) => (
                  <tr key={row.model} className={styles.tenantRow}>
                    <td><strong style={{ fontFamily: 'monospace', fontSizeAdjust: 'none' }}>{prettyModel(row.model)}</strong></td>
                    <td>{formatTokensFull(row.calls)}</td>
                    <td>{formatTokensFull(row.promptTokens)}</td>
                    <td>{formatTokensFull(row.outputTokens)}</td>
                    <td><strong>{symbol} {row.cost.total.toLocaleString('pt-BR', { minimumFractionDigits: 3, maximumFractionDigits: 3 })}</strong></td>
                  </tr>
                ))}
                {report?.models.length === 0 && (
                  <tr>
                    <td colSpan={5} style={{ textAlign: 'center', padding: '24px 0', color: 'var(--color-text-tertiary)' }}>
                      Nenhum consumo registrado neste período.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>

        {/* Info Note */}
        <div style={{ display: 'flex', gap: '12px', padding: '16px', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-lg)', backgroundColor: '#fafaf9' }}>
          <AlertCircle size={20} style={{ color: 'var(--color-brand)', flexShrink: 0 }} />
          <div>
            <h4 style={{ fontSize: '13px', fontWeight: 600, margin: '0 0 4px 0' }}>Informação sobre estimativas</h4>
            <p style={{ fontSize: '12px', color: 'var(--color-text-secondary)', margin: 0, lineHeight: '1.5' }}>
              Os valores e orçamentos exibidos são gerados a partir do consumo real de tokens multiplicado pelos preços base declarados nas configurações. Os impostos incidentes sobre processamento de dados (como ISS e IOF na contratação internacional de serviços de nuvem) estão destacados na fiação de custos.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
