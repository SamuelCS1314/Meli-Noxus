import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Container, Row, Button, Nav } from 'react-bootstrap';
import { Link, useOutletContext, useSearchParams } from 'react-router-dom';
import { Power, PowerOff } from 'lucide-react';
import CrudTabela, { Info } from '../components/CrudTabela';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../services/api';
import useDadosAtualizados from '../hooks/useDadosAtualizados';

const TIPOS = ['Empresa', 'ONG', 'Instituição social', 'Associação', 'Instituição de ensino', 'Órgão público', 'Outro']
  .map((t) => ({ value: t, label: t }));

export const STATUS_PROJETO = [
  { value: 'planejado', label: 'Planejado' },
  { value: 'ativo', label: 'Ativo' },
  { value: 'pausado', label: 'Pausado' },
  { value: 'concluido', label: 'Concluído' },
  { value: 'cancelado', label: 'Cancelado' },
];
const rotuloStatus = (v) => STATUS_PROJETO.find((s) => s.value === v)?.label || v;
const formatarData = (iso) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '-');

export default function ParceirosProjetos() {
  const { searchTerm = '' } = useOutletContext() || {};
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const aba = params.get('aba') === 'projetos' ? 'projetos' : 'parceiros';
  const idAberto = Number(params.get('id')) || null;
  const podeEditar = user?.pode_editar !== false;
  const podeExcluir = !!user?.eh_admin;

  // listas para os multi-selects (parceiro <-> projeto)
  const [opcoes, setOpcoes] = useState({ parceiros: [], projetos: [] });
  const carregarOpcoes = useCallback(() => {
    Promise.all([apiFetch('/parceiros'), apiFetch('/projetos')])
      .then(([pa, pr]) => setOpcoes({
        parceiros: pa.map((p) => ({ value: p.id_parceiro, label: p.nome, detalhe: p.ativo ? p.tipo_instituicao : 'Inativo' })),
        projetos: pr.map((p) => ({ value: p.id_projeto, label: p.nome, detalhe: rotuloStatus(p.status) })),
      }))
      .catch(() => {});
  }, []);
  useEffect(() => { carregarOpcoes(); }, [carregarOpcoes]);
  useDadosAtualizados(carregarOpcoes);

  const trocarAba = (nova) => setParams(nova === 'projetos' ? { aba: 'projetos' } : {});
  const fecharDetalhe = () => {
    params.delete('id');
    setParams(params, { replace: true });
  };

  const parceiros = useMemo(() => ({
    titulo: 'Parceiros',
    nomeItem: 'Parceiro',
    endpoint: '/parceiros',
    chave: 'id_parceiro',
    campos: [
      { nome: 'nome', rotulo: 'Nome', obrigatorio: true },
      { nome: 'tipo_instituicao', rotulo: 'Tipo de instituição', tipo: 'select', opcoes: TIPOS, placeholder: 'Selecionar' },
      { nome: 'projetos', rotulo: 'Projetos vinculados', tipo: 'multi', opcoes: opcoes.projetos, md: 12, placeholder: 'Selecionar projetos' },
      { nome: 'ativo', rotulo: 'Situação', tipo: 'checkbox', ajuda: 'Parceiro ativo (aparece na seleção de eventos)' },
    ],
    valoresIniciais: { nome: '', tipo_instituicao: '', projetos: [], ativo: true },
    paraFormulario: (p) => ({ nome: p.nome, tipo_instituicao: p.tipo_instituicao || '', projetos: (p.projetos || []).map((x) => x.id_projeto), ativo: p.ativo }),
    paraCorpo: (f) => ({ ...f, tipo_instituicao: f.tipo_instituicao || null }),
    colunas: [
      { titulo: 'Nome', render: (p) => <span className="fw-semibold">{p.nome}</span> },
      { titulo: 'Tipo', render: (p) => p.tipo_instituicao || '-' },
      { titulo: 'Projetos', render: (p) => (p.projetos?.length ? p.projetos.map((x) => x.nome).join(', ') : '-') },
      { titulo: 'Eventos', className: 'text-end', render: (p) => p.total_eventos },
      { titulo: 'Situação', render: (p) => <span className={`ta-status ${p.ativo ? 'ta-status-ativo' : 'ta-status-desativado'}`}>{p.ativo ? 'Ativo' : 'Inativo'}</span> },
    ],
    busca: ['nome', 'tipo_instituicao'],
    filtros: [
      { nome: 'situacao', rotulo: 'Situação', opcoes: [{ value: 'ativo', label: 'Ativos' }, { value: 'inativo', label: 'Inativos' }], teste: (p, v) => p.ativo === (v === 'ativo') },
      { nome: 'tipo', rotulo: 'Tipo', opcoes: TIPOS, teste: (p, v) => p.tipo_instituicao === v },
    ],
    acoes: (p, atualizar) => podeEditar && (
      p.ativo ? (
        <Button size="sm" variant="link" className="ta-acao text-warning" title="Desativar parceiro"
          onClick={() => window.confirm(`Desativar ${p.nome}? Ele deixa de aparecer na seleção de eventos.`) &&
            atualizar(p, { ativo: false }, `${p.nome} foi desativado.`)}>
          <PowerOff size={16} />
        </Button>
      ) : (
        <Button size="sm" variant="link" className="ta-acao text-success" title="Reativar parceiro"
          onClick={() => atualizar(p, { ativo: true }, `${p.nome} foi reativado.`)}>
          <Power size={16} />
        </Button>
      )
    ),
    confirmarExcluir: (p) => `Excluir ${p.nome} definitivamente? Se ele participa de eventos, prefira desativar.`,
    renderDetalhe: (p) => (
      <Row className="g-3">
        <Info rotulo="Tipo">{p.tipo_instituicao}</Info>
        <Info rotulo="Situação">{p.ativo ? 'Ativo' : 'Inativo'}</Info>
        <Info rotulo="Cadastrado em">{formatarData(p.criado_em)}</Info>
        <Info rotulo={`Projetos (${p.projetos?.length || 0})`} md={12}>
          {p.projetos?.length ? p.projetos.map((x) => `${x.nome} (${rotuloStatus(x.status)})`).join(', ') : 'Nenhum projeto.'}
        </Info>
        <Info rotulo={`Eventos (${p.eventos?.length || 0})`} md={12}>
          {p.eventos?.length ? (
            <ul className="mb-0 ps-3">
              {p.eventos.map((e) => <li key={e.id_evento}><Link to={`/eventos?id=${e.id_evento}`}>{e.nome}</Link> · {formatarData(e.data_evento)}</li>)}
            </ul>
          ) : 'Nenhum evento.'}
        </Info>
      </Row>
    ),
  }), [opcoes.projetos, podeEditar]);

  const projetos = useMemo(() => ({
    titulo: 'Projetos',
    nomeItem: 'Projeto',
    endpoint: '/projetos',
    chave: 'id_projeto',
    campos: [
      { nome: 'nome', rotulo: 'Nome', obrigatorio: true },
      { nome: 'status', rotulo: 'Status', tipo: 'select', opcoes: STATUS_PROJETO, obrigatorio: true },
      { nome: 'data_inicio', rotulo: 'Início', tipo: 'date' },
      { nome: 'data_fim', rotulo: 'Término', tipo: 'date' },
      { nome: 'parceiros', rotulo: 'Parceiros', tipo: 'multi', opcoes: opcoes.parceiros, md: 12, placeholder: 'Selecionar parceiros' },
      { nome: 'descricao', rotulo: 'Descrição', tipo: 'textarea', md: 12 },
    ],
    valoresIniciais: { nome: '', status: 'planejado', data_inicio: '', data_fim: '', parceiros: [], descricao: '' },
    paraFormulario: (p) => ({
      nome: p.nome, status: p.status, data_inicio: p.data_inicio || '', data_fim: p.data_fim || '',
      parceiros: (p.parceiros || []).map((x) => x.id_parceiro), descricao: p.descricao || '',
    }),
    paraCorpo: (f) => ({ ...f, data_inicio: f.data_inicio || null, data_fim: f.data_fim || null, descricao: f.descricao || null }),
    colunas: [
      { titulo: 'Nome', render: (p) => <span className="fw-semibold">{p.nome}</span> },
      { titulo: 'Status', render: (p) => <span className={`ta-proj-status ta-proj-${p.status}`}>{rotuloStatus(p.status)}</span> },
      { titulo: 'Período', render: (p) => `${formatarData(p.data_inicio)} – ${formatarData(p.data_fim)}` },
      { titulo: 'Parceiros', render: (p) => (p.parceiros?.length ? p.parceiros.map((x) => x.nome).join(', ') : '-') },
    ],
    busca: ['nome', 'descricao', 'status'],
    filtros: [{ nome: 'status', rotulo: 'Status', opcoes: STATUS_PROJETO, teste: (p, v) => p.status === v }],
    acoes: (p, atualizar) => podeEditar && p.status !== 'cancelado' && (
      <Button size="sm" variant="link" className="ta-acao text-warning" title="Desativar (marcar como Cancelado)"
        onClick={() => window.confirm(`Marcar o projeto ${p.nome} como Cancelado?`) &&
          atualizar(p, { status: 'cancelado' }, `${p.nome} foi cancelado.`)}>
        <PowerOff size={16} />
      </Button>
    ),
    confirmarExcluir: (p) => `Excluir o projeto ${p.nome}? Os parceiros continuam cadastrados.`,
    renderDetalhe: (p) => (
      <Row className="g-3">
        <Info rotulo="Status">{rotuloStatus(p.status)}</Info>
        <Info rotulo="Período">{formatarData(p.data_inicio)} – {formatarData(p.data_fim)}</Info>
        <Info rotulo="Descrição" md={12}>{p.descricao}</Info>
        <Info rotulo={`Parceiros (${p.parceiros?.length || 0})`} md={12}>
          {p.parceiros?.length ? p.parceiros.map((x) => x.nome).join(', ') : 'Nenhum parceiro.'}
        </Info>
      </Row>
    ),
  }), [opcoes.parceiros, podeEditar]);

  const cfg = aba === 'projetos' ? projetos : parceiros;

  return (
    <Container fluid className="px-0">
      <div className="mb-3">
        <h2 className="h4 fw-bold mb-1">Parceiros e projetos</h2>
        <span className="ta-card-sub">Instituições, ONGs e empresas parceiras, e os projetos de atração.</span>
      </div>

      <Nav variant="tabs" className="ta-abas mb-3" activeKey={aba} onSelect={trocarAba}>
        <Nav.Item><Nav.Link eventKey="parceiros">Parceiros</Nav.Link></Nav.Item>
        <Nav.Item><Nav.Link eventKey="projetos">Projetos</Nav.Link></Nav.Item>
      </Nav>

      <CrudTabela
        key={aba}
        {...cfg}
        searchTerm={searchTerm}
        podeCriar={podeEditar}
        podeEditar={podeEditar}
        podeExcluir={podeExcluir}
        idAberto={idAberto}
        onFecharDetalhe={fecharDetalhe}
      />
    </Container>
  );
}
