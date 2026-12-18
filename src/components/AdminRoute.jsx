import React from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

// Bloqueia a área administrativa para quem não é admin.
// (A API, a Edge Function e o RLS do Supabase também conferem.)
export default function AdminRoute() {
  const { user } = useAuth();
  if (!user?.eh_admin) return <Navigate to="/dashboard" replace />;
  return <Outlet />;
}
