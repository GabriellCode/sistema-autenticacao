export type Role = 'ROLE_USER' | 'ROLE_ADMIN';

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  enabled: boolean;
  createdAt: string;
}

export interface AuthResponse {
  accessToken: string;
  refreshToken: string;
  tokenType: string;
  expiresIn: number;
  user: User;
}

export interface SessionInfo {
  id: string;
  userAgent: string;
  ipAddress: string;
  createdAt: string;
  expiresAt: string;
}

export interface ApiError {
  timestamp?: string;
  status: number;
  error: string;
  message: string;
  path?: string;
  fieldErrors?: Record<string, string>;
}

export interface DecodedJwt {
  header: Record<string, unknown>;
  payload: {
    jti?: string;
    sub?: string;
    email?: string;
    name?: string;
    role?: Role;
    iat?: number;
    exp?: number;
    [key: string]: unknown;
  };
}
