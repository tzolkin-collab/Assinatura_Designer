import Link from 'next/link';

export default function NotFoundPage() {
  return (
    <div
      style={{
        minHeight: '60vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '16px',
        padding: '32px',
        textAlign: 'center',
      }}
    >
      <span style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--color-brand)' }}>
        404
      </span>
      <h1 style={{ fontSize: '1.625rem', fontWeight: 600, color: 'var(--color-text)', margin: 0 }}>
        Página não encontrada
      </h1>
      <p style={{ maxWidth: '440px', color: 'var(--color-text-secondary)', fontSize: '0.9375rem', margin: 0 }}>
        O endereço acessado não existe ou foi movido. Volte para seus projetos ou para a galeria.
      </p>
      <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', justifyContent: 'center' }}>
        <Link
          href="/projetos"
          style={{
            padding: '10px 18px',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'var(--color-accent)',
            color: '#ffffff',
            textDecoration: 'none',
            fontWeight: 500,
          }}
        >
          Ver Projetos
        </Link>
        <Link
          href="/galeria"
          style={{
            padding: '10px 18px',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--color-border)',
            color: 'var(--color-text)',
            textDecoration: 'none',
            fontWeight: 500,
          }}
        >
          Ir para Galeria
        </Link>
      </div>
    </div>
  );
}
