import React, { useEffect, useMemo, useState } from 'react';
import { Container, Card, Form, Button, Alert, InputGroup, Spinner } from 'react-bootstrap';
import { Link, useNavigate } from 'react-router-dom';
import { KeyRound, Eye, EyeOff, Check, X, ShieldCheck, LinkIcon, CheckCircle2 } from 'lucide-react';
import { apiFetch, getStoredSession, storeSession } from '../services/api';
import logo from '../assets/mercado-livre-logo.png';

// Link novo: /definir-senha?token_hash=...&type=invite|recovery
// O token só é trocado por uma sessão quando a pessoa clica em "Continuar"
// (pré-visualizações do WhatsApp ou do e-mail abrem o link sozinhas e gastariam o token).
function lerQuery() {
  const q = new URLSearchParams(window.location.search);
  return { tokenHash: q.get('token_hash'), tipo: q.get('type') };
}

// Link antigo (padrão do Supabase), mantido por compatibilidade:
// #access_token=...&refresh_token=...&type=invite|recovery  (ou #error=...&error_description=...)
function lerHash() {
  const h = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  return {
    refreshToken: h.get('refresh_token'),
    tipo: h.get('type'),
    erro: h.get('error_description') || h.get('error'),
    codigoErro: h.get('error_code'),
  };
}

const LINK_USADO =
  'Este link já foi usado ou expirou. Por segurança, cada link funciona uma única vez. ' +
  'Peça um novo link ao administrador ou use "Esqueci minha senha" na tela de login.';

const REGRAS = [
  { id: 'tam', texto: 'Pelo menos 8 caracteres', ok: (s) => s.length >= 8 },
  { id: 'letra', texto: 'Uma letra', ok: (s) => /[A-Za-zÀ-ÿ]/.test(s) },
  { id: 'num', texto: 'Um número', ok: (s) => /\d/.test(s) },
];

