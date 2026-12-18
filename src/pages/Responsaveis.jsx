import React, { useEffect, useState } from 'react';
import { Container, Row, Button } from 'react-bootstrap';
import { Link, useOutletContext } from 'react-router-dom';
import { UserX, UserCheck } from 'lucide-react';
import CrudTabela, { Info } from '../components/CrudTabela';
import { apiFetch } from '../services/api';
import { camposResponsavel, opcoesPerfis, RESPONSAVEL_INICIAL } from '../forms/cadastros';

const formatarData = (iso) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '-');

export default function Responsaveis() {
  const { searchTerm = '' } = useOutletContext() || {};
  const [perfis, setPerfis] = useState([]);
  const [perfisAdmin, setPerfisAdmin] = useState([]);

  useEffect(() => {
    apiFetch('/perfis')
      .then((p) => {
        setPerfis(opcoesPerfis(p));
        setPerfisAdmin(p.filter((x) => x.codigo === 'admin').map((x) => x.id_perfil));
      })
      .catch(() => {});
  }, []);
  // administradores são geridos em Gerenciamento de usuários
  const editavel = (r) => !perfisAdmin.includes(r.id_perfil);

  const campos = camposResponsavel(perfis);

  const colunas = [
    { titulo: 'Nome', render: (r) => <span className="fw-semibold">{r.nome}</span> },
    { titulo: 'E-mail', render: (r) => r.email },
    { titulo: 'Área', render: (r) => (editavel(r) ? r.perfil || '-' : <span title="Gerido em Gerenciamento de usuários">{r.perfil}</span>) },
    { titulo: 'Acesso ao sistema', render: (r) => (r.tem_acesso ? 'Tem login' : 'Só responsável') },
    { titulo: 'Eventos', className: 'text-end', render: (r) => r.total_eventos },
    { titulo: 'Situação', render: (r) => <span className={`ta-status ${r.ativo ? 'ta-status-ativo' : 'ta-status-desativado'}`}>{r.ativo ? 'Ativo' : 'Desativado'}</span> },
  ];

  const acoes = (r, atualizar) =>
    r.ativo ? (
      <Button size="sm" variant="link" className="ta-acao text-warning" title="Desativar"
        onClick={() => window.confirm(`Desativar ${r.nome}? Deixa de aparecer na seleção de eventos${r.tem_acesso ? ' e perde o acesso ao sistema' : ''}.`) &&
          atualizar(r, { ativo: false }, `${r.nome} foi desativado(a).`)}>
        <UserX size={16} />
      </Button>
    ) : (
      <Button size="sm" variant="link" className="ta-acao text-success" title="Reativar"
        onClick={() => atualizar(r, { ativo: true }, `${r.nome} foi reativado(a).`)}>
        <UserCheck size={16} />
      </Button>
    );

  const renderDetalhe = (r) => (
    <Row className="g-3">
      <Info rotulo="E-mail">{r.email}</Info>
      <Info rotulo="Área">{r.perfil}</Info>
      <Info rotulo="Situação">{r.ativo ? 'Ativo' : 'Desativado'}</Info>
      <Info rotulo="Acesso ao sistema">{r.tem_acesso ? 'Tem login' : 'Sem login (convite em Gerenciamento de usuários)'}</Info>
      <Info rotulo={`Eventos sob responsabilidade (${r.eventos?.length || 0})`} md={12}>
        {r.eventos?.length ? (
          <ul className="mb-0 ps-3">
            {r.eventos.map((e) => (
              <li key={e.id_evento}><Link to={`/eventos?id=${e.id_evento}`}>{e.nome}</Link> · {formatarData(e.data_evento)} · {e.status}</li>
            ))}
          </ul>
        ) : 'Nenhum evento.'}
      </Info>
    </Row>
  );

  return (
    <Container fluid className="px-0">
      <div className="mb-3">
        <h2 className="h4 fw-bold mb-1">Responsáveis</h2>
        <span className="ta-card-sub">Pessoas que podem ser responsáveis por eventos. Não precisam ter login no sistema.</span>
      </div>
      <CrudTabela
        titulo="Responsáveis"
        nomeItem="Responsável"
        endpoint="/responsaveis"
        chave="id_usuario"
        colunas={colunas}
        campos={campos}
        valoresIniciais={RESPONSAVEL_INICIAL}
        paraFormulario={(r) => ({ nome: r.nome, email: r.email, id_perfil: r.id_perfil ? String(r.id_perfil) : '' })}
        paraCorpo={(f, item) => {
          const corpo = { nome: f.nome, id_perfil: Number(f.id_perfil) };
          if (!item?.tem_acesso) corpo.email = f.email;
          return corpo;
        }}
        busca={['nome', 'email', 'perfil']}
        searchTerm={searchTerm}
        filtros={[
          { nome: 'situacao', rotulo: 'Situação', opcoes: [{ value: 'ativo', label: 'Ativos' }, { value: 'inativo', label: 'Desativados' }], teste: (r, v) => r.ativo === (v === 'ativo') },
          { nome: 'acesso', rotulo: 'Acesso', opcoes: [{ value: 'sim', label: 'Tem login' }, { value: 'nao', label: 'Só responsável' }], teste: (r, v) => r.tem_acesso === (v === 'sim') },
        ]}
        podeCriar
        podeEditar
        podeExcluir={false}
        editavel={editavel}
        acoes={acoes}
        renderDetalhe={renderDetalhe}
        vazio="Nenhum responsável cadastrado."
      />
    </Container>
  );
}
