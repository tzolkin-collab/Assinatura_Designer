import styles from './PageLoading.module.css';

interface PageLoadingProps {
  label?: string;
}

export default function PageLoading({ label = 'Carregando…' }: PageLoadingProps) {
  return (
    <div className={styles.container}>
      <div className={styles.spinner} />
      {label}
    </div>
  );
}
