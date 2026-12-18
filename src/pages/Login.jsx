import React, { useState } from 'react';
import { Container, Card, Form, Button, Alert, InputGroup } from 'react-bootstrap';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Handshake, Lock, Mail, Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../services/api';
import logo from "../assets/mercado-livre-logo.png"

export default function Login() {
  const { isAuthenticated, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [mostrarSenha, setMostrarSenha] = useState(false);
  const [erro, setErro] = useState('');
  const [carregando, setCarregando] = useState(false);
  const [aviso, setAviso] = useState('');

  const esqueciSenha = async () => {
    setErro('');
    setAviso('');
    if (!email.trim()) {
      setErro('Digite seu e-mail no campo acima e clique de novo em "Esqueci minha senha".');
      return;
    }
    try {
      const r = await apiFetch('/auth/recuperar', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim() }),
      });
      setAviso(r.mensagem);
    } catch (err) {
      setErro(err.message);
    }
  };

  // Se já estiver logado (inclusive após F5), redireciona direto para o sistema
  if (isAuthenticated) {
    const destino = location.state?.from?.pathname || '/dashboard';
    return <Navigate to={destino} replace />;
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErro('');
    setCarregando(true);

    const resultado = await login(email, senha);
    setCarregando(false);

    if (!resultado.ok) {
      setErro(resultado.erro);
      return;
    }

    const destino = location.state?.from?.pathname || '/dashboard';
    navigate(destino, { replace: true });
  };

  return (
    <div
      className="min-vh-100 d-flex flex-column"
      style={{ backgroundColor: 'var(--ml-navy-bg)' }}
    >
      {/* Faixa superior amarela mantendo a identidade Mercado Livre */}
      <div className="ta-topbar d-flex align-items-center justify-content-between">
        <div className="ta-brand">
          <span className="ta-logo-badge">
             <img src={logo} alt="" height={56} />
          </span>
        </div>
        <span className="ta-topbar-subtitle">TA Ops &bull; Talent Attraction</span>
      </div>

      {/* Card centralizado */}
      <Container className="flex-grow-1 d-flex align-items-center justify-content-center py-4">
        <Card className="ta-card p-4 p-md-5 w-100" style={{ maxWidth: 420 }}>
          <div className="text-center mb-4">
            <div
              className="d-inline-flex align-items-center justify-content-center rounded-circle mb-3"
              style={{
                width: 48,
                height: 48,
                backgroundColor: 'var(--ml-yellow)',
                color: '#131736',
              }}
            >
              <Lock size={22} strokeWidth={2.2} />
            </div>
            <h1 className="h4 fw-bold mb-1">Acesso ao TA Hub</h1>
            <p className="ta-card-sub mb-0">
              Entre com suas credenciais corporativas para continuar.
            </p>
          </div>

          {erro && (
            <Alert variant="danger" className="py-2 px-3 small">
              {erro}
            </Alert>
          )}

          {aviso && (
            <Alert variant="success" className="py-2 px-3 small">
              {aviso}
            </Alert>
          )}

          <Form onSubmit={handleSubmit}>
            <Form.Group className="mb-3" controlId="loginEmail">
              <Form.Label className="ta-label">E-mail corporativo</Form.Label>
              <InputGroup>
                <InputGroup.Text
                  style={{
                    backgroundColor: 'var(--ml-input-bg)',
                    borderColor: 'var(--ml-card-border)',
                    color: 'var(--ml-text-muted)',
                  }}
                >
                  <Mail size={16} />
                </InputGroup.Text>
                <Form.Control
                  type="email"
                  className="ta-input"
                  placeholder="nome@mercadolivre.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoFocus
                />
              </InputGroup>
            </Form.Group>

            <Form.Group className="mb-2" controlId="loginSenha">
              <Form.Label className="ta-label">Senha</Form.Label>
              <InputGroup>
                <Form.Control
                  type={mostrarSenha ? 'text' : 'password'}
                  className="ta-input"
                  placeholder="Digite sua senha"
                  value={senha}
                  onChange={(e) => setSenha(e.target.value)}
                  required
                />
                <Button
                  type="button"
                  variant="outline-secondary"
                  onClick={() => setMostrarSenha((prev) => !prev)}
                  style={{
                    backgroundColor: 'var(--ml-input-bg)',
                    borderColor: 'var(--ml-card-border)',
                    color: 'var(--ml-text-muted)',
                  }}
                  aria-label="Mostrar ou ocultar senha"
                >
                  {mostrarSenha ? <EyeOff size={16} /> : <Eye size={16} />}
                </Button>
              </InputGroup>
            </Form.Group>

            <div className="text-end mb-3">
              <Button type="button" variant="link" className="p-0 small ta-card-sub" onClick={esqueciSenha}>
                Esqueci minha senha
              </Button>
            </div>

            <Button type="submit" className="btn-ml-yellow w-100 py-2" disabled={carregando}>
  {carregando ? 'Entrando...' : 'Entrar no sistema'}
            </Button>
          </Form>

          <div className="text-center mt-4 pt-3 border-top" style={{ borderColor: 'var(--ml-card-border)' }}>
            <span className="ta-card-sub">
              Ainda não tem acesso? Peça um convite ao administrador do sistema.
            </span>
          </div>
        </Card>
      </Container>
    </div>
  );
}