import React, { useState, useEffect } from 'react';
import { Lock, ShieldAlert, ScanLine, LogOut } from 'lucide-react';
import { detectCurrentPortal, PortalMode } from './utils/portalRouter';
import { PublicStorefront } from './components/PublicStorefront';
import { AdminDashboard } from './components/AdminDashboard';
import { GateScanner } from './components/GateScanner';
import { AuthUser } from './types';

export function App() {
  const [portal] = useState<PortalMode>(() => detectCurrentPortal());
  const [token, setToken] = useState<string | null>(() => localStorage.getItem('bt_auth_token'));
  const [user, setUser] = useState<AuthUser | null>(() => {
    const raw = localStorage.getItem('bt_auth_user');
    return raw ? JSON.parse(raw) : null;
  });

  const [needsSetup, setNeedsSetup] = useState(false);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [setupToken, setSetupToken] = useState('');
  const [authError, setAuthError] = useState('');
  const [loadingAuth, setLoadingAuth] = useState(false);

  useEffect(() => {
    if (portal === 'PUBLIC') return;
    fetch('/api/auth/setup-status')
      .then((r) => r.json())
      .then((d) => setNeedsSetup(Boolean(d.needsSetup)))
      .catch(() => {});
  }, [portal]);

  if (portal === 'PUBLIC') {
    return <PublicStorefront />;
  }

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setLoadingAuth(true);

    try {
      if (needsSetup) {
        const setupRes = await fetch('/api/auth/bootstrap-admin', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            full_name: fullName,
            email,
            password,
            setup_token: setupToken
          })
        });
        const setupData = await setupRes.json();
        if (!setupRes.ok) throw new Error(setupData.error || 'Error creando administrador');
        setNeedsSetup(false);
      }

      const loginRes = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, portal })
      });
      const loginData = await loginRes.json();
      if (!loginRes.ok) throw new Error(loginData.error || 'Credenciales incorrectas');

      localStorage.setItem('bt_auth_token', loginData.token);
      localStorage.setItem('bt_auth_user', JSON.stringify(loginData.user));
      setToken(loginData.token);
      setUser(loginData.user);
    } catch (err: any) {
      setAuthError(err.message);
    } finally {
      setLoadingAuth(false);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('bt_auth_token');
    localStorage.removeItem('bt_auth_user');
    setToken(null);
    setUser(null);
  };

  if (!token || !user) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-3xl p-8 shadow-2xl space-y-6">
          <div className="text-center space-y-2">
            <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center mx-auto">
              {portal === 'ADMIN' ? <Lock className="w-6 h-6" /> : <ScanLine className="w-6 h-6" />}
            </div>
            <h1 className="text-xl font-black">
              {needsSetup
                ? 'Configuración Inicial SuperAdmin'
                : portal === 'ADMIN'
                ? 'Biotickets Admin & Producción'
                : 'Portal Control de Acceso y Taquillas'}
            </h1>
            <p className="text-xs text-slate-400">
              {portal === 'ADMIN'
                ? 'admin-eurobiotickets.3imarketingdigital.com'
                : 'access-eurobiotickets.3imarketingdigital.com'}
            </p>
          </div>

          {authError && (
            <div className="bg-rose-500/15 border border-rose-500/40 text-rose-300 px-4 py-3 rounded-xl text-xs flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>{authError}</span>
            </div>
          )}

          <form onSubmit={handleAuthSubmit} className="space-y-4 text-xs">
            {needsSetup && (
              <>
                <div>
                  <label className="text-slate-400 block mb-1">Nombre Completo del Administrador</label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-white"
                  />
                </div>
                <div>
                  <label className="text-slate-400 block mb-1">Token de Autorización Inicial (ADMIN_SETUP_TOKEN)</label>
                  <input
                    type="password"
                    required
                    placeholder="Definido en variables de entorno"
                    value={setupToken}
                    onChange={(e) => setSetupToken(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-white"
                  />
                </div>
              </>
            )}

            <div>
              <label className="text-slate-400 block mb-1">Correo Corporativo</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-white"
              />
            </div>

            <div>
              <label className="text-slate-400 block mb-1">Contraseña (mín. 10 caracteres en alta inicial)</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-white"
              />
            </div>

            <button
              type="submit"
              disabled={loadingAuth}
              className="w-full bg-emerald-600 hover:bg-emerald-500 py-3 rounded-xl font-extrabold text-sm transition"
            >
              {loadingAuth
                ? 'Verificando...'
                : needsSetup
                ? 'Crear Administrador e Ingresar'
                : 'Iniciar Sesión Segura'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  if (portal === 'ADMIN') {
    return <AdminDashboard token={token} user={user} onLogout={handleLogout} />;
  }

  return (
    <div className="min-h-screen bg-slate-950 text-white">
      <header className="bg-slate-900 border-b border-slate-800 px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <ScanLine className="w-5 h-5 text-emerald-400" />
          <span className="font-bold text-sm">
            Control de Acceso · <span className="text-emerald-400">{user.full_name}</span>
          </span>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="text-xs bg-slate-800 hover:bg-slate-700 px-3 py-1.5 rounded-lg flex items-center gap-1.5"
        >
          <LogOut className="w-3.5 h-3.5" /> Salir
        </button>
      </header>
      <GateScanner token={token} user={user} />
    </div>
  );
}

export default App;
