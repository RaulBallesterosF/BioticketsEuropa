import React, { useState } from 'react';
import { Usuario } from '../types';
import { login } from '../services/ticketService';
import { mensajeDeError } from '../services/api';
import { Lock, X, LogIn, Loader2 } from 'lucide-react';

interface LoginModalProps {
  onLogin: (usuario: Usuario) => void;
  onCerrar: () => void;
  mensaje?: string;
}

/** Acceso del personal (administración, promotores y puerta). La comprobación real la hace el servidor. */
export const LoginModal: React.FC<LoginModalProps> = ({ onLogin, onCerrar, mensaje }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [cargando, setCargando] = useState(false);

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setCargando(true);
    try {
      const r = await login({ email: email.trim(), password });
      onLogin(r.usuario);
    } catch (err) {
      setError(mensajeDeError(err, 'No se pudo iniciar sesión.'));
    } finally {
      setCargando(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="login-titulo">
      <div className="w-full max-w-md glass-panel rounded-3xl p-7 space-y-5 shadow-2xl relative">
        <button onClick={onCerrar} className="absolute top-4 right-4 p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer" aria-label="Cerrar">
          <X className="w-4 h-4" />
        </button>
        <div className="text-center space-y-2">
          <div className="w-12 h-12 rounded-2xl bg-indigo-600/20 border border-indigo-400/40 flex items-center justify-center text-indigo-400 mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <h2 id="login-titulo" className="text-xl font-black text-white">Acceso del personal</h2>
          <p className="text-xs text-slate-400">{mensaje ?? 'Administración, promotores y control de acceso en puerta.'}</p>
        </div>

        <form onSubmit={enviar} className="space-y-4">
          <div>
            <label htmlFor="login-email" className="text-[10px] uppercase font-bold text-slate-400 block mb-1">Correo electrónico</label>
            <input id="login-email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus
              className="w-full bg-slate-950/80 border border-white/10 rounded-xl p-3 text-sm text-white focus:outline-none focus:border-indigo-500" />
          </div>
          <div>
            <label htmlFor="login-pass" className="text-[10px] uppercase font-bold text-slate-400 block mb-1">Contraseña</label>
            <input id="login-pass" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required
              className="w-full bg-slate-950/80 border border-white/10 rounded-xl p-3 text-sm text-white focus:outline-none focus:border-indigo-500" />
          </div>
          {error && <p role="alert" className="text-xs font-semibold text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-xl p-2.5">{error}</p>}
          <button type="submit" disabled={cargando}
            className="w-full py-3 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 text-white font-bold text-sm shadow-lg shadow-indigo-500/25 transition cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2">
            {cargando ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogIn className="w-4 h-4" />}
            Iniciar sesión
          </button>
        </form>
      </div>
    </div>
  );
};
