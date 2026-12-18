import React from 'react';
import { Card } from 'react-bootstrap';
import { Layers } from 'lucide-react';

export default function PaginaEmConstrucao({ titulo, subtitulo }) {
  return (
    <div>
      <div className="mb-4">
        <h2 className="h4 fw-bold mb-1">{titulo}</h2>
        <p className="ta-card-sub mb-0">{subtitulo}</p>
      </div>

      <Card className="ta-card p-5 text-center align-items-center">
        <Layers size={40} color="#FFE600" className="mb-3" />
        <h5 className="fw-semibold">Módulo em desenvolvimento</h5>
        <p className="ta-card-sub mb-0" style={{ maxWidth: 420 }}>
          Esta visão segue o padrão visual do TA Hub e está pronta para receber os dados e endpoints da próxima sprint.
        </p>
      </Card>
    </div>
  );
}
