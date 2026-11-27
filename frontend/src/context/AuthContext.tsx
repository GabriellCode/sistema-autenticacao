import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { authApi, registerAuthCallbacks, tokenStorage } from '../services/api';
import type { AuthResponse, LoginResultResponse, User } from '../types/auth';

interface AuthContextValue {
  user: User | null;
  accessToken: string | null;
  refreshToken: string | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<LoginResultResponse>;
  register: (name: string, email: string, password: string) => Promise<LoginResultResponse>;
  verifyLoginCode: (challengeId: string, code: string) => Promise<void>;
  rotateTokens: () => Promise<AuthResponse>;
  logout: () => Promise<void>;
  logoutAll: () => Promise<number>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(() => tokenStorage.getAccessToken());
  const [refreshToken, setRefreshToken] = useState<string | null>(() =>
    tokenStorage.getRefreshToken()
  );
  const [loading, setLoading] = useState(true);

  const applyAuth = useCallback((auth: AuthResponse) => {
    tokenStorage.setTokens(auth.accessToken, auth.refreshToken);
    setAccessToken(auth.accessToken);
    setRefreshToken(auth.refreshToken);
    setUser(auth.user);
  }, []);

  const clearAuth = useCallback(() => {
    tokenStorage.clear();
    setAccessToken(null);
    setRefreshToken(null);
    setUser(null);
  }, []);

  useEffect(() => {
    registerAuthCallbacks(applyAuth, clearAuth);
  }, [applyAuth, clearAuth]);

  useEffect(() => {
    const bootstrap = async () => {
      const existingAccess = tokenStorage.getAccessToken();
      const existingRefresh = tokenStorage.getRefreshToken();
      if (!existingAccess && !existingRefresh) {
        setLoading(false);
        return;
      }

      try {
        const profile = await authApi.getMe();
        setUser(profile);
        setAccessToken(tokenStorage.getAccessToken());
        setRefreshToken(tokenStorage.getRefreshToken());
      } catch {
        clearAuth();
      } finally {
        setLoading(false);
      }
    };

    void bootstrap();
  }, [clearAuth]);

  const handleLoginResult = useCallback(
    (response: LoginResultResponse) => {
      if (!response.requiresAdminCode && response.accessToken && response.refreshToken) {
        applyAuth({
          accessToken: response.accessToken,
          refreshToken: response.refreshToken,
          tokenType: response.tokenType ?? 'Bearer',
          expiresIn: response.expiresIn ?? 900,
          user: response.user,
        });
      }
      return response;
    },
    [applyAuth]
  );

  const login = useCallback(
    async (email: string, password: string) => {
      const response = await authApi.login(email, password);
      return handleLoginResult(response);
    },
    [handleLoginResult]
  );

  const register = useCallback(
    async (name: string, email: string, password: string) => {
      const response = await authApi.register(name, email, password);
      return handleLoginResult(response);
    },
    [handleLoginResult]
  );

  const verifyLoginCode = useCallback(
    async (challengeId: string, code: string) => {
      const response = await authApi.verifyLoginCode(challengeId, code);
      applyAuth(response);
    },
    [applyAuth]
  );

  const rotateTokens = useCallback(async () => {
    const response = await authApi.refresh();
    applyAuth(response);
    return response;
  }, [applyAuth]);

  const logout = useCallback(async () => {
    const currentRefresh = tokenStorage.getRefreshToken();
    try {
      if (currentRefresh) {
        await authApi.logout(currentRefresh);
      }
    } finally {
      clearAuth();
    }
  }, [clearAuth]);

  const logoutAll = useCallback(async () => {
    try {
      const res = await authApi.logoutAll();
      return res.revokedSessions;
    } finally {
      clearAuth();
    }
  }, [clearAuth]);

  const refreshProfile = useCallback(async () => {
    const profile = await authApi.getMe();
    setUser(profile);
  }, []);

  const value = useMemo(
    () => ({
      user,
      accessToken,
      refreshToken,
      loading,
      login,
      register,
      verifyLoginCode,
      rotateTokens,
      logout,
      logoutAll,
      refreshProfile,
    }),
    [
      user,
      accessToken,
      refreshToken,
      loading,
      login,
      register,
      verifyLoginCode,
      rotateTokens,
      logout,
      logoutAll,
      refreshProfile,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth deve ser usado dentro de AuthProvider.');
  }
  return ctx;
}
