import type {
  ApiError,
  AuthResponse,
  DecodedJwt,
  LoginApprovalCode,
  LoginResultResponse,
  Role,
  SessionInfo,
  User,
} from '../types/auth';

const API_BASE = import.meta.env.VITE_API_URL ?? '/api';
const ACCESS_KEY = 'authvault_access_token';
const REFRESH_KEY = 'authvault_refresh_token';

export class HttpError extends Error {
  status: number;
  fieldErrors: Record<string, string>;

  constructor(status: number, message: string, fieldErrors: Record<string, string> = {}) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.fieldErrors = fieldErrors;
  }
}

export const tokenStorage = {
  getAccessToken: () => localStorage.getItem(ACCESS_KEY),
  getRefreshToken: () => localStorage.getItem(REFRESH_KEY),
  setTokens: (accessToken: string, refreshToken: string) => {
    localStorage.setItem(ACCESS_KEY, accessToken);
    localStorage.setItem(REFRESH_KEY, refreshToken);
  },
  clear: () => {
    localStorage.removeItem(ACCESS_KEY);
    localStorage.removeItem(REFRESH_KEY);
  },
};

export function decodeJwt(token: string): DecodedJwt | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const decodePart = (segment: string) => {
      const base64 = segment.replace(/-/g, '+').replace(/_/g, '/');
      const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
      const binary = atob(padded);
      const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
      return JSON.parse(new TextDecoder().decode(bytes));
    };
    return {
      header: decodePart(parts[0]),
      payload: decodePart(parts[1]),
    };
  } catch {
    return null;
  }
}

let inFlightRefresh: Promise<AuthResponse> | null = null;
let onTokensUpdated: ((auth: AuthResponse) => void) | null = null;
let onSessionExpired: (() => void) | null = null;

export function registerAuthCallbacks(
  updated: (auth: AuthResponse) => void,
  expired: () => void
) {
  onTokensUpdated = updated;
  onSessionExpired = expired;
}

async function parseError(response: Response): Promise<HttpError> {
  try {
    const data = (await response.json()) as ApiError;
    return new HttpError(
      data.status || response.status,
      data.message || `Erro HTTP ${response.status}`,
      data.fieldErrors || {}
    );
  } catch {
    return new HttpError(response.status, `Erro HTTP ${response.status}`);
  }
}

async function performRefresh(): Promise<AuthResponse> {
  const refreshToken = tokenStorage.getRefreshToken();
  if (!refreshToken) {
    throw new HttpError(401, 'Refresh token ausente.');
  }

  if (!inFlightRefresh) {
    inFlightRefresh = (async () => {
      const response = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });

      if (!response.ok) {
        tokenStorage.clear();
        onSessionExpired?.();
        throw await parseError(response);
      }

      const data = (await response.json()) as AuthResponse;
      tokenStorage.setTokens(data.accessToken, data.refreshToken);
      onTokensUpdated?.(data);
      return data;
    })().finally(() => {
      inFlightRefresh = null;
    });
  }

  return inFlightRefresh;
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  authenticated = false,
  retryOn401 = true
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (authenticated) {
    const accessToken = tokenStorage.getAccessToken();
    if (accessToken) {
      headers.set('Authorization', `Bearer ${accessToken}`);
    }
  }

  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  if (response.status === 401 && authenticated && retryOn401 && tokenStorage.getRefreshToken()) {
    await performRefresh();
    return request<T>(path, options, true, false);
  }

  if (!response.ok) {
    throw await parseError(response);
  }

  return (await response.json()) as T;
}

export const authApi = {
  register: (name: string, email: string, password: string) =>
    request<LoginResultResponse>('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name, email, password }),
    }),

  login: (email: string, password: string) =>
    request<LoginResultResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  verifyLoginCode: (challengeId: string, code: string) =>
    request<AuthResponse>('/auth/login/verify', {
      method: 'POST',
      body: JSON.stringify({ challengeId, code }),
    }),

  refresh: () => performRefresh(),

  logout: (refreshToken: string) => {
    const accessToken = tokenStorage.getAccessToken();
    const headers: Record<string, string> = {};
    if (accessToken) {
      headers.Authorization = `Bearer ${accessToken}`;
    }
    return request<{ message: string }>('/auth/logout', {
      method: 'POST',
      headers,
      body: JSON.stringify({ refreshToken }),
    });
  },

  logoutAll: () =>
    request<{ message: string; revokedSessions: number }>(
      '/auth/logout-all',
      { method: 'POST' },
      true
    ),

  getMe: () => request<User>('/users/me', { method: 'GET' }, true),

  getSessions: () => request<SessionInfo[]>('/users/sessions', { method: 'GET' }, true),

  listUsers: () => request<User[]>('/admin/users', { method: 'GET' }, true),

  createUserByAdmin: (name: string, email: string, password: string, role: Role) =>
    request<User>(
      '/admin/users',
      {
        method: 'POST',
        body: JSON.stringify({ name, email, password, role }),
      },
      true
    ),

  updateUserRole: (userId: string, role: Role) =>
    request<User>(
      `/admin/users/${userId}/role`,
      {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      },
      true
    ),

  listPendingLoginCodes: () =>
    request<LoginApprovalCode[]>('/admin/login-codes', { method: 'GET' }, true),

  revokeLoginCode: (codeId: string) =>
    request<{ message: string }>(`/admin/login-codes/${codeId}`, { method: 'DELETE' }, true),
};
