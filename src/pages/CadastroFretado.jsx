import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, Card, Container, Form, Spinner } from 'react-bootstrap';
import { Link, useParams } from 'react-router-dom';
import { Bus, CheckCircle2, Download, Info, MessageCircle, Share2, WifiOff } from 'lucide-react';
import logo from '../assets/mercado-livre-logo.png';
import {
  ErroConexao, POLITICA_VERSAO, chamarPublico, urlDaApi, formatarDataBr, mascaraCelular, mascaraCpf, validarCadastro,
} from '../utils/fretado';

const VAZIO = { viagem: '', id_ponto: '', nome: '', cpf: '', telefone: '', email: '', consentimento: false, site: '' };
const ORDEM_CAMPOS = ['viagem', 'id_ponto', 'nome', 'cpf', 'telefone', 'email', 'consentimento'];

export function CabecalhoPublico() {
  return (
    <header className="ta-pub-header">
      <img src={logo} alt="Mercado Livre" height="34" />
      <span>Fretado para eventos</span>
    </header>
  );
}

export default function CadastroFretado() {
  const { idEvento, idRota } = useParams();
  const chaveFixa = idEvento && idRota ? `${idEvento}-${idRota}` : '';

  const [viagens, setViagens] = useState(null);
  const [erroCarga, setErroCarga] = useState('');
  const [form, setForm] = useState({ ...VAZIO, viagem: chaveFixa });
  const [erros, setErros] = useState({});
  const [aviso, setAviso] = useState(null); // { tipo, texto }
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState(null);
  const [whatsapp, setWhatsapp] = useState(true); // false = modo sem WhatsApp (QR Code na tela)
  const travado = useRef(false); // bloqueia envio duplo mesmo com toque rápido
  const refs = useRef({});

  const carregar = () => {
    setErroCarga('');
    setViagens(null);
    chamarPublico('/fretado/viagens')
      .then(setViagens)
      .catch((e) => setErroCarga(e instanceof ErroConexao
        ? 'Sem internet. Confira sua conexão e toque em "Tentar de novo".'
        : 'Não foi possível carregar as viagens agora.'));
  };
  useEffect(carregar, []);
  useEffect(() => {
    chamarPublico('/fretado/config').then((c) => setWhatsapp(!!c?.whatsapp)).catch(() => {});
  }, []);

  const viagem = useMemo(
    () => (viagens || []).find((v) => `${v.id_evento}-${v.id_rota}` === form.viagem),
    [viagens, form.viagem],
  );

  // um ponto só: já vem escolhido
  useEffect(() => {
    if (viagem?.pontos?.length === 1) setForm((f) => ({ ...f, id_ponto: String(viagem.pontos[0].id_ponto) }));
  }, [viagem]);

  const mudar = (campo, valor) => {
    setForm((f) => ({ ...f, [campo]: valor, ...(campo === 'viagem' ? { id_ponto: '' } : {}) }));
    setErros((e) => ({ ...e, [campo]: undefined }));
  };

  const focarPrimeiroErro = (errosAtuais) => {
    const campo = ORDEM_CAMPOS.find((c) => errosAtuais[c]);
    refs.current[campo]?.focus?.();
    refs.current[campo]?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
  };

  const enviar = async (e) => {
    e.preventDefault();
    if (travado.current) return;
    setAviso(null);
    const errosFront = validarCadastro(form);
    setErros(errosFront);
    if (Object.keys(errosFront).length) {
      focarPrimeiroErro(errosFront);
      return;
    }
    travado.current = true;
    setEnviando(true);
    try {
      const r = await chamarPublico('/fretado/cadastro', {
        method: 'POST',
        body: {
          id_evento: viagem.id_evento,
          id_rota: viagem.id_rota,
          id_ponto: Number(form.id_ponto),
          nome: form.nome.trim(),
          cpf: form.cpf,
          telefone: form.telefone,
          email: form.email.trim() || null,
          consentimento: form.consentimento,
          politica_versao: POLITICA_VERSAO,
          site: form.site,
        },
      });
      setResultado({ whatsapp: true, ...r, telefone: form.telefone, viagem });
      window.scrollTo(0, 0);
    } catch (err) {
      if (err instanceof ErroConexao) {
        setAviso({ tipo: 'sem-internet', texto: 'Sem internet. Seu cadastro NÃO foi enviado. Confira a conexão e toque em "Quero meu QR Code" de novo.' });
      } else if (err.status === 422 && Object.keys(err.campos).length) {
        setErros(err.campos);
        focarPrimeiroErro(err.campos);
      } else {
        setAviso({ tipo: 'erro', texto: err.message });
      }
    } finally {
      travado.current = false;
      setEnviando(false);
    }
  };

  if (resultado) return <TelaSucesso r={resultado} />;

  return (
    <div className="ta-pub">
      <CabecalhoPublico />
      <Container className="ta-pub-container">
        <h1 className="ta-pub-titulo"><Bus size={28} aria-hidden="true" /> Cadastro do fretado</h1>
        <p className="ta-pub-texto">
          Preencha seus dados. {whatsapp
            ? <>Você vai receber no <strong>WhatsApp</strong> um <strong>QR Code</strong> para mostrar ao motorista na hora de embarcar.</>
            : <>No final, aparece o seu <strong>QR Code</strong> para salvar no celular e mostrar ao motorista na hora de embarcar.</>}
        </p>

        {erroCarga && (
          <Alert variant="danger" className="ta-pub-alerta">
            {erroCarga}
            <div><Button variant="dark" className="mt-2" onClick={carregar}>Tentar de novo</Button></div>
          </Alert>
        )}
        {!viagens && !erroCarga && (
          <div className="text-center py-5"><Spinner animation="border" role="status" /><div className="mt-2">Carregando…</div></div>
        )}
        {viagens && viagens.length === 0 && (
          <Alert variant="warning" className="ta-pub-alerta">No momento não há viagens com inscrições abertas.</Alert>
        )}
        {viagens && chaveFixa && !viagem && viagens.length > 0 && (
          <Alert variant="warning" className="ta-pub-alerta">
            As inscrições para esta viagem estão fechadas. <Link to="/cadastro-fretado">Ver outras viagens</Link>
          </Alert>
        )}

        {viagens && viagens.length > 0 && (!chaveFixa || viagem) && (
          <Card className="ta-pub-card">
            <Card.Body>
              <Form noValidate onSubmit={enviar}>
                {/* Armadilha para robôs: invisível para pessoas */}
                <div className="ta-pub-armadilha" aria-hidden="true">
                  <label htmlFor="site">Não preencha</label>
                  <input id="site" name="site" tabIndex={-1} autoComplete="off" value={form.site}
                    onChange={(e) => mudar('site', e.target.value)} />
                </div>

                {chaveFixa ? (
                  <div className="ta-pub-viagem mb-3">
                    <div className="fw-bold">{viagem.evento}</div>
                    <div>{formatarDataBr(viagem.data_evento)} · {viagem.rota}</div>
                  </div>
                ) : (
                  <Form.Group className="mb-3" controlId="viagem">
                    <Form.Label className="ta-pub-label">Sua viagem</Form.Label>
                    <Form.Select ref={(el) => { refs.current.viagem = el; }} className="ta-pub-input" value={form.viagem}
                      isInvalid={!!erros.viagem} onChange={(e) => mudar('viagem', e.target.value)}>
                      <option value="">Escolha…</option>
                      {viagens.map((v) => (
                        <option key={`${v.id_evento}-${v.id_rota}`} value={`${v.id_evento}-${v.id_rota}`}>
                          {formatarDataBr(v.data_evento)} · {v.evento} · {v.rota}
                        </option>
                      ))}
                    </Form.Select>
                    <Form.Control.Feedback type="invalid">{erros.viagem}</Form.Control.Feedback>
                  </Form.Group>
                )}

                {viagem && (
                  <fieldset className="mb-3" ref={(el) => { refs.current.id_ponto = el; }} tabIndex={-1}>
                    <legend className="ta-pub-label">Onde você vai embarcar?</legend>
                    {viagem.pontos.map((p) => (
                      <Form.Check key={p.id_ponto} type="radio" id={`ponto-${p.id_ponto}`} name="ponto"
                        className={`ta-pub-radio ${String(p.id_ponto) === form.id_ponto ? 'marcado' : ''}`}
                        checked={String(p.id_ponto) === form.id_ponto}
                        onChange={() => mudar('id_ponto', String(p.id_ponto))}
                        label={<><strong>{p.nome}</strong>{p.horario ? ` · às ${p.horario}` : ''}{p.endereco ? <div className="small text-muted">{p.endereco}</div> : null}</>} />
                    ))}
                    {erros.id_ponto && <div className="ta-pub-erro">{erros.id_ponto}</div>}
                  </fieldset>
                )}

                <Form.Group className="mb-3" controlId="nome">
                  <Form.Label className="ta-pub-label">Nome completo</Form.Label>
                  <Form.Control ref={(el) => { refs.current.nome = el; }} className="ta-pub-input" autoComplete="name"
                    value={form.nome} maxLength={160} isInvalid={!!erros.nome} onChange={(e) => mudar('nome', e.target.value)} />
                  <Form.Control.Feedback type="invalid">{erros.nome}</Form.Control.Feedback>
                </Form.Group>

                <Form.Group className="mb-3" controlId="cpf">
                  <Form.Label className="ta-pub-label">CPF</Form.Label>
                  <Form.Control ref={(el) => { refs.current.cpf = el; }} className="ta-pub-input" inputMode="numeric"
                    placeholder="000.000.000-00" value={form.cpf} isInvalid={!!erros.cpf}
                    onChange={(e) => mudar('cpf', mascaraCpf(e.target.value))} />
                  <Form.Control.Feedback type="invalid">{erros.cpf}</Form.Control.Feedback>
                </Form.Group>

                <Form.Group className="mb-3" controlId="telefone">
                  <Form.Label className="ta-pub-label">Celular com WhatsApp</Form.Label>
                  <Form.Control ref={(el) => { refs.current.telefone = el; }} className="ta-pub-input" inputMode="tel"
                    autoComplete="tel-national" placeholder="(11) 91234-5678" value={form.telefone} isInvalid={!!erros.telefone}
                    onChange={(e) => mudar('telefone', mascaraCelular(e.target.value))} />
                  <Form.Control.Feedback type="invalid">{erros.telefone}</Form.Control.Feedback>
                  <Form.Text>O QR Code chega neste número.</Form.Text>
                </Form.Group>

                <Form.Group className="mb-3" controlId="email">
                  <Form.Label className="ta-pub-label">E-mail <span className="fw-normal text-muted">(opcional)</span></Form.Label>
                  <Form.Control ref={(el) => { refs.current.email = el; }} className="ta-pub-input" type="email" inputMode="email"
                    autoComplete="email" value={form.email} maxLength={160} isInvalid={!!erros.email}
                    onChange={(e) => mudar('email', e.target.value)} />
                  <Form.Control.Feedback type="invalid">{erros.email}</Form.Control.Feedback>
                </Form.Group>

                <Form.Group className="mb-3" controlId="consentimento">
                  <Form.Check ref={(el) => { refs.current.consentimento = el; }} className="ta-pub-check"
                    isInvalid={!!erros.consentimento} checked={form.consentimento}
                    onChange={(e) => mudar('consentimento', e.target.checked)}
                    label={<>Concordo com o uso dos meus dados para organizar o transporte, conforme a{' '}
                      <Link to="/privacidade" target="_blank" rel="noopener">política de privacidade</Link>.</>} />
                  {erros.consentimento && <div className="ta-pub-erro">{erros.consentimento}</div>}
                </Form.Group>

                {aviso && (
                  <Alert variant={aviso.tipo === 'sem-internet' ? 'dark' : 'danger'} className="ta-pub-alerta" role="alert">
                    {aviso.tipo === 'sem-internet' && <WifiOff size={20} className="me-2" aria-hidden="true" />}
                    {aviso.texto}
                  </Alert>
                )}

                <Button type="submit" className="ta-pub-botao w-100" disabled={enviando}>
                  {enviando ? <><Spinner size="sm" animation="border" className="me-2" />Enviando…</> : 'Quero meu QR Code'}
                </Button>
              </Form>
            </Card.Body>
          </Card>
        )}
      </Container>
    </div>
  );
}

