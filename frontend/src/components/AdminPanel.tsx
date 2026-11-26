import { useCallback, useEffect, useState } from 'react';
import { ShieldAlert, ShieldCheck, Users } from 'lucide-react';
import { authApi, HttpError } from '../services/api';
import type { Role, User } from '../types/auth';

interface AdminPanelProps {
  currentUser: User;
  onSelfRoleChanged: () => Promise<void>;
}

export function AdminPanel({ currentUser, onSelfRoleChanged }: AdminPanelProps) {
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(false);
  const [rbacMessage, setRbacMessage] = useState<{ type: 'info' | 'error'; text: string } | null>(
    null
  );
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const isAdmin = currentUser.role === 'ROLE_ADMIN';

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setRbacMessage(null);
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

  useEffect(() => {
    if (isAdmin) {
      void loadUsers();
    }
  }, [isAdmin, loadUsers]);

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

  return (
    <section className="panel">
      <div className="panel-header">
        <div className="panel-title">
          <Users size={18} />
          <h2>Controle de Acesso (RBAC · /api/admin/users)</h2>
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
          <button type="button" className="btn btn-secondary" onClick={loadUsers} disabled={loading}>
            {loading ? 'Testando...' : 'Testar acesso à rota Admin (esperado: 403)'}
          </button>
        </div>
      ) : (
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
                    <span className={`badge ${u.role === 'ROLE_ADMIN' ? 'badge-admin' : 'badge-user'}`}>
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
      )}
    </section>
  );
}
