import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  KeyRound,
  LogOut,
  Monitor,
  RefreshCw,
  Shield,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { authApi, decodeJwt, HttpError } from '../services/api';
import type { SessionInfo } from '../types/auth';
import { AdminPanel } from './AdminPanel';

function formatCountdown(seconds: number): string {
  if (seconds <= 0) return 'Expirado';
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function Dashboard() {
  const { user, accessToken, refreshToken, rotateTokens, logout, logoutAll, refreshProfile } =
    useAuth();
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [rotating, setRotating] = useState(false);
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

  const decoded = useMemo(() => (accessToken ? decodeJwt(accessToken) : null), [accessToken]);

  const loadSessions = useCallback(async () => {
    setLoadingSessions(true);
    try {
      const data = await authApi.getSessions();
      setSessions(data);
    } catch {
      setSessions([]);
    } finally {
      setLoadingSessions(false);
    }
  }, []);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  useEffect(() => {
    const id = window.setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 1000);
    return () => window.clearInterval(id);
  }, []);

  if (!user) return null;

  const remainingSeconds = decoded?.payload.exp ? decoded.payload.exp - nowSec : 0;

  const handleRotate = async () => {
    setRotating(true);
    setFeedback(null);
    try {
      await rotateTokens();
      await loadSessions();
      setFeedback(
        'Rotação concluída! O Refresh Token anterior foi revogado no PostgreSQL e um novo par de tokens foi emitido.'
      );
    } catch (err) {
      if (err instanceof HttpError) {
        setFeedback(`Erro ao rotacionar: ${err.message}`);
      }
    } finally {
      setRotating(false);
    }
  };

  const handleCopyToken = async () => {
    if (!accessToken) return;
    await navigator.clipboard.writeText(accessToken);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleLogoutAll = async () => {
    await logoutAll();
  };

  return (
    <div className="dashboard">
      <header className="topbar">
        <div className="topbar-brand">
          <Shield size={20} />
          <div>
            <strong>AuthVault</strong>
            <span>Console JWT · PostgreSQL</span>
          </div>
        </div>

        <div className="topbar-actions">
          <button type="button" className="btn btn-secondary" onClick={logout}>
            <LogOut size={16} />
            <span>Sair desta sessão</span>
          </button>
          <button type="button" className="btn btn-danger" onClick={handleLogoutAll}>
            <Trash2 size={16} />
            <span>Encerrar todas</span>
          </button>
        </div>
      </header>

      {feedback && (
        <div className="alert alert-success" role="status">
          <RefreshCw size={16} />
          <span>{feedback}</span>
        </div>
      )}

      <div className="summary-grid">
        <article className="stat-card">
          <span className="stat-label">Usuário Autenticado</span>
          <h3>{user.name}</h3>
          <p className="mono">{user.email}</p>
          <span className={`badge ${user.role === 'ROLE_ADMIN' ? 'badge-admin' : 'badge-user'}`}>
            {user.role}
          </span>
        </article>

        <article className="stat-card">
          <span className="stat-label">Expiração do Access Token</span>
          <h3 className="mono countdown">
            <Clock size={20} />
            {formatCountdown(remainingSeconds)}
          </h3>
          <p>
            JTI atual: <code className="mono">{decoded?.payload.jti?.slice(0, 13) ?? '—'}…</code>
          </p>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={handleRotate}
            disabled={rotating}
          >
            <RefreshCw size={14} className={rotating ? 'spin' : ''} />
            <span>{rotating ? 'Rotacionando...' : 'Rotacionar Refresh Token'}</span>
          </button>
        </article>

        <article className="stat-card">
          <span className="stat-label">Sessões Ativas no Banco</span>
          <h3>{sessions.length}</h3>
          <p>Refresh tokens armazenados como hash SHA-256 na tabela <code>refresh_tokens</code>.</p>
          <span className="mono muted">
            Refresh atual: {refreshToken ? `${refreshToken.slice(0, 12)}…` : '—'}
          </span>
        </article>
      </div>

      <div className="content-grid">
        <section className="panel">
          <div className="panel-header">
            <div className="panel-title">
              <KeyRound size={18} />
              <h2>Inspetor do Access Token (JWT)</h2>
            </div>
            <button type="button" className="btn btn-sm btn-secondary" onClick={handleCopyToken}>
              {copied ? <Check size={14} /> : <Copy size={14} />}
              <span>{copied ? 'Copiado!' : 'Copiar Bearer'}</span>
            </button>
          </div>

          <div className="code-block-group">
            <div>
              <span className="code-label">Header</span>
              <pre>{JSON.stringify(decoded?.header ?? {}, null, 2)}</pre>
            </div>
            <div>
              <span className="code-label">Payload (Claims)</span>
              <pre>{JSON.stringify(decoded?.payload ?? {}, null, 2)}</pre>
            </div>
          </div>
        </section>

        <section className="panel">
          <div className="panel-header">
            <div className="panel-title">
              <Monitor size={18} />
              <h2>Sessões Ativas (Refresh Tokens)</h2>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              onClick={loadSessions}
              disabled={loadingSessions}
            >
              <RefreshCw size={14} className={loadingSessions ? 'spin' : ''} />
              <span>Atualizar</span>
            </button>
          </div>

          {loadingSessions ? (
            <p className="muted">Carregando sessões...</p>
          ) : sessions.length === 0 ? (
            <p className="muted">Nenhuma sessão ativa encontrada.</p>
          ) : (
            <ul className="session-list">
              {sessions.map((session) => (
                <li key={session.id} className="session-item">
                  <div className="session-main">
                    <strong>{session.userAgent}</strong>
                    <span className="mono muted">IP: {session.ipAddress}</span>
                  </div>
                  <div className="session-meta mono">
                    <span>Criada: {new Date(session.createdAt).toLocaleString('pt-BR')}</span>
                    <span>Expira: {new Date(session.expiresAt).toLocaleString('pt-BR')}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <AdminPanel currentUser={user} onSelfRoleChanged={refreshProfile} />
    </div>
  );
}
