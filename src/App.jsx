import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import ProtectedRoute from './components/ProtectedRoute';
import Layout from './components/Layout';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import NovoEvento from './pages/NovoEvento';
import LocaisRegioes from './pages/LocaisRegioes';
import Candidatos from './pages/Candidatos';
import ParceirosProjetos from './pages/ParceirosProjetos';
import Responsaveis from './pages/Responsaveis';
import DefinirSenha from './pages/DefinirSenha';
import GerenciamentoUsuarios from './pages/GerenciamentoUsuarios';
import AdminRoute from './components/AdminRoute';
import MotoristaRoute from './components/MotoristaRoute';
import CadastroFretado from './pages/CadastroFretado';
import PoliticaPrivacidade from './pages/PoliticaPrivacidade';
import Motorista from './pages/Motorista';
import FretadoGestao from './pages/FretadoGestao';

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          {/* Rota pública de login na frente de tudo */}
          <Route path="/login" element={<Login />} />
          {/* Convite / recuperação de senha (link do e-mail) e primeiro acesso */}
          <Route path="/definir-senha" element={<DefinirSenha />} />
          {/* Fretado: cadastro público do participante e política de privacidade (sem login) */}
          <Route path="/cadastro-fretado" element={<CadastroFretado />} />
          <Route path="/cadastro-fretado/:idEvento/:idRota" element={<CadastroFretado />} />
          <Route path="/privacidade" element={<PoliticaPrivacidade />} />

          {/* Todas as rotas internas protegidas */}
          <Route element={<ProtectedRoute />}>
            {/* Tela do motorista: tela cheia, sem menu lateral */}
            <Route element={<MotoristaRoute />}>
              <Route path="/motorista" element={<Motorista />} />
            </Route>
            <Route element={<Layout />}>
              <Route index element={<Navigate to="/dashboard" replace />} />
              <Route path="/dashboard" element={<Dashboard />} />
              <Route path="/eventos" element={<NovoEvento />} />
              <Route path="/locais-regioes" element={<LocaisRegioes />} />
              <Route path="/candidatos" element={<Candidatos />} />
              <Route path="/parceiros" element={<ParceirosProjetos />} />
              <Route path="/fretado" element={<FretadoGestao />} />
              {/* Somente administradores */}
              <Route element={<AdminRoute />}>
                <Route path="/usuarios" element={<GerenciamentoUsuarios />} />
                <Route path="/responsaveis" element={<Responsaveis />} />
              </Route>
              <Route path="/perfis-acessos" element={<Navigate to="/usuarios" replace />} />
              <Route path="*" element={<Navigate to="/dashboard" replace />} />
            </Route>
          </Route>
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}