export default function DefinirSenha() {
  const navigate = useNavigate();
  const [etapa, setEtapa] = useState('carregando'); // carregando | form | invalido | pronto
  const [tipo, setTipo] = useState('invite');
  const [erro, setErro] = useState('');
  const [senha, setSenha] = useState('');
  const [confirmar, setConfirmar] = useState('');
  const [mostrar, setMostrar] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [usuario, setUsuario] = useState(null);
  const [tokenHash, setTokenHash] = useState(null);
  const [validando, setValidando] = useState(false);
  // Lido uma vez só (o efeito abaixo limpa o endereço e pode rodar duas vezes em desenvolvimento)
  const [inicial] = useState(() => ({ query: lerQuery(), hash: lerHash() }));

  useEffect(() => {
    const { query } = inicial;
    const { refreshToken, tipo: t, erro: e, codigoErro } = inicial.hash;
    // Limpa tokens da barra de endereço (não ficam no histórico nem em prints)
    if (window.location.hash || window.location.search) {
      window.history.replaceState(null, '', window.location.pathname);
    }

    if (query.tokenHash && ['invite', 'recovery'].includes(query.tipo)) {
      setTipo(query.tipo);
      setTokenHash(query.tokenHash);
      setEtapa('confirmar');
      return;
    }

    if (e) {
      setErro(
        codigoErro === 'otp_expired'
          ? LINK_USADO
          : decodeURIComponent(e.replace(/\+/g, ' '))
      );
      setEtapa('invalido');
      return;
    }

    if (refreshToken) {
      if (t) setTipo(t);
      apiFetch('/auth/refresh', { method: 'POST', body: JSON.stringify({ refresh_token: refreshToken }) })
        .then((s) => {
          storeSession(s);
          setUsuario(s);
          setEtapa('form');
        })
        .catch((err) => {
          setErro(err.message);
          setEtapa('invalido');
        });
      return;
    }

    // Sem link: usuário logado que ainda precisa definir a senha (primeiro acesso)
    const s = getStoredSession();
    if (s?.token && s.senha_definida === false) {
      setUsuario(s);
      setEtapa('form');
    } else if (s?.token) {
      navigate('/dashboard', { replace: true });
    } else {
      setErro('Abra esta página pelo link enviado para o seu e-mail.');
      setEtapa('invalido');
    }
  }, [inicial, navigate]);

  const continuar = async () => {
    setErro('');
    setValidando(true);
    try {
      const s = await apiFetch('/auth/verificar-link', {
        method: 'POST',
        body: JSON.stringify({ token_hash: tokenHash, tipo }),
      });
      storeSession(s);
      setUsuario(s);
      setEtapa('form');
    } catch (err) {
      // Já usado: se este navegador já tem a sessão desse link, segue para o formulário
      const atual = getStoredSession();
      if (atual?.token && atual.senha_definida === false) {
        setUsuario(atual);
        setEtapa('form');
      } else {
        setErro(/usado|expirou/i.test(err.message) ? LINK_USADO : err.message);
        setEtapa('invalido');
      }
    } finally {
      setValidando(false);
    }
  };

  const regrasOk = useMemo(() => REGRAS.every((r) => r.ok(senha)), [senha]);
  const confere = senha.length > 0 && senha === confirmar;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErro('');
    if (!regrasOk) return setErro('A senha não atende às regras.');
    if (!confere) return setErro('As senhas não conferem.');
    setSalvando(true);
    try {
      await apiFetch('/auth/definir-senha', { method: 'POST', body: JSON.stringify({ senha }) });
      const s = getStoredSession();
      if (s) storeSession({ ...s, senha_definida: true });
      setEtapa('pronto');
      setTimeout(() => navigate('/dashboard', { replace: true }), 1500);
    } catch (err) {
      setErro(err.message);
    } finally {
      setSalvando(false);
    }
  };

  const titulo = tipo === 'recovery' ? 'Redefinir senha' : 'Defina sua senha';

  return (
    <div className="min-vh-100 d-flex flex-column" style={{ backgroundColor: 'var(--ml-navy-bg)' }}>
      <div className="ta-topbar d-flex align-items-center justify-content-between">
        <div className="ta-brand">
          <span className="ta-logo-badge">
            <img src={logo} alt="" height={56} />
          </span>
        </div>
        <span className="ta-topbar-subtitle">TA Ops &bull; Talent Attraction</span>
      </div>

      <Container className="flex-grow-1 d-flex align-items-center justify-content-center py-4">
        <Card className="ta-card p-4 p-md-5 w-100" style={{ maxWidth: 440 }}>
          <div className="text-center mb-4">
            <div
              className="d-inline-flex align-items-center justify-content-center rounded-circle mb-3"
              style={{
                width: 56, height: 56,
                backgroundColor: etapa === 'invalido' ? '#FEE2E2' : etapa === 'pronto' ? '#DCFCE7' : 'var(--ml-yellow)',
              }}
            >
              {etapa === 'invalido' ? <LinkIcon size={26} color="#B91C1C" />
                : etapa === 'pronto' ? <CheckCircle2 size={26} color="#166534" />
                : <KeyRound size={26} color="#131736" />}
            </div>
            <h1 className="h4 fw-bold mb-1">
              {etapa === 'invalido' ? 'Link indisponível' : etapa === 'pronto' ? 'Tudo certo!' : titulo}
            </h1>
            {etapa === 'confirmar' && (
              <p className="ta-card-sub mb-0">
                {tipo === 'recovery'
                  ? 'Você pediu para redefinir a sua senha do TA Hub.'
                  : 'Você foi convidado(a) para acessar o TA Hub, a plataforma de eventos de Talent Attraction.'}
              </p>
            )}
            {usuario?.email && etapa === 'form' && (
              <p className="ta-card-sub mb-0">
                {tipo === 'recovery' ? 'Conta' : 'Bem-vindo(a)'}: <strong>{usuario.email}</strong>
              </p>
            )}
          </div>

          {etapa === 'carregando' && (
            <div className="text-center py-3">
              <Spinner size="sm" /> <span className="ta-card-sub ms-2">Validando link...</span>
            </div>
          )}

          {etapa === 'confirmar' && (
            <>
              <div className="d-flex gap-2 align-items-start small p-3 mb-4 rounded" style={{ backgroundColor: 'var(--ml-blue-soft)' }}>
                <ShieldCheck size={18} className="flex-shrink-0 mt-1" color="#1D5FB0" />
                <span>
                  No próximo passo você cria a sua senha. Por segurança, este link funciona
                  <strong> uma única vez</strong>.
                </span>
              </div>
              <Button className="btn-ml-yellow w-100 py-2" onClick={continuar} disabled={validando}>
                {validando ? <><Spinner size="sm" className="me-2" />Validando...</> : 'Continuar'}
              </Button>
            </>
          )}

          {etapa === 'invalido' && (
            <>
              <p className="small text-center mb-4" style={{ color: 'var(--ml-text-muted)' }}>{erro}</p>
              <Link to="/login" className="btn btn-ml-yellow w-100">Ir para o login</Link>
            </>
          )}

          {etapa === 'pronto' && (
            <p className="text-center mb-0" style={{ color: 'var(--ml-text-muted)' }}>
              <Spinner size="sm" className="me-2" />Senha salva. Entrando no sistema...
            </p>
          )}

          {etapa === 'form' && (
            <Form onSubmit={handleSubmit} noValidate>
              {erro && <Alert variant="danger" className="py-2 px-3 small">{erro}</Alert>}

              <Form.Group className="mb-3" controlId="novaSenha">
                <Form.Label className="ta-label">Nova senha</Form.Label>
                <InputGroup>
                  <Form.Control
                    type={mostrar ? 'text' : 'password'}
                    className="ta-input"
                    autoComplete="new-password"
                    value={senha}
                    onChange={(e) => setSenha(e.target.value)}
                    autoFocus
                  />
                  <Button
                    variant="link"
                    className="text-secondary"
                    onClick={() => setMostrar((v) => !v)}
                    aria-label={mostrar ? 'Ocultar senha' : 'Mostrar senha'}
                  >
                    {mostrar ? <EyeOff size={18} /> : <Eye size={18} />}
                  </Button>
                </InputGroup>
              </Form.Group>

              <ul className="list-unstyled small mb-3">
                {REGRAS.map((r) => {
                  const ok = r.ok(senha);
                  return (
                    <li key={r.id} className="d-flex align-items-center gap-2" style={{ color: ok ? 'var(--ml-green-text)' : 'var(--ml-text-muted)' }}>
                      {ok ? <Check size={14} /> : <X size={14} />} {r.texto}
                    </li>
                  );
                })}
              </ul>

              <Form.Group className="mb-4" controlId="confirmarSenha">
                <Form.Label className="ta-label">Confirmar senha</Form.Label>
                <Form.Control
                  type={mostrar ? 'text' : 'password'}
                  className="ta-input"
                  autoComplete="new-password"
                  value={confirmar}
                  onChange={(e) => setConfirmar(e.target.value)}
                  isInvalid={confirmar.length > 0 && !confere}
                />
                <Form.Control.Feedback type="invalid">As senhas não conferem.</Form.Control.Feedback>
              </Form.Group>

              <Button type="submit" className="btn-ml-yellow w-100 py-2" disabled={salvando || !regrasOk || !confere}>
                {salvando ? 'Salvando...' : 'Salvar senha e entrar'}
              </Button>
            </Form>
          )}
        </Card>
      </Container>
    </div>
  );
}