function QrCodeNaTela({ url, nome }) {
  const [aviso, setAviso] = useState('');
  const compartilhar = async () => {
    setAviso('');
    try {
      const blob = await (await fetch(url)).blob();
      const arquivo = new File([blob], 'qr-code-fretado.png', { type: 'image/png' });
      if (navigator.canShare?.({ files: [arquivo] })) {
        await navigator.share({ files: [arquivo], title: 'QR Code do fretado' });
      } else {
        setAviso('Seu celular não permite compartilhar daqui. Use "Baixar QR Code" ou tire um print da tela.');
      }
    } catch (e) {
      if (e?.name !== 'AbortError') setAviso('Não deu para compartilhar. Use "Baixar QR Code" ou tire um print da tela.');
    }
  };
  return (
    <div className="ta-pub-qr my-3">
      <img src={url} alt={`QR Code de embarque de ${nome}`} className="ta-pub-qr-img" />
      <p className="ta-pub-texto fw-bold mt-2 mb-2">Salve este QR Code agora (ou tire um print da tela).</p>
      <div className="d-grid gap-2">
        <Button as="a" href={url} download="qr-code-fretado.png" variant="dark" size="lg">
          <Download size={22} aria-hidden="true" /> Baixar QR Code
        </Button>
        <Button variant="success" size="lg" onClick={compartilhar}>
          <Share2 size={22} aria-hidden="true" /> Enviar para o meu WhatsApp
        </Button>
      </div>
      {aviso && <Alert variant="warning" className="ta-pub-alerta text-start mt-2 mb-0">{aviso}</Alert>}
    </div>
  );
}

