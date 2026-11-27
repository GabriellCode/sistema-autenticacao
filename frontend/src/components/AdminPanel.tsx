import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import { authApi, HttpError } from '../services/api';
import type { LoginApprovalCode, Role, User } from '../types/auth';

interface AdminPanelProps {
  currentUser: User;
  onSelfRoleChanged: () => Promise<void>;
}

export function AdminPanel({ currentUser, onSelfRoleChanged }: AdminPanelProps) {
  const [users, setUsers] = useState<User[]>([]);
  const [pendingCodes, setPendingCodes] = useState<LoginApprovalCode[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingCodes, setLoadingCodes] = useState(false);
  const [copiedCodeId, setCopiedCodeId] = useState<string | null>(null);
  const [rbacMessage, setRbacMessage] = useState<{ type: 'info' | 'error'; text: string } | null>(
    null
  );
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  // Formulário de criação de novo usuário pelo Admin
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<Role>('ROLE_USER');
  const [creatingUser, setCreatingUser] = useState(false);
  const [createErrors, setCreateErrors] = useState<Record<string, string>>({});

  const isAdmin = currentUser.role === 'ROLE_ADMIN';

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const list = await authApi.listUsers();
      setUsers(list);
    } catch (err) {
      if (err instanceof HttpError) {
        setRbacMessage({
          type: 'error',
          text: `HTTP ${err.status}: ${err.message}`,
        });
      } else {
        setRbacMessage({ type: 'error', text: 'Falha ao consultar /api/admin/users.' });
      }
    } finally {
      setLoading(false);
    }
  }, []);

  const loadPendingCodes = useCallback(async (silent = false) => {
    if (!silent) setLoadingCodes(true);
    try {
      const list = await authApi.listPendingLoginCodes();
      setPendingCodes(list);
    } catch {
      // Silencia erros de polling para não poluir a tela
    } finally {
      if (!silent) setLoadingCodes(false);
    }
  }, []);

  useEffect(() => {
    if (!isAdmin) return;
    void loadUsers();
    void loadPendingCodes();
    const timer = window.setInterval(() => {
      void loadPendingCodes(true);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [isAdmin, loadUsers, loadPendingCodes]);

  const handleCreateUser = async (event: FormEvent) => {
    event.preventDefault();
    setCreatingUser(true);
    setCreateErrors({});
    setRbacMessage(null);

    try {
      const created = await authApi.createUserByAdmin(newName, newEmail, newPassword, newRole);
      setUsers((prev) => [created, ...prev]);
      setNewName('');
      setNewEmail('');
      setNewPassword('');
      setNewRole('ROLE_USER');
      setRbacMessage({
        type: 'info',
        text: `Usuário ${created.name} (${created.email}) adicionado com sucesso como ${created.role}.`,
      });
    } catch (err) {
      if (err instanceof HttpError) {
        setRbacMessage({ type: 'error', text: err.message });
        setCreateErrors(err.fieldErrors);
      } else {
        setRbacMessage({ type: 'error', text: 'Não foi possível criar o usuário.' });
      }
    } finally {
      setCreatingUser(false);
    }
  };

  const toggleRole = async (target: User) => {
    const nextRole: Role = target.role === 'ROLE_ADMIN' ? 'ROLE_USER' : 'ROLE_ADMIN';
    setUpdatingId(target.id);
    setRbacMessage(null);
    try {
      const updated = await authApi.updateUserRole(target.id, nextRole);
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
      setRbacMessage({
        type: 'info',
        text: `Permissão de ${updated.email} alterada para ${updated.role}.`,
      });
      if (updated.id === currentUser.id) {
        await onSelfRoleChanged();
      }
    } catch (err) {
      if (err instanceof HttpError) {
        setRbacMessage({ type: 'error', text: `HTTP ${err.status}: ${err.message}` });
      }
    } finally {
      setUpdatingId(null);
    }
  };

  const handleCopyCode = async (item: LoginApprovalCode) => {
    await navigator.clipboard.writeText(item.code);
    setCopiedCodeId(item.id);
    window.setTimeout(() => setCopiedCodeId(null), 1800);
  };

  const handleRevokeCode = async (codeId: string) => {
    try {
      await authApi.revokeLoginCode(codeId);
      setPendingCodes((prev) => prev.filter((c) => c.id !== codeId));
      setRbacMessage({ type: 'info', text: 'Código de aprovação revogado.' });
    } catch (err) {
      if (err instanceof HttpError) {
        setRbacMessage({ type: 'error', text: err.message });
      }
    }
  };

  return (
    <div className="admin-stack">
      {isAdmin && (
        <section className="panel panel-highlight">
          <div className="panel-header">
            <div className="panel-title">
              <KeyRound size={18} />
              <h2>Códigos de Aprovação de Login (Pendentes)</h2>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              onClick={() => void loadPendingCodes()}
              disabled={loadingCodes}
            >
              <RefreshCw size={14} className={loadingCodes ? 'spin' : ''} />
              <span>Atualizar ({pendingCodes.length})</span>
            </button>
          </div>

          <p className="muted" style={{ margin: 0, fontSize: '0.86rem' }}>
            Sempre que um usuário não-admin tentar entrar, o código de 6 dígitos aparecerá aqui
            automaticamente (atualização a cada 5s). Informe o código ao usuário para liberar o
            acesso.
          </p>

          {pendingCodes.length === 0 ? (
            <div className="empty-state">
              Nenhum login pendente aguardando código no momento.
            </div>
          ) : (
            <div className="codes-grid">
              {pendingCodes.map((item) => (
                <article key={item.id} className="code-card">
                  <div className="code-card-top">
                    <div>
                      <strong>{item.userName}</strong>
                      <div className="mono muted" style={{ fontSize: '0.8rem' }}>
                        {item.userEmail}
                      </div>
                    </div>
                    <span className="approval-code-pill mono">{item.code}</span>
                  </div>

                  <div className="session-meta mono">
                    <span>IP: {item.ipAddress}</span>
                    <span>Expira: {new Date(item.expiresAt).toLocaleTimeString('pt-BR')}</span>
                    <span>Tentativas: {item.attempts}/5</span>
                  </div>

                  <div className="code-card-actions">
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={() => void handleCopyCode(item)}
                    >
                      {copiedCodeId === item.id ? <Check size={14} /> : <Copy size={14} />}
                      <span>{copiedCodeId === item.id ? 'Copiado!' : 'Copiar código'}</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-danger"
                      onClick={() => void handleRevokeCode(item.id)}
                    >
                      <XCircle size={14} />
                      <span>Revogar</span>
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      <section className="panel">
        <div className="panel-header">
          <div className="panel-title">
            <Users size={18} />
            <h2>Gestão de Usuários & RBAC (/api/admin/users)</h2>
          </div>
          <span className={`badge ${isAdmin ? 'badge-admin' : 'badge-user'}`}>
            {isAdmin ? 'Acesso liberado' : 'Restrito a ROLE_ADMIN'}
          </span>
        </div>

        {rbacMessage && (
          <div
            className={`alert ${rbacMessage.type === 'error' ? 'alert-error' : 'alert-success'}`}
            role="status"
          >
            {rbacMessage.type === 'error' ? <ShieldAlert size={16} /> : <ShieldCheck size={16} />}
            <span>{rbacMessage.text}</span>
          </div>
        )}

        {!isAdmin ? (
          <div className="rbac-demo">
            <p>
              Sua conta possui a role <code>ROLE_USER</code>. Você pode testar a proteção do Spring
              Security disparando uma chamada real para <code>GET /api/admin/users</code>:
            </p>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={loadUsers}
              disabled={loading}
            >
              {loading ? 'Testando...' : 'Testar acesso à rota Admin (esperado: 403)'}
            </button>
          </div>
        ) : (
          <>
            <form
              onSubmit={handleCreateUser}
              className="create-user-form"
              autoComplete="off"
              noValidate
            >
              <div className="create-user-title">
                <UserPlus size={16} />
                <strong>Adicionar Novo Usuário</strong>
              </div>

              <div className="create-user-grid">
                <div className="field">
                  <label htmlFor="admin-new-name">Nome</label>
                  <input
                    id="admin-new-name"
                    name="new-user-name"
                    type="text"
                    className="plain-input"
                    placeholder="Nome completo"
                    autoComplete="off"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    required
                  />
                  {createErrors.name && <span className="field-error">{createErrors.name}</span>}
                </div>

                <div className="field">
                  <label htmlFor="admin-new-email">E-mail</label>
                  <input
                    id="admin-new-email"
                    name="new-user-email"
                    type="email"
                    className="plain-input"
                    placeholder="usuario@empresa.com"
                    autoComplete="off"
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    required
                  />
                  {createErrors.email && <span className="field-error">{createErrors.email}</span>}
                </div>

                <div className="field">
                  <label htmlFor="admin-new-password">Senha inicial</label>
                  <input
                    id="admin-new-password"
                    name="new-user-password"
                    type="password"
                    className="plain-input"
                    placeholder="Min. 8 chars (A, a, 1)"
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    required
                  />
                  {createErrors.password && (
                    <span className="field-error">{createErrors.password}</span>
                  )}
                </div>

                <div className="field">
                  <label htmlFor="admin-new-role">Perfil (Role)</label>
                  <select
                    id="admin-new-role"
                    className="plain-input"
                    value={newRole}
                    onChange={(e) => setNewRole(e.target.value as Role)}
                  >
                    <option value="ROLE_USER">ROLE_USER (exige código no login)</option>
                    <option value="ROLE_ADMIN">ROLE_ADMIN (entra direto)</option>
                  </select>
                </div>
              </div>

              <div>
                <button type="submit" className="btn btn-primary btn-sm" disabled={creatingUser}>
                  <UserPlus size={15} />
                  <span>{creatingUser ? 'Adicionando...' : 'Adicionar Usuário'}</span>
                </button>
              </div>
            </form>

            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Usuário</th>
                    <th>E-mail</th>
                    <th>Role</th>
                    <th>Criado em</th>
                    <th>Ação</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td>
                        <strong>{u.name}</strong>
                        {u.id === currentUser.id && <span className="pill-self">você</span>}
                      </td>
                      <td className="mono">{u.email}</td>
                      <td>
                        <span
                          className={`badge ${
                            u.role === 'ROLE_ADMIN' ? 'badge-admin' : 'badge-user'
                          }`}
                        >
                          {u.role}
                        </span>
                      </td>
                      <td className="mono">{new Date(u.createdAt).toLocaleString('pt-BR')}</td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-sm btn-secondary"
                          disabled={updatingId === u.id}
                          onClick={() => toggleRole(u)}
                        >
                          {updatingId === u.id
                            ? 'Salvando...'
                            : u.role === 'ROLE_ADMIN'
                              ? 'Rebaixar p/ USER'
                              : 'Promover p/ ADMIN'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
