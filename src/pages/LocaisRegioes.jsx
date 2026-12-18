import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Container, Row, Col, Card, Form, Button, Table, Spinner, Alert } from 'react-bootstrap';
import { Link, useOutletContext, useSearchParams } from 'react-router-dom';
import { Download, Plus, Pencil, X } from 'lucide-react';
import CrudTabela, { Info } from '../components/CrudTabela';
import FormularioModal from '../components/FormularioModal';
import MapaCobertura, { COR_COBERTURA } from '../components/MapaCobertura';
import { useAuth } from '../context/AuthContext';
import { apiFetch } from '../services/api';
import useDadosAtualizados from '../hooks/useDadosAtualizados';
import { coordenadasDaRegiao } from '../services/geo';
import { UFS, LOCAL_INICIAL, camposLocal, corpoLocal, localParaFormulario } from '../forms/cadastros';

const BADGE_CLASS = { Atendida: 'badge-atendida', Saturada: 'badge-saturada', Potencial: 'badge-potencial' };
const COBERTURAS = ['Atendida', 'Saturada', 'Potencial'];
const AJUDA_COBERTURA = 'Potencial: nenhum evento. Atendida: 1 a 9 eventos ativos ou realizados. Saturada: 10 ou mais.';
const chaveRegiao = (r) => `${r.id}|${r.nome}|${r.estado}`;
const formatarData = (iso) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '-');

const CAMPOS_REGIAO = [
  { nome: 'nome', rotulo: 'Nome da região', obrigatorio: true, md: 8, placeholder: 'Ex.: Campinas e Região' },
  { nome: 'estado', rotulo: 'UF', tipo: 'select', opcoes: UFS, obrigatorio: true, md: 4 },
];

