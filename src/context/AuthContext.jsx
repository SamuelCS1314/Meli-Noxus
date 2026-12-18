import React, { createContext, useContext, useEffect, useState } from 'react';
import { apiFetch, getStoredSession, storeSession } from '../services/api';

const AuthContext = createContext(null);
let sessaoAtualizada = false; // evita renovar duas vezes (StrictMode roda efeitos 2x em dev)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => getStoredSession());

  // Mantém o estado em dia quando o api.js renova o token ou derruba a sessão
  useEffect(() => {
    const sync = () => setUser(getStoredSession());
    window.addEventListener('ta-hub-session', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('ta-hub-session', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  // Sessão salva antes desta versão não tem eh_admin/pode_editar: renova uma vez
  useEffect(() => {
    const s = getStoredSession();
    if (!sessaoAtualizada && s?.refresh_token && !('eh_admin' in s)) {
      sessaoAtualizada = true;
      apiFetch('/auth/refresh', {
        method: 'POST',
        body: JSON.stringify({ refresh_token: s.refresh_token }),
      })
        .then(storeSession)
        .catch(() => {}); // se falhar, o api.js já trata 401 na próxima chamada
    }
  }, []);

  const login = async (email, senha) => {
    try {
      const data = await apiFetch('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, senha }),
      });
      storeSession(data);
      return { ok: true };
    } catch (err) {
      return { ok: false, erro: err.message || 'E-mail ou senha inválidos.' };
    }
  };

  const logout = () => storeSession(null);

  return (
    <AuthContext.Provider value={{ user, isAuthenticated: Boolean(user?.token), login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth deve ser usado dentro de AuthProvider');
  return ctx;
}
