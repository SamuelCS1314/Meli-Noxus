import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Container, Row, Col, Card, Form, Button, Alert, Table, Spinner, Modal, Badge } from 'react-bootstrap';
import { useOutletContext, useSearchParams } from 'react-router-dom';
import { Trash2, Pencil, Eye, X, Plus } from 'lucide-react';
import StatusEvento from '../components/StatusEvento';
import MultiSelect from '../components/MultiSelect';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../services/api';
import useDadosAtualizados from '../hooks/useDadosAtualizados';
import FormularioModal from '../components/FormularioModal';
import {
  LOCAL_INICIAL, camposLocal, corpoLocal, RESPONSAVEL_INICIAL, camposResponsavel, opcoesPerfis,
} from '../forms/cadastros';

const AREAS_INICIAIS = [
  { id: 'ta', nome: 'Talent Attraction', notificar: true },
  { id: 'taops', nome: 'TAOPS', notificar: true },
  { id: 'online', nome: 'Online', notificar: true },
  { id: 'pcd', nome: 'PCD', notificar: true },
  { id: 'divulgacao', nome: 'Divulgação', notificar: true },
  { id: 'parceiros', nome: 'Parceiros', notificar: true },
];

const ESTADO_INICIAL = {
  nome: '',
  data: '',
  horario_inicio: '',
  horario_fim: '',
  local: '',
  status: '',
  vagas: 0,
  responsaveis: [],
  instituicoes: [],
  parceiros: [],
  descricao: '',
};

const formatarData = (iso) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '-');
const hora = (h) => (h ? h.slice(0, 5) : '');

