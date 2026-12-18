import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Spinner } from 'react-bootstrap';
import { ArrowLeft, Bus, CameraOff, LogOut, RefreshCw, Search, WifiOff } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import LeitorQr from '../components/LeitorQr';
import ResultadoLeitura from '../components/ResultadoLeitura';
import { ErroConexao, chamarLogado, formatarDataBr, formatarHora } from '../utils/fretado';

const GUARDADO = 'ta_hub_motorista_viagem';

const ERROS_CAMERA = {
  negada: {
    titulo: 'Permissão da câmera negada',
    passos: [
      'Android (Chrome): toque no cadeado ao lado do endereço → Permissões → Câmera → Permitir.',
      'iPhone (Safari): toque em “aA” na barra de endereço → Ajustes do site → Câmera → Permitir.',
      'Depois toque em “Tentar de novo”.',
    ],
  },
  https: {
    titulo: 'A câmera só funciona em endereço seguro',
    passos: ['Abra o sistema pelo endereço que começa com https://', 'Enquanto isso, use “Buscar por nome”.'],
  },
  sem_camera: { titulo: 'Câmera não encontrada', passos: ['Use outro celular ou “Buscar por nome”.'] },
  ocupada: {
    titulo: 'A câmera está ocupada',
    passos: ['Feche outros apps que usam a câmera (WhatsApp, câmera) e toque em “Tentar de novo”.'],
  },
  desconhecido: { titulo: 'Não foi possível abrir a câmera', passos: ['Toque em “Tentar de novo” ou use “Buscar por nome”.'] },
};

function lerGuardado() {
  try { return JSON.parse(localStorage.getItem(GUARDADO)) || null; } catch { return null; }
}