function TelaSucesso({ r }) {
  const jaCadastrado = r.status === 'ja_cadastrado';
  return (
    <div className="ta-pub">
      <CabecalhoPublico />
      <Container className="ta-pub-container">
        <Card className="ta-pub-card text-center">
          <Card.Body className="py-4">
            {jaCadastrado ? (
              <>
                <Info size={64} className="text-primary mb-3" aria-hidden="true" />
                <h1 className="ta-pub-titulo justify-content-center">Você já tem cadastro</h1>
                {r.whatsapp ? (
                  <>
                    <p className="ta-pub-texto">
                      Este CPF já está cadastrado neste evento. O QR Code vai para o <strong>WhatsApp informado no primeiro cadastro</strong>.
                    </p>
                    <p className="ta-pub-texto">Se não encontrar a mensagem em alguns minutos, fale com a organização do evento.</p>
                  </>
                ) : (
                  <p className="ta-pub-texto">
                    Este CPF já está cadastrado neste evento. Use o QR Code que você salvou no primeiro cadastro. Se perdeu, fale com a organização do evento: eles conseguem mostrar o seu QR Code de novo.
                  </p>
                )}
              </>
            ) : (
              <>
                <CheckCircle2 size={72} className="text-success mb-3" aria-hidden="true" />
                <h1 className="ta-pub-titulo justify-content-center">Cadastro confirmado!</h1>
                {r.whatsapp ? (
                  <p className="ta-pub-texto">
                    {r.primeiro_nome}, seu QR Code vai chegar pelo <strong>WhatsApp</strong> no número <strong>{r.telefone}</strong>.
                  </p>
                ) : (
                  <p className="ta-pub-texto">{r.primeiro_nome}, este é o seu QR Code de embarque:</p>
                )}
                {r.qr_code_url && !r.whatsapp && <QrCodeNaTela url={urlDaApi(r.qr_code_url)} nome={r.primeiro_nome} />}
                {!r.whatsapp ? null : r.envio === 'erro' ? (
                  <Alert variant="warning" className="ta-pub-alerta text-start">
                    Seu cadastro está salvo, mas a mensagem está atrasada. Nossa equipe vai reenviar o QR Code. Não precisa se cadastrar de novo.
                  </Alert>
                ) : (
                  <p className="ta-pub-texto">Pode levar alguns minutos.</p>
                )}
                <div className="ta-pub-viagem text-start my-3">
                  <div className="fw-bold">{r.viagem.evento}</div>
                  <div>{formatarDataBr(r.viagem.data_evento)} · {r.viagem.rota}</div>
                </div>
              </>
            )}
            <div className="ta-pub-dica text-start">
              <MessageCircle size={22} aria-hidden="true" />
              <span>No dia, {r.whatsapp ? 'abra a mensagem' : 'abra a imagem salva'} e <strong>mostre o QR Code ao motorista</strong> na hora de embarcar, na ida e na volta.</span>
            </div>
          </Card.Body>
        </Card>
      </Container>
    </div>
  );
}