export default function NovoEvento() {
  const { searchTerm = '' } = useOutletContext() || {};
  const [params, setParams] = useSearchParams();
  const { user } = useAuth();
  const podeEditar = user?.pode_editar !== false; // o RLS do Supabase também confere

  const [formData, setFormData] = useState(ESTADO_INICIAL);
  const [editandoId, setEditandoId] = useState(null);
  const [areas, setAreas] = useState(AREAS_INICIAIS);
  const [salvo, setSalvo] = useState('');
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [opcoes, setOpcoes] = useState({ status: [], locais: [], usuarios: [], instituicoes: [], parceiros: [] });

  const [eventos, setEventos] = useState([]);
  const [carregandoEventos, setCarregandoEventos] = useState(true);
  const [filtroStatus, setFiltroStatus] = useState('todos');
  const [salvandoStatus, setSalvandoStatus] = useState(null);
  const [detalhe, setDetalhe] = useState(null); // evento aberto no modal
  const [carregandoDetalhe, setCarregandoDetalhe] = useState(false);
  const topo = useRef(null);

  // Cadastro rápido sem sair do evento: 'local' | 'responsavel' | null
  const [cadastroRapido, setCadastroRapido] = useState(null);
  const [regioes, setRegioes] = useState([]);
  const [perfis, setPerfis] = useState([]);
  const ehAdmin = !!user?.eh_admin;

  const abrirCadastroRapido = (tipo) => {
    if (tipo === 'local' && !regioes.length) apiFetch('/regioes').then(setRegioes).catch(() => {});
    if (tipo === 'responsavel' && !perfis.length) apiFetch('/perfis').then((p) => setPerfis(opcoesPerfis(p))).catch(() => {});
    setCadastroRapido(tipo);
  };

  const salvarLocalRapido = async (form) => {
    const novo = await apiFetch('/locais', { method: 'POST', body: JSON.stringify(corpoLocal(form)) });
    await carregarOpcoes();
    setFormData((prev) => ({ ...prev, local: String(novo.id_local) }));
    setCadastroRapido(null);
    setSalvo(`Local "${form.nome}" cadastrado e selecionado.`);
    setTimeout(() => setSalvo(''), 4000);
  };

  const salvarResponsavelRapido = async (form) => {
    const novo = await apiFetch('/responsaveis', {
      method: 'POST',
      body: JSON.stringify({ nome: form.nome, email: form.email, id_perfil: Number(form.id_perfil) }),
    });
    await carregarOpcoes();
    setFormData((prev) => ({ ...prev, responsaveis: [...new Set([...prev.responsaveis, novo.id_usuario])] }));
    setCadastroRapido(null);
    setSalvo(`Responsável "${form.nome}" cadastrado(a) e adicionado(a) ao evento.`);
    setTimeout(() => setSalvo(''), 4000);
  };

  // ---------- Carregamento ----------
  const carregarOpcoes = useCallback(
    () =>
      apiFetch('/opcoes')
        .then((data) => {
          setOpcoes(data);
          if (data.status?.length) {
            setFormData((prev) => ({ ...prev, status: prev.status || String(data.status[0].id_status) }));
          }
        })
        .catch((err) => setErro(err.message)),
    []
  );

  const carregarEventos = useCallback(
    () =>
      apiFetch('/eventos')
        .then(setEventos)
        .catch((err) => setErro(err.message))
        .finally(() => setCarregandoEventos(false)),
    []
  );

  useEffect(() => {
    carregarOpcoes();
    carregarEventos();
  }, [carregarOpcoes, carregarEventos]);

  // Outras telas cadastraram responsáveis, parceiros etc.: atualiza listas e opções
  useDadosAtualizados(() => {
    carregarEventos();
    carregarOpcoes();
  });

  // ---------- Abrir evento pelo link (?id=) — usado pela pesquisa global ----------
  const abrirDetalhe = useCallback(async (id) => {
    setCarregandoDetalhe(true);
    setDetalhe({ id_evento: id });
    try {
      setDetalhe(await apiFetch(`/eventos/${id}`));
    } catch (err) {
      setDetalhe(null);
      setErro(err.message);
    } finally {
      setCarregandoDetalhe(false);
    }
  }, []);

  useEffect(() => {
    const id = Number(params.get('id'));
    if (id) abrirDetalhe(id);
  }, [params, abrirDetalhe]);

  const fecharDetalhe = () => {
    setDetalhe(null);
    if (params.get('id')) {
      params.delete('id');
      setParams(params, { replace: true });
    }
  };

  // ---------- Opções dos selects ----------
  const opcoesResponsaveis = useMemo(
    () => opcoes.usuarios.map((u) => ({ value: u.id_usuario, label: u.nome, detalhe: u.perfis?.nome })),
    [opcoes.usuarios]
  );
  const opcoesInstituicoes = useMemo(
    () => opcoes.instituicoes.map((i) => ({ value: i.id_instituicao, label: i.nome })),
    [opcoes.instituicoes]
  );
  const opcoesParceiros = useMemo(
    () => (opcoes.parceiros || []).map((p) => ({ value: p.id_parceiro, label: p.nome })),
    [opcoes.parceiros]
  );

  // ---------- Lista ----------
  const eventosFiltrados = useMemo(() => {
    const termo = searchTerm.trim().toLowerCase();
    return eventos.filter((ev) => {
      if (filtroStatus !== 'todos' && ev.status !== filtroStatus) return false;
      if (!termo) return true;
      return [ev.nome, ev.status, ev.local_nome, ev.cidade, ev.estado, ev.regiao,
        ev.instituicoes, ev.parceiros, ev.responsaveis, ev.descricao]
        .some((campo) => (campo || '').toLowerCase().includes(termo));
    });
  }, [eventos, searchTerm, filtroStatus]);

  // ---------- Formulário ----------
  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };
  const setCampo = (nome) => (valor) => setFormData((prev) => ({ ...prev, [nome]: valor }));

  const toggleNotificacao = (id) =>
    setAreas((prev) => prev.map((a) => (a.id === id ? { ...a, notificar: !a.notificar } : a)));

  const handleReset = () => {
    setFormData({ ...ESTADO_INICIAL, status: String(opcoes.status[0]?.id_status ?? '') });
    setEditandoId(null);
    setAreas(AREAS_INICIAIS);
    setErro('');
  };

  const iniciarEdicao = async (id) => {
    setErro('');
    setSalvo('');
    try {
      const ev = await apiFetch(`/eventos/${id}`);
      setFormData({
        nome: ev.nome || '',
        data: ev.data_evento || '',
        horario_inicio: hora(ev.horario_inicio),
        horario_fim: hora(ev.horario_fim),
        local: ev.id_local ? String(ev.id_local) : '',
        status: String(ev.id_status),
        vagas: ev.quantidade_vagas ?? 0,
        responsaveis: (ev.responsaveis || []).map((r) => r.id_usuario),
        instituicoes: (ev.instituicoes || []).map((i) => i.id_instituicao),
        parceiros: (ev.parceiros || []).map((p) => p.id_parceiro),
        descricao: ev.descricao || '',
      });
      setEditandoId(id);
      setDetalhe(null);
      topo.current?.scrollIntoView({ behavior: 'smooth' });
    } catch (err) {
      setErro(err.message);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErro('');
    setSalvando(true);
    const corpo = {
      nome: formData.nome,
      data_evento: formData.data,
      horario_inicio: formData.horario_inicio || null,
      horario_fim: formData.horario_fim || null,
      id_status: Number(formData.status),
      id_local: formData.local ? Number(formData.local) : null,
      quantidade_vagas: Number(formData.vagas) || 0,
      descricao: formData.descricao || null,
      responsaveis: formData.responsaveis,
      instituicoes: formData.instituicoes,
      parceiros: formData.parceiros,
    };
    try {
      if (editandoId) {
        await apiFetch(`/eventos/${editandoId}`, { method: 'PATCH', body: JSON.stringify(corpo) });
        setSalvo(`Evento "${formData.nome}" atualizado.`);
      } else {
        await apiFetch('/eventos', { method: 'POST', body: JSON.stringify(corpo) });
        setSalvo(`Evento "${formData.nome}" salvo e encaminhado às áreas selecionadas.`);
      }
      setTimeout(() => setSalvo(''), 5000);
      handleReset();
      carregarEventos();
    } catch (err) {
      setErro(err.message);
    } finally {
      setSalvando(false);
    }
  };

  // ---------- Ações da lista ----------
  const alterarStatus = async (ev, idStatus) => {
    const novo = opcoes.status.find((s) => s.id_status === idStatus);
    if (!novo || novo.nome === ev.status) return;
    const anterior = ev.status;
    setErro('');
    setSalvandoStatus(ev.id_evento);
    setEventos((lista) => lista.map((e) => (e.id_evento === ev.id_evento ? { ...e, status: novo.nome } : e)));
    try {
      await apiFetch(`/eventos/${ev.id_evento}`, { method: 'PATCH', body: JSON.stringify({ id_status: idStatus }) });
    } catch (err) {
      setEventos((lista) => lista.map((e) => (e.id_evento === ev.id_evento ? { ...e, status: anterior } : e)));
      setErro(`Não foi possível alterar o status: ${err.message}`);
    } finally {
      setSalvandoStatus(null);
    }
  };

  const removerEvento = async (ev) => {
    if (!window.confirm(`Apagar o evento "${ev.nome}"? Essa ação não pode ser desfeita.`)) return;
    setErro('');
    try {
      await apiFetch(`/eventos/${ev.id_evento}`, { method: 'DELETE' });
      if (editandoId === ev.id_evento) handleReset();
      await carregarEventos();
    } catch (err) {
      setErro(err.message);
    }
  };

  return (
    <Container fluid className="px-0">
      <div ref={topo} className="d-flex flex-wrap justify-content-between align-items-center mb-4 gap-2">
        <h2 className="h4 fw-bold mb-0">{editandoId ? 'Editar evento' : 'Novo evento'}</h2>
        <div className="d-flex align-items-center gap-3 flex-wrap">
          <span className="ta-card-sub">Cadastre uma vez. Todas as áreas recebem.</span>
          <Button
            type="button"
            className="btn-ml-outline btn-sm"
            onClick={() => document.getElementById('eventos-cadastrados')?.scrollIntoView({ behavior: 'smooth' })}
          >
            Ver eventos cadastrados ({eventosFiltrados.length})
          </Button>
        </div>
      </div>

      {salvo && <Alert variant="success" className="py-2 px-3">{salvo}</Alert>}
      {erro && <Alert variant="danger" className="py-2 px-3" dismissible onClose={() => setErro('')}>{erro}</Alert>}

      {podeEditar ? (
        <Row className="g-4">
          <Col lg={8}>
            <Card className={`ta-card p-4 ${editandoId ? 'ta-card-editando' : ''}`}>
              <div className="d-flex justify-content-between align-items-center mb-4">
                <h5 className="fw-semibold mb-0">Dados do evento</h5>
                {editandoId && (
                  <Badge bg="" className="ta-pill-dark d-flex align-items-center gap-1">
                    Editando #{editandoId}
                    <button type="button" className="btn btn-link p-0 text-reset" onClick={handleReset} aria-label="Cancelar edição">
                      <X size={13} />
                    </button>
                  </Badge>
                )}
              </div>

              <Form onSubmit={handleSubmit}>
                <Row className="g-3">
                  <Col md={6}>
                    <Form.Group controlId="eventoNome">
                      <Form.Label className="ta-label">Nome</Form.Label>
                      <Form.Control type="text" name="nome" placeholder="Nome do evento" className="ta-input"
                        value={formData.nome} onChange={handleChange} required minLength={2} />
                    </Form.Group>
                  </Col>
                  <Col md={6}>
                    <Form.Group controlId="eventoData">
                      <Form.Label className="ta-label">Data do evento</Form.Label>
                      <Form.Control type="date" name="data" className="ta-input"
                        value={formData.data} onChange={handleChange} required />
                    </Form.Group>
                  </Col>
                  <Col md={3} xs={6}>
                    <Form.Group controlId="eventoInicio">
                      <Form.Label className="ta-label">Início</Form.Label>
                      <Form.Control type="time" name="horario_inicio" className="ta-input"
                        value={formData.horario_inicio} onChange={handleChange} />
                    </Form.Group>
                  </Col>
                  <Col md={3} xs={6}>
                    <Form.Group controlId="eventoFim">
                      <Form.Label className="ta-label">Término</Form.Label>
                      <Form.Control type="time" name="horario_fim" className="ta-input"
                        value={formData.horario_fim} onChange={handleChange} />
                    </Form.Group>
                  </Col>
                  <Col md={6}>
                    <Form.Group controlId="eventoLocal">
                      <div className="d-flex justify-content-between align-items-baseline">
                        <Form.Label className="ta-label">Local</Form.Label>
                        <button type="button" className="ta-link-acao" onClick={() => abrirCadastroRapido('local')}>
                          <Plus size={13} /> Novo local
                        </button>
                      </div>
                      <Form.Select name="local" className="ta-select" value={formData.local} onChange={handleChange}>
                        <option value="">Selecionar local</option>
                        {opcoes.locais.map((l) => (
                          <option key={l.id_local} value={l.id_local}>
                            {l.nome || l.cidade} - {l.cidade}/{l.estado}
                          </option>
                        ))}
                      </Form.Select>
                    </Form.Group>
                  </Col>
                  <Col md={6}>
                    <Form.Group controlId="eventoStatus">
                      <Form.Label className="ta-label">Status</Form.Label>
                      <Form.Select name="status" className="ta-select" value={formData.status} onChange={handleChange}>
                        {opcoes.status.map((st) => (
                          <option key={st.id_status} value={st.id_status}>{st.nome}</option>
                        ))}
                      </Form.Select>
                    </Form.Group>
                  </Col>
                  <Col md={6}>
                    <Form.Group controlId="eventoVagas">
                      <Form.Label className="ta-label">Quantidade de vagas</Form.Label>
                      <Form.Control type="number" name="vagas" min={0} className="ta-input"
                        value={formData.vagas} onChange={handleChange} />
                    </Form.Group>
                  </Col>

                  <Col xs={12}>
                    <Form.Group>
                      <div className="d-flex justify-content-between align-items-baseline">
                        <Form.Label className="ta-label" htmlFor="eventoResponsaveis">
                          Responsáveis {formData.responsaveis.length > 0 && <span className="ta-card-sub">({formData.responsaveis.length} selecionados)</span>}
                        </Form.Label>
                        {ehAdmin && (
                          <button type="button" className="ta-link-acao" onClick={() => abrirCadastroRapido('responsavel')}>
                            <Plus size={13} /> Novo responsável
                          </button>
                        )}
                      </div>
                      <MultiSelect
                        id="eventoResponsaveis"
                        opcoes={opcoesResponsaveis}
                        valor={formData.responsaveis}
                        onChange={setCampo('responsaveis')}
                        placeholder="Selecionar um ou mais responsáveis"
                        vazio={ehAdmin ? 'Nenhum responsável encontrado. Use "Novo responsável" acima.' : 'Nenhum responsável encontrado. Peça ao administrador para cadastrar.'}
                      />
                    </Form.Group>
                  </Col>
                  <Col md={6}>
                    <Form.Group>
                      <Form.Label className="ta-label" htmlFor="eventoInstituicoes">Instituições participantes</Form.Label>
                      <MultiSelect
                        id="eventoInstituicoes"
                        opcoes={opcoesInstituicoes}
                        valor={formData.instituicoes}
                        onChange={setCampo('instituicoes')}
                        placeholder="Selecionar instituições"
                      />
                    </Form.Group>
                  </Col>
                  <Col md={6}>
                    <Form.Group>
                      <Form.Label className="ta-label" htmlFor="eventoParceiros">Parceiros</Form.Label>
                      <MultiSelect
                        id="eventoParceiros"
                        opcoes={opcoesParceiros}
                        valor={formData.parceiros}
                        onChange={setCampo('parceiros')}
                        placeholder="Selecionar parceiros"
                      />
                    </Form.Group>
                  </Col>

                  <Col xs={12}>
                    <Form.Group controlId="eventoDescricao">
                      <Form.Label className="ta-label">Descrição</Form.Label>
                      <Form.Control as="textarea" rows={3} name="descricao" placeholder="Detalhes da ação"
                        className="ta-input" value={formData.descricao} onChange={handleChange} />
                    </Form.Group>
                  </Col>

                  <Col xs={12} className="d-flex gap-2 pt-2">
                    <Button type="submit" className="btn-ml-yellow" disabled={salvando}>
                      {salvando ? 'Salvando...' : editandoId ? 'Salvar alterações' : 'Salvar evento'}
                    </Button>
                    <Button type="button" className="btn-ml-outline" onClick={handleReset}>
                      {editandoId ? 'Cancelar edição' : 'Limpar'}
                    </Button>
                  </Col>
                </Row>
              </Form>
            </Card>
          </Col>

          <Col lg={4}>
            <Card className="ta-card p-4 h-100">
              <h5 className="fw-semibold mb-3">Disponibilizado automaticamente para</h5>
              <div className="d-flex flex-column">
                {areas.map((area) => (
                  <div key={area.id} className="d-flex justify-content-between align-items-center py-3 border-bottom"
                    style={{ borderColor: 'var(--ml-card-border)' }}>
                    <span className="small fw-medium">{area.nome}</span>
                    <button type="button" onClick={() => toggleNotificacao(area.id)}
                      className={`ta-notify-btn ${area.notificar ? '' : 'active'}`}>
                      {area.notificar ? 'Notificar' : 'Silenciado'}
                    </button>
                  </div>
                ))}
              </div>
            </Card>
          </Col>
        </Row>
      ) : (
        <Alert variant="info" className="py-2 px-3">
          Seu perfil ({user?.perfil}) pode visualizar os eventos, mas não cadastrar ou alterar.
        </Alert>
      )}

      {/* Eventos cadastrados */}
      <Card id="eventos-cadastrados" className="ta-card p-4 mt-4">
        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
          <h5 className="fw-semibold mb-0">
            Eventos cadastrados{' '}
            <span className="ta-card-sub">
              ({eventosFiltrados.length} de {eventos.length}
              {searchTerm.trim() ? ` · busca: "${searchTerm.trim()}"` : ''})
            </span>
          </h5>
          <Form.Select className="ta-filter-pill" style={{ maxWidth: 220 }} value={filtroStatus}
            onChange={(e) => setFiltroStatus(e.target.value)} aria-label="Filtrar eventos por status">
            <option value="todos">Status: todos</option>
            {opcoes.status.map((st) => (
              <option key={st.id_status} value={st.nome}>{st.nome}</option>
            ))}
          </Form.Select>
        </div>

        <Table responsive className="ta-table align-middle mb-0">
          <thead>
            <tr>
              <th>Data</th>
              <th>Evento</th>
              <th>Status</th>
              <th>Local</th>
              <th className="text-end">Vagas</th>
              <th className="text-end">Inscritos</th>
              <th>Responsáveis</th>
              <th className="text-end">Ações</th>
            </tr>
          </thead>
          <tbody>
            {carregandoEventos ? (
              <tr><td colSpan={8} className="text-center py-4"><Spinner size="sm" /></td></tr>
            ) : eventosFiltrados.length === 0 ? (
              <tr><td colSpan={8} className="text-center ta-card-sub py-4">Nenhum evento encontrado.</td></tr>
            ) : (
              eventosFiltrados.map((ev) => (
                <tr key={ev.id_evento} className={editandoId === ev.id_evento ? 'ta-linha-destaque' : ''}>
                  <td className="small text-nowrap">{formatarData(ev.data_evento)}</td>
                  <td className="small fw-semibold">{ev.nome}</td>
                  <td>
                    <StatusEvento status={ev.status} opcoes={opcoes.status} podeEditar={podeEditar}
                      salvando={salvandoStatus === ev.id_evento} onChange={(id) => alterarStatus(ev, id)} />
                  </td>
                  <td className="small">
                    {ev.local_nome || '-'}
                    {ev.cidade ? <div className="ta-card-sub">{ev.cidade}/{ev.estado}</div> : null}
                  </td>
                  <td className="small text-end">{ev.quantidade_vagas}</td>
                  <td className="small text-end">{ev.total_inscritos}</td>
                  <td className="small">
                    {ev.responsaveis ? (
                      <div className="d-flex flex-wrap gap-1">
                        {String(ev.responsaveis).split(', ').map((n) => <span key={n} className="ta-chip ta-chip-sm">{n}</span>)}
                      </div>
                    ) : '-'}
                  </td>
                  <td className="text-end text-nowrap">
                    <Button size="sm" variant="link" className="ta-acao" title="Ver detalhes" onClick={() => abrirDetalhe(ev.id_evento)}>
                      <Eye size={16} />
                    </Button>
                    {podeEditar && (
                      <>
                        <Button size="sm" variant="link" className="ta-acao" title="Editar evento" onClick={() => iniciarEdicao(ev.id_evento)}>
                          <Pencil size={16} />
                        </Button>
                        <Button size="sm" variant="link" className="ta-acao text-danger" title="Apagar evento" onClick={() => removerEvento(ev)}>
                          <Trash2 size={16} />
                        </Button>
                      </>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </Table>
      </Card>

      {/* Cadastros rápidos */}
      <FormularioModal
        show={cadastroRapido === 'local'}
        titulo="Novo local"
        campos={camposLocal(regioes)}
        valoresIniciais={LOCAL_INICIAL}
        onSalvar={salvarLocalRapido}
        onFechar={() => setCadastroRapido(null)}
        textoSalvar="Cadastrar e selecionar"
      />
      {ehAdmin && (
        <FormularioModal
          show={cadastroRapido === 'responsavel'}
          titulo="Novo responsável"
          campos={camposResponsavel(perfis)}
          valoresIniciais={RESPONSAVEL_INICIAL}
          onSalvar={salvarResponsavelRapido}
          onFechar={() => setCadastroRapido(null)}
          textoSalvar="Cadastrar e adicionar ao evento"
        />
      )}

      {/* Detalhes do evento */}
      <Modal show={!!detalhe} onHide={fecharDetalhe} centered size="lg">
        <Modal.Header closeButton>
          <Modal.Title className="h5 fw-bold">{detalhe?.nome || 'Evento'}</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          {carregandoDetalhe || !detalhe?.nome ? (
            <div className="text-center py-4"><Spinner size="sm" /></div>
          ) : (
            <Row className="g-3 small">
              <Col md={4}><div className="ta-label">Data</div>{formatarData(detalhe.data_evento)} {hora(detalhe.horario_inicio) && `· ${hora(detalhe.horario_inicio)}–${hora(detalhe.horario_fim)}`}</Col>
              <Col md={4}><div className="ta-label">Status</div><StatusEvento status={detalhe.status_eventos?.nome} podeEditar={false} /></Col>
              <Col md={4}><div className="ta-label">Vagas / inscritos</div>{detalhe.quantidade_vagas} / {detalhe.total_inscritos ?? 0} ({detalhe.total_compareceram ?? 0} compareceram)</Col>
              <Col md={12}><div className="ta-label">Local</div>{detalhe.locais ? `${detalhe.locais.nome || ''} — ${detalhe.locais.endereco || ''} ${detalhe.locais.cidade}/${detalhe.locais.estado}` : 'Não definido'}</Col>
              <Col md={12}>
                <div className="ta-label">Responsáveis</div>
                <div className="d-flex flex-wrap gap-1">
                  {detalhe.responsaveis?.length ? detalhe.responsaveis.map((r) => <span key={r.id_usuario} className="ta-chip">{r.nome}</span>) : '-'}
                </div>
              </Col>
              <Col md={6}>
                <div className="ta-label">Instituições</div>
                {detalhe.instituicoes?.length ? detalhe.instituicoes.map((i) => i.nome).join(', ') : '-'}
              </Col>
              <Col md={6}>
                <div className="ta-label">Parceiros</div>
                {detalhe.parceiros?.length ? detalhe.parceiros.map((p) => p.nome).join(', ') : '-'}
              </Col>
              {detalhe.descricao && <Col md={12}><div className="ta-label">Descrição</div>{detalhe.descricao}</Col>}
            </Row>
          )}
        </Modal.Body>
        <Modal.Footer>
          <Button className="btn-ml-outline" onClick={fecharDetalhe}>Fechar</Button>
          {podeEditar && detalhe?.id_evento && (
            <Button className="btn-ml-yellow" onClick={() => { const id = detalhe.id_evento; fecharDetalhe(); iniciarEdicao(id); }}>
              Editar evento
            </Button>
          )}
        </Modal.Footer>
      </Modal>
    </Container>
  );
}
