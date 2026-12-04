import React from 'react';
import { Container, Row, Col, Card } from 'react-bootstrap';

const DIAS_SEMANA = [
  { dia: 'Seg', altura: 58 },
  { dia: 'Ter', altura: 28 },
  { dia: 'Qua', altura: 78 },
  { dia: 'Qui', altura: 46 },
  { dia: 'Sex', altura: 92 },
  { dia: 'Sáb', altura: 54 },
];

export default function Dashboard() {
  return (
    <Container fluid className="px-0">
      <Row className="g-3">
        {/* Coluna Esquerda + Central (9 colunas em desktop) */}
        <Col xl={9} lg={8}>
          {/* Linha de KPIs */}
          <Row className="g-3 mb-3">
            <Col md={4}>
              <Card className="ta-kpi-yellow h-100 p-3">
                <div className="fw-semibold mb-2">Eventos realizados</div>
                <div className="ta-kpi-value mt-auto">128</div>
              </Card>
            </Col>

            <Col md={4}>
              <Card className="ta-kpi-cyan h-100 p-3">
                <div className="fw-semibold mb-2">Leads gerados</div>
                <div className="ta-kpi-value mt-auto">4.860</div>
              </Card>
            </Col>

            <Col md={4}>
              <Card className="ta-card h-100 p-3">
                <div className="ta-card-title mb-3">Canais de atração</div>
                <div className="d-flex justify-content-between align-items-center mb-2">
                  <span className="small">Eventos presenciais</span>
                  <span className="ta-pill-dark">82</span>
                </div>
                <div className="d-flex justify-content-between align-items-center">
                  <span className="small text-light">Eventos online</span>
                  <span className="ta-pill-dark">46</span>
                </div>
              </Card>
            </Col>
          </Row>

          {/* Gráfico de linhas: Eventos criados x concluídos */}
          <Card className="ta-card p-3 mb-3">
            <div className="mb-3">
              <span className="ta-card-title">Eventos criados x concluídos </span>
              <span className="ta-card-sub">(ilustrativo)</span>
            </div>

            <svg viewBox="0 0 600 175" className="w-100" style={{ maxHeight: 195 }}>
              {[35, 75, 115, 150].map((y) => (
                <line
                  key={y}
                  x1="10"
                  y1={y}
                  x2="590"
                  y2={y}
                  stroke="#2A3166"
                  strokeWidth="1"
                />
              ))}
              {/* Linha amarela contínua (Criados) */}
              <path
                d="M15 125 C 75 110, 115 118, 165 85 C 225 45, 275 45, 330 92 C 390 140, 445 78, 500 50 C 535 35, 565 48, 585 45"
                fill="none"
                stroke="#FFE600"
                strokeWidth="3"
                strokeLinecap="round"
              />
              {/* Linha ciano tracejada (Concluídos) */}
              <path
                d="M15 145 C 85 130, 125 135, 175 108 C 235 78, 285 82, 340 120 C 400 158, 455 105, 505 82 C 540 68, 568 78, 585 75"
                fill="none"
                stroke="#00D2FF"
                strokeWidth="3"
                strokeDasharray="6 6"
                strokeLinecap="round"
              />
            </svg>

            <div className="d-flex gap-4 mt-2 small">
              <span className="d-flex align-items-center gap-2">
                <span
                  className="rounded-circle d-inline-block"
                  style={{ width: 9, height: 9, backgroundColor: '#FFE600' }}
                />
                Criados
              </span>
              <span className="d-flex align-items-center gap-2">
                <span
                  className="rounded-circle d-inline-block"
                  style={{ width: 9, height: 9, backgroundColor: '#00D2FF' }}
                />
                Concluídos
              </span>
            </div>
          </Card>

          {/* Linha inferior com 3 gráficos */}
          <Row className="g-3">
            {/* Donut 1: Eventos por status */}
            <Col md={4}>
              <Card className="ta-card p-3 h-100">
                <div className="mb-3">
                  <span className="ta-card-title">Eventos por status </span>
                  <span className="ta-card-sub">(ilustrativo)</span>
                </div>
                <div className="d-flex align-items-center justify-content-around my-auto">
                  <svg width="110" height="110" viewBox="0 0 42 42">
                    <circle cx="21" cy="21" r="15.9" fill="transparent" stroke="#F4438A" strokeWidth="6" strokeDasharray="20 80" strokeDashoffset="25" />
                    <circle cx="21" cy="21" r="15.9" fill="transparent" stroke="#00D2FF" strokeWidth="6" strokeDasharray="28 72" strokeDashoffset="5" />
                    <circle cx="21" cy="21" r="15.9" fill="transparent" stroke="#3483FA" strokeWidth="6" strokeDasharray="22 78" strokeDashoffset="-23" />
                    <circle cx="21" cy="21" r="15.9" fill="transparent" stroke="#FFE600" strokeWidth="6" strokeDasharray="30 70" strokeDashoffset="-45" />
                  </svg>
                  <ul className="list-unstyled small mb-0 d-flex flex-column gap-1">
                    <li><span style={{ color: '#FFE600' }}>●</span> Confirmado</li>
                    <li><span style={{ color: '#3483FA' }}>●</span> Planejamento</li>
                    <li><span style={{ color: '#00D2FF' }}>●</span> Divulgação</li>
                    <li><span style={{ color: '#F4438A' }}>●</span> Concluído</li>
                  </ul>
                </div>
              </Card>
            </Col>

            {/* Donut 2: Leads por origem */}
            <Col md={4}>
              <Card className="ta-card p-3 h-100">
                <div className="mb-3">
                  <span className="ta-card-title">Leads por origem </span>
                  <span className="ta-card-sub">(ilustrativo)</span>
                </div>
                <div className="d-flex align-items-center justify-content-around my-auto">
                  <svg width="96" height="96" viewBox="0 0 42 42">
                    <circle cx="21" cy="21" r="15.9" fill="transparent" stroke="#F4438A" strokeWidth="5.5" strokeDasharray="18 82" strokeDashoffset="25" />
                    <circle cx="21" cy="21" r="15.9" fill="transparent" stroke="#00D2FF" strokeWidth="5.5" strokeDasharray="25 75" strokeDashoffset="7" />
                    <circle cx="21" cy="21" r="15.9" fill="transparent" stroke="#3483FA" strokeWidth="5.5" strokeDasharray="30 70" strokeDashoffset="-18" />
                    <circle cx="21" cy="21" r="15.9" fill="transparent" stroke="#FFE600" strokeWidth="5.5" strokeDasharray="27 73" strokeDashoffset="-48" />
                  </svg>
                  <ul className="list-unstyled small mb-0 d-flex flex-column gap-1">
                    <li><span style={{ color: '#FFE600' }}>●</span> Evento presencial</li>
                    <li><span style={{ color: '#3483FA' }}>●</span> Online</li>
                    <li><span style={{ color: '#00D2FF' }}>●</span> Parceiro</li>
                    <li><span style={{ color: '#F4438A' }}>●</span> Fretado</li>
                  </ul>
                </div>
              </Card>
            </Col>

            {/* Barras: Eventos por dia da semana */}
            <Col md={4}>
              <Card className="ta-card p-3 h-100">
                <div className="mb-3">
                  <span className="ta-card-title">Eventos por dia da semana </span>
                  <span className="ta-card-sub">(ilustrativo)</span>
                </div>
                <div
                  className="d-flex align-items-end justify-content-between gap-2 mt-auto pt-2"
                  style={{ height: 150 }}
                >
                  {DIAS_SEMANA.map((item) => (
                    <div
                      key={item.dia}
                      className="d-flex flex-column align-items-center flex-fill h-100 justify-content-end"
                    >
                      <div
                        className="w-100 rounded-top"
                        style={{
                          height: `${item.altura}%`,
                          maxWidth: 26,
                          background: 'linear-gradient(180deg, #FFE600 0%, #3483FA 100%)',
                        }}
                      />
                      <span className="ta-card-sub mt-1">{item.dia}</span>
                    </div>
                  ))}
                </div>
              </Card>
            </Col>
          </Row>
        </Col>

        {/* Coluna Direita: Cobertura por região */}
        <Col xl={3} lg={4}>
          <Card className="ta-card p-3 h-100 d-flex flex-column">
            <div className="mb-3">
              <span className="ta-card-title">Cobertura por região </span>
              <span className="ta-card-sub">(ilustrativo)</span>
            </div>

            <div className="my-auto">
              <svg viewBox="0 0 260 280" className="w-100">
                {/* Área azul: Regiões com potencial */}
                <path
                  d="M0 190 Q45 140 85 168 T165 115 T260 65 L260 260 L0 260 Z"
                  fill="#2C529E"
                  opacity="0.85"
                />
                {/* Área oliva/amarela: Regiões atendidas */}
                <path
                  d="M0 218 Q45 195 95 205 T175 150 T260 120 L260 260 L0 260 Z"
                  fill="#9E9B4B"
                  opacity="0.9"
                />
              </svg>
            </div>

            <div className="d-flex flex-column gap-2 small mt-3">
              <span className="d-flex align-items-center gap-2">
                <span
                  className="rounded-circle d-inline-block"
                  style={{ width: 9, height: 9, backgroundColor: '#FFE600' }}
                />
                Regiões atendidas
              </span>
              <span className="d-flex align-items-center gap-2">
                <span
                  className="rounded-circle d-inline-block"
                  style={{ width: 9, height: 9, backgroundColor: '#3483FA' }}
                />
                Regiões com potencial
              </span>
            </div>
          </Card>
        </Col>
      </Row>
    </Container>
  );
}