export default function LocaisRegioes() {
  const { searchTerm = '' } = useOutletContext() || {};
  const { user } = useAuth();
  const podeEditar = user?.pode_editar !== false;
  const [params, setParams] = useSearchParams();

  const [regioes, setRegioes] = useState([]);
  const [locais, setLocais] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [filtroRegiao, setFiltroRegiao] = useState('todas');
  const [filtroStatus, setFiltroStatus] = useState('todos');
  const [filtroParceiro, setFiltroParceiro] = useState('todos');
  const [localSelecionado, setLocalSelecionado] = useState(null);
  const [modalRegiao, setModalRegiao] = useState(null); // null | {} (nova) | região em edição
  const [aviso, setAviso] = useState('');

  const carregar = useCallback(
    () =>
      Promise.all([apiFetch('/regioes'), apiFetch('/locais')])
        .then(([r, l]) => {
          setRegioes(r);
          setLocais(l);
          setErro('');
        })
        .catch((e) => setErro(`Não foi possível carregar locais e regiões: ${e.message}`))
        .finally(() => setCarregando(false)),
    []
  );
  useEffect(() => { carregar(); }, [carregar]);
  useDadosAtualizados(carregar);

  // Vindo da pesquisa global: ?regiao=Nome - UF  ou  ?local=ID
  useEffect(() => {
    const r = params.get('regiao');
    if (r) setFiltroRegiao(r);
  }, [params]);
  const localAberto = Number(params.get('local')) || null;
  const fecharLocal = () => {
    params.delete('local');
    setParams(params, { replace: true });
  };

  const regiaoPorId = useMemo(() => Object.fromEntries(regioes.map((r) => [r.id, r])), [regioes]);
  const opcoesParceiro = useMemo(
    () => [...new Set(regioes.flatMap((r) => (r.parceiro ? r.parceiro.split(', ') : [])))].sort(),
    [regioes]
  );

  const regioesFiltradas = useMemo(() => {
    const termo = searchTerm.trim().toLowerCase();
    return regioes.filter(
      (r) =>
        (filtroRegiao === 'todas' || r.regiao === filtroRegiao) &&
        (filtroStatus === 'todos' || r.status === filtroStatus) &&
        (filtroParceiro === 'todos' || r.parceiro.split(', ').includes(filtroParceiro)) &&
        (!termo || r.regiao.toLowerCase().includes(termo) || r.parceiro.toLowerCase().includes(termo))
    );
  }, [regioes, searchTerm, filtroRegiao, filtroStatus, filtroParceiro]);

  // Locais seguem os mesmos filtros (pela região de cada um)
  const filtrando = filtroRegiao !== 'todas' || filtroStatus !== 'todos' || filtroParceiro !== 'todos';
  const idsRegioesVisiveis = useMemo(() => new Set(regioesFiltradas.map((r) => r.id)), [regioesFiltradas]);
  const baseLocais = useCallback(
    (l) => !filtrando || (l.id_regiao != null && idsRegioesVisiveis.has(l.id_regiao)),
    [filtrando, idsRegioesVisiveis]
  );
  const locaisComCobertura = useMemo(
    () => locais.filter(baseLocais).map((l) => ({ ...l, cobertura: regiaoPorId[l.id_regiao]?.status || 'Sem região' })),
    [locais, baseLocais, regiaoPorId]
  );
  const semCoordenadas = locaisComCobertura.filter((l) => l.latitude == null).length;

  // ---------- Posição de cada região no mapa ----------
  // 1) média dos locais da região que têm coordenadas;
  // 2) sem locais com coordenadas (ex.: regiões em potencial): busca pelo nome da região (fica em cache no navegador).
  const centroPorLocais = useMemo(() => {
    const soma = {};
    locais.forEach((l) => {
      if (l.id_regiao == null || l.latitude == null || l.longitude == null) return;
      const s = (soma[l.id_regiao] ||= { lat: 0, lng: 0, n: 0 });
      s.lat += Number(l.latitude);
      s.lng += Number(l.longitude);
      s.n += 1;
    });
    return Object.fromEntries(Object.entries(soma).map(([id, s]) => [id, [s.lat / s.n, s.lng / s.n]]));
  }, [locais]);

  const [centrosBuscados, setCentrosBuscados] = useState({}); // chaveRegiao -> [lat, lng] | null
  const [localizando, setLocalizando] = useState(0);
  const pedidos = useRef(new Set());
  useEffect(() => {
    const faltando = regioesFiltradas.filter((r) => !centroPorLocais[r.id] && !pedidos.current.has(chaveRegiao(r)));
    if (!faltando.length) return;
    faltando.forEach((r) => pedidos.current.add(chaveRegiao(r)));
    setLocalizando((n) => n + faltando.length);
    (async () => {
      for (const r of faltando) {
        let centro = null;
        try {
          centro = await coordenadasDaRegiao(r.nome, r.estado);
        } catch {
          centro = null;
        }
        setCentrosBuscados((c) => ({ ...c, [chaveRegiao(r)]: centro }));
        setLocalizando((n) => n - 1);
      }
    })();
  }, [regioesFiltradas, centroPorLocais]);

  const regioesNoMapa = useMemo(
    () =>
      regioesFiltradas.map((r) => {
        const pelosLocais = centroPorLocais[r.id];
        const peloNome = centrosBuscados[chaveRegiao(r)];
        return { ...r, centro: pelosLocais || peloNome || null, centroAproximado: !pelosLocais && !!peloNome };
      }),
    [regioesFiltradas, centroPorLocais, centrosBuscados]
  );
  const regioesSemPosicao = regioesNoMapa.filter((r) => !r.centro && chaveRegiao(r) in centrosBuscados);

  const contagemCobertura = useMemo(() => {
    const c = { Atendida: 0, Saturada: 0, Potencial: 0 };
    regioesFiltradas.forEach((r) => (c[r.status] = (c[r.status] || 0) + 1));
    return c;
  }, [regioesFiltradas]);

  const limparFiltros = () => {
    setFiltroRegiao('todas');
    setFiltroStatus('todos');
    setFiltroParceiro('todos');
    if (params.get('regiao')) {
      params.delete('regiao');
      setParams(params, { replace: true });
    }
  };

  const exportarCSV = () => {
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const linhas = [
      ['Regiao', 'UF', 'Cobertura', 'Locais', 'Eventos realizados', 'Eventos ativos', 'Parceiros'].map(esc).join(','),
      ...regioesFiltradas.map((r) =>
        [r.nome, r.estado, r.status, r.total_locais, r.eventos_realizados, r.eventos_futuros, r.parceiro].map(esc).join(',')),
      '',
      ['Local', 'Endereco', 'Cidade', 'UF', 'CEP', 'Regiao', 'Eventos'].map(esc).join(','),
      ...locaisComCobertura.map((l) =>
        [l.nome, l.endereco, l.cidade, l.estado, l.cep, l.regiao, l.total_eventos].map(esc).join(',')),
    ];
    const blob = new Blob(['﻿' + linhas.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'locais-e-regioes.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  const salvarRegiao = async (form) => {
    const corpo = JSON.stringify({ nome: form.nome, estado: form.estado });
    if (modalRegiao?.id) {
      await apiFetch(`/regioes/${modalRegiao.id}`, { method: 'PATCH', body: corpo });
      setAviso(`Região "${form.nome}" atualizada.`);
    } else {
      await apiFetch('/regioes', { method: 'POST', body: corpo });
      setAviso(`Região "${form.nome}" criada. Agora você pode vincular locais a ela.`);
    }
    setTimeout(() => setAviso(''), 5000);
    setModalRegiao(null);
    carregar();
  };

  return (
    <Container fluid className="px-0">
      <div className="d-flex flex-wrap justify-content-between align-items-center mb-3 gap-2">
        <div>
          <h2 className="h4 fw-bold mb-1">Locais e regiões</h2>
          <span className="ta-card-sub">Onde acontecem os eventos e a cobertura de cada região.</span>
        </div>
        <div className="d-flex gap-2">
          {podeEditar && (
            <Button className="btn-ml-outline d-flex align-items-center gap-1" onClick={() => setModalRegiao({})}>
              <Plus size={16} /> Nova região
            </Button>
          )}
          <Button className="btn-ml-outline d-flex align-items-center gap-2" onClick={exportarCSV} disabled={carregando}>
            <Download size={16} /> Exportar dados
          </Button>
        </div>
      </div>

      {erro && <Alert variant="danger" className="py-2 px-3">{erro}</Alert>}
      {aviso && <Alert variant="success" className="py-2 px-3">{aviso}</Alert>}

      {/* Filtros */}
      <div className="d-flex flex-wrap gap-2 mb-4 align-items-center">
        <Form.Select className="ta-filter-pill" value={filtroRegiao} onChange={(e) => setFiltroRegiao(e.target.value)} aria-label="Filtrar por região">
          <option value="todas">Região: todas</option>
          {regioes.map((r) => <option key={r.id} value={r.regiao}>{r.regiao}</option>)}
        </Form.Select>
        <Form.Select className="ta-filter-pill" value={filtroStatus} onChange={(e) => setFiltroStatus(e.target.value)} aria-label="Filtrar por cobertura">
          <option value="todos">Cobertura: todas</option>
          {COBERTURAS.map((c) => <option key={c} value={c}>{c}</option>)}
        </Form.Select>
        <Form.Select className="ta-filter-pill" value={filtroParceiro} onChange={(e) => setFiltroParceiro(e.target.value)} aria-label="Filtrar por parceiro">
          <option value="todos">Parceiro: todos</option>
          {opcoesParceiro.map((nome) => <option key={nome} value={nome}>{nome}</option>)}
        </Form.Select>
        {filtrando && (
          <Button variant="link" size="sm" className="ta-acao d-flex align-items-center gap-1" onClick={limparFiltros}>
            <X size={14} /> Limpar filtros
          </Button>
        )}
      </div>

      <Row className="g-4 mb-4">
        {/* Situação das regiões */}
        <Col xl={6}>
          <Card className="ta-card p-4 h-100">
            <h5 className="fw-semibold mb-1">Situação das regiões <span className="ta-card-sub">({regioesFiltradas.length})</span></h5>
            <div className="ta-card-sub small mb-3">{AJUDA_COBERTURA}</div>
            <div className="ta-tabela-rolagem">
              <Table className="ta-table align-middle mb-0">
                <thead>
                  <tr>
                    <th>Região</th>
                    <th className="text-end">Locais</th>
                    <th className="text-end" title="Realizados / ativos (planejados, confirmados, em andamento, adiados)">Eventos</th>
                    <th className="text-end">Cobertura</th>
                    {podeEditar && <th />}
                  </tr>
                </thead>
                <tbody>
                  {carregando ? (
                    <tr><td colSpan={5} className="text-center py-4"><Spinner size="sm" /></td></tr>
                  ) : regioesFiltradas.length === 0 ? (
                    <tr><td colSpan={5} className="text-center ta-card-sub py-4">Nenhuma região encontrada para os filtros selecionados.</td></tr>
                  ) : (
                    regioesFiltradas.map((r) => (
                      <tr key={r.id} className={`ta-linha-clicavel ${filtroRegiao === r.regiao ? 'ta-linha-destaque' : ''}`}
                        onClick={() => setFiltroRegiao((atual) => (atual === r.regiao ? 'todas' : r.regiao))}
                        title="Clique para filtrar os locais desta região">
                        <td className="small">
                          {r.regiao}
                          {r.parceiro && <div className="ta-card-sub text-truncate" style={{ maxWidth: 220 }}>{r.parceiro}</div>}
                        </td>
                        <td className="small text-end">{r.total_locais}</td>
                        <td className="small text-end text-nowrap">{r.eventos_realizados} / {r.eventos_futuros}</td>
                        <td className="text-end">
                          <span className={`badge rounded-pill px-3 py-2 fw-semibold ${BADGE_CLASS[r.status]}`}>{r.status}</span>
                        </td>
                        {podeEditar && (
                          <td className="text-end">
                            <Button size="sm" variant="link" className="ta-acao" title="Editar região"
                              onClick={(e) => { e.stopPropagation(); setModalRegiao(r); }}>
                              <Pencil size={14} />
                            </Button>
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </Table>
            </div>
          </Card>
        </Col>

        {/* Mapa */}
        <Col xl={6}>
          <Card className="ta-card p-4 h-100 d-flex flex-column">
            <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
              <h5 className="fw-semibold mb-0">Mapa de cobertura</h5>
              <div className="d-flex flex-wrap gap-3 small">
                {COBERTURAS.map((c) => (
                  <span key={c} className="d-flex align-items-center gap-1">
                    <span className="ta-tooltip-marca" style={{ background: COR_COBERTURA[c] }} />
                    {c} ({contagemCobertura[c]} {contagemCobertura[c] === 1 ? 'região' : 'regiões'})
                  </span>
                ))}
              </div>
            </div>
            <MapaCobertura
              locais={locaisComCobertura}
              regioes={regioesNoMapa}
              selecionado={localSelecionado}
              onSelecionar={setLocalSelecionado}
              onSelecionarRegiao={(nome) => setFiltroRegiao((atual) => (atual === nome ? 'todas' : nome))}
            />
            <div className="ta-card-sub small mt-2">
              Círculos são as regiões (tracejado = potencial) e pontos são os locais cadastrados, na cor da cobertura.
              {localizando > 0 && ' Localizando regiões no mapa...'}
              {regioesSemPosicao.length > 0 &&
                ` Sem posição no mapa: ${regioesSemPosicao.map((r) => r.regiao).join(', ')}.`}
              {semCoordenadas > 0 && ` ${semCoordenadas} local(is) sem coordenadas: edite e use o CEP para posicioná-los.`}
            </div>
          </Card>
        </Col>
      </Row>

      {/* Locais cadastrados */}
      <CrudTabela
        titulo="Locais cadastrados"
        nomeItem="Local"
        endpoint="/locais"
        chave="id_local"
        base={baseLocais}
        colunas={[
          { titulo: 'Local', render: (l) => <span className="fw-semibold">{l.nome || '-'}</span> },
          { titulo: 'Endereço', render: (l) => <>{l.endereco}<div className="ta-card-sub">{l.cep}</div></> },
          { titulo: 'Cidade', render: (l) => `${l.cidade}/${l.estado}` },
          { titulo: 'Região', render: (l) => l.regiao || <span className="ta-card-sub">Sem região</span> },
          { titulo: 'Mapa', render: (l) => (l.latitude != null ? 'Sim' : <span className="ta-card-sub">Sem coordenadas</span>) },
          { titulo: 'Eventos', className: 'text-end', render: (l) => l.total_eventos },
        ]}
        campos={camposLocal(regioes)}
        valoresIniciais={LOCAL_INICIAL}
        paraFormulario={localParaFormulario}
        paraCorpo={corpoLocal}
        busca={['nome', 'endereco', 'cidade', 'estado', 'cep', 'regiao']}
        searchTerm={searchTerm}
        podeCriar={podeEditar}
        podeEditar={podeEditar}
        podeExcluir={podeEditar}
        confirmarExcluir={(l) => `Excluir o local "${l.nome}"? Só é possível se nenhum evento usar este local.`}
        renderDetalhe={(l) => (
          <Row className="g-3">
            <Info rotulo="Endereço" md={12}>{l.endereco} — {l.cidade}/{l.estado} {l.cep && `· CEP ${l.cep}`}</Info>
            <Info rotulo="Região">{l.regiao || 'Sem região'}</Info>
            <Info rotulo="Coordenadas">{l.latitude != null ? `${l.latitude}, ${l.longitude}` : 'Não informadas'}</Info>
            <Info rotulo={`Eventos neste local (${l.eventos?.length || 0})`} md={12}>
              {l.eventos?.length ? (
                <ul className="mb-0 ps-3">
                  {l.eventos.map((e) => (
                    <li key={e.id_evento}><Link to={`/eventos?id=${e.id_evento}`}>{e.nome}</Link> · {formatarData(e.data_evento)} · {e.status}</li>
                  ))}
                </ul>
              ) : 'Nenhum evento.'}
            </Info>
          </Row>
        )}
        idAberto={localAberto}
        onFecharDetalhe={fecharLocal}
        textoNovo="Adicionar local"
        vazio="Nenhum local cadastrado ainda."
      />

      <FormularioModal
        show={!!modalRegiao}
        titulo={modalRegiao?.id ? 'Editar região' : 'Nova região'}
        campos={CAMPOS_REGIAO}
        valoresIniciais={modalRegiao?.id ? { nome: modalRegiao.nome, estado: modalRegiao.estado } : { nome: '', estado: '' }}
        onSalvar={salvarRegiao}
        onFechar={() => setModalRegiao(null)}
      />
    </Container>
  );
}
