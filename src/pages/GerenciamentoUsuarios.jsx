import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Container, Row, Col, Card, Form, Button, Alert, Table, Spinner, Modal } from 'react-bootstrap';
import { useOutletContext } from 'react-router-dom';
import { UserPlus, Pencil, Send, UserX, UserCheck, Trash2, Mail, Link2, Copy, Check } from 'lucide-react';
import { apiFetch } from '../services/api';

const STATUS_CLASSE = {
  Ativo: 'ta-status-ativo',
  Pendente: 'ta-status-pendente',
  Desativado: 'ta-status-desativado',
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const formatarData = (iso) => (iso ? new Date(iso).toLocaleDateString('pt-BR') : '-');

export default function GerenciamentoUsuarios() {
  const { searchTerm = '' } = useOutletContext() || {};
  const [usuarios, setUsuarios] = useState([]);
  const [perfis, setPerfis] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [filtroStatus, setFiltroStatus] = useState('todos');
  const [mensagem, setMensagem] = useState(null); // { tipo: 'success' | 'danger', texto }
  const [ocupado, setOcupado] = useState(null); // id_usuario com ação em andamento

  // Modal de convite
  const [mostrarConvite, setMostrarConvite] = useState(false);
  const [convite, setConvite] = useState({ email: '', nome: '', id_perfil: '' });
  const [erroConvite, setErroConvite] = useState('');
  const [enviando, setEnviando] = useState(false);

  // Modal de edição
  const [editando, setEditando] = useState(null);

  // Link de acesso gerado sem e-mail (quando o Supabase bloqueia por limite de envios)
  const [linkAcesso, setLinkAcesso] = useState(null); // { email, link, tipo, motivo }
  const [copiado, setCopiado] = useState(false);
  const [erroEdicao, setErroEdicao] = useState('');

  const carregar = useCallback(() => {
    setCarregando(true);
    return Promise.all([apiFetch('/usuarios'), apiFetch('/perfis')])
      .then(([u, p]) => {
        setUsuarios(u);
        setPerfis(p);
      })
      .catch((err) => setMensagem({ tipo: 'danger', texto: err.message }))
      .finally(() => setCarregando(false));
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const contagem = useMemo(() => {
    const c = { Ativo: 0, Pendente: 0, Desativado: 0 };
    usuarios.forEach((u) => (c[u.status] = (c[u.status] || 0) + 1));
    return c;
  }, [usuarios]);

  const filtrados = useMemo(() => {
    const termo = searchTerm.trim().toLowerCase();
    return usuarios.filter(
      (u) =>
        (filtroStatus === 'todos' || u.status === filtroStatus) &&
        (!termo || [u.nome, u.email, u.perfil].some((c) => (c || '').toLowerCase().includes(termo)))
    );
  }, [usuarios, searchTerm, filtroStatus]);

  // ---------- Convidar ----------
  const abrirConvite = () => {
    setConvite({ email: '', nome: '', id_perfil: '' });
    setErroConvite('');
    setMostrarConvite(true);
  };

  const enviarConvite = async (e) => {
    e.preventDefault();
    setErroConvite('');
    const email = convite.email.trim().toLowerCase();
    if (!EMAIL_RE.test(email)) return setErroConvite('Digite um e-mail válido.');
    if (!convite.id_perfil) return setErroConvite('Selecione o perfil de acesso.');
    if (usuarios.some((u) => u.email.toLowerCase() === email && u.convite_enviado)) {
      return setErroConvite('Já existe um usuário com este e-mail.');
    }
    setEnviando(true);
    try {
      const r = await apiFetch('/usuarios', {
        method: 'POST',
        body: JSON.stringify({
          email,
          id_perfil: Number(convite.id_perfil),
          nome: convite.nome.trim() || null,
        }),
      });
      setMostrarConvite(false);
      if (r?.link) {
        mostrarLink({ email, link: r.link, tipo: 'convite', motivo: 'limite' });
      } else {
        setMensagem({ tipo: 'success', texto: `Convite enviado para ${email}. A pessoa vai definir a própria senha pelo link do e-mail.` });
      }
      carregar();
    } catch (err) {
      setErroConvite(err.message);
    } finally {
      setEnviando(false);
    }
  };

  // ---------- Editar ----------
  const salvarEdicao = async (e) => {
    e.preventDefault();
    setErroEdicao('');
    try {
      await apiFetch(`/usuarios/${editando.id_usuario}`, {
        method: 'PATCH',
        body: JSON.stringify({ nome: editando.nome.trim(), id_perfil: Number(editando.id_perfil) }),
      });
      setEditando(null);
      setMensagem({ tipo: 'success', texto: 'Usuário atualizado.' });
      carregar();
    } catch (err) {
      setErroEdicao(err.message);
    }
  };

  // ---------- Link de acesso ----------
  const mostrarLink = (dados) => { setCopiado(false); setLinkAcesso(dados); };
  const LIMITE_EMAIL = /rate limit|limite/i;

  const gerarLink = async (u, motivo) => {
    const r = await apiFetch(`/usuarios/${u.id_usuario}/gerar_link`, { method: 'POST' });
    mostrarLink({ email: u.email, link: r.link, tipo: r.tipo, motivo });
  };

  const copiarLink = async () => {
    try {
      await navigator.clipboard.writeText(linkAcesso.link);
    } catch {
      document.getElementById('ta-link-acesso')?.select();
      document.execCommand('copy');
    }
    setCopiado(true);
  };

  // ---------- Ações ----------
  const executar = async (u, acao) => {
    const textos = {
      reenviar: null,
      desativar: `Desativar ${u.nome}? A pessoa não conseguirá mais entrar no sistema.`,
      reativar: null,
      excluir: `Excluir ${u.nome} (${u.email})? A conta será apagada e isso não pode ser desfeito.`,
    };
    if (textos[acao] && !window.confirm(textos[acao])) return;

    setMensagem(null);
    setOcupado(u.id_usuario);
    try {
      const r =
        acao === 'excluir'
          ? await apiFetch(`/usuarios/${u.id_usuario}`, { method: 'DELETE' })
          : await apiFetch(`/usuarios/${u.id_usuario}/${acao}`, { method: 'POST' });
      const sucesso = {
        reenviar:
          r?.tipo === 'redefinicao'
            ? `Link para redefinir a senha enviado para ${u.email}.`
            : `Convite enviado para ${u.email}.`,
        desativar: `${u.nome} foi desativado(a).`,
        reativar: `${u.nome} foi reativado(a).`,
        excluir: `${u.nome} foi excluído(a).`,
      };
      if (acao === 'reenviar' && r?.link) {
        mostrarLink({ email: u.email, link: r.link, tipo: r.tipo, motivo: 'limite' });
      } else {
        setMensagem({ tipo: 'success', texto: sucesso[acao] });
      }
      await carregar();
    } catch (err) {
      if (acao === 'reenviar' && LIMITE_EMAIL.test(err.message)) {
        // Limite de e-mails do Supabase: entrega o link para o admin repassar
        try {
          await gerarLink(u, 'limite');
          await carregar();
          return;
        } catch (err2) {
          setMensagem({ tipo: 'danger', texto: err2.message });
          return;
        }
      }
      setMensagem({ tipo: 'danger', texto: err.message });
    } finally {
      setOcupado(null);
    }
  };

  return (
    <Container fluid className="px-0">
      <div className="d-flex flex-wrap justify-content-between align-items-center mb-3 gap-2">
        <div>
          <h2 className="h4 fw-bold mb-1">Gerenciamento de usuários</h2>
          <span className="ta-card-sub">
            Convide pessoas pelo e-mail. Elas definem a própria senha no primeiro acesso.
          </span>
        </div>
        <Button className="btn-ml-yellow d-flex align-items-center gap-2" onClick={abrirConvite}>
          <UserPlus size={17} /> Adicionar usuário
        </Button>
      </div>

      {mensagem && (
        <Alert variant={mensagem.tipo} className="py-2 px-3" dismissible onClose={() => setMensagem(null)}>
          {mensagem.texto}
        </Alert>
      )}

      <Row className="g-3 mb-3">
        {[
          { rotulo: 'Total', valor: usuarios.length, filtro: 'todos' },
          { rotulo: 'Ativos', valor: contagem.Ativo, filtro: 'Ativo' },
          { rotulo: 'Pendentes', valor: contagem.Pendente, filtro: 'Pendente' },
          { rotulo: 'Desativados', valor: contagem.Desativado, filtro: 'Desativado' },
        ].map((k) => (
          <Col key={k.rotulo} xs={6} md={3}>
            <Card
              role="button"
              className={`ta-card p-3 h-100 ta-kpi-filtro ${filtroStatus === k.filtro ? 'ativo' : ''}`}
              onClick={() => setFiltroStatus(k.filtro)}
            >
              <div className="ta-card-sub">{k.rotulo}</div>
              <div className="fs-4 fw-bold">{carregando ? '-' : k.valor}</div>
            </Card>
          </Col>
        ))}
      </Row>

      <Card className="ta-card p-4">
        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
          <h5 className="fw-semibold mb-0">
            Usuários cadastrados{' '}
            <span className="ta-card-sub">
              ({filtrados.length} de {usuarios.length}
              {searchTerm.trim() ? ` · busca: "${searchTerm.trim()}"` : ''})
            </span>
          </h5>
          <Form.Select
            className="ta-filter-pill"
            style={{ maxWidth: 200 }}
            value={filtroStatus}
            onChange={(e) => setFiltroStatus(e.target.value)}
            aria-label="Filtrar por status da conta"
          >
            <option value="todos">Status: todos</option>
            <option value="Ativo">Ativo</option>
            <option value="Pendente">Pendente</option>
            <option value="Desativado">Desativado</option>
          </Form.Select>
        </div>

        <Table responsive className="ta-table align-middle mb-0">
          <thead>
            <tr>
              <th>Usuário</th>
              <th>Perfil de acesso</th>
              <th>Status</th>
              <th>Criado em</th>
              <th className="text-end">Ações</th>
            </tr>
          </thead>
          <tbody>
            {carregando ? (
              <tr>
                <td colSpan={5} className="text-center py-4"><Spinner size="sm" /></td>
              </tr>
            ) : filtrados.length === 0 ? (
              <tr>
                <td colSpan={5} className="text-center ta-card-sub py-4">Nenhum usuário encontrado.</td>
              </tr>
            ) : (
              filtrados.map((u) => {
                const travado = ocupado === u.id_usuario;
                return (
                  <tr key={u.id_usuario}>
                    <td>
                      <div className="small fw-semibold">
                        {u.nome} {u.voce && <span className="ta-pill-dark ms-1">você</span>}
                      </div>
                      <div className="ta-card-sub d-flex align-items-center gap-1">
                        <Mail size={12} /> {u.email}
                      </div>
                    </td>
                    <td className="small">{u.perfil}</td>
                    <td>
                      <span className={`ta-status ${STATUS_CLASSE[u.status]}`}>{u.status}</span>
                      {u.status === 'Pendente' && (
                        <div className="ta-card-sub mt-1" style={{ fontSize: '0.72rem' }}>
                          {u.convite_enviado ? 'aguardando definir senha' : 'convite não enviado'}
                        </div>
                      )}
                    </td>
                    <td className="small text-nowrap">{formatarData(u.criado_em)}</td>
                    <td className="text-end text-nowrap">
                      {travado ? (
                        <Spinner size="sm" />
                      ) : (
                        <div className="d-inline-flex gap-1">
                          <Button
                            size="sm" variant="link" className="ta-acao" title="Editar nome e perfil"
                            onClick={() => { setErroEdicao(''); setEditando({ ...u, id_perfil: String(u.id_perfil) }); }}
                          >
                            <Pencil size={16} />
                          </Button>
                          {u.status !== 'Desativado' && (
                            <Button
                              size="sm" variant="link" className="ta-acao"
                              title={u.status === 'Pendente' ? (u.convite_enviado ? 'Reenviar convite' : 'Enviar convite') : 'Enviar link para redefinir senha'}
                              onClick={() => executar(u, 'reenviar')}
                            >
                              <Send size={16} />
                            </Button>
                          )}
                          {u.status !== 'Desativado' && !u.voce && (
                            <Button
                              size="sm" variant="link" className="ta-acao" title="Copiar link de acesso (sem enviar e-mail)"
                              onClick={async () => {
                                setMensagem(null);
                                setOcupado(u.id_usuario);
                                try { await gerarLink(u, 'manual'); await carregar(); }
                                catch (err) { setMensagem({ tipo: 'danger', texto: err.message }); }
                                finally { setOcupado(null); }
                              }}
                            >
                              <Link2 size={16} />
                            </Button>
                          )}
                          {!u.voce && (u.status === 'Desativado' ? (
                            <Button size="sm" variant="link" className="ta-acao text-success" title="Reativar conta" onClick={() => executar(u, 'reativar')}>
                              <UserCheck size={16} />
                            </Button>
                          ) : (
                            <Button size="sm" variant="link" className="ta-acao text-warning" title="Desativar conta" onClick={() => executar(u, 'desativar')}>
                              <UserX size={16} />
                            </Button>
                          ))}
                          {!u.voce && (
                            <Button size="sm" variant="link" className="ta-acao text-danger" title="Excluir usuário" onClick={() => executar(u, 'excluir')}>
                              <Trash2 size={16} />
                            </Button>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </Table>
      </Card>

      {/* Modal: Adicionar usuário */}
      <Modal show={mostrarConvite} onHide={() => setMostrarConvite(false)} centered>
        <Form onSubmit={enviarConvite} noValidate>
          <Modal.Header closeButton>
            <Modal.Title className="h5 fw-bold">Adicionar usuário</Modal.Title>
          </Modal.Header>
          <Modal.Body>
            {erroConvite && <Alert variant="danger" className="py-2 px-3 small">{erroConvite}</Alert>}
            <Form.Group className="mb-3" controlId="conviteEmail">
              <Form.Label className="ta-label">E-mail *</Form.Label>
              <Form.Control
                type="email" className="ta-input" placeholder="nome@mercadolivre.com" autoFocus
                value={convite.email}
                onChange={(e) => setConvite((c) => ({ ...c, email: e.target.value }))}
              />
            </Form.Group>
            <Form.Group className="mb-3" controlId="convitePerfil">
              <Form.Label className="ta-label">Perfil de acesso *</Form.Label>
              <Form.Select
                className="ta-select" value={convite.id_perfil}
                onChange={(e) => setConvite((c) => ({ ...c, id_perfil: e.target.value }))}
              >
                <option value="">Selecionar perfil</option>
                {perfis.map((p) => (
                  <option key={p.id_perfil} value={p.id_perfil}>{p.nome}</option>
                ))}
              </Form.Select>
            </Form.Group>
            <Form.Group controlId="conviteNome">
              <Form.Label className="ta-label">Nome (opcional)</Form.Label>
              <Form.Control
                className="ta-input" placeholder="Se vazio, usamos o início do e-mail"
                value={convite.nome}
                onChange={(e) => setConvite((c) => ({ ...c, nome: e.target.value }))}
              />
            </Form.Group>
            <p className="ta-card-sub small mt-3 mb-0">
              A pessoa recebe um e-mail com um link seguro para criar a própria senha. Nenhuma senha é
              mostrada ou guardada por aqui.
            </p>
          </Modal.Body>
          <Modal.Footer>
            <Button className="btn-ml-outline" onClick={() => setMostrarConvite(false)}>Cancelar</Button>
            <Button type="submit" className="btn-ml-yellow" disabled={enviando}>
              {enviando ? 'Enviando...' : 'Enviar convite'}
            </Button>
          </Modal.Footer>
        </Form>
      </Modal>

      {/* Modal: Editar usuário */}
      <Modal show={!!editando} onHide={() => setEditando(null)} centered>
        {editando && (
          <Form onSubmit={salvarEdicao}>
            <Modal.Header closeButton>
              <Modal.Title className="h5 fw-bold">Editar usuário</Modal.Title>
            </Modal.Header>
            <Modal.Body>
              {erroEdicao && <Alert variant="danger" className="py-2 px-3 small">{erroEdicao}</Alert>}
              <Form.Group className="mb-3">
                <Form.Label className="ta-label">E-mail</Form.Label>
                <Form.Control className="ta-input" value={editando.email} disabled />
              </Form.Group>
              <Form.Group className="mb-3" controlId="editNome">
                <Form.Label className="ta-label">Nome</Form.Label>
                <Form.Control
                  className="ta-input" value={editando.nome} required minLength={2}
                  onChange={(e) => setEditando((u) => ({ ...u, nome: e.target.value }))}
                />
              </Form.Group>
              <Form.Group controlId="editPerfil">
                <Form.Label className="ta-label">Perfil de acesso</Form.Label>
                <Form.Select
                  className="ta-select" value={editando.id_perfil}
                  onChange={(e) => setEditando((u) => ({ ...u, id_perfil: e.target.value }))}
                >
                  {perfis.map((p) => (
                    <option key={p.id_perfil} value={p.id_perfil}>{p.nome}</option>
                  ))}
                </Form.Select>
              </Form.Group>
            </Modal.Body>
            <Modal.Footer>
              <Button className="btn-ml-outline" onClick={() => setEditando(null)}>Cancelar</Button>
              <Button type="submit" className="btn-ml-yellow">Salvar</Button>
            </Modal.Footer>
          </Form>
        )}
      </Modal>
      <Modal show={!!linkAcesso} onHide={() => setLinkAcesso(null)} centered>
        <Modal.Header closeButton>
          <Modal.Title className="h5">Link de acesso</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          {linkAcesso?.motivo === 'limite' && (
            <Alert variant="warning" className="py-2 px-3 small">
              Não foi possível enviar o e-mail agora (limite de envios ou falha no servidor de e-mail).
              Envie este link para a pessoa por WhatsApp, Teams ou outro canal.
            </Alert>
          )}
          <p className="small mb-2">
            {linkAcesso?.tipo === 'redefinicao' ? 'Link para redefinir a senha de ' : 'Convite para '}
            <strong>{linkAcesso?.email}</strong>. Ao abrir, a pessoa define a própria senha.
            O link funciona uma única vez e expira depois de um tempo; se não abrir, gere outro.
          </p>
          <Form.Control
            id="ta-link-acesso" readOnly value={linkAcesso?.link || ''} size="sm"
            onFocus={(e) => e.target.select()}
          />
        </Modal.Body>
        <Modal.Footer>
          <Button variant="light" onClick={() => setLinkAcesso(null)}>Fechar</Button>
          <Button variant="primary" className="d-flex align-items-center gap-2" onClick={copiarLink}>
            {copiado ? <><Check size={16} /> Copiado</> : <><Copy size={16} /> Copiar link</>}
          </Button>
        </Modal.Footer>
      </Modal>
    </Container>
  );
}
