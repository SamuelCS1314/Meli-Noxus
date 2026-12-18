import React from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export default function ProtectedRoute() {
  const { isAuthenticated, user } = useAuth();
  const location = useLocation();

  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  // Primeiro acesso: precisa definir a própria senha antes de usar o sistema
  if (user?.senha_definida === false) {
    return <Navigate to="/definir-senha" replace />;
  }

  // Motorista só usa a tela de embarque
  if (user?.perfil_codigo === 'motorista' && !location.pathname.startsWith('/motorista')) {
    return <Navigate to="/motorista" replace />;
  }

  return <Outlet />;
}