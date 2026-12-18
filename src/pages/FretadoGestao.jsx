import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Card, Container, Modal, Spinner, Table } from 'react-bootstrap';
import { Link } from 'react-router-dom';
import { ArrowLeft, Bus, Copy, Download, ExternalLink, QrCode, RefreshCw, Send } from 'lucide-react';
import { apiFetch } from '../services/api';
import { formatarCelular, formatarCpf, formatarDataBr, formatarHora, urlDaApi } from '../utils/fretado';

const ROTULO_ENVIO = {
  enviado: { texto: 'Enviado', classe: 'ta-status-ativo' },
  pendente: { texto: 'Pendente', classe: 'ta-status-pendente' },
  erro: { texto: 'Erro', classe: 'ta-status-erro' },
};

const linkCadastro = (v) => `${window.location.origin}/cadastro-fretado/${v.id_evento}/${v.id_rota}`;

export default function FretadoGestao() {
  const [viagens, setViagens] = useState(null);
  const [sel, setSel] = useState(null);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');

  const carregar = useCallback(() => {
    setErro('');
    apiFetch('/fretado/gestao/viagens').then(setViagens).catch((e) => setErro(e.message));
  }, []);
  useEffect(carregar, [carregar]);

  const copiar = async (v) => {
    try {
      await navigator.clipboard.writeText(linkCadastro(v));
      setAviso(`Link copiado: ${linkCadastro(v)}`);
    } catch {
      setAviso(`Copie o link: ${linkCadastro(v)}`);
    }
  };

  if (sel) {
    return <Participantes viagem={sel} onVoltar={() => { setSel(null); carregar(); }} onCopiar={copiar} aviso={aviso} />;
  }

  return (
    <Container fluid className="p-0">
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <h1 className="h4 fw-bold mb-1 d-flex align-items-center gap-2"><Bus size={22} /> Fretado com QR Code</h1>
          <div className="ta-card-sub">Links de cadastro, envio do QR Code pelo WhatsApp e presenças no embarque.</div>
        </div>
        <div className="d-flex gap-2">
          <Button variant="outline-dark" size="sm" as={Link} to="/cadastro-fretado" target="_blank">
            <ExternalLink size={16} className="me-1" /> Página de cadastro
          </Button>
          <Button variant="outline-dark" size="sm" as={Link} to="/motorista">
            <Bus size={16} className="me-1" /> Tela do motorista
          </Button>
        </div>
      </div>
      {erro && <Alert variant="danger">{erro}</Alert>}
      {aviso && <Alert variant="success" dismissible onClose={() => setAviso('')} className="text-break">{aviso}</Alert>}
      <Card className="ta-card">
        <Card.Body>
          {!viagens ? <Spinner animation="border" /> : (
            <div className="table-responsive">
              <Table hover className="ta-table align-middle mb-0">
                <thead>
                  <tr>
                    <th>Data</th><th>Evento</th><th>Rota</th>
                    <th className="text-end">Cadastrados</th><th>WhatsApp</th>
                    <th className="text-end">Ida</th><th className="text-end">Volta</th><th />
                  </tr>
                </thead>
                <tbody>
                  {viagens.length === 0 && (
                    <tr><td colSpan={8} className="text-muted">Nenhuma rota vinculada a eventos. Vincule rotas aos eventos para abrir o cadastro.</td></tr>
                  )}
                  {viagens.map((v) => (
                    <tr key={`${v.id_evento}-${v.id_rota}`}>
                      <td>{formatarDataBr(v.data_evento)}</td>
                      <td className="fw-semibold">{v.evento}<div className="ta-card-sub">{v.status_evento}</div></td>
                      <td>{v.rota}{!v.rota_ativa && <div className="ta-card-sub">Rota inativa</div>}</td>
                      <td className="text-end">{v.total}</td>
                      <td>
                        <span className="text-success">{v.enviados} enviados</span>
                        {v.pendentes > 0 && <span className="text-warning ms-2">{v.pendentes} pendentes</span>}
                        {v.erros > 0 && <span className="text-danger fw-semibold ms-2">{v.erros} com erro</span>}
                      </td>
                      <td className="text-end">{v.ida}/{v.total}</td>
                      <td className="text-end">{v.volta}/{v.total}</td>
                      <td className="text-nowrap text-end">
                        <Button size="sm" variant="link" className="ta-acao" title="Copiar link de cadastro" onClick={() => copiar(v)}>
                          <Copy size={16} />
                        </Button>
                        <Button size="sm" variant="dark" onClick={() => setSel(v)}>Participantes</Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}
        </Card.Body>
      </Card>
    </Container>
  );
}

function Participantes({ viagem, onVoltar, onCopiar, aviso }) {
  const [lista, setLista] = useState(null);
  const [erro, setErro] = useState('');
  const [msg, setMsg] = useState('');
  const [ocupado, setOcupado] = useState(null);
  const [whatsapp, setWhatsapp] = useState(true); // false = modo sem WhatsApp
  const [qr, setQr] = useState(null); // participante cujo QR Code está aberto

  useEffect(() => {
    apiFetch('/fretado/config').then((c) => setWhatsapp(!!c?.whatsapp)).catch(() => {});
  }, []);

  const carregar = useCallback(() => {
    setErro('');
    apiFetch(`/fretado/gestao/participantes?id_evento=${viagem.id_evento}&id_rota=${viagem.id_rota}`)
      .then(setLista).catch((e) => setErro(e.message));
  }, [viagem]);
  useEffect(carregar, [carregar]);

  const reenviar = async (p) => {
    setOcupado(p.id_participante); setMsg(''); setErro('');
    try {
      await apiFetch(`/fretado/gestao/participantes/${p.id_participante}/reenviar`, { method: 'POST' });
      setMsg(`QR Code reenviado para ${p.nome}. O status muda para "Enviado" quando o WhatsApp confirmar.`);
    } catch (e) { setErro(e.message); }
    setOcupado(null); carregar();
  };

  const reenviarErros = async () => {
    setOcupado('todos'); setMsg(''); setErro('');
    try {
      const r = await apiFetch(`/fretado/gestao/reenviar-erros?id_evento=${viagem.id_evento}&id_rota=${viagem.id_rota}`, { method: 'POST' });
      if (r.tentados === 0) setMsg('Nenhum envio com erro.');
      else if (r.erro) setErro(`O n8n não respondeu. ${r.pendente} reenviados, ${r.erro} continuam com erro.`);
      else setMsg(`${r.pendente} QR Codes reenviados.`);
    } catch (e) { setErro(e.message); }
    setOcupado(null); carregar();
  };

  const comErro = (lista || []).filter((p) => p.envio?.status === 'erro').length;

  return (
    <Container fluid className="p-0">
      <Button variant="link" className="ps-0 mb-2 text-decoration-none" onClick={onVoltar}><ArrowLeft size={16} /> Viagens</Button>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <h1 className="h4 fw-bold mb-1">{viagem.evento}</h1>
          <div className="ta-card-sub">{formatarDataBr(viagem.data_evento)} · {viagem.rota}</div>
        </div>
        <div className="d-flex gap-2 flex-wrap">
          <Button size="sm" variant="outline-dark" onClick={() => onCopiar(viagem)}><Copy size={16} className="me-1" /> Copiar link de cadastro</Button>
          <Button size="sm" variant="outline-dark" onClick={carregar}><RefreshCw size={16} className="me-1" /> Atualizar</Button>
          {whatsapp && (
            <Button size="sm" variant="warning" disabled={!comErro || ocupado} onClick={reenviarErros}>
              <Send size={16} className="me-1" /> Reenviar com erro ({comErro})
            </Button>
          )}
        </div>
      </div>
      {!whatsapp && (
        <Alert variant="info">
          Envio pelo WhatsApp desligado: cada participante vê e salva o QR Code na tela, logo depois do cadastro.
          Se alguém perder, toque em <QrCode size={16} /> para mostrar ou baixar o QR Code dessa pessoa.
        </Alert>
      )}
      {aviso && <Alert variant="success" className="text-break">{aviso}</Alert>}
      {msg && <Alert variant="success" dismissible onClose={() => setMsg('')}>{msg}</Alert>}
      {erro && <Alert variant="danger" dismissible onClose={() => setErro('')}>{erro}</Alert>}
      <Card className="ta-card">
        <Card.Body>
          {!lista ? <Spinner animation="border" /> : (
            <div className="table-responsive">
              <Table hover className="ta-table align-middle mb-0">
                <thead>
                  <tr><th>Nome</th><th>CPF</th><th>Celular</th><th>Ponto</th>{whatsapp && <th>WhatsApp</th>}<th>Ida</th><th>Volta</th><th /></tr>
                </thead>
                <tbody>
                  {lista.length === 0 && <tr><td colSpan={8} className="text-muted">Ninguém cadastrado ainda.</td></tr>}
                  {lista.map((p) => {
                    const st = ROTULO_ENVIO[p.envio?.status] || ROTULO_ENVIO.pendente;
                    return (
                      <tr key={p.id_participante}>
                        <td className="fw-semibold">{p.nome}<div className="ta-card-sub">{p.email}</div></td>
                        <td className="text-nowrap">{formatarCpf(p.cpf)}</td>
                        <td className="text-nowrap">{formatarCelular(p.telefone)}</td>
                        <td>{p.ponto}</td>
                        {whatsapp && <td>
                          <span className={`ta-status ${st.classe}`} title={p.envio?.ultimo_erro || ''}>{st.texto}</span>
                          {p.envio?.status === 'erro' && p.envio?.ultimo_erro && <div className="ta-card-sub text-danger">{p.envio.ultimo_erro}</div>}
                          {p.envio?.tentativas > 1 && <div className="ta-card-sub">{p.envio.tentativas} tentativas</div>}
                        </td>}
                        <td>{p.ida_em ? formatarHora(p.ida_em) : '-'}</td>
                        <td>{p.volta_em ? formatarHora(p.volta_em) : '-'}</td>
                        <td className="text-end text-nowrap">
                          <Button size="sm" variant="link" className="ta-acao" title="Mostrar QR Code" onClick={() => setQr(p)}>
                            <QrCode size={16} />
                          </Button>
                          {whatsapp && (
                            <Button size="sm" variant="link" className="ta-acao" title="Reenviar QR Code pelo WhatsApp"
                              disabled={!!ocupado} onClick={() => reenviar(p)}>
                              {ocupado === p.id_participante ? <Spinner size="sm" animation="border" /> : <Send size={16} />}
                            </Button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </Table>
            </div>
          )}
        </Card.Body>
      </Card>
      <Modal show={!!qr} onHide={() => setQr(null)} centered>
        <Modal.Header closeButton><Modal.Title className="h5">QR Code de {qr?.nome}</Modal.Title></Modal.Header>
        <Modal.Body className="text-center">
          {qr && <img src={urlDaApi(qr.qr_code_url)} alt={`QR Code de ${qr.nome}`} className="ta-pub-qr-img" />}
          <div className="ta-card-sub mt-2">Mostre ao participante ou envie a imagem só para ele.</div>
        </Modal.Body>
        <Modal.Footer>
          {qr && (
            <Button as="a" href={urlDaApi(qr.qr_code_url)} download={`qr-code-${qr.id_participante}.png`} variant="dark">
              <Download size={16} className="me-1" /> Baixar
            </Button>
          )}
        </Modal.Footer>
      </Modal>
    </Container>
  );
}
