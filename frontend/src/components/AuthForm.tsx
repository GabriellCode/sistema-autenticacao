import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { HttpError } from '../services/api';

type AuthMode = 'login' | 'register';

interface PendingChallenge {
  challengeId: string;
  email: string;
  name: string;
  expiresAtMs: number;
  message: string;
}

function formatTimer(seconds: number): string {
  if (seconds <= 0) return '00:00';
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function AuthForm() {
  const { login, register, verifyLoginCode } = useAuth();
  const [mode, setMode] = useState<AuthMode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const [pendingChallenge, setPendingChallenge] = useState<PendingChallenge | null>(null);
  const [adminCode, setAdminCode] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!pendingChallenge) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [pendingChallenge]);

  const remainingSeconds = pendingChallenge
    ? Math.max(0, Math.floor((pendingChallenge.expiresAtMs - nowMs) / 1000))
    : 0;

  const passwordChecks = [
    { label: 'Mínimo 8 caracteres', ok: password.length >= 8 },
    { label: '1 letra maiúscula', ok: /[A-Z]/.test(password) },
    { label: '1 letra minúscula', ok: /[a-z]/.test(password) },
    { label: '1 número', ok: /\d/.test(password) },
  ];

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setPendingChallenge(null);
    setAdminCode('');
    setError(null);
    setFieldErrors({});
  };

  const fillDemoAdmin = () => {
    setMode('login');
    setPendingChallenge(null);
    setEmail('admin@authsystem.local');
    setPassword('Admin123!');
    setError(null);
    setFieldErrors({});
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    setFieldErrors({});

    try {
      const result =
        mode === 'login' ? await login(email, password) : await register(name, email, password);

      if (result.requiresAdminCode && result.challengeId) {
        const ttlSec = result.codeExpiresIn ?? 300;
        setPendingChallenge({
          challengeId: result.challengeId,
          email: result.user.email,
          name: result.user.name,
          expiresAtMs: Date.now() + ttlSec * 1000,
          message: result.message,
        });
        setAdminCode('');
        setNowMs(Date.now());
      }
    } catch (err) {
      if (err instanceof HttpError) {
        setError(err.message);
        setFieldErrors(err.fieldErrors);
      } else {
        setError('Não foi possível conectar ao servidor de autenticação.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyCode = async (event: FormEvent) => {
    event.preventDefault();
    if (!pendingChallenge) return;

    setSubmitting(true);
    setError(null);
    setFieldErrors({});

    try {
      await verifyLoginCode(pendingChallenge.challengeId, adminCode.trim());
    } catch (err) {
      if (err instanceof HttpError) {
        setError(err.message);
        setFieldErrors(err.fieldErrors);
      } else {
        setError('Erro ao validar o código de aprovação.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleBackToCredentials = () => {
    setPendingChallenge(null);
    setAdminCode('');
    setError(null);
    setFieldErrors({});
  };

  return (
    <div className="auth-layout">
      <section className="auth-hero">
        <div className="brand-badge">
          <ShieldCheck size={18} />
          <span>AuthVault · Spring Security + PostgreSQL</span>
        </div>

        <h1>Autenticação JWT completa com aprovação por código do administrador.</h1>
        <p className="hero-subtitle">
          Access Token stateless assinado com HS256, Refresh Token opaco com hash SHA-256 no
          PostgreSQL e dupla verificação com código de 6 dígitos entregue exclusivamente ao
          administrador para todos os logins não-admin.
        </p>

        <div className="feature-grid">
          <div className="feature-item">
            <KeyRound size={18} />
            <div>
              <strong>Código de Aprovação do Admin</strong>
              <p>
                Usuários comuns recebem um desafio de login cujo código de 6 dígitos aparece apenas
                no painel do administrador.
              </p>
            </div>
          </div>
          <div className="feature-item">
            <Lock size={18} />
            <div>
              <strong>Rotação de Refresh Token + BCrypt</strong>
              <p>Renovação segura com proteção contra replay attack e senhas com BCrypt 12 rounds.</p>
            </div>
          </div>
          <div className="feature-item">
            <ShieldCheck size={18} />
            <div>
              <strong>Gestão de Usuários e RBAC</strong>
              <p>
                Administradores entram direto, adicionam novos usuários, gerenciam roles e revogam
                códigos pendentes.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="auth-card">
        {pendingChallenge ? (
          <form onSubmit={handleVerifyCode} className="auth-form" noValidate>
            <div className="challenge-header">
              <div className="brand-badge" style={{ marginBottom: 10 }}>
                <KeyRound size={16} />
                <span>Aprovação do Administrador Necessária</span>
              </div>
              <h2>Digite o código de 6 dígitos</h2>
              <p className="muted">
                Solicitação criada para <strong>{pendingChallenge.name}</strong> (
                <span className="mono">{pendingChallenge.email}</span>). Peça o código ao
                administrador no painel dele.
              </p>
            </div>

            <div className="alert alert-success">
              <Clock size={16} />
              <span>
                {remainingSeconds > 0
                  ? `Código válido por ${formatTimer(remainingSeconds)}`
                  : 'Código expirado. Volte e faça login novamente.'}
              </span>
            </div>

            {error && (
              <div className="alert alert-error" role="alert">
                <AlertCircle size={18} />
                <span>{error}</span>
              </div>
            )}

            <div className="field">
              <label htmlFor="adminCode">Código fornecido pelo administrador</label>
              <input
                id="adminCode"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                className="code-input mono"
                value={adminCode}
                onChange={(e) => setAdminCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="000000"
                required
              />
              {fieldErrors.code && <span className="field-error">{fieldErrors.code}</span>}
            </div>

            <button
              type="submit"
              className="btn btn-primary btn-full"
              disabled={submitting || adminCode.length !== 6 || remainingSeconds === 0}
            >
              {submitting ? 'Validando código...' : 'Confirmar código e entrar'}
            </button>

            <button
              type="button"
              className="btn btn-secondary btn-full"
              onClick={handleBackToCredentials}
            >
              <ArrowLeft size={16} />
              <span>Voltar / Solicitar novo código</span>
            </button>
          </form>
        ) : (
          <>
            <div className="tab-bar" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                className={`tab-btn ${mode === 'login' ? 'active' : ''}`}
                onClick={() => switchMode('login')}
              >
                Entrar
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'register'}
                className={`tab-btn ${mode === 'register' ? 'active' : ''}`}
                onClick={() => switchMode('register')}
              >
                Criar conta
              </button>
            </div>

            <form onSubmit={handleSubmit} className="auth-form" noValidate>
              {error && (
                <div className="alert alert-error" role="alert">
                  <AlertCircle size={18} />
                  <span>{error}</span>
                </div>
              )}

              {mode === 'register' && (
                <div className="field">
                  <label htmlFor="name">Nome completo</label>
                  <div className="input-wrap">
                    <UserIcon size={16} className="input-icon" />
                    <input
                      id="name"
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Ex.: Ana Souza"
                      autoComplete="name"
                      required
                    />
                  </div>
                  {fieldErrors.name && <span className="field-error">{fieldErrors.name}</span>}
                </div>
              )}

              <div className="field">
                <label htmlFor="email">E-mail</label>
                <div className="input-wrap">
                  <Mail size={16} className="input-icon" />
                  <input
                    id="email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="voce@exemplo.com"
                    autoComplete="email"
                    required
                  />
                </div>
                {fieldErrors.email && <span className="field-error">{fieldErrors.email}</span>}
              </div>

              <div className="field">
                <label htmlFor="password">Senha</label>
                <div className="input-wrap">
                  <Lock size={16} className="input-icon" />
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Digite sua senha"
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    required
                  />
                  <button
                    type="button"
                    className="icon-toggle"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
                {fieldErrors.password && <span className="field-error">{fieldErrors.password}</span>}
              </div>

              {mode === 'register' && (
                <ul className="password-rules" aria-label="Requisitos da senha">
                  {passwordChecks.map((rule) => (
                    <li key={rule.label} className={rule.ok ? 'met' : ''}>
                      <CheckCircle2 size={14} />
                      <span>{rule.label}</span>
                    </li>
                  ))}
                </ul>
              )}

              <button type="submit" className="btn btn-primary btn-full" disabled={submitting}>
                {submitting
                  ? 'Processando...'
                  : mode === 'login'
                    ? 'Continuar'
                    : 'Cadastrar e solicitar código ao Admin'}
              </button>

              {mode === 'login' && (
                <div className="demo-box">
                  <span>Login de administrador entra direto sem código:</span>
                  <button type="button" className="btn-link" onClick={fillDemoAdmin}>
                    Preencher conta Admin padrão
                  </button>
                </div>
              )}
            </form>
          </>
        )}
      </section>
    </div>
  );
}
