import { describe, it, expect, vi, beforeEach } from 'vitest';
import { prismaMock } from '../helpers/client';
import {
  checkKey,
  getProviderKey,
  keyHint,
  listProviderKeys,
  normalizeKey,
  saveProviderKey,
} from '../../integrations/providerKeys';
import { decryptToken, encryptToken } from '../../infra/tokenCrypto';

// A chave é do DESIGNER, não da empresa: fica cifrada, por usuário, e nunca volta para a tela.

const CHAVE = 'sk_exemplo_0123456789abcdefWXYZ';
const resposta = (status: number) => ({ ok: status >= 200 && status < 300, status }) as Response;

describe('normalizeKey', () => {
  it('tira espaço das pontas de quem colou a chave', () => {
    expect(normalizeKey('elevenlabs', `  ${CHAVE}\n`)).toBe(CHAVE);
  });

  it('recusa chave curta, com espaço no meio ou que não é texto', () => {
    for (const ruim of ['curta', `${CHAVE} ${CHAVE}`, 123, null, undefined]) {
      expect(() => normalizeKey('elevenlabs', ruim)).toThrow();
    }
  });

  it('a Higgsfield exige o par id:segredo', () => {
    expect(() => normalizeKey('higgsfield', CHAVE)).toThrow(/id:segredo/);
    expect(normalizeKey('higgsfield', 'idexemplo0001:segredoexemplo0002')).toBe('idexemplo0001:segredoexemplo0002');
  });
});

describe('checkKey', () => {
  it('ElevenLabs: confirma, recusa ou fica sem saber conforme a resposta', async () => {
    expect(await checkKey('elevenlabs', CHAVE, vi.fn().mockResolvedValue(resposta(200)))).toBe('ok');
    expect(await checkKey('elevenlabs', CHAVE, vi.fn().mockResolvedValue(resposta(401)))).toBe('rejected');
    expect(await checkKey('elevenlabs', CHAVE, vi.fn().mockResolvedValue(resposta(503)))).toBe('unknown');
    expect(await checkKey('elevenlabs', CHAVE, vi.fn().mockRejectedValue(new Error('sem rede')))).toBe('unknown');
  });

  it('manda a chave só no cabeçalho, nunca na URL', async () => {
    const f = vi.fn().mockResolvedValue(resposta(200));
    await checkKey('elevenlabs', CHAVE, f);
    const [url, init] = f.mock.calls[0];
    expect(String(url)).not.toContain(CHAVE);
    expect((init as RequestInit).headers).toEqual({ 'xi-api-key': CHAVE });
  });

  it('Higgsfield não é conferida no fornecedor: nenhuma chamada sai', async () => {
    const f = vi.fn();
    expect(await checkKey('higgsfield', 'idexemplo0001:segredoexemplo0002', f)).toBe('unknown');
    expect(f).not.toHaveBeenCalled();
  });
});

describe('saveProviderKey', () => {
  beforeEach(() => {
    prismaMock.userProviderKey.upsert.mockImplementation((async (args: { create: { keyHint: string; verified: boolean } }) => ({
      keyHint: args.create.keyHint,
      verified: args.create.verified,
      updatedAt: new Date('2026-12-02T12:00:00Z'),
    })) as never);
  });

  it('guarda cifrado, por usuário, e devolve só o final da chave', async () => {
    const status = await saveProviderKey('user-1', 'elevenlabs', CHAVE, vi.fn().mockResolvedValue(resposta(200)));

    const args = prismaMock.userProviderKey.upsert.mock.calls[0][0];
    expect(args.where).toEqual({ userId_provider: { userId: 'user-1', provider: 'elevenlabs' } });
    const guardado = (args.create as { encryptedKey: string }).encryptedKey;
    expect(guardado).not.toContain(CHAVE);
    expect(decryptToken(guardado)).toBe(CHAVE);

    expect(status).toMatchObject({ provider: 'elevenlabs', connected: true, hint: keyHint(CHAVE), verified: true });
    expect(JSON.stringify(status)).not.toContain(CHAVE);
  });

  it('chave recusada pelo fornecedor não é guardada', async () => {
    await expect(saveProviderKey('user-1', 'elevenlabs', CHAVE, vi.fn().mockResolvedValue(resposta(401)))).rejects.toThrow(/recusou/);
    expect(prismaMock.userProviderKey.upsert).not.toHaveBeenCalled();
  });

  it('fornecedor fora do ar: guarda como não conferida em vez de travar o cadastro', async () => {
    const status = await saveProviderKey('user-1', 'elevenlabs', CHAVE, vi.fn().mockRejectedValue(new Error('sem rede')));
    expect(status.verified).toBe(false);
    expect(status.connected).toBe(true);
  });
});

describe('listProviderKeys e getProviderKey', () => {
  it('lista os dois serviços, com o que não foi cadastrado como desconectado', async () => {
    prismaMock.userProviderKey.findMany.mockResolvedValue([
      { provider: 'elevenlabs', keyHint: '…WXYZ', verified: true, updatedAt: new Date('2026-12-02T12:00:00Z') },
    ] as never);

    const lista = await listProviderKeys('user-1');

    expect(prismaMock.userProviderKey.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: 'user-1' } }));
    expect(lista.map((s) => [s.provider, s.connected])).toEqual([
      ['elevenlabs', true],
      ['higgsfield', false],
    ]);
    // a consulta nem pede a chave cifrada
    expect(prismaMock.userProviderKey.findMany.mock.calls[0][0]?.select).not.toHaveProperty('encryptedKey');
  });

  it('abre a chave só do próprio usuário e devolve null para quem não cadastrou', async () => {
    prismaMock.userProviderKey.findUnique.mockResolvedValueOnce({ encryptedKey: encryptToken(CHAVE) } as never);
    expect(await getProviderKey('user-1', 'elevenlabs')).toBe(CHAVE);
    expect(prismaMock.userProviderKey.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId_provider: { userId: 'user-1', provider: 'elevenlabs' } } }),
    );

    prismaMock.userProviderKey.findUnique.mockResolvedValueOnce(null as never);
    expect(await getProviderKey('user-2', 'elevenlabs')).toBeNull();
  });

  it('chave guardada que não abre mais vale como não cadastrada', async () => {
    prismaMock.userProviderKey.findUnique.mockResolvedValueOnce({ encryptedKey: 'isto-nao-e-uma-chave-cifrada' } as never);
    expect(await getProviderKey('user-1', 'elevenlabs')).toBeNull();
  });
});
