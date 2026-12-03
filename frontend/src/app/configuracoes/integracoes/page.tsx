'use client';

import { useState, useEffect, Suspense } from 'react';
import Link from 'next/link';
import { ArrowLeft, Loader2 } from 'lucide-react';
import Image from 'next/image';
import { useSearchParams } from 'next/navigation';
import type { UserProfile as BaseUserProfile } from '@/types';
import { api, getApiErrorMessage } from '@/lib/api/client';
import PageHeader from '@/components/ui/PageHeader';
import Card from '@/components/ui/Card';
import { showToast, confirmAction } from '@/components/ui/AppFeedbackProvider';
import styles from '../configuracoes.module.css';
import AgentesDeIA from '../../../components/integrations/AiAgentsSection';
import ProviderKeysSection from '@/components/integrations/ProviderKeysSection';

interface UserProfile extends BaseUserProfile {
  connections: {
    asana: boolean;
    googleDrive: boolean;
    canva: boolean;
  };
}

function IntegracoesContent() {
  const searchParams = useSearchParams();
  const connected = searchParams.get('connected');
  const canvaError = searchParams.get('canva_error');

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [successMsg, setSuccessMsg] = useState(() => {
    if (connected === 'asana') return 'Integração com o Asana realizada com sucesso!';
    if (connected === 'canva') return 'Integração com o Canva realizada com sucesso!';
    if (connected === 'google') return 'Integração com o Google Drive realizada com sucesso!';
    return '';
  });
  const [errorMsg, setErrorMsg] = useState(() =>
    canvaError === 'session_expired'
      ? 'Sua sessão do Canva expirou. Conecte novamente para continuar exportando.'
      : '',
  );

  const loadProfile = async () => {
    try {
      const data = await api.get<UserProfile>('/settings/perfil');
      setProfile(data);
    } catch (err) {
      console.error(err);
      setErrorMsg('Não foi possível carregar as conexões de integrações.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    api
      .get<UserProfile>('/settings/perfil')
      .then((data) => {
        if (!cancelled) setProfile(data);
      })
      .catch((err) => {
        if (cancelled) return;
        console.error(err);
        setErrorMsg('Não foi possível carregar as conexões de integrações.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleDisconnect = async (provider: 'asana' | 'google' | 'canva') => {
    const confirmed = await confirmAction(`Deseja desconectar a integração do ${provider.toUpperCase()}?`, {
      title: 'Desconectar integração',
      confirmLabel: 'Desconectar',
      danger: true,
    });
    if (!confirmed) return;
    setErrorMsg('');
    setSuccessMsg('');
    setActionLoading(true);

    try {
      await api.delete(`/settings/connections/${provider}`);
      setSuccessMsg(`Integração do ${provider.toUpperCase()} desconectada.`);
      loadProfile();
    } catch (err) {
      console.error(err);
      setErrorMsg('Não foi possível desconectar a integração.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleConnectAsana = async () => {
    try {
      const { url } = await api.get<{ url: string }>('/asana/auth-url');
      window.location.href = url;
    } catch (err) {
      console.error(err);
      showToast('Falha ao iniciar conexão com Asana.', 'error');
    }
  };

  const handleConnectCanva = async () => {
    try {
      const { authUrl } = await api.get<{ authUrl: string }>('/canva/auth-url');
      window.location.href = authUrl;
    } catch (err) {
      console.error(err);
      setErrorMsg(getApiErrorMessage(err, 'Falha ao iniciar conexão com Canva.'));
    }
  };

  const handleConnectDrive = async () => {
    try {
      const { url } = await api.get<{ url: string }>('/google/auth-url');
      window.location.href = url;
    } catch (err) {
      console.error(err);
      showToast('Falha ao iniciar conexão com Google Drive.', 'error');
    }
  };

  if (loading) {
    return (
      <div className={styles.container} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '60vh' }}>
        <Loader2 size={32} className={styles.spin} style={{ color: 'var(--color-brand)' }} />
        <p style={{ marginTop: '16px', color: 'var(--color-text-secondary)' }}>Carregando integrações...</p>
      </div>
    );
  }

  return (
    <div className={styles.container}>
      <Link href="/configuracoes" className={styles.backLink} style={{ display: 'flex', alignItems: 'center', gap: '4px', textDecoration: 'none', marginBottom: '16px', color: 'var(--color-text-secondary)', fontSize: '13px' }}>
        <ArrowLeft size={14} />
        <span>Voltar para Configurações Gerais</span>
      </Link>

      <PageHeader
        title="Integrações"
        description="Contas que o Designer usa para importar material e exportar peças, e os agentes de IA que podem desenhar por você."
      />

      {successMsg && <div className={styles.msgSuccess}>{successMsg}</div>}
      {errorMsg && <div className={styles.msgError}>{errorMsg}</div>}

      <AgentesDeIA />

      <h2 style={{ margin: '32px 0 0', fontSize: '16px', fontWeight: 600, color: 'var(--color-text)' }}>Contas conectadas</h2>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '24px', marginTop: '12px' }}>
        <Card variant="section" padding="md">
          <div className={styles.integrationList}>
            {/* Asana Integration */}
            <div className={styles.integrationRow}>
              <div className={styles.integrationInfo}>
                <div className={styles.integrationIconWrapper}>
                  <Image src="/icons/asana.svg" alt="Asana" width={24} height={24} className={styles.integrationLogo} />
                </div>
                <div>
                  <div className={styles.integrationName}>Asana</div>
                  <div className={styles.integrationStatus} style={{ marginBottom: '2px' }}>Importa arquivos dos seus projetos para a biblioteca da marca.</div>
                  <div className={styles.integrationStatus}>
                    Status:{' '}
                    {profile?.connections.asana ? (
                      <span className={styles.statusConnected}>Conectado</span>
                    ) : (
                      'Não conectado'
                    )}
                  </div>
                </div>
              </div>
              <div>
                {profile?.connections.asana ? (
                  <button onClick={() => handleDisconnect('asana')} className={styles.disconnectBtn} disabled={actionLoading}>
                    Desconectar
                  </button>
                ) : (
                  <button onClick={handleConnectAsana} className={styles.connectBtn} disabled={actionLoading}>
                    Conectar Asana
                  </button>
                )}
              </div>
            </div>

            {/* Google Drive Integration */}
            <div className={styles.integrationRow}>
              <div className={styles.integrationInfo}>
                <div className={styles.integrationIconWrapper}>
                  <Image src="/icons/google-drive.svg" alt="Google Drive" width={24} height={24} className={styles.integrationLogo} />
                </div>
                <div>
                  <div className={styles.integrationName}>Google Drive</div>
                  <div className={styles.integrationStatus} style={{ marginBottom: '2px' }}>Importa arquivos do seu Drive para a biblioteca da marca.</div>
                  <div className={styles.integrationStatus}>
                    Status:{' '}
                    {profile?.connections.googleDrive ? (
                      <span className={styles.statusConnected}>Conectado</span>
                    ) : (
                      'Não conectado'
                    )}
                  </div>
                </div>
              </div>
              <div>
                {profile?.connections.googleDrive ? (
                  <button onClick={() => handleDisconnect('google')} className={styles.disconnectBtn} disabled={actionLoading}>
                    Desconectar
                  </button>
                ) : (
                  <button onClick={handleConnectDrive} className={styles.connectBtn} disabled={actionLoading}>
                    Conectar Drive
                  </button>
                )}
              </div>
            </div>

            {/* Canva User Integration */}
            <div className={styles.integrationRow}>
              <div className={styles.integrationInfo}>
                <div className={styles.integrationIconWrapper}>
                  <Image src="/icons/canva.svg" alt="Canva" width={24} height={24} className={styles.integrationLogo} />
                </div>
                <div>
                  <div className={styles.integrationName}>Canva Individual</div>
                  <div className={styles.integrationStatus} style={{ marginBottom: '2px' }}>Exporta as peças para a sua conta do Canva.</div>
                  <div className={styles.integrationStatus}>
                    Status:{' '}
                    {profile?.connections.canva ? (
                      <span className={styles.statusConnected}>Conectado</span>
                    ) : (
                      'Não conectado'
                    )}
                  </div>
                </div>
              </div>
              <div>
                {profile?.connections.canva ? (
                  <button onClick={() => handleDisconnect('canva')} className={styles.disconnectBtn} disabled={actionLoading}>
                    Desconectar
                  </button>
                ) : (
                  <button onClick={handleConnectCanva} className={styles.connectBtn} disabled={actionLoading}>
                    Conectar Canva
                  </button>
                )}
              </div>
            </div>

          </div>
        </Card>
      </div>

      <ProviderKeysSection />
    </div>
  );
}

export default function IntegracoesPage() {
  return (
    <Suspense fallback={
      <div className={styles.container} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '60vh' }}>
        <Loader2 size={32} className={styles.spin} style={{ color: 'var(--color-brand)' }} />
        <p style={{ marginTop: '16px', color: 'var(--color-text-secondary)' }}>Carregando integrações...</p>
      </div>
    }>
      <IntegracoesContent />
    </Suspense>
  );
}

