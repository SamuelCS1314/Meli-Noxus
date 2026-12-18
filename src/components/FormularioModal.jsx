import React, { useEffect, useState } from 'react';
import { Form, Button, Alert, Modal, Row, Col } from 'react-bootstrap';
import MultiSelect from './MultiSelect';
import CampoCep from './CampoCep';

/**
 * Um campo de formulário a partir da configuração
 * { nome, rotulo, tipo: text|email|date|number|select|textarea|multi|checkbox|cep, opcoes, obrigatorio, md, placeholder,
 *   ajuda, somenteCriar, desabilitado(form, item), extra (nó exibido ao lado do rótulo) }
 */
export function CampoFormulario({ c, form, setCampo, editando }) {
  if (c.somenteCriar && editando) return null;
  const desabilitado = c.desabilitado?.(form, editando) || false;
  const comum = { id: `campo-${c.nome}`, disabled: desabilitado };
  let controle;
  if (c.tipo === 'select') {
    controle = (
      <Form.Select {...comum} className="ta-select" value={form[c.nome] ?? ''} onChange={(e) => setCampo(c.nome, e.target.value)}>
        {!c.obrigatorio && <option value="">{c.placeholder || 'Não informado'}</option>}
        {c.obrigatorio && !form[c.nome] && <option value="">Selecionar</option>}
        {c.opcoes.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </Form.Select>
    );
  } else if (c.tipo === 'multi') {
    controle = (
      <MultiSelect {...comum} opcoes={c.opcoes} valor={form[c.nome] || []} onChange={(v) => setCampo(c.nome, v)}
        placeholder={c.placeholder} />
    );
  } else if (c.tipo === 'cep') {
    controle = <CampoCep {...comum} c={c} form={form} setCampo={setCampo} />;
  } else if (c.tipo === 'checkbox') {
    controle = (
      <Form.Check {...comum} type="switch" label={c.ajuda} checked={!!form[c.nome]}
        onChange={(e) => setCampo(c.nome, e.target.checked)} />
    );
  } else {
    controle = (
      <Form.Control {...comum} className="ta-input" type={c.tipo === 'textarea' ? undefined : c.tipo || 'text'}
        as={c.tipo === 'textarea' ? 'textarea' : undefined} rows={c.tipo === 'textarea' ? 3 : undefined}
        step={c.tipo === 'number' ? 'any' : undefined}
        placeholder={c.placeholder} value={form[c.nome] ?? ''} required={c.obrigatorio}
        onChange={(e) => setCampo(c.nome, e.target.value)} />
    );
  }
  return (
    <Col md={c.md || 6}>
      <Form.Group>
        <div className="d-flex justify-content-between align-items-baseline">
          <Form.Label className="ta-label" htmlFor={comum.id}>
            {c.rotulo}{c.obrigatorio && ' *'}
          </Form.Label>
          {c.extra}
        </div>
        {controle}
        {c.ajuda && c.tipo !== 'checkbox' && c.tipo !== 'cep' && <Form.Text className="ta-card-sub">{c.ajuda}</Form.Text>}
      </Form.Group>
    </Col>
  );
}

/** Confere os campos obrigatórios; devolve a mensagem de erro ou null. */
export function validarObrigatorios(campos, form, editando) {
  for (const c of campos) {
    if (c.somenteCriar && editando) continue;
    if (c.obrigatorio && (form[c.nome] === '' || form[c.nome] == null)) return `Preencha o campo "${c.rotulo}".`;
  }
  return null;
}

/** Modal de cadastro rápido. onSalvar(form) deve devolver uma Promise; se rejeitar, a mensagem aparece no modal. */
export default function FormularioModal({ show, titulo, campos, valoresIniciais, onSalvar, onFechar, textoSalvar = 'Salvar' }) {
  const [form, setForm] = useState(valoresIniciais);
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    if (show) {
      setForm(valoresIniciais);
      setErro('');
    }
  }, [show]); // eslint-disable-line react-hooks/exhaustive-deps

  const setCampo = (nome, valor) => setForm((f) => ({ ...f, [nome]: valor }));

  const salvar = async (e) => {
    e.preventDefault();
    e.stopPropagation(); // não envia o formulário do evento que está por trás
    const msg = validarObrigatorios(campos, form);
    if (msg) return setErro(msg);
    setSalvando(true);
    setErro('');
    try {
      await onSalvar(form);
    } catch (err) {
      setErro(err.message);
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Modal show={show} onHide={onFechar} centered size="lg">
      <Form onSubmit={salvar} noValidate>
        <Modal.Header closeButton>
          <Modal.Title className="h5 fw-bold">{titulo}</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          {erro && <Alert variant="danger" className="py-2 px-3">{erro}</Alert>}
          <Row className="g-3">
            {campos.map((c) => <CampoFormulario key={c.nome} c={c} form={form} setCampo={setCampo} />)}
          </Row>
        </Modal.Body>
        <Modal.Footer>
          <Button className="btn-ml-outline" onClick={onFechar}>Cancelar</Button>
          <Button type="submit" className="btn-ml-yellow" disabled={salvando}>{salvando ? 'Salvando...' : textoSalvar}</Button>
        </Modal.Footer>
      </Form>
    </Modal>
  );
}
