import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Lock,
  LogOut,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { authApi, decodeJwt, HttpError } from '../services/api';
import type { SessionInfo } from '../types/auth';
import { AdminPanel } from './AdminPanel';

type WorkspaceTab = 'overview' | 'admin';

function formatCountdown(seconds: number): string {
  if (seconds <= 0) return '00:00';
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function Dashboard() {
  const { user, accessToken, refreshToken, rotateTokens, logout, logoutAll, refreshProfile } =
    useAuth();
  const [activeTab, setActiveTab] = useState<WorkspaceTab>(() =>
    user?.role === 'ROLE_ADMIN' ? 'admin' : 'overview'
  );
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [pendingCodeCount, setPendingCodeCount] = useState(0);
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [rotating, setRotating] = useState(false);
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

  const decoded = useMemo(() => (accessToken ? decodeJwt(accessToken) : null), [accessToken]);
  const isAdmin = user?.role === 'ROLE_ADMIN';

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

  useEffect(() => {
    if (!isAdmin) {
      setPendingCodeCount(0);
      return;
    }
    const fetchCount = async () => {
      try {
        const list = await authApi.listPendingLoginCodes();
        setPendingCodeCount(list.length);
      } catch {
        // ignore polling error
      }
    };
    void fetchCount();
    const id = window.setInterval(() => void fetchCount(), 5000);
    return () => window.clearInterval(id);
  }, [isAdmin]);

  if (!user) return null;

  const remainingSeconds = decoded?.payload.exp ? decoded.payload.exp - nowSec : 0;

  const handleRotate = async () => {
    setRotating(true);
    setFeedback(null);
    try {
      await rotateTokens();
      await loadSessions();
      setFeedback('Token renovado. O refresh token anterior foi revogado.');
    } catch (err) {
      if (err instanceof HttpError) {
        setFeedback(`Erro ao renovar: ${err.message}`);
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

  return (
    <div className="shell">
      <header className="navbar">
        <div className="navbar-inner">
          <div className="navbar-left">
            <div className="brand-mark" aria-hidden="true">
              <Lock size={15} />
            </div>
            <span className="brand-name">Sistema de Acesso</span>
            <nav className="nav-tabs" aria-label="Navegação principal">
              <button
                type="button"
                className={`nav-tab ${activeTab === 'admin' ? 'active' : ''}`}
                onClick={() => setActiveTab('admin')}
              >
                {isAdmin ? 'Administração' : 'Permissões'}
                {isAdmin && pendingCodeCount > 0 && (
                  <span className="count-dot">{pendingCodeCount}</span>
                )}
              </button>
              <button
                type="button"
                className={`nav-tab ${activeTab === 'overview' ? 'active' : ''}`}
                onClick={() => setActiveTab('overview')}
              >
                Sessão e JWT
              </button>
            </nav>
          </div>

          <div className="navbar-right">
            <div className="user-pill">
              <span className="user-pill-name">{user.name}</span>
              <span className={`tag ${isAdmin ? 'tag-admin' : 'tag-default'}`}>
                {isAdmin ? 'Admin' : 'Usuário'}
              </span>
            </div>
            <button type="button" className="btn btn-sm btn-secondary" onClick={logout}>
              <LogOut size={14} />
              <span>Sair</span>
            </button>
          </div>
        </div>
      </header>

      <div className="workspace">
        {feedback && (
          <div className="notice notice-info" role="status">
            <span>{feedback}</span>
          </div>
        )}

        {activeTab === 'admin' ? (
          <AdminPanel
            currentUser={user}
            onSelfRoleChanged={refreshProfile}
            onPendingCodesCountChange={setPendingCodeCount}
          />
        ) : (
          <div className="stack-lg">
            <div className="page-head">
              <div>
                <h1>Sessão e Token JWT</h1>
                <p className="muted">
                  Detalhes da autenticação atual, validade do Access Token e dispositivos ativos.
                </p>
              </div>
              <div className="head-actions">
                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  onClick={handleRotate}
                  disabled={rotating}
                >
                  <RefreshCw size={14} className={rotating ? 'spin' : ''} />
                  <span>{rotating ? 'Renovando...' : 'Renovar token'}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-danger-outline"
                  onClick={() => void logoutAll()}
                >
                  Encerrar todas as sessões
                </button>
              </div>
            </div>

            <div className="kpi-row">
              <div className="kpi-card">
                <span className="kpi-label">Conta</span>
                <strong className="kpi-value">{user.email}</strong>
                <span className="kpi-sub">Perfil: {user.role}</span>
              </div>

              <div className="kpi-card">
                <span className="kpi-label">Validade do Access Token</span>
                <strong className="kpi-value mono">{formatCountdown(remainingSeconds)}</strong>
                <span className="kpi-sub mono">
                  JTI: {decoded?.payload.jti?.slice(0, 13) ?? '—'}…
                </span>
              </div>

              <div className="kpi-card">
                <span className="kpi-label">Sessões ativas</span>
                <strong className="kpi-value">{sessions.length}</strong>
                <span className="kpi-sub mono">
                  Refresh: {refreshToken ? `${refreshToken.slice(0, 12)}…` : '—'}
                </span>
              </div>
            </div>

            <div className="two-col">
              <section className="card">
                <div className="card-header">
                  <h2>Payload do Access Token</h2>
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    onClick={handleCopyToken}
                  >
                    {copied ? <Check size={14} /> : <Copy size={14} />}
                    <span>{copied ? 'Copiado' : 'Copiar token'}</span>
                  </button>
                </div>

                <div className="card-body stack-md">
                  <div>
                    <span className="label-small">Header</span>
                    <pre className="code-box">{JSON.stringify(decoded?.header ?? {}, null, 2)}</pre>
                  </div>
                  <div>
                    <span className="label-small">Claims</span>
                    <pre className="code-box">{JSON.stringify(decoded?.payload ?? {}, null, 2)}</pre>
                  </div>
                </div>
              </section>

              <section className="card">
                <div className="card-header">
                  <h2>Dispositivos conectados</h2>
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

                <div className="card-body">
                  {loadingSessions ? (
                    <p className="muted">Carregando...</p>
                  ) : sessions.length === 0 ? (
                    <p className="muted">Nenhuma sessão ativa.</p>
                  ) : (
                    <ul className="session-list">
                      {sessions.map((session) => (
                        <li key={session.id} className="session-row">
                          <div className="session-ua">{session.userAgent}</div>
                          <div className="session-details mono">
                            <span>IP {session.ipAddress}</span>
                            <span>Criada {new Date(session.createdAt).toLocaleString('pt-BR')}</span>
                            <span>Expira {new Date(session.expiresAt).toLocaleString('pt-BR')}</span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </section>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
