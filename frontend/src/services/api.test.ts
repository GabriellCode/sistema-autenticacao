import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  authApi,
  decodeJwt,
  HttpError,
  registerAuthCallbacks,
  tokenStorage,
} from './api';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
}

function toBase64Url(obj: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  let binary = '';
  for (const b of bytes) {
    binary += String.fromCharCode(b);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Frontend Auth Services (api.ts)', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('deve decodificar header e payload de um JWT válido incluindo caracteres UTF-8', () => {
    const header = { alg: 'HS256', typ: 'JWT' };
    const payload = {
      sub: '11111111-1111-1111-1111-111111111111',
      name: 'João Conceição',
      email: 'joao@example.com',
      role: 'ROLE_USER',
      exp: 1999999999,
    };
    const fakeJwt = `${toBase64Url(header)}.${toBase64Url(payload)}.signature`;

    const decoded = decodeJwt(fakeJwt);

    expect(decoded).not.toBeNull();
    expect(decoded?.header).toEqual(header);
    expect(decoded?.payload.name).toBe('João Conceição');
    expect(decoded?.payload.role).toBe('ROLE_USER');
  });

  it('deve retornar null ao tentar decodificar JWT malformado', () => {
    expect(decodeJwt('nao-e-um-jwt')).toBeNull();
    expect(decodeJwt('a.%%%invalido%%%.c')).toBeNull();
  });

  it('deve salvar, ler e limpar access/refresh tokens no tokenStorage', () => {
    tokenStorage.setTokens('acc-123', 'ref-456');
    expect(tokenStorage.getAccessToken()).toBe('acc-123');
    expect(tokenStorage.getRefreshToken()).toBe('ref-456');

    tokenStorage.clear();
    expect(tokenStorage.getAccessToken()).toBeNull();
    expect(tokenStorage.getRefreshToken()).toBeNull();
  });

  it('deve enviar Authorization Bearer automaticamente em rotas autenticadas', async () => {
    tokenStorage.setTokens('meu-access-token', 'meu-refresh-token');
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        id: 'u1',
        name: 'Ana',
        email: 'ana@example.com',
        role: 'ROLE_USER',
        enabled: true,
        createdAt: '2026-11-26T00:00:00Z',
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const me = await authApi.getMe();

    expect(me.email).toBe('ana@example.com');
    const [, init] = fetchMock.mock.calls[0];
    const headers = init.headers as Headers;
    expect(headers.get('Authorization')).toBe('Bearer meu-access-token');
  });

  it('deve rotacionar o token silenciosamente ao receber 401 e repetir a requisição original', async () => {
    tokenStorage.setTokens('expired-access', 'valid-refresh-1');
    const onUpdated = vi.fn();
    const onExpired = vi.fn();
    registerAuthCallbacks(onUpdated, onExpired);

    const user = {
      id: 'u1',
      name: 'Maria',
      email: 'maria@example.com',
      role: 'ROLE_USER' as const,
      enabled: true,
      createdAt: '2026-11-26T00:00:00Z',
    };

    const fetchMock = vi
      .fn()
      // 1ª chamada: /users/me falha com 401 (token expirado)
      .mockResolvedValueOnce(jsonResponse({ status: 401, error: 'Unauthorized', message: 'Expirado' }, 401))
      // 2ª chamada: /auth/refresh devolve novo par rotacionado
      .mockResolvedValueOnce(
        jsonResponse({
          accessToken: 'fresh-access-2',
          refreshToken: 'fresh-refresh-2',
          tokenType: 'Bearer',
          expiresIn: 900,
          user,
        })
      )
      // 3ª chamada: retry automático em /users/me com o novo Bearer token
      .mockResolvedValueOnce(jsonResponse(user));

    vi.stubGlobal('fetch', fetchMock);

    const profile = await authApi.getMe();

    expect(profile.email).toBe('maria@example.com');
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(tokenStorage.getAccessToken()).toBe('fresh-access-2');
    expect(tokenStorage.getRefreshToken()).toBe('fresh-refresh-2');
    expect(onUpdated).toHaveBeenCalledTimes(1);
    expect(onExpired).not.toHaveBeenCalled();

    const retryHeaders = fetchMock.mock.calls[2][1].headers as Headers;
    expect(retryHeaders.get('Authorization')).toBe('Bearer fresh-access-2');
  });

  it('deve limpar tokens e acionar onSessionExpired quando o refresh falhar com 401', async () => {
    tokenStorage.setTokens('expired-access', 'revoked-refresh');
    const onUpdated = vi.fn();
    const onExpired = vi.fn();
    registerAuthCallbacks(onUpdated, onExpired);

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ status: 401, error: 'Unauthorized', message: 'Expirado' }, 401))
      .mockResolvedValueOnce(
        jsonResponse(
          { status: 401, error: 'Unauthorized', message: 'Refresh token revogado.' },
          401
        )
      );
    vi.stubGlobal('fetch', fetchMock);

    await expect(authApi.getMe()).rejects.toBeInstanceOf(HttpError);
    expect(tokenStorage.getAccessToken()).toBeNull();
    expect(tokenStorage.getRefreshToken()).toBeNull();
    expect(onExpired).toHaveBeenCalledTimes(1);
  });

  it('deve mapear erros de validação (400 + fieldErrors) para HttpError', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(
        {
          status: 400,
          error: 'Bad Request',
          message: 'Dados inválidos.',
          fieldErrors: {
            email: 'Informe um e-mail válido.',
            password: 'Senha fraca.',
          },
        },
        400
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    try {
      await authApi.register('A', 'invalido', '123');
      expect.unreachable('Deveria ter lançado HttpError');
    } catch (err) {
      expect(err).toBeInstanceOf(HttpError);
      const httpErr = err as HttpError;
      expect(httpErr.status).toBe(400);
      expect(httpErr.fieldErrors.email).toBe('Informe um e-mail válido.');
      expect(httpErr.fieldErrors.password).toBe('Senha fraca.');
    }
  });

  it('deve suportar fluxo de login pendente de código do admin e verificação em /auth/login/verify', async () => {
    const user = {
      id: 'u2',
      name: 'Carlos',
      email: 'carlos@example.com',
      role: 'ROLE_USER' as const,
      enabled: true,
      createdAt: '2026-11-26T00:00:00Z',
    };

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(
          {
            requiresAdminCode: true,
            challengeId: 'ch-123',
            codeExpiresIn: 300,
            message: 'Solicite o código ao admin.',
            accessToken: null,
            refreshToken: null,
            tokenType: null,
            expiresIn: null,
            user,
          },
          202
        )
      )
      .mockResolvedValueOnce(
        jsonResponse({
          accessToken: 'jwt-ok',
          refreshToken: 'ref-ok',
          tokenType: 'Bearer',
          expiresIn: 900,
          user,
        })
      );

    vi.stubGlobal('fetch', fetchMock);

    const loginRes = await authApi.login('carlos@example.com', 'SenhaForte1');
    expect(loginRes.requiresAdminCode).toBe(true);
    expect(loginRes.challengeId).toBe('ch-123');

    const verified = await authApi.verifyLoginCode('ch-123', '482915');
    expect(verified.accessToken).toBe('jwt-ok');
    expect(verified.refreshToken).toBe('ref-ok');
  });

  it('deve chamar rotas administrativas para criar usuário e listar códigos pendentes com Bearer token', async () => {
    tokenStorage.setTokens('admin-jwt', 'admin-ref');

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(
          {
            id: 'u3',
            name: 'Novo Usuário',
            email: 'novo@example.com',
            role: 'ROLE_USER',
            enabled: true,
            createdAt: '2026-11-26T00:00:00Z',
          },
          201
        )
      )
      .mockResolvedValueOnce(
        jsonResponse([
          {
            id: 'ch-1',
            userId: 'u3',
            userName: 'Novo Usuário',
            userEmail: 'novo@example.com',
            code: '123456',
            attempts: 0,
            userAgent: 'Browser',
            ipAddress: '127.0.0.1',
            createdAt: '2026-11-26T00:00:00Z',
            expiresAt: '2026-11-26T00:05:00Z',
          },
        ])
      );

    vi.stubGlobal('fetch', fetchMock);

    const created = await authApi.createUserByAdmin(
      'Novo Usuário',
      'novo@example.com',
      'SenhaForte1',
      'ROLE_USER'
    );
    expect(created.email).toBe('novo@example.com');

    const codes = await authApi.listPendingLoginCodes();
    expect(codes).toHaveLength(1);
    expect(codes[0].code).toBe('123456');

    const headers = fetchMock.mock.calls[0][1].headers as Headers;
    expect(headers.get('Authorization')).toBe('Bearer admin-jwt');
  });

  it('deve enviar o Authorization Bearer no /auth/logout para revogação imediata do jti', async () => {
    tokenStorage.setTokens('active-access-jwt', 'active-refresh');
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ message: 'Sessão encerrada com sucesso.' }));
    vi.stubGlobal('fetch', fetchMock);

    await authApi.logout('active-refresh');

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/auth/logout');
    const headers = init.headers as Headers;
    expect(headers.get('Authorization')).toBe('Bearer active-access-jwt');
  });
});
