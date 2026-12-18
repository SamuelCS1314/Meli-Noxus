import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Container, Row, Col, Card, Spinner, Form, Button, Alert } from 'react-bootstrap';
import { Link, useNavigate } from 'react-router-dom';
import { RefreshCw, X } from 'lucide-react';
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, PieChart, Pie, Cell,
} from 'recharts';
import StatusEvento from '../components/StatusEvento';
import { apiFetch } from '../services/api';
import useDadosAtualizados from '../hooks/useDadosAtualizados';

// Cores validadas (daltonismo / contraste) — a cor segue a categoria, nunca a posição
const COR_STATUS = {
  Planejado: '#3483FA', Confirmado: '#16A34A', 'Em andamento': '#F2A600',
  Realizado: '#7C3AED', Adiado: '#F97316', Cancelado: '#BE123C',
};
const COR_CANDIDATO = { lead: '#257DE0', em_processo: '#F47230', contratado: '#00B894', descartado: '#94A3B8' };
const CORES_CATEGORICAS = ['#257DE0', '#F47230', '#00B894', '#F2A600', '#EE7FAC', '#008A17', '#6A4CE2', '#EC4647'];
const COR_ORIGEM = {
  evento: CORES_CATEGORICAS[0], online: CORES_CATEGORICAS[1], parceiro: CORES_CATEGORICAS[2],
  indicacao: CORES_CATEGORICAS[3], fretado: CORES_CATEGORICAS[4], outro: CORES_CATEGORICAS[6], nao_informado: '#94A3B8',
};
const COR_PRINCIPAL = '#257DE0';
const EIXO = { fontSize: 12, fill: '#64748B' };
const GRADE = '#E2E8F0';

const PERIODOS = [
  { value: 'todos', label: 'Todo o período' },
  { value: '30', label: 'Últimos 30 dias' },
  { value: '90', label: 'Últimos 90 dias' },
  { value: 'ano', label: 'Este ano' },
  { value: 'prox90', label: 'Próximos 90 dias' },
  { value: 'custom', label: 'Personalizado' },
];

const iso = (d) => d.toISOString().slice(0, 10);
function intervalo(periodo, de, ate) {
  const hoje = new Date();
  const dias = (n) => new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() + n);
  switch (periodo) {
    case '30': return { de: iso(dias(-30)), ate: iso(hoje) };
    case '90': return { de: iso(dias(-90)), ate: iso(hoje) };
    case 'ano': return { de: `${hoje.getFullYear()}-01-01`, ate: `${hoje.getFullYear()}-12-31` };
    case 'prox90': return { de: iso(hoje), ate: iso(dias(90)) };
    case 'custom': return { de, ate };
    default: return {};
  }
}
const formatarData = (v) => (v ? v.slice(0, 10).split('-').reverse().join('/') : '-');

function Vazio({ texto = 'Sem dados para os filtros selecionados.' }) {
  return <div className="ta-grafico-vazio">{texto}</div>;
}

function CardGrafico({ titulo, sub, children, altura = 260, vazio }) {
  return (
    <Card className="ta-card p-3 h-100">
      <div className="mb-2">
        <h6 className="fw-semibold mb-0">{titulo}</h6>
        {sub && <div className="ta-card-sub">{sub}</div>}
      </div>
      <div style={{ height: altura }}>{vazio ? <Vazio /> : children}</div>
    </Card>
  );
}

function Kpi({ titulo, valor, detalhe, to, destaque, carregando }) {
  const conteudo = (
    <Card className={`h-100 p-3 ta-kpi ${destaque ? 'ta-kpi-yellow' : 'ta-card'}`}>
      <div className="fw-semibold small mb-1">{titulo}</div>
      <div className="ta-kpi-value">{carregando ? <Spinner size="sm" /> : valor}</div>
      {detalhe && <div className="ta-card-sub small mt-1">{detalhe}</div>}
    </Card>
  );
  return to ? <Link to={to} className="ta-kpi-link" title={`Abrir ${titulo.toLowerCase()}`}>{conteudo}</Link> : conteudo;
}