export default function Motorista() {
  const { user, logout } = useAuth();
  const [tela, setTela] = useState(() => (lerGuardado() ? 'ler' : 'escolher'));
  const [escolha, setEscolha] = useState(() => lerGuardado() || { viagem: null, sentido: 'ida' });
  const [viagens, setViagens] = useState(null);
  const [erroViagens, setErroViagens] = useState('');
  const [resultado, setResultado] = useState(null);
  const [registrando, setRegistrando] = useState(false);
  const [erroCamera, setErroCamera] = useState(null);
  const [online, setOnline] = useState(navigator.onLine);
  const [contador, setContador] = useState(null);
  const [chaveLeitor, setChaveLeitor] = useState(0);

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);

  const carregarViagens = useCallback(() => {
    setErroViagens('');
    chamarLogado('/fretado/motorista/viagens')
      .then((lista) => {
        setViagens(lista);
        const atual = lerGuardado();
        if (atual?.viagem) {
          const v = lista.find((x) => x.id_evento === atual.viagem.id_evento && x.id_rota === atual.viagem.id_rota);
          if (v) setContador({ presentes: atual.sentido === 'ida' ? v.presentes_ida : v.presentes_volta, total: v.total });
        }
      })
      .catch((e) => setErroViagens(e instanceof ErroConexao ? 'Sem internet. Conecte-se e toque em “Atualizar”.' : e.message));
  }, []);
  useEffect(carregarViagens, [carregarViagens]);

  const comecar = () => {
    localStorage.setItem(GUARDADO, JSON.stringify(escolha));
    const v = escolha.viagem;
    setContador({ presentes: escolha.sentido === 'ida' ? v.presentes_ida : v.presentes_volta, total: v.total });
    setErroCamera(null);
    setTela('ler');
  };

  const trocarViagem = () => {
    localStorage.removeItem(GUARDADO);
    setResultado(null);
    carregarViagens();
    setTela('escolher');
  };

  const registrar = async (caminho, corpo) => {
    if (registrando) return;
    setRegistrando(true);
    try {
      const r = await chamarLogado(caminho, {
        method: 'POST',
        body: { ...corpo, id_evento: escolha.viagem.id_evento, id_rota: escolha.viagem.id_rota, sentido: escolha.sentido },
      });
      setResultado(r);
      if (r.total != null) setContador({ presentes: r.presentes, total: r.total });
    } catch (e) {
      // NUNCA mostra sucesso se a resposta do servidor não chegou
      setResultado(e instanceof ErroConexao ? { resultado: 'sem_internet' } : { resultado: 'erro', mensagem: e.message });
    } finally {
      setRegistrando(false);
    }
  };

  const aoLer = (texto) => registrar('/fretado/motorista/presenca', { token: texto });
  const proximo = () => setResultado(null); // continua na mesma tela (câmera ou busca)

  // ---------- Tela 1: escolher viagem e sentido ----------
  if (tela === 'escolher') {
    return (
      <div className="ta-mot">
        <header className="ta-mot-topo">
          <div><Bus size={22} aria-hidden="true" /> <strong>{user?.nome}</strong></div>
          <button type="button" className="ta-mot-link" onClick={logout}><LogOut size={20} /> Sair</button>
        </header>
        {!online && <AvisoOffline />}
        <main className="ta-mot-escolha">
          <h1>1. Escolha a viagem</h1>
          {erroViagens && <div className="ta-mot-erro">{erroViagens}</div>}
          {!viagens && !erroViagens && <div className="text-center py-4"><Spinner animation="border" /></div>}
          {viagens?.length === 0 && <div className="ta-mot-erro">Nenhuma viagem para hoje ou para os próximos dias.</div>}
          <div className="ta-mot-lista">
            {viagens?.map((v) => {
              const sel = escolha.viagem?.id_evento === v.id_evento && escolha.viagem?.id_rota === v.id_rota;
              return (
                <button key={`${v.id_evento}-${v.id_rota}`} type="button" aria-pressed={sel}
                  className={`ta-mot-opcao ${sel ? 'selecionada' : ''}`} onClick={() => setEscolha((e) => ({ ...e, viagem: v }))}>
                  <span className="ta-mot-opcao-data">{formatarDataBr(v.data_evento)}</span>
                  <span className="ta-mot-opcao-nome">{v.rota}</span>
                  <span className="ta-mot-opcao-sub">{v.evento} · {v.total} cadastrados</span>
                </button>
              );
            })}
          </div>
          <button type="button" className="ta-mot-link mt-2" onClick={carregarViagens}><RefreshCw size={18} /> Atualizar</button>

          <h1 className="mt-4">2. Sentido</h1>
          <div className="ta-mot-sentido">
            {['ida', 'volta'].map((s) => (
              <button key={s} type="button" aria-pressed={escolha.sentido === s}
                className={escolha.sentido === s ? 'selecionado' : ''} onClick={() => setEscolha((e) => ({ ...e, sentido: s }))}>
                {s === 'ida' ? 'IDA' : 'VOLTA'}
              </button>
            ))}
          </div>

          <button type="button" className="ta-mot-botao-principal" disabled={!escolha.viagem} onClick={comecar}>
            Começar a ler QR Codes
          </button>
        </main>
      </div>
    );
  }

  const v = escolha.viagem;

  // ---------- Tela 3: busca manual por nome ----------
  if (tela === 'buscar') {
    return (
      <div className="ta-mot">
        {resultado && <ResultadoLeitura r={resultado} sentido={escolha.sentido} onProximo={proximo} />}
        <BarraViagem v={v} sentido={escolha.sentido} contador={contador} />
        {!online && <AvisoOffline />}
        <BuscaManual viagem={v} sentido={escolha.sentido} registrando={registrando}
          onConfirmar={(p) => registrar('/fretado/motorista/presenca-manual', { id_participante: p.id_participante })}
          onVoltar={() => setTela('ler')} />
      </div>
    );
  }

  // ---------- Tela 2: leitura pela câmera ----------
  const infoErro = erroCamera && (ERROS_CAMERA[erroCamera] || ERROS_CAMERA.desconhecido);
  return (
    <div className="ta-mot">
      {resultado && <ResultadoLeitura r={resultado} sentido={escolha.sentido} onProximo={proximo} />}
      <BarraViagem v={v} sentido={escolha.sentido} contador={contador} />
      {!online && <AvisoOffline />}

      {infoErro ? (
        <div className="ta-mot-camera-erro" role="alert">
          <CameraOff size={64} aria-hidden="true" />
          <h2>{infoErro.titulo}</h2>
          <ul>{infoErro.passos.map((p) => <li key={p}>{p}</li>)}</ul>
          <button type="button" className="ta-mot-botao-principal"
            onClick={() => { setErroCamera(null); setChaveLeitor((k) => k + 1); }}>Tentar de novo</button>
        </div>
      ) : (
        <>
          <LeitorQr key={chaveLeitor} ativo={!resultado && !registrando} onLeitura={aoLer} onErro={setErroCamera} />
          <div className="ta-mot-instrucao">
            {registrando ? <><Spinner size="sm" animation="border" /> Registrando…</> : 'Aponte a câmera para o QR Code'}
          </div>
        </>
      )}

      <nav className="ta-mot-rodape">
        <button type="button" onClick={() => setTela('buscar')}><Search size={22} /> Buscar por nome</button>
        <button type="button" onClick={trocarViagem}><ArrowLeft size={22} /> Trocar viagem</button>
      </nav>
    </div>
  );
}

