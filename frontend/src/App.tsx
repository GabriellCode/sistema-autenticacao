import { AuthProvider, useAuth } from './context/AuthContext';
import { AuthForm } from './components/AuthForm';
import { Dashboard } from './components/Dashboard';

function AppShell() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="loading-screen">
        <div className="loader" />
        <p>Validando sessão JWT...</p>
      </div>
    );
  }

  return user ? <Dashboard /> : <AuthForm />;
}

export function App() {
  return (
    <AuthProvider>
      <main className="app-root">
        <AppShell />
      </main>
    </AuthProvider>
  );
}

export default App;
