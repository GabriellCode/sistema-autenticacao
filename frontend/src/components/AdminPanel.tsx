import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Plus,
  RefreshCw,
  X,
} from 'lucide-react';
import { authApi, HttpError } from '../services/api';
import type { LoginApprovalCode, Role, User } from '../types/auth';

interface AdminPanelProps {
  currentUser: User;
  onSelfRoleChanged: () => Promise<void>;
  onPendingCodesCountChange?: (count: number) => void;
}

export function AdminPanel({
  currentUser,
  onSelfRoleChanged,
  onPendingCodesCountChange,
}: AdminPanelProps) {
  const [users, setUsers] = useState<User[]>([]);
  const [pendingCodes, setPendingCodes] = useState<LoginApprovalCode[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingCodes, setLoadingCodes] = useState(false);
  const [copiedCodeId, setCopiedCodeId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<{ type: 'info' | 'error'; text: string } | null>(
    null
  );
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);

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
        setStatusMessage({
          type: 'error',
          text: `HTTP ${err.status}: ${err.message}`,
        });
      } else {
        setStatusMessage({ type: 'error', text: 'Falha ao consultar usuários.' });
      }
    } finally {
      setLoading(false);
    }
  }, []);

  const loadPendingCodes = useCallback(
    async (silent = false) => {
      if (!silent) setLoadingCodes(true);
      try {
        const list = await authApi.listPendingLoginCodes();
        setPendingCodes(list);
        onPendingCodesCountChange?.(list.length);
      } catch {
        // Silencia erros de polling
      } finally {
        if (!silent) setLoadingCodes(false);
      }
    },
    [onPendingCodesCountChange]
  );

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
    setStatusMessage(null);

    try {
      const created = await authApi.createUserByAdmin(newName, newEmail, newPassword, newRole);
      setUsers((prev) => [created, ...prev]);
      setNewName('');
      setNewEmail('');
      setNewPassword('');
      setNewRole('ROLE_USER');
      setShowCreateForm(false);
      setStatusMessage({
        type: 'info',
        text: `Usuário ${created.name} (${created.email}) adicionado.`,
      });
    } catch (err) {
      if (err instanceof HttpError) {
        setStatusMessage({ type: 'error', text: err.message });
        setCreateErrors(err.fieldErrors);
      } else {
        setStatusMessage({ type: 'error', text: 'Não foi possível criar o usuário.' });
      }
    } finally {
      setCreatingUser(false);
    }
  };

  const toggleRole = async (target: User) => {
    const nextRole: Role = target.role === 'ROLE_ADMIN' ? 'ROLE_USER' : 'ROLE_ADMIN';
    setUpdatingId(target.id);
    setStatusMessage(null);
    try {
      const updated = await authApi.updateUserRole(target.id, nextRole);
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
      setStatusMessage({
        type: 'info',
        text: `Perfil de ${updated.email} alterado para ${updated.role}.`,
      });
      if (updated.id === currentUser.id) {
        await onSelfRoleChanged();
      }
    } catch (err) {
      if (err instanceof HttpError) {
        setStatusMessage({ type: 'error', text: `HTTP ${err.status}: ${err.message}` });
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
      setPendingCodes((prev) => {
        const next = prev.filter((c) => c.id !== codeId);
        onPendingCodesCountChange?.(next.length);
        return next;
      });
      setStatusMessage({ type: 'info', text: 'Código revogado.' });
    } catch (err) {
      if (err instanceof HttpError) {
        setStatusMessage({ type: 'error', text: err.message });
      }
    }
  };

  if (!isAdmin) {
    return (
      <div className="stack-lg">
        <div className="page-head">
          <div>
            <h1>Permissões da conta</h1>
            <p className="muted">
              Sua conta está configurada como <code>ROLE_USER</code> e não possui acesso
              administrativo.
            </p>
          </div>
        </div>

        {statusMessage && (
          <div
            className={`notice ${statusMessage.type === 'error' ? 'notice-error' : 'notice-info'}`}
            role="status"
          >
            <AlertCircle size={15} />
            <span>{statusMessage.text}</span>
          </div>
        )}

        <section className="card">
          <div className="card-header">
            <h2>Teste de restrição de rota</h2>
          </div>
          <div className="card-body">
            <p className="muted" style={{ marginTop: 0 }}>
              Clique abaixo para fazer uma chamada real para <code>GET /api/admin/users</code> e
              confirmar o retorno <code>403 Forbidden</code>.
            </p>
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              onClick={loadUsers}
              disabled={loading}
            >
              {loading ? 'Consultando...' : 'Testar /api/admin/users'}
            </button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="stack-lg">
      <div className="page-head">
        <div>
          <h1>Administração</h1>
          <p className="muted">
            Aprove logins pendentes com código de 6 dígitos e gerencie os usuários cadastrados.
          </p>
        </div>
        <div className="head-actions">
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => {
              setShowCreateForm((prev) => !prev);
              setCreateErrors({});
            }}
          >
            {showCreateForm ? <X size={14} /> : <Plus size={14} />}
            <span>{showCreateForm ? 'Fechar formulário' : 'Novo usuário'}</span>
          </button>
        </div>
      </div>

      {statusMessage && (
        <div
          className={`notice ${statusMessage.type === 'error' ? 'notice-error' : 'notice-info'}`}
          role="status"
        >
          {statusMessage.type === 'error' && <AlertCircle size={15} />}
          <span>{statusMessage.text}</span>
        </div>
      )}

      {showCreateForm && (
        <section className="card">
          <div className="card-header">
            <h2>Adicionar novo usuário</h2>
          </div>
          <form
            onSubmit={handleCreateUser}
            className="card-body stack-md"
            autoComplete="off"
            noValidate
          >
            <div className="form-grid-4">
              <div className="field">
                <label htmlFor="admin-new-name">Nome</label>
                <input
                  id="admin-new-name"
                  name="new-user-name"
                  type="text"
                  className="input"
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
                  className="input"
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
                  className="input"
                  placeholder="Mín. 8 chars (A, a, 1)"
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
                <label htmlFor="admin-new-role">Perfil</label>
                <select
                  id="admin-new-role"
                  className="input"
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as Role)}
                >
                  <option value="ROLE_USER">Usuário (exige código)</option>
                  <option value="ROLE_ADMIN">Admin (acesso direto)</option>
                </select>
              </div>
            </div>

            <div className="form-actions">
              <button type="submit" className="btn btn-sm btn-primary" disabled={creatingUser}>
                {creatingUser ? 'Salvando...' : 'Salvar usuário'}
              </button>
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                onClick={() => setShowCreateForm(false)}
              >
                Cancelar
              </button>
            </div>
          </form>
        </section>
      )}

      <section className="card">
        <div className="card-header">
          <div className="header-with-meta">
            <h2>Códigos de aprovação pendentes</h2>
            <span className="meta-count">{pendingCodes.length}</span>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            onClick={() => void loadPendingCodes()}
            disabled={loadingCodes}
          >
            <RefreshCw size={14} className={loadingCodes ? 'spin' : ''} />
            <span>Atualizar</span>
          </button>
        </div>

        <div className="card-body">
          {pendingCodes.length === 0 ? (
            <p className="empty-copy">
              Nenhum login aguardando código no momento. A lista atualiza automaticamente a cada 5
              segundos.
            </p>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Usuário</th>
                    <th>Código</th>
                    <th>Origem</th>
                    <th>Expira às</th>
                    <th>Tentativas</th>
                    <th className="col-right">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {pendingCodes.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <div className="cell-primary">{item.userName}</div>
                        <div className="cell-sub mono">{item.userEmail}</div>
                      </td>
                      <td>
                        <span className="code-badge mono">{item.code}</span>
                      </td>
                      <td className="mono cell-sub">{item.ipAddress}</td>
                      <td className="mono cell-sub">
                        {new Date(item.expiresAt).toLocaleTimeString('pt-BR')}
                      </td>
                      <td className="mono cell-sub">{item.attempts}/5</td>
                      <td className="col-right">
                        <div className="row-actions">
                          <button
                            type="button"
                            className="btn btn-sm btn-secondary"
                            onClick={() => void handleCopyCode(item)}
                          >
                            {copiedCodeId === item.id ? <Check size={13} /> : <Copy size={13} />}
                            <span>{copiedCodeId === item.id ? 'Copiado' : 'Copiar'}</span>
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-danger-outline"
                            onClick={() => void handleRevokeCode(item.id)}
                          >
                            Revogar
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      <section className="card">
        <div className="card-header">
          <div className="header-with-meta">
            <h2>Usuários</h2>
            <span className="meta-count">{users.length}</span>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            onClick={loadUsers}
            disabled={loading}
          >
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
            <span>Atualizar</span>
          </button>
        </div>

        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Nome</th>
                <th>E-mail</th>
                <th>Perfil</th>
                <th>Criado em</th>
                <th className="col-right">Permissão</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td>
                    <span className="cell-primary">{u.name}</span>
                    {u.id === currentUser.id && <span className="self-mark">você</span>}
                  </td>
                  <td className="mono cell-sub">{u.email}</td>
                  <td>
                    <span className={`tag ${u.role === 'ROLE_ADMIN' ? 'tag-admin' : 'tag-default'}`}>
                      {u.role === 'ROLE_ADMIN' ? 'Admin' : 'Usuário'}
                    </span>
                  </td>
                  <td className="mono cell-sub">{new Date(u.createdAt).toLocaleString('pt-BR')}</td>
                  <td className="col-right">
                    <button
                      type="button"
                      className="btn btn-sm btn-secondary"
                      disabled={updatingId === u.id}
                      onClick={() => toggleRole(u)}
                    >
                      {updatingId === u.id
                        ? 'Salvando...'
                        : u.role === 'ROLE_ADMIN'
                          ? 'Tornar usuário'
                          : 'Tornar admin'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
