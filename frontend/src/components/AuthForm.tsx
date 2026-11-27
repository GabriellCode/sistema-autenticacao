import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Eye,
  EyeOff,
  Lock,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { HttpError } from '../services/api';

type AuthMode = 'login' | 'register';

interface PendingChallenge {
  challengeId: string;
  email: string;
  name: string;
  expiresAtMs: number;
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
    { label: '8+ caracteres', ok: password.length >= 8 },
    { label: 'Maiúscula', ok: /[A-Z]/.test(password) },
    { label: 'Minúscula', ok: /[a-z]/.test(password) },
    { label: 'Número', ok: /\d/.test(password) },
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
        });
        setAdminCode('');
        setNowMs(Date.now());
      }
    } catch (err) {
      if (err instanceof HttpError) {
        setError(err.message);
        setFieldErrors(err.fieldErrors);
      } else {
        setError('Não foi possível conectar ao servidor.');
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
        setError('Erro ao validar o código.');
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
    <div className="auth-page">
      <div className="auth-container">
        <header className="auth-brand">
          <div className="brand-mark" aria-hidden="true">
            <Lock size={16} />
          </div>
          <div>
            <span className="brand-name">Sistema de Acesso</span>
            <span className="brand-env">Ambiente Local</span>
          </div>
        </header>

        <section className="auth-card">
          {pendingChallenge ? (
            <form onSubmit={handleVerifyCode} className="auth-form" noValidate>
              <div className="auth-heading">
                <h1>Verificação de acesso</h1>
                <p>
                  Solicite ao administrador o código de 6 dígitos gerado para{' '}
                  <strong>{pendingChallenge.email}</strong>.
                </p>
              </div>

              <div className="code-meta-bar">
                <span>{pendingChallenge.name}</span>
                <span className={`mono ${remainingSeconds === 0 ? 'text-danger' : ''}`}>
                  {remainingSeconds > 0 ? `Expira em ${formatTimer(remainingSeconds)}` : 'Expirado'}
                </span>
              </div>

              {error && (
                <div className="notice notice-error" role="alert">
                  <AlertCircle size={15} />
                  <span>{error}</span>
                </div>
              )}

              <div className="field">
                <label htmlFor="adminCode">Código de 6 dígitos</label>
                <input
                  id="adminCode"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  className="input code-input mono"
                  value={adminCode}
                  onChange={(e) => setAdminCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  autoFocus
                  required
                />
                {fieldErrors.code && <span className="field-error">{fieldErrors.code}</span>}
              </div>

              <button
                type="submit"
                className="btn btn-primary btn-full"
                disabled={submitting || adminCode.length !== 6 || remainingSeconds === 0}
              >
                {submitting ? 'Verificando...' : 'Confirmar e entrar'}
              </button>

              <button
                type="button"
                className="btn btn-ghost btn-full"
                onClick={handleBackToCredentials}
              >
                <ArrowLeft size={15} />
                <span>Voltar</span>
              </button>
            </form>
          ) : (
            <>
              <div className="auth-heading">
                <h1>{mode === 'login' ? 'Entrar na conta' : 'Criar nova conta'}</h1>
                <p>
                  {mode === 'login'
                    ? 'Informe suas credenciais para continuar.'
                    : 'Contas comuns precisam do código do administrador para concluir o acesso.'}
                </p>
              </div>

              <div className="segmented" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'login'}
                  className={`segmented-btn ${mode === 'login' ? 'active' : ''}`}
                  onClick={() => switchMode('login')}
                >
                  Entrar
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'register'}
                  className={`segmented-btn ${mode === 'register' ? 'active' : ''}`}
                  onClick={() => switchMode('register')}
                >
                  Criar conta
                </button>
              </div>

              <form onSubmit={handleSubmit} className="auth-form" noValidate>
                {error && (
                  <div className="notice notice-error" role="alert">
                    <AlertCircle size={15} />
                    <span>{error}</span>
                  </div>
                )}

                {mode === 'register' && (
                  <div className="field">
                    <label htmlFor="name">Nome</label>
                    <input
                      id="name"
                      type="text"
                      className="input"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Seu nome completo"
                      autoComplete="name"
                      required
                    />
                    {fieldErrors.name && <span className="field-error">{fieldErrors.name}</span>}
                  </div>
                )}

                <div className="field">
                  <label htmlFor="email">E-mail</label>
                  <input
                    id="email"
                    type="email"
                    className="input"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="nome@empresa.com"
                    autoComplete="email"
                    required
                  />
                  {fieldErrors.email && <span className="field-error">{fieldErrors.email}</span>}
                </div>

                <div className="field">
                  <label htmlFor="password">Senha</label>
                  <div className="password-wrap">
                    <input
                      id="password"
                      type={showPassword ? 'text' : 'password'}
                      className="input input-with-action"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                      required
                    />
                    <button
                      type="button"
                      className="input-action"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                    >
                      {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                  {fieldErrors.password && (
                    <span className="field-error">{fieldErrors.password}</span>
                  )}
                </div>

                {mode === 'register' && (
                  <div className="password-hints" aria-label="Requisitos da senha">
                    {passwordChecks.map((rule) => (
                      <span key={rule.label} className={`hint-chip ${rule.ok ? 'ok' : ''}`}>
                        {rule.ok && <Check size={12} />}
                        {rule.label}
                      </span>
                    ))}
                  </div>
                )}

                <button type="submit" className="btn btn-primary btn-full" disabled={submitting}>
                  {submitting
                    ? 'Aguarde...'
                    : mode === 'login'
                      ? 'Continuar'
                      : 'Cadastrar'}
                </button>
              </form>
            </>
          )}
        </section>

        {!pendingChallenge && mode === 'login' && (
          <footer className="auth-footer">
            <span>Acesso administrativo padrão:</span>
            <button type="button" className="link-btn" onClick={fillDemoAdmin}>
              preencher admin@authsystem.local
            </button>
          </footer>
        )}
      </div>
    </div>
  );
}
