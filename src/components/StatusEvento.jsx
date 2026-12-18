import React from 'react';
import { Dropdown, Spinner } from 'react-bootstrap';
import { ChevronDown, Check } from 'lucide-react';

// Cor de cada status (nomes iguais aos da tabela status_eventos)
const CORES = {
  Planejado: 'planejado',
  Confirmado: 'confirmado',
  'Em andamento': 'andamento',
  Realizado: 'realizado',
  Adiado: 'adiado',
  Cancelado: 'cancelado',
};
const classe = (nome) => `ta-ev-status ta-ev-${CORES[nome] || 'outro'}`;

// Botão colorido do status. Quem pode editar clica e escolhe outro status.
export default function StatusEvento({ status, opcoes = [], podeEditar, salvando, onChange }) {
  if (!podeEditar) {
    return <span className={classe(status)}><span className="ta-ev-dot" />{status}</span>;
  }

  return (
    <Dropdown drop="down" align="start" onSelect={(id) => onChange(Number(id))}>
      <Dropdown.Toggle
        as="button"
        type="button"
        className={`${classe(status)} ta-ev-toggle`}
        disabled={salvando}
        title="Clique para alterar o status"
      >
        {salvando ? <Spinner size="sm" className="me-1" style={{ width: 10, height: 10 }} /> : <span className="ta-ev-dot" />}
        {status}
        <ChevronDown size={13} className="ms-1" />
      </Dropdown.Toggle>
      <Dropdown.Menu className="ta-ev-menu">
        <Dropdown.Header>Alterar status</Dropdown.Header>
        {opcoes.map((op) => (
          <Dropdown.Item key={op.id_status} eventKey={op.id_status} active={false} className="d-flex align-items-center gap-2">
            <span className={`${classe(op.nome)} ta-ev-mini`}><span className="ta-ev-dot" /></span>
            <span className="flex-grow-1">{op.nome}</span>
            {op.nome === status && <Check size={14} />}
          </Dropdown.Item>
        ))}
      </Dropdown.Menu>
    </Dropdown>
  );
}