function AvisoOffline() {
  return (
    <div className="ta-mot-offline" role="alert">
      <WifiOff size={20} aria-hidden="true" /> SEM INTERNET: nenhuma presença será registrada até a conexão voltar.
    </div>
  );
}

function BarraViagem({ v, sentido, contador }) {
  return (
    <header className="ta-mot-barra">
      <div className="ta-mot-barra-info">
        <span className={`ta-mot-chip ${sentido}`}>{sentido === 'ida' ? 'IDA' : 'VOLTA'}</span>
        <span className="ta-mot-barra-rota">{v.rota}</span>
      </div>
      <div className="ta-mot-barra-contador" aria-label="Presentes sobre o total">
        <strong>{contador?.presentes ?? '–'}</strong>/{contador?.total ?? '–'}
      </div>
    </header>
  );
}

function BuscaManual({ viagem, sentido, registrando, onConfirmar, onVoltar }) {
  const [busca, setBusca] = useState('');
  const [lista, setLista] = useState(null);
  const [erro, setErro] = useState('');
  const pedido = useRef(0);

  const buscar = useCallback(async (texto) => {
    const meu = ++pedido.current;
    setErro('');
    try {
      const r = await chamarLogado(
        `/fretado/motorista/participantes?id_evento=${viagem.id_evento}&id_rota=${viagem.id_rota}&busca=${encodeURIComponent(texto)}`,
      );
      if (meu === pedido.current) setLista(r);
    } catch (e) {
      if (meu === pedido.current) setErro(e instanceof ErroConexao ? 'Sem internet. A busca não funcionou.' : e.message);
    }
  }, [viagem]);

  useEffect(() => {
    const t = setTimeout(() => buscar(busca.trim()), 300);
    return () => clearTimeout(t);
  }, [busca, buscar]);

  // recarrega a lista depois de confirmar alguém (o horário aparece)
  useEffect(() => { if (!registrando) buscar(busca.trim()); }, [registrando]); // eslint-disable-line react-hooks/exhaustive-deps

  const campo = sentido === 'ida' ? 'ida_em' : 'volta_em';
  return (
    <main className="ta-mot-busca">
      <button type="button" className="ta-mot-link" onClick={onVoltar}><ArrowLeft size={20} /> Voltar para a câmera</button>
      <label htmlFor="busca-nome" className="ta-mot-busca-label">Nome do participante</label>
      <input id="busca-nome" className="ta-mot-busca-input" autoFocus autoComplete="off" value={busca}
        placeholder="Digite parte do nome" onChange={(e) => setBusca(e.target.value)} />
      {erro && <div className="ta-mot-erro">{erro}</div>}
      {lista?.length === 0 && <div className="ta-mot-vazio">Ninguém encontrado nesta viagem.</div>}
      <ul className="ta-mot-busca-lista">
        {lista?.map((p) => (
          <li key={p.id_participante}>
            <div>
              <div className="ta-mot-busca-nome">{p.nome}</div>
              <div className="ta-mot-busca-ponto">{p.ponto}</div>
            </div>
            {p[campo] ? (
              <span className="ta-mot-busca-ok">Embarcou às {formatarHora(p[campo])}</span>
            ) : (
              <button type="button" disabled={registrando} onClick={() => onConfirmar(p)}>Confirmar embarque</button>
            )}
          </li>
        ))}
      </ul>
    </main>
  );
}
