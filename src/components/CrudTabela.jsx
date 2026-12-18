import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Card, Form, Button, Alert, Table, Spinner, Modal, Row, Col } from 'react-bootstrap';
import { Plus, Pencil, Eye, Trash2 } from 'lucide-react';
import { CampoFormulario, validarObrigatorios } from './FormularioModal';
import { apiFetch } from '../services/api';
import useDadosAtualizados from '../hooks/useDadosAtualizados';

/**
 * Lista + formulário (modal) + detalhes, usado por Candidatos, Leads, Parceiros, Projetos e Responsáveis.
 *
 * campos: [{ nome, rotulo, tipo: text|email|date|select|textarea|multi|checkbox, opcoes, obrigatorio, md, placeholder, ajuda,
 *            somenteCriar, desabilitado(form, item) }]
 * colunas: [{ titulo, render(item), className }]
 * filtros: [{ nome, rotulo, opcoes: [{value,label}], teste(item, valor) }]
 */
export default function CrudTabela({
  titulo,
  nomeItem,
  endpoint,
  urlLista,
  chave,
  colunas,
  campos,
  valoresIniciais,
  paraFormulario,
  paraCorpo = (f) => f,
  busca = [],
  searchTerm = '',
  filtros = [],
  podeCriar,
  podeEditar,
  podeExcluir,
  confirmarExcluir = (item) => `Excluir "${item.nome}"? Essa ação não pode ser desfeita.`,
  acoes,
  renderDetalhe,
  idAberto,
  onFecharDetalhe,
  textoNovo,
  vazio = 'Nenhum registro encontrado.',
  base, // filtro fixo da aba (ex.: só leads)
  editavel = () => true, // permite bloquear editar/ações em linhas específicas
}) {
  const [todos, setTodos] = useState([]);
  const itens = useMemo(() => (base ? todos.filter(base) : todos), [todos, base]);
  const [carregando, setCarregando] = useState(true);
  const [mensagem, setMensagem] = useState(null);
  const [valoresFiltro, setValoresFiltro] = useState({});

  const [form, setForm] = useState(null); // null = modal fechado
  const [editando, setEditando] = useState(null);
  const [erroForm, setErroForm] = useState('');
  const [salvando, setSalvando] = useState(false);

  const [detalhe, setDetalhe] = useState(null);
  const [ocupado, setOcupado] = useState(null);

  const carregar = useCallback(
    () =>
      apiFetch(urlLista || endpoint)
        .then(setTodos)
        .catch((err) => setMensagem({ tipo: 'danger', texto: err.message }))
        .finally(() => setCarregando(false)),
    [urlLista, endpoint]
  );

  useEffect(() => {
    setCarregando(true);
    carregar();
  }, [carregar]);
  useDadosAtualizados(carregar);

  const avisar = (tipo, texto) => {
    setMensagem({ tipo, texto });
    if (tipo === 'success') setTimeout(() => setMensagem(null), 4000);
  };

  // ---------- Detalhes ----------
  const abrirDetalhe = useCallback(
    async (id) => {
      setDetalhe({ carregando: true });
      try {
        setDetalhe({ dados: await apiFetch(`${endpoint}/${id}`) });
      } catch (err) {
        setDetalhe(null);
        setMensagem({ tipo: 'danger', texto: err.message });
      }
    },
    [endpoint]
  );

  useEffect(() => {
    if (idAberto) abrirDetalhe(idAberto);
  }, [idAberto, abrirDetalhe]);

  const fecharDetalhe = () => {
    setDetalhe(null);
    onFecharDetalhe?.();
  };

  // ---------- Lista filtrada ----------
  const filtrados = useMemo(() => {
    const termo = searchTerm.trim().toLowerCase();
    return itens.filter((item) => {
      for (const f of filtros) {
        const v = valoresFiltro[f.nome];
        if (v && v !== 'todos' && !f.teste(item, v)) return false;
      }
      if (!termo) return true;
      return busca.some((campo) => String(item[campo] ?? '').toLowerCase().includes(termo));
    });
  }, [itens, searchTerm, filtros, valoresFiltro, busca]);

  // ---------- Formulário ----------
  const abrirNovo = () => {
    setEditando(null);
    setErroForm('');
    setForm({ ...valoresIniciais });
  };

  const abrirEdicao = (item) => {
    setEditando(item);
    setErroForm('');
    setForm(paraFormulario ? paraFormulario(item) : { ...valoresIniciais, ...item });
    setDetalhe(null);
  };

  const salvar = async (e) => {
    e.preventDefault();
    setErroForm('');
    const faltando = validarObrigatorios(campos, form, editando);
    if (faltando) return setErroForm(faltando);
    setSalvando(true);
    try {
      const corpo = paraCorpo(form, editando);
      if (editando) {
        await apiFetch(`${endpoint}/${editando[chave]}`, { method: 'PATCH', body: JSON.stringify(corpo) });
        avisar('success', `${nomeItem} atualizado(a).`);
      } else {
        await apiFetch(endpoint, { method: 'POST', body: JSON.stringify(corpo) });
        avisar('success', `${nomeItem} cadastrado(a).`);
      }
      setForm(null);
      carregar();
    } catch (err) {
      setErroForm(err.message);
    } finally {
      setSalvando(false);
    }
  };

  const excluir = async (item) => {
    if (!window.confirm(confirmarExcluir(item))) return;
    setOcupado(item[chave]);
    try {
      await apiFetch(`${endpoint}/${item[chave]}`, { method: 'DELETE' });
      avisar('success', `${nomeItem} excluído(a).`);
      carregar();
    } catch (err) {
      setMensagem({ tipo: 'danger', texto: err.message });
    } finally {
      setOcupado(null);
    }
  };

  // Ação extra (desativar, converter lead...) — PATCH parcial
  const atualizarParcial = async (item, corpo, textoOk) => {
    setOcupado(item[chave]);
    try {
      await apiFetch(`${endpoint}/${item[chave]}`, { method: 'PATCH', body: JSON.stringify(corpo) });
      avisar('success', textoOk);
      carregar();
    } catch (err) {
      setMensagem({ tipo: 'danger', texto: err.message });
    } finally {
      setOcupado(null);
    }
  };

  const setCampo = (nome, valor) => setForm((f) => ({ ...f, [nome]: valor }));

  const renderCampo = (c) => <CampoFormulario key={c.nome} c={c} form={form} setCampo={setCampo} editando={editando} />;

  const total = colunas.length + 1;

  return (
    <>
      {mensagem && (
        <Alert variant={mensagem.tipo} className="py-2 px-3" dismissible onClose={() => setMensagem(null)}>
          {mensagem.texto}
        </Alert>
      )}

      <Card className="ta-card p-4">
        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
          <h5 className="fw-semibold mb-0">
            {titulo}{' '}
            <span className="ta-card-sub">
              ({filtrados.length} de {itens.length}{searchTerm.trim() ? ` · busca: "${searchTerm.trim()}"` : ''})
            </span>
          </h5>
          <div className="d-flex flex-wrap gap-2">
            {filtros.map((f) => (
              <Form.Select key={f.nome} className="ta-filter-pill" style={{ maxWidth: 210 }} aria-label={f.rotulo}
                value={valoresFiltro[f.nome] || 'todos'}
                onChange={(e) => setValoresFiltro((v) => ({ ...v, [f.nome]: e.target.value }))}>
                <option value="todos">{f.rotulo}: todos</option>
                {f.opcoes.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </Form.Select>
            ))}
            {podeCriar && (
              <Button className="btn-ml-yellow btn-sm d-flex align-items-center gap-1" onClick={abrirNovo}>
                <Plus size={15} /> {textoNovo || `Adicionar ${nomeItem.toLowerCase()}`}
              </Button>
            )}
          </div>
        </div>

        <Table responsive className="ta-table align-middle mb-0">
          <thead>
            <tr>
              {colunas.map((c) => <th key={c.titulo} className={c.className}>{c.titulo}</th>)}
              <th className="text-end">Ações</th>
            </tr>
          </thead>
          <tbody>
            {carregando ? (
              <tr><td colSpan={total} className="text-center py-4"><Spinner size="sm" /></td></tr>
            ) : filtrados.length === 0 ? (
              <tr><td colSpan={total} className="text-center ta-card-sub py-4">{todos.length ? 'Nenhum registro com esses filtros.' : vazio}</td></tr>
            ) : (
              filtrados.map((item) => (
                <tr key={item[chave]} className={item.__inativo ? 'ta-linha-inativa' : ''}>
                  {colunas.map((c) => <td key={c.titulo} className={`small ${c.className || ''}`}>{c.render(item)}</td>)}
                  <td className="text-end text-nowrap">
                    {ocupado === item[chave] ? <Spinner size="sm" /> : (
                      <>
                        {renderDetalhe && (
                          <Button size="sm" variant="link" className="ta-acao" title="Ver detalhes" onClick={() => abrirDetalhe(item[chave])}>
                            <Eye size={16} />
                          </Button>
                        )}
                        {podeEditar && editavel(item) && (
                          <Button size="sm" variant="link" className="ta-acao" title="Editar" onClick={() => abrirEdicao(item)}>
                            <Pencil size={16} />
                          </Button>
                        )}
                        {editavel(item) && acoes?.(item, atualizarParcial)}
                        {podeExcluir && (
                          <Button size="sm" variant="link" className="ta-acao text-danger" title="Excluir" onClick={() => excluir(item)}>
                            <Trash2 size={16} />
                          </Button>
                        )}
                      </>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </Table>
      </Card>

      {/* Formulário */}
      <Modal show={!!form} onHide={() => setForm(null)} centered size="lg">
        {form && (
          <Form onSubmit={salvar} noValidate>
            <Modal.Header closeButton>
              <Modal.Title className="h5 fw-bold">{editando ? `Editar ${nomeItem.toLowerCase()}` : textoNovo || `Novo(a) ${nomeItem.toLowerCase()}`}</Modal.Title>
            </Modal.Header>
            <Modal.Body>
              {erroForm && <Alert variant="danger" className="py-2 px-3">{erroForm}</Alert>}
              <Row className="g-3">{campos.map(renderCampo)}</Row>
            </Modal.Body>
            <Modal.Footer>
              <Button className="btn-ml-outline" onClick={() => setForm(null)}>Cancelar</Button>
              <Button type="submit" className="btn-ml-yellow" disabled={salvando}>
                {salvando ? 'Salvando...' : 'Salvar'}
              </Button>
            </Modal.Footer>
          </Form>
        )}
      </Modal>

      {/* Detalhes */}
      <Modal show={!!detalhe} onHide={fecharDetalhe} centered size="lg">
        <Modal.Header closeButton>
          <Modal.Title className="h5 fw-bold">{detalhe?.dados?.nome || nomeItem}</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          {detalhe?.carregando ? <div className="text-center py-4"><Spinner size="sm" /></div> : detalhe?.dados && renderDetalhe?.(detalhe.dados)}
        </Modal.Body>
        <Modal.Footer>
          <Button className="btn-ml-outline" onClick={fecharDetalhe}>Fechar</Button>
          {podeEditar && detalhe?.dados && editavel(itens.find((i) => i[chave] === detalhe.dados[chave]) || detalhe.dados) && (
            <Button className="btn-ml-yellow" onClick={() => {
              const item = itens.find((i) => i[chave] === detalhe.dados[chave]) || detalhe.dados;
              onFecharDetalhe?.();
              abrirEdicao(item);
            }}>
              Editar
            </Button>
          )}
        </Modal.Footer>
      </Modal>
    </>
  );
}

/** Linha "rótulo / valor" usada nos detalhes. */
export function Info({ rotulo, children, md = 6 }) {
  return (
    <Col md={md}>
      <div className="ta-label">{rotulo}</div>
      <div className="small">{children ?? '-'}</div>
    </Col>
  );
}
