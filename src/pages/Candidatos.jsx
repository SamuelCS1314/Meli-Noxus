import React, { useMemo } from 'react';
import { Container, Row, Button, Nav } from 'react-bootstrap';
import { Link, useOutletContext, useSearchParams } from 'react-router-dom';
import { ArrowRightCircle, Ban } from 'lucide-react';
import CrudTabela, { Info } from '../components/CrudTabela';
import { useAuth } from '../context/AuthContext';

export const STATUS_CANDIDATO = [
  { value: 'lead', label: 'Lead' },
  { value: 'em_processo', label: 'Em processo' },
  { value: 'contratado', label: 'Contratado' },
  { value: 'descartado', label: 'Descartado' },
];
export const ORIGENS = [
  { value: 'evento', label: 'Evento' },
  { value: 'online', label: 'Online' },
  { value: 'parceiro', label: 'Parceiro' },
  { value: 'indicacao', label: 'Indicação' },
  { value: 'fretado', label: 'Fretado' },
  { value: 'outro', label: 'Outro' },
];
const rotulo = (lista, v) => lista.find((o) => o.value === v)?.label || 'Não informado';
const UFS = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ');

const formatarData = (iso) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '-');
const formatarCpf = (c) => (c && c.length === 11 ? c.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4') : c || '-');

const INICIAL = {
  nome: '', email: '', telefone: '', cpf: '', data_nascimento: '', cidade: '', estado: '', endereco: '',
  status_candidato: 'em_processo', origem: '',
};

export default function Candidatos() {
  const { searchTerm = '' } = useOutletContext() || {};
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const aba = params.get('aba') === 'leads' ? 'leads' : 'candidatos';
  const idAberto = Number(params.get('id')) || null;

  const podeEditar = user?.pode_ver_candidatos !== false;
  const podeExcluir = !!user?.eh_admin;

  const trocarAba = (nova) => setParams(nova === 'leads' ? { aba: 'leads' } : {});
  const fecharDetalhe = () => {
    params.delete('id');
    setParams(params, { replace: true });
  };

  const ehLeads = aba === 'leads';
  const base = useMemo(() => (ehLeads ? (c) => c.status_candidato === 'lead' : (c) => c.status_candidato !== 'lead'), [ehLeads]);

  const campos = [
    { nome: 'nome', rotulo: 'Nome completo', obrigatorio: true },
    { nome: 'email', rotulo: 'E-mail', tipo: 'email' },
    { nome: 'telefone', rotulo: 'Telefone', placeholder: '(11) 99999-9999' },
    { nome: 'cpf', rotulo: 'CPF', placeholder: 'Somente números', ajuda: 'Opcional. Não pode repetir.' },
    { nome: 'data_nascimento', rotulo: 'Data de nascimento', tipo: 'date' },
    { nome: 'cidade', rotulo: 'Cidade' },
    { nome: 'estado', rotulo: 'UF', tipo: 'select', opcoes: UFS.map((u) => ({ value: u, label: u })), placeholder: 'Selecionar' },
    { nome: 'endereco', rotulo: 'Endereço', md: 12 },
    { nome: 'status_candidato', rotulo: 'Status', tipo: 'select', opcoes: STATUS_CANDIDATO, obrigatorio: true },
    { nome: 'origem', rotulo: 'Origem', tipo: 'select', opcoes: ORIGENS },
  ];

  const colunas = [
    { titulo: 'Nome', render: (c) => <span className="fw-semibold">{c.nome}</span> },
    { titulo: 'Contato', render: (c) => <>{c.email || '-'}<div className="ta-card-sub">{c.telefone}</div></> },
    { titulo: 'Cidade', render: (c) => (c.cidade ? `${c.cidade}/${c.estado || ''}` : '-') },
    { titulo: 'Origem', render: (c) => rotulo(ORIGENS, c.origem) },
    ...(ehLeads ? [] : [{
      titulo: 'Status',
      render: (c) => <span className={`ta-cand-status ta-cand-${c.status_candidato}`}>{rotulo(STATUS_CANDIDATO, c.status_candidato)}</span>,
    }]),
    { titulo: 'Inscrições', className: 'text-end', render: (c) => c.total_inscricoes },
    { titulo: 'Cadastro', render: (c) => formatarData(c.criado_em) },
  ];

  const filtros = [
    ...(ehLeads ? [] : [{ nome: 'status', rotulo: 'Status', opcoes: STATUS_CANDIDATO.filter((s) => s.value !== 'lead'), teste: (c, v) => c.status_candidato === v }]),
    { nome: 'origem', rotulo: 'Origem', opcoes: [...ORIGENS, { value: '__nulo', label: 'Não informado' }], teste: (c, v) => (v === '__nulo' ? !c.origem : c.origem === v) },
  ];

  const acoes = (c, atualizar) => (
    <>
      {podeEditar && ehLeads && (
        <Button size="sm" variant="link" className="ta-acao text-success" title="Converter em candidato (Em processo)"
          onClick={() => atualizar(c, { status_candidato: 'em_processo' }, `${c.nome} agora é candidato(a) em processo.`)}>
          <ArrowRightCircle size={16} />
        </Button>
      )}
      {podeEditar && c.status_candidato !== 'descartado' && (
        <Button size="sm" variant="link" className="ta-acao text-warning" title="Desativar (marcar como Descartado)"
          onClick={() => window.confirm(`Marcar ${c.nome} como Descartado?`) &&
            atualizar(c, { status_candidato: 'descartado' }, `${c.nome} foi marcado(a) como Descartado.`)}>
          <Ban size={16} />
        </Button>
      )}
    </>
  );

  const renderDetalhe = (c) => (
    <Row className="g-3">
      <Info rotulo="E-mail">{c.email}</Info>
      <Info rotulo="Telefone">{c.telefone}</Info>
      <Info rotulo="CPF">{formatarCpf(c.cpf)}</Info>
      <Info rotulo="Nascimento">{formatarData(c.data_nascimento)}</Info>
      <Info rotulo="Endereço" md={12}>{[c.endereco, c.cidade && `${c.cidade}/${c.estado || ''}`].filter(Boolean).join(' — ') || '-'}</Info>
      <Info rotulo="Status">{rotulo(STATUS_CANDIDATO, c.status_candidato)}</Info>
      <Info rotulo="Origem">{rotulo(ORIGENS, c.origem)}</Info>
      <Info rotulo={`Inscrições em eventos (${c.inscricoes?.length || 0})`} md={12}>
        {c.inscricoes?.length ? (
          <ul className="mb-0 ps-3">
            {c.inscricoes.map((i) => (
              <li key={i.id_inscricao}>
                <Link to={`/eventos?id=${i.eventos?.id_evento}`}>{i.eventos?.nome}</Link> · {formatarData(i.eventos?.data_evento)} · {i.status_participacao}
              </li>
            ))}
          </ul>
        ) : 'Nenhuma inscrição.'}
      </Info>
    </Row>
  );

  return (
    <Container fluid className="px-0">
      <div className="d-flex flex-wrap justify-content-between align-items-center mb-3 gap-2">
        <div>
          <h2 className="h4 fw-bold mb-1">Candidatos e leads</h2>
          <span className="ta-card-sub">Leads captados em eventos e canais, e candidatos em processo.</span>
        </div>
      </div>

      <Nav variant="tabs" className="ta-abas mb-3" activeKey={aba} onSelect={trocarAba}>
        <Nav.Item><Nav.Link eventKey="candidatos">Candidatos</Nav.Link></Nav.Item>
        <Nav.Item><Nav.Link eventKey="leads">Leads</Nav.Link></Nav.Item>
      </Nav>

      <CrudTabela
        key={aba}
        titulo={ehLeads ? 'Leads' : 'Candidatos'}
        nomeItem={ehLeads ? 'Lead' : 'Candidato'}
        endpoint="/candidatos"
        chave="id_candidato"
        base={base}
        colunas={colunas}
        campos={campos}
        valoresIniciais={{ ...INICIAL, status_candidato: ehLeads ? 'lead' : 'em_processo' }}
        paraFormulario={(c) => Object.fromEntries(Object.keys(INICIAL).map((k) => [k, c[k] ?? '']))}
        busca={['nome', 'email', 'telefone', 'cidade', 'estado', 'cpf']}
        searchTerm={searchTerm}
        filtros={filtros}
        podeCriar={podeEditar}
        podeEditar={podeEditar}
        podeExcluir={podeExcluir}
        confirmarExcluir={(c) => `Excluir ${c.nome} definitivamente? Se tiver inscrições, use "Descartado".`}
        acoes={acoes}
        renderDetalhe={renderDetalhe}
        idAberto={idAberto}
        onFecharDetalhe={fecharDetalhe}
        vazio={ehLeads ? 'Nenhum lead cadastrado ainda.' : 'Nenhum candidato cadastrado ainda.'}
      />
    </Container>
  );
}
