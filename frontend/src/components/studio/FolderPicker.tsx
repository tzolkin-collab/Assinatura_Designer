'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Folder, FolderPlus, Check, ChevronDown, Loader2 } from 'lucide-react';
import type { FolderNode } from '@/types';
import { api } from '@/lib/api/client';
import { flattenFolderTree } from '@/lib/brand/folderTree';

export type { FolderNode };

interface FolderPickerProps {
  marca: string;
  sessionId: string | null;
  disabled?: boolean;
}

/**
 * Escolhe a pasta em que o deck desta sessão vai nascer.
 *
 * O destino vive na SESSÃO (backend), não neste componente: o Post só é criado lá no
 * fim do pipeline, então de nada adiantaria guardar a escolha só aqui. Antes disto o
 * deck nascia solto na raiz e o usuário tinha de ir caçá-lo na galeria para arrastar
 * até a pasta — na prática, deck gerado era deck perdido.
 */
export default function FolderPicker({ marca, sessionId, disabled }: FolderPickerProps) {
  const [folders, setFolders] = useState<FolderNode[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [aberto, setAberto] = useState(false);
  const [criando, setCriando] = useState(false);
  const [nomeNovo, setNomeNovo] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  /**
   * O `sessionId` vem de um `useState` que lê o `sessionStorage` no inicializador
   * (`fabrica/page.tsx`). No servidor isso é sempre `null`; no cliente, já vem
   * preenchido quando existe sessão salva. Essa divergência é antiga, mas era invisível
   * — nada renderizava diferente por causa dela. Este botão renderiza (`disabled`,
   * `cursor`, `opacity`, `title` dependem do sessionId), então ele passou a EXPOR a
   * divergência e o React acusou erro de hidratação.
   *
   * Logo: o primeiro render do cliente tem de ser idêntico ao do servidor. Só depois de
   * montado é que o componente passa a olhar o `sessionId`.
   */
  const montado = useSyncExternalStore(() => () => {}, () => true, () => false);
  const pronto = montado && !!sessionId;

  useEffect(() => {
    api.get<FolderNode[]>(`/folders/${marca}`)
      .then((data) => { if (data) setFolders(data); })
      .catch(() => setErro('Não consegui carregar as pastas.'));
  }, [marca]);

  useEffect(() => {
    function foraDaCaixa(e: MouseEvent) {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        setAberto(false);
        setCriando(false);
      }
    }
    document.addEventListener('mousedown', foraDaCaixa);
    return () => document.removeEventListener('mousedown', foraDaCaixa);
  }, []);

  /** Grava o destino na sessão do backend — é ela que o pipeline lê ao criar o Post. */
  const gravarNaSessao = useCallback(async (folderId: string | null) => {
    if (!sessionId) return;

    setSalvando(true);
    setErro(null);
    try {
      await api.patch(`/fabrica/sessions/${encodeURIComponent(sessionId)}/folder`, { folderId });
    } catch {
      setErro('Não consegui salvar a pasta de destino.');
    } finally {
      setSalvando(false);
    }
  }, [sessionId]);

  // A sessão pode ser recriada (nova conversa, reconexão) DEPOIS de o usuário escolher
  // a pasta. Sem reenviar a escolha, ela ficaria só na tela e o deck nasceria na raiz —
  // exatamente o bug silencioso que este componente existe para matar.
  useEffect(() => {
    if (!sessionId || !selectedId) return;
    let cancelled = false;
    api
      .patch(`/fabrica/sessions/${encodeURIComponent(sessionId)}/folder`, { folderId: selectedId })
      .catch(() => {
        if (!cancelled) setErro('Não consegui salvar a pasta de destino.');
      });
    return () => {
      cancelled = true;
    };
  }, [sessionId, selectedId]);

  const escolher = (folderId: string | null) => {
    setSelectedId(folderId);
    setAberto(false);
    void gravarNaSessao(folderId);
  };

  const criarPasta = async () => {
    const nome = nomeNovo.trim();
    if (!nome || salvando) return;
    setSalvando(true);
    setErro(null);
    try {
      const nova = await api.post<FolderNode>(`/folders/${marca}`, { name: nome });
      if (nova) {
        setFolders((prev) => [...prev, nova]);
        setNomeNovo('');
        setCriando(false);
        escolher(nova.id);
      }
    } catch {
      setErro('Não consegui criar a pasta.');
    } finally {
      setSalvando(false);
    }
  };

  const selecionada = folders.find((f) => f.id === selectedId) ?? null;
  const arvore = flattenFolderTree(folders);

  return (
    <div ref={boxRef} style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}>

      <button
        type="button"
        onClick={() => setAberto((v) => !v)}
        disabled={disabled || !pronto}
        title={pronto ? 'Salvar em: escolher a pasta onde este design vai nascer' : 'Aguardando a sessão iniciar'}
        aria-label={`Salvar em: ${selecionada ? selecionada.name : 'sem pasta'}`}
        style={{
          display: 'flex', alignItems: 'center', gap: 6,
          // Variáveis com padrão: quem embute o seletor (a caixa da Fábrica vazia) tira a pílula sem !important.
          background: 'var(--folder-picker-bg, var(--color-surface))',
          border: '1px solid var(--folder-picker-border, var(--color-border-hover))',
          borderRadius: 999, height: 30, padding: '0 12px',
          cursor: disabled || !pronto ? 'not-allowed' : 'pointer',
          opacity: disabled || !pronto ? 0.5 : 1,
          fontSize: 13, fontWeight: 500, color: 'var(--color-text-secondary)',
        }}
      >
        <Folder size={13} />
        <span style={{ color: 'var(--color-text)' }}>{selecionada ? selecionada.name : 'Sem pasta'}</span>
        {salvando ? <Loader2 size={12} className="animate-spin" /> : <ChevronDown size={12} />}
      </button>

      {erro && <span style={{ color: '#b91c1c' }}>{erro}</span>}

      {aberto && (
        <div
          style={{
            position: 'absolute', bottom: '100%', left: 0, marginBottom: 6,
            minWidth: 220, maxHeight: 280, overflowY: 'auto',
            background: '#fff', color: '#1f2937',
            border: '1px solid rgba(0,0,0,0.08)', borderRadius: 10,
            boxShadow: '0 8px 28px rgba(0,0,0,0.12)', zIndex: 'var(--z-dropdown)', padding: 4,
          }}
        >
          <button
            type="button"
            onClick={() => escolher(null)}
            style={itemStyle(selectedId === null, 0)}
          >
            <span>Sem pasta (raiz)</span>
            {selectedId === null && <Check size={13} />}
          </button>

          {arvore.map(({ folder, depth }) => (
            <button
              key={folder.id}
              type="button"
              onClick={() => escolher(folder.id)}
              style={itemStyle(selectedId === folder.id, depth)}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 6, overflow: 'hidden' }}>
                <Folder size={13} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{folder.name}</span>
              </span>
              {selectedId === folder.id && <Check size={13} />}
            </button>
          ))}

          <div style={{ borderTop: '1px solid rgba(0,0,0,0.06)', marginTop: 4, paddingTop: 4 }}>
            {criando ? (
              <div style={{ display: 'flex', gap: 4, padding: '2px 4px' }}>
                <input
                  autoFocus
                  value={nomeNovo}
                  onChange={(e) => setNomeNovo(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void criarPasta();
                    if (e.key === 'Escape') { setCriando(false); setNomeNovo(''); }
                  }}
                  placeholder="Nome da pasta"
                  style={{
                    flex: 1, minWidth: 0, fontSize: 12, padding: '4px 8px',
                    border: '1px solid rgba(0,0,0,0.12)', borderRadius: 6, outline: 'none',
                  }}
                />
                <button
                  type="button"
                  onClick={() => void criarPasta()}
                  disabled={!nomeNovo.trim() || salvando}
                  style={{
                    background: 'var(--color-text)', color: '#fff', border: 'none',
                    borderRadius: 6, padding: '4px 10px', fontSize: 12,
                    cursor: nomeNovo.trim() ? 'pointer' : 'not-allowed',
                  }}
                >
                  Criar
                </button>
              </div>
            ) : (
              <button type="button" onClick={() => setCriando(true)} style={itemStyle(false, 0)}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--color-text)' }}>
                  <FolderPlus size={13} />
                  Nova pasta
                </span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function itemStyle(ativo: boolean, depth: number): React.CSSProperties {
  return {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
    width: '100%', textAlign: 'left',
    padding: '6px 8px', paddingLeft: 8 + depth * 14,
    background: ativo ? 'rgba(79,70,229,0.08)' : 'transparent',
    border: 'none', borderRadius: 6, cursor: 'pointer',
    fontSize: 12, color: 'inherit',
  };
}
