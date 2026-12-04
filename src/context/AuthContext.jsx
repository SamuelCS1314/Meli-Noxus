import React, { createContext, useContext, useState } from 'react';

const AuthContext = createContext(null);
const STORAGE_KEY = 'ta_hub_session';

// Credenciais de exemplo para o protótipo (substitua pela chamada à sua API quando tiver back-end)
const USUARIOS_VALIDOS = [
  {
    email: 'admin@mercadolivre.com',
    senha: '123456',
    nome: 'TA Ops Admin',
    perfil: 'Administrador',
  },
];

export function AuthProvider({ children }) {
  // Inicializa já lendo o localStorage para não piscar a tela de login no F5
  const [user, setUser] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  const login = (email, senha) => {
    const encontrado = USUARIOS_VALIDOS.find(
      (u) => u.email.toLowerCase() === email.trim().toLowerCase() && u.senha === senha
    );

    if (!encontrado) {
      return { ok: false, erro: 'E-mail ou senha inválidos.' };
    }

    const sessionUser = {
      email: encontrado.email,
      nome: encontrado.nome,
      perfil: encontrado.perfil,
      token: crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(),
    };

    localStorage.setItem(STORAGE_KEY, JSON.stringify(sessionUser));
    setUser(sessionUser);
    return { ok: true };
  };

  const logout = () => {
    localStorage.removeItem(STORAGE_KEY);
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, isAuthenticated: Boolean(user), login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth deve ser usado dentro de AuthProvider');
  }
  return ctx;
}