// Tooltip no padrão visual do sistema (texto em cor de texto, marcador com a cor da série)
function Dica({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="ta-tooltip">
      {label != null && <div className="fw-semibold mb-1">{label}</div>}
      {payload.map((p) => (
        <div key={p.dataKey + p.name} className="d-flex align-items-center gap-2">
          <span className="ta-tooltip-marca" style={{ background: p.payload?.cor || p.color || p.fill }} />
          <span>{p.name}: <strong>{p.value}</strong></span>
        </div>
      ))}
    </div>
  );
}

export default function Dashboard() {
  const navigate = useNavigate();
  const [periodo, setPeriodo] = useState('todos');
  const [datas, setDatas] = useState({ de: '', ate: '' });
  const [regiao, setRegiao] = useState('');
  const [status, setStatus] = useState('');
  const [dados, setDados] = useState(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [atualizadoEm, setAtualizadoEm] = useState(null);

  const consulta = useMemo(() => {
    const { de, ate } = intervalo(periodo, datas.de, datas.ate);
    const p = new URLSearchParams();
    if (de) p.set('de', de);
    if (ate) p.set('ate', ate);
    if (regiao) p.set('id_regiao', regiao);
    if (status) p.set('status_evento', status);
    return p.toString();
  }, [periodo, datas, regiao, status]);

  const carregar = useCallback(() => {
    setCarregando(true);
    return apiFetch(`/dashboard${consulta ? `?${consulta}` : ''}`)
      .then((d) => {
        setDados(d);
        setErro('');
        setAtualizadoEm(new Date());
      })
      .catch((e) => setErro(e.message))
      .finally(() => setCarregando(false));
  }, [consulta]);

  useEffect(() => { carregar(); }, [carregar]);
  useDadosAtualizados(carregar, 120000); // também a cada 2 min

  const temFiltro = periodo !== 'todos' || regiao || status;
  const limparFiltros = () => {
    setPeriodo('todos');
    setDatas({ de: '', ate: '' });
    setRegiao('');
    setStatus('');
  };

  const ind = dados?.indicadores || {};
  const g = dados?.graficos || {};
  const somar = (lista) => (lista || []).reduce((s, x) => s + x.total, 0);

  const porStatus = (g.por_status || []).filter((s) => s.total > 0).map((s) => ({ ...s, cor: COR_STATUS[s.status] || '#94A3B8' }));
  const candStatus = (g.candidatos_por_status || []).map((s) => ({ ...s, cor: COR_CANDIDATO[s.status] }));
  const origens = (g.candidatos_por_origem || []).map((o) => ({ ...o, cor: COR_ORIGEM[o.origem] || '#94A3B8' }));
  const porRegiao = (g.por_regiao || []).slice(0, 8);

  return (
    <Container fluid className="px-0">
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <h2 className="h4 fw-bold mb-0">Dashboard</h2>
          <span className="ta-card-sub">
            Dados reais do Supabase{atualizadoEm ? ` · atualizado às ${atualizadoEm.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : ''}
          </span>
        </div>
        <Button className="btn-ml-outline btn-sm d-flex align-items-center gap-1" onClick={carregar} disabled={carregando}>
          <RefreshCw size={14} className={carregando ? 'ta-girando' : ''} /> Atualizar
        </Button>
      </div>

      {/* Filtros em uma linha */}
      <div className="d-flex flex-wrap gap-2 mb-3 align-items-center">
        <Form.Select className="ta-filter-pill" style={{ maxWidth: 200 }} value={periodo} onChange={(e) => setPeriodo(e.target.value)} aria-label="Período">
          {PERIODOS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
        </Form.Select>
        {periodo === 'custom' && (
          <>
            <Form.Control type="date" className="ta-filter-pill" style={{ maxWidth: 160 }} value={datas.de}
              onChange={(e) => setDatas((d) => ({ ...d, de: e.target.value }))} aria-label="Data inicial" />
            <Form.Control type="date" className="ta-filter-pill" style={{ maxWidth: 160 }} value={datas.ate}
              onChange={(e) => setDatas((d) => ({ ...d, ate: e.target.value }))} aria-label="Data final" />
          </>
        )}
        <Form.Select className="ta-filter-pill" style={{ maxWidth: 220 }} value={regiao} onChange={(e) => setRegiao(e.target.value)} aria-label="Região">
          <option value="">Região: todas</option>
          {(dados?.filtros?.regioes || []).map((r) => <option key={r.id_regiao} value={r.id_regiao}>{r.nome}</option>)}
        </Form.Select>
        <Form.Select className="ta-filter-pill" style={{ maxWidth: 200 }} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status do evento">
          <option value="">Status: todos</option>
          {(dados?.filtros?.status || []).map((s) => <option key={s} value={s}>{s}</option>)}
        </Form.Select>
        {temFiltro && (
          <Button variant="link" size="sm" className="ta-acao d-flex align-items-center gap-1" onClick={limparFiltros}>
            <X size={14} /> Limpar filtros
          </Button>
        )}
      </div>

      {erro && <Alert variant="danger" className="py-2 px-3">{erro}</Alert>}

      {/* Indicadores — clicáveis */}
      <Row className="g-3 mb-3">
        <Col xl={3} sm={6}>
          <Kpi titulo="Eventos" destaque carregando={!dados} valor={ind.eventos_total}
            detalhe={`${ind.eventos_realizados ?? 0} realizados · ${ind.eventos_futuros ?? 0} a realizar`} to="/eventos" />
        </Col>
        <Col xl={3} sm={6}>
          <Kpi titulo="Inscritos em eventos" carregando={!dados} valor={ind.inscritos}
            detalhe={ind.taxa_comparecimento != null ? `${ind.compareceram} compareceram (${ind.taxa_comparecimento}%) · ${ind.vagas_total} vagas` : `${ind.vagas_total ?? 0} vagas ofertadas`}
            to="/eventos" />
        </Col>
        <Col xl={3} sm={6}>
          <Kpi titulo="Candidatos e leads" carregando={!dados} valor={ind.candidatos_total}
            detalhe={`${ind.leads ?? 0} leads · ${ind.contratados ?? 0} contratados`} to="/candidatos" />
        </Col>
        <Col xl={3} sm={6}>
          <Kpi titulo="Parceiros ativos" carregando={!dados} valor={ind.parceiros_ativos}
            detalhe={`${ind.regioes_alcancadas ?? 0} regiões com eventos`} to="/parceiros" />
        </Col>
      </Row>

      {dados && (
        <Row className="g-3">
          <Col lg={8}>
            <CardGrafico titulo="Eventos por mês" sub="Total cadastrado e quantos foram realizados" vazio={!g.por_mes?.length}>
              <ResponsiveContainer>
                <BarChart data={g.por_mes} barGap={2} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke={GRADE} />
                  <XAxis dataKey="rotulo" tick={EIXO} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={EIXO} axisLine={false} tickLine={false} />
                  <Tooltip content={<Dica />} cursor={{ fill: 'rgba(37,125,224,0.06)' }} />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="total" name="Eventos" fill={COR_PRINCIPAL} radius={[4, 4, 0, 0]} maxBarSize={28} />
                  <Bar dataKey="realizados" name="Realizados" fill={COR_STATUS.Realizado} radius={[4, 4, 0, 0]} maxBarSize={28} />
                </BarChart>
              </ResponsiveContainer>
            </CardGrafico>
          </Col>

          <Col lg={4}>
            <CardGrafico titulo="Eventos por status" sub="Clique em uma fatia para filtrar" vazio={!porStatus.length}>
              <ResponsiveContainer>
                <PieChart>
                  <Pie data={porStatus} dataKey="total" nameKey="status" innerRadius="55%" outerRadius="85%"
                    paddingAngle={1} stroke="#fff" strokeWidth={2} cursor="pointer"
                    onClick={(d) => setStatus((atual) => (atual === d.status ? '' : d.status))}>
                    {porStatus.map((s) => <Cell key={s.status} fill={s.cor} opacity={status && status !== s.status ? 0.35 : 1} />)}
                  </Pie>
                  <Tooltip content={<Dica />} />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }}
                    formatter={(v, e) => <span style={{ color: '#1B204A' }}>{v} ({e.payload.total})</span>} />
                </PieChart>
              </ResponsiveContainer>
            </CardGrafico>
          </Col>

          <Col lg={6}>
            <CardGrafico titulo="Eventos por região" sub="Clique em uma barra para filtrar" vazio={!porRegiao.length}>
              <ResponsiveContainer>
                <BarChart data={porRegiao} layout="vertical" margin={{ top: 0, right: 16, left: 8, bottom: 0 }}>
                  <CartesianGrid horizontal={false} stroke={GRADE} />
                  <XAxis type="number" allowDecimals={false} tick={EIXO} axisLine={false} tickLine={false} />
                  <YAxis type="category" dataKey="regiao" width={150} tick={EIXO} axisLine={false} tickLine={false} />
                  <Tooltip content={<Dica />} cursor={{ fill: 'rgba(37,125,224,0.06)' }} />
                  <Bar dataKey="total" name="Eventos" fill={COR_PRINCIPAL} radius={[0, 4, 4, 0]} maxBarSize={22} cursor="pointer"
                    onClick={(d) => d.id_regiao && setRegiao((atual) => (atual === String(d.id_regiao) ? '' : String(d.id_regiao)))} />
                </BarChart>
              </ResponsiveContainer>
            </CardGrafico>
          </Col>

          <Col lg={6}>
            <CardGrafico titulo="Eventos por dia da semana" vazio={!somar(g.por_dia_semana)}>
              <ResponsiveContainer>
                <BarChart data={g.por_dia_semana} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke={GRADE} />
                  <XAxis dataKey="dia" tick={EIXO} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={EIXO} axisLine={false} tickLine={false} />
                  <Tooltip content={<Dica />} cursor={{ fill: 'rgba(37,125,224,0.06)' }} />
                  <Bar dataKey="total" name="Eventos" fill={COR_PRINCIPAL} radius={[4, 4, 0, 0]} maxBarSize={36} />
                </BarChart>
              </ResponsiveContainer>
            </CardGrafico>
          </Col>

          <Col lg={6}>
            <CardGrafico titulo="Candidatos por status" sub="Cadastrados no período · clique para abrir a lista" vazio={!somar(candStatus)}>
              <ResponsiveContainer>
                <BarChart data={candStatus} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke={GRADE} />
                  <XAxis dataKey="rotulo" tick={EIXO} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={EIXO} axisLine={false} tickLine={false} />
                  <Tooltip content={<Dica />} cursor={{ fill: 'rgba(37,125,224,0.06)' }} />
                  <Bar dataKey="total" name="Candidatos" radius={[4, 4, 0, 0]} maxBarSize={44} cursor="pointer"
                    onClick={(d) => navigate(d.status === 'lead' ? '/candidatos?aba=leads' : '/candidatos')}>
                    {candStatus.map((s) => <Cell key={s.status} fill={s.cor} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </CardGrafico>
          </Col>

          <Col lg={6}>
            <CardGrafico titulo="Origem dos candidatos" sub="Por onde chegaram" vazio={!origens.length}>
              <ResponsiveContainer>
                <PieChart>
                  <Pie data={origens} dataKey="total" nameKey="rotulo" innerRadius="55%" outerRadius="85%"
                    paddingAngle={1} stroke="#fff" strokeWidth={2}>
                    {origens.map((o) => <Cell key={o.origem} fill={o.cor} />)}
                  </Pie>
                  <Tooltip content={<Dica />} />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }}
                    formatter={(v, e) => <span style={{ color: '#1B204A' }}>{v} ({e.payload.total})</span>} />
                </PieChart>
              </ResponsiveContainer>
            </CardGrafico>
          </Col>

          <Col xs={12}>
            <Card className="ta-card p-3">
              <div className="d-flex justify-content-between align-items-center mb-2">
                <h6 className="fw-semibold mb-0">Próximos eventos</h6>
                <Link to="/eventos" className="small">Ver todos</Link>
              </div>
              {dados.proximos_eventos?.length ? (
                <div className="d-flex flex-column">
                  {dados.proximos_eventos.map((e) => (
                    <Link key={e.id_evento} to={`/eventos?id=${e.id_evento}`} className="ta-proximo">
                      <span className="ta-proximo-data">{formatarData(e.data_evento)}</span>
                      <span className="flex-grow-1 fw-semibold text-truncate">{e.nome}</span>
                      <span className="ta-card-sub d-none d-md-inline">{e.cidade ? `${e.cidade}/${e.estado}` : 'Local a definir'}</span>
                      <StatusEvento status={e.status} podeEditar={false} />
                    </Link>
                  ))}
                </div>
              ) : <Vazio texto="Nenhum evento futuro para os filtros selecionados." />}
            </Card>
          </Col>
        </Row>
      )}
    </Container>
  );
}
