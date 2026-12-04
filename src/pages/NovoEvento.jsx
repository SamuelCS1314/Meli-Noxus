import React, { useState } from 'react';
import { Container, Row, Col, Card, Form, Button, Alert } from 'react-bootstrap';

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
  local: '',
  status: 'Planejamento',
  vagas: 0,
  responsavel: '',
  instituicao: '',
  descricao: '',
};

export default function NovoEvento() {
  const [formData, setFormData] = useState(ESTADO_INICIAL);
  const [areas, setAreas] = useState(AREAS_INICIAIS);
  const [salvo, setSalvo] = useState(false);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const toggleNotificacao = (id) => {
    setAreas((prev) =>
      prev.map((area) =>
        area.id === id ? { ...area, notificar: !area.notificar } : area
      )
    );
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    setSalvo(true);
    setTimeout(() => setSalvo(false), 4000);
  };

  const handleReset = () => {
    setFormData(ESTADO_INICIAL);
    setAreas(AREAS_INICIAIS);
    setSalvo(false);
  };

  return (
    <Container fluid className="px-0">
      {/* Cabeçalho */}
      <div className="d-flex flex-wrap justify-content-between align-items-center mb-4 gap-2">
        <h2 className="h4 fw-bold mb-0">Novo evento</h2>
        <span className="ta-card-sub">Cadastre uma vez. Todas as áreas recebem.</span>
      </div>

      {salvo && (
        <Alert variant="success" className="py-2 px-3">
          Evento <strong>{formData.nome || 'sem título'}</strong> salvo com sucesso e encaminhado às áreas selecionadas.
        </Alert>
      )}

      <Row className="g-4">
        {/* Coluna Principal: Dados do evento */}
        <Col lg={8}>
          <Card className="ta-card p-4">
            <h5 className="fw-semibold mb-4">Dados do evento</h5>

            <Form onSubmit={handleSubmit}>
              <Row className="g-3">
                <Col md={6}>
                  <Form.Group controlId="eventoNome">
                    <Form.Label className="ta-label">Nome</Form.Label>
                    <Form.Control
                      type="text"
                      name="nome"
                      placeholder="Nome do evento"
                      className="ta-input"
                      value={formData.nome}
                      onChange={handleChange}
                      required
                    />
                  </Form.Group>
                </Col>

                <Col md={6}>
                  <Form.Group controlId="eventoData">
                    <Form.Label className="ta-label">Data do evento</Form.Label>
                    <Form.Control
                      type="date"
                      name="data"
                      className="ta-input"
                      value={formData.data}
                      onChange={handleChange}
                      required
                    />
                  </Form.Group>
                </Col>

                <Col md={6}>
                  <Form.Group controlId="eventoLocal">
                    <Form.Label className="ta-label">Local</Form.Label>
                    <Form.Select
                      name="local"
                      className="ta-select"
                      value={formData.local}
                      onChange={handleChange}
                    >
                      <option value="">Selecionar local</option>
                      <option value="Cajamar - SP">CD Cajamar - SP</option>
                      <option value="Extrema - MG">CD Extrema - MG</option>
                      <option value="Lauro de Freitas - BA">CD Lauro de Freitas - BA</option>
                      <option value="Online">Online (Transmissão ao vivo)</option>
                    </Form.Select>
                  </Form.Group>
                </Col>

                <Col md={6}>
                  <Form.Group controlId="eventoStatus">
                    <Form.Label className="ta-label">Status</Form.Label>
                    <Form.Select
                      name="status"
                      className="ta-select"
                      value={formData.status}
                      onChange={handleChange}
                    >
                      <option value="Planejamento">Planejamento</option>
                      <option value="Divulgação">Divulgação</option>
                      <option value="Confirmado">Confirmado</option>
                      <option value="Concluído">Concluído</option>
                    </Form.Select>
                  </Form.Group>
                </Col>

                <Col md={6}>
                  <Form.Group controlId="eventoVagas">
                    <Form.Label className="ta-label">Quantidade de vagas</Form.Label>
                    <Form.Control
                      type="number"
                      name="vagas"
                      min={0}
                      className="ta-input"
                      value={formData.vagas}
                      onChange={handleChange}
                    />
                  </Form.Group>
                </Col>

                <Col md={6}>
                  <Form.Group controlId="eventoResponsaveis">
                    <Form.Label className="ta-label">Responsáveis</Form.Label>
                    <Form.Select
                      name="responsavel"
                      className="ta-select"
                      value={formData.responsavel}
                      onChange={handleChange}
                    >
                      <option value="">Selecionar usuários</option>
                      <option value="Ana Silva">Ana Silva (TA Ops)</option>
                      <option value="Bruno Costa">Bruno Costa (Talent Attraction)</option>
                      <option value="Carla Mendes">Carla Mendes (Parceiros)</option>
                    </Form.Select>
                  </Form.Group>
                </Col>

                <Col xs={12}>
                  <Form.Group controlId="eventoInstituicoes">
                    <Form.Label className="ta-label">Instituições participantes</Form.Label>
                    <Form.Select
                      name="instituicao"
                      className="ta-select"
                      value={formData.instituicao}
                      onChange={handleChange}
                    >
                      <option value="">Selecionar instituições</option>
                      <option value="SENAI">SENAI</option>
                      <option value="Etec / Fatec">Etec / Fatec</option>
                      <option value="Instituto PROA">Instituto PROA</option>
                      <option value="Gerando Falcões">Gerando Falcões</option>
                    </Form.Select>
                  </Form.Group>
                </Col>

                <Col xs={12}>
                  <Form.Group controlId="eventoDescricao">
                    <Form.Label className="ta-label">Descrição</Form.Label>
                    <Form.Control
                      as="textarea"
                      rows={3}
                      name="descricao"
                      placeholder="Detalhes da ação"
                      className="ta-input"
                      value={formData.descricao}
                      onChange={handleChange}
                    />
                  </Form.Group>
                </Col>

                <Col xs={12} className="d-flex gap-2 pt-2">
                  <Button type="submit" className="btn-ml-yellow">
                    Salvar evento
                  </Button>
                  <Button type="button" className="btn-ml-outline" onClick={handleReset}>
                    Cancelar
                  </Button>
                </Col>
              </Row>
            </Form>
          </Card>
        </Col>

        {/* Coluna Lateral Direita: Disponibilizado automaticamente para */}
        <Col lg={4}>
          <Card className="ta-card p-4 h-100">
            <h5 className="fw-semibold mb-3">Disponibilizado automaticamente para</h5>

            <div className="d-flex flex-column">
              {areas.map((area) => (
                <div
                  key={area.id}
                  className="d-flex justify-content-between align-items-center py-3 border-bottom"
                  style={{ borderColor: 'var(--ml-card-border)' }}
                >
                  <span className="small fw-medium">{area.nome}</span>
                  <button
                    type="button"
                    onClick={() => toggleNotificacao(area.id)}
                    className={`ta-notify-btn ${area.notificar ? '' : 'active'}`}
                  >
                    {area.notificar ? 'Notificar' : 'Silenciado'}
                  </button>
                </div>
              ))}
            </div>
          </Card>
        </Col>
      </Row>
    </Container>
  );
}
