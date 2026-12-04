import React, { useState, useMemo } from 'react';
import { Container, Row, Col, Card, Form, Button, Table } from 'react-bootstrap';
import { useOutletContext } from 'react-router-dom';
import { Download, MapPin } from 'lucide-react';

const DADOS_REGIOES = [
  { id: 1, regiao: 'Grande São Paulo - Cajamar', status: 'Atendida', parceiro: 'SENAI' },
  { id: 2, regiao: 'Sul de Minas - Extrema', status: 'Saturada', parceiro: 'Instituto PROA' },
  { id: 3, regiao: 'Região Metropolitana - Salvador', status: 'Potencial', parceiro: 'Gerando Falcões' },
  { id: 4, regiao: 'Campinas e Região - SP', status: 'Atendida', parceiro: 'SENAI' },
  { id: 5, regiao: 'Curitiba - PR', status: 'Potencial', parceiro: 'Instituto PROA' },
];

const BADGE_CLASS = {
  Atendida: 'badge-atendida',
  Saturada: 'badge-saturada',
  Potencial: 'badge-potencial',
};

export default function LocaisRegioes() {
  const { searchTerm = '' } = useOutletContext() || {};
  const [filtroRegiao, setFiltroRegiao] = useState('todas');
  const [filtroStatus, setFiltroStatus] = useState('todos');
  const [filtroParceiro, setFiltroParceiro] = useState('todos');

  const regioesFiltradas = useMemo(() => {
    return DADOS_REGIOES.filter((item) => {
      const matchSearch =
        !searchTerm ||
        item.regiao.toLowerCase().includes(searchTerm.toLowerCase()) ||
        item.parceiro.toLowerCase().includes(searchTerm.toLowerCase());
      const matchRegiao = filtroRegiao === 'todas' || item.regiao === filtroRegiao;
      const matchStatus = filtroStatus === 'todos' || item.status === filtroStatus;
      const matchParceiro = filtroParceiro === 'todos' || item.parceiro === filtroParceiro;
      return matchSearch && matchRegiao && matchStatus && matchParceiro;
    });
  }, [searchTerm, filtroRegiao, filtroStatus, filtroParceiro]);

  const exportarCSV = () => {
    const header = 'Regiao,Status,Parceiro\n';
    const rows = regioesFiltradas
      .map((r) => `"${r.regiao}","${r.status}","${r.parceiro}"`)
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'locais-e-regioes.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Container fluid className="px-0">
      {/* Cabeçalho e botão Exportar dados */}
      <div className="d-flex flex-wrap justify-content-between align-items-center mb-3 gap-2">
        <h2 className="h4 fw-bold mb-0">Locais e regiões</h2>
        <Button className="btn-ml-outline d-flex align-items-center gap-2" onClick={exportarCSV}>
          <Download size={16} />
          Exportar dados
        </Button>
      </div>

      {/* Barra de filtros horizontais */}
      <div className="d-flex flex-wrap gap-2 mb-4">
        <Form.Select
          className="ta-filter-pill"
          value={filtroRegiao}
          onChange={(e) => setFiltroRegiao(e.target.value)}
          aria-label="Filtrar por região"
        >
          <option value="todas">Região: todas</option>
          {DADOS_REGIOES.map((r) => (
            <option key={r.id} value={r.regiao}>
              {r.regiao}
            </option>
          ))}
        </Form.Select>

        <Form.Select
          className="ta-filter-pill"
          value={filtroStatus}
          onChange={(e) => setFiltroStatus(e.target.value)}
          aria-label="Filtrar por status"
        >
          <option value="todos">Status: todos</option>
          <option value="Atendida">Atendida</option>
          <option value="Saturada">Saturada</option>
          <option value="Potencial">Potencial</option>
        </Form.Select>

        <Form.Select
          className="ta-filter-pill"
          value={filtroParceiro}
          onChange={(e) => setFiltroParceiro(e.target.value)}
          aria-label="Filtrar por parceiro"
        >
          <option value="todos">Parceiro: todos</option>
          <option value="SENAI">SENAI</option>
          <option value="Instituto PROA">Instituto PROA</option>
          <option value="Gerando Falcões">Gerando Falcões</option>
        </Form.Select>
      </div>

      {/* Grid de 2 Colunas */}
      <Row className="g-4">
        {/* Esquerda: Situação das regiões */}
        <Col lg={5}>
          <Card className="ta-card p-4 h-100">
            <h5 className="fw-semibold mb-3">Situação das regiões</h5>

            <Table responsive className="ta-table align-middle">
              <thead>
                <tr>
                  <th>Região</th>
                  <th className="text-end">Cobertura</th>
                </tr>
              </thead>
              <tbody>
                {regioesFiltradas.length === 0 ? (
                  <tr>
                    <td colSpan={2} className="text-center ta-card-sub py-4">
                      Nenhuma região encontrada para os filtros selecionados.
                    </td>
                  </tr>
                ) : (
                  regioesFiltradas.map((item) => (
                    <tr key={item.id}>
                      <td className="small">{item.regiao}</td>
                      <td className="text-end">
                        <span
                          className={`badge rounded-pill px-3 py-2 fw-semibold ${BADGE_CLASS[item.status]}`}
                        >
                          {item.status}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </Table>
          </Card>
        </Col>

        {/* Direita: Mapa de cobertura */}
        <Col lg={7}>
          <Card className="ta-card p-4 h-100 d-flex flex-column justify-content-between">
            <div className="ta-map-placeholder d-flex flex-column align-items-center justify-content-center text-center p-4">
              <MapPin size={36} color="#FFE600" className="mb-2" />
              <p className="fw-semibold mb-1">
                [Mapa de cobertura: regiões atendidas, saturadas e com potencial]
              </p>
              <span className="ta-card-sub">
                Exibindo {regioesFiltradas.length} região(ões) filtrada(s)
              </span>
            </div>

            <div className="ta-card-sub mt-3">
              Inclui pontos de embarque e fretados por região.
            </div>
          </Card>
        </Col>
      </Row>
    </Container>
  );
}
