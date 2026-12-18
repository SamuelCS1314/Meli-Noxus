import React from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

// Tela do motorista: só perfil motorista ou administrador.
// (A API e o banco também conferem o perfil em cada leitura.)
export default function MotoristaRoute() {
  const { user } = useAuth();
  if (user?.perfil_codigo !== 'motorista' && !user?.eh_admin) return <Navigate to="/dashboard" replace />;
  return <Outlet />;
}
