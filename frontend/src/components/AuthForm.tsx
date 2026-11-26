import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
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

export function AuthForm() {
  const { login, register } = useAuth();
  const [mode, setMode] = useState<AuthMode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const passwordChecks = [
    { label: 'Mínimo 8 caracteres', ok: password.length >= 8 },
    { label: '1 letra maiúscula', ok: /[A-Z]/.test(password) },
    { label: '1 letra minúscula', ok: /[a-z]/.test(password) },
    { label: '1 número', ok: /\d/.test(password) },
  ];

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setError(null);
    setFieldErrors({});
  };

  const fillDemoAdmin = () => {
    setMode('login');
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
      if (mode === 'login') {
        await login(email, password);
      } else {
        await register(name, email, password);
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

  return (
    <div className="auth-layout">
      <section className="auth-hero">
        <div className="brand-badge">
          <ShieldCheck size={18} />
          <span>AuthVault · Spring Security + PostgreSQL</span>
        </div>

        <h1>Autenticação JWT completa com rotação segura de sessões.</h1>
        <p className="hero-subtitle">
          Access Token stateless assinado com HS256, Refresh Token opaco com hash SHA-256 no
          PostgreSQL, detecção automática de reutilização e controle de acesso por roles (RBAC).
        </p>

        <div className="feature-grid">
          <div className="feature-item">
            <KeyRound size={18} />
            <div>
              <strong>Rotação de Refresh Token</strong>
              <p>Cada renovação invalida o token anterior e bloqueia replay attacks.</p>
            </div>
          </div>
          <div className="feature-item">
            <Lock size={18} />
            <div>
              <strong>Senhas com BCrypt (12 rounds)</strong>
              <p>Validação forte no backend e hashes nunca expostos nas respostas.</p>
            </div>
          </div>
          <div className="feature-item">
            <ShieldCheck size={18} />
            <div>
              <strong>RBAC pronto para uso</strong>
              <p>Separação de rotas autenticadas e painel exclusivo para ROLE_ADMIN.</p>
            </div>
          </div>
        </div>
      </section>

      <section className="auth-card">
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
                ? 'Entrar com JWT'
                : 'Cadastrar e gerar tokens'}
          </button>

          {mode === 'login' && (
            <div className="demo-box">
              <span>Quer testar as rotas de administrador?</span>
              <button type="button" className="btn-link" onClick={fillDemoAdmin}>
                Preencher conta Admin padrão
              </button>
            </div>
          )}
        </form>
      </section>
    </div>
  );
}
