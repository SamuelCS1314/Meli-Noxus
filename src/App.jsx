import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import ProtectedRoute from './components/ProtectedRoute';
import Layout from './components/Layout';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import NovoEvento from './pages/NovoEvento';
import LocaisRegioes from './pages/LocaisRegioes';
import PaginaEmConstrucao from './pages/PaginaEmConstrucao';

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          {/* Rota pública de login na frente de tudo */}
          <Route path="/login" element={<Login />} />

          {/* Todas as rotas internas protegidas */}
          <Route element={<ProtectedRoute />}>
            <Route element={<Layout />}>
              <Route index element={<Navigate to="/dashboard" replace />} />
              <Route path="/dashboard" element={<Dashboard />} />
              <Route path="/eventos" element={<NovoEvento />} />
              <Route path="/locais-regioes" element={<LocaisRegioes />} />
              <Route
                path="/candidatos"
                element={
                  <PaginaEmConstrucao
                    titulo="Candidatos e leads"
                    subtitulo="Gestão centralizada de leads captados em eventos e canais digitais."
                  />
                }
              />
              <Route
                path="/parceiros"
                element={
                  <PaginaEmConstrucao
                    titulo="Parceiros e projetos"
                    subtitulo="Instituições de ensino, ONGs e projetos de atração ativos."
                  />
                }
              />
              <Route
                path="/perfis-acessos"
                element={
                  <PaginaEmConstrucao
                    titulo="Perfis e acessos"
                    subtitulo="Controle de permissões para times de TA Ops, Recrutamento e Parceiros."
                  />
                }
              />
              <Route path="*" element={<Navigate to="/dashboard" replace />} />
            </Route>
          </Route>
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}