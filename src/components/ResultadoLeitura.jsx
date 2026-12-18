import React, { useEffect, useRef } from 'react';
import { AlertTriangle, CheckCircle2, ServerCrash, WifiOff, XCircle } from 'lucide-react';
import { formatarHora } from '../utils/fretado';

// Cor + ícone + texto: dá para entender mesmo sob sol forte ou sem distinguir cores.
const VISUAL = {
  confirmada: { classe: 'verde', Icone: CheckCircle2, titulo: 'PRESENÇA CONFIRMADA', vibrar: [120] },
  repetida: { classe: 'amarelo', Icone: AlertTriangle, titulo: 'JÁ REGISTRADA', vibrar: [80, 60, 80] },
  invalido: { classe: 'vermelho', Icone: XCircle, titulo: 'QR CODE INVÁLIDO', vibrar: [300, 100, 300] },
  outra_viagem: { classe: 'vermelho', Icone: XCircle, titulo: 'OUTRA VIAGEM', vibrar: [300, 100, 300] },
  sem_internet: { classe: 'cinza', Icone: WifiOff, titulo: 'SEM INTERNET', vibrar: [500] },
  erro: { classe: 'cinza', Icone: ServerCrash, titulo: 'ERRO NO SISTEMA', vibrar: [500] },
};

export default function ResultadoLeitura({ r, sentido, onProximo }) {
  const v = VISUAL[r.resultado] || VISUAL.erro;
  const botao = useRef(null);

  useEffect(() => {
    try { navigator.vibrate?.(v.vibrar); } catch { /* alguns navegadores não vibram */ }
    botao.current?.focus();
  }, [r, v]);

  let detalhe;
  switch (r.resultado) {
    case 'confirmada':
      detalhe = <>Embarque de <strong>{sentido === 'ida' ? 'IDA' : 'VOLTA'}</strong>{r.ponto ? ` · ${r.ponto}` : ''}</>;
      break;
    case 'repetida':
      detalhe = <>Primeira leitura às <strong>{formatarHora(r.primeira_leitura)}</strong>. Não precisa ler de novo.</>;
      break;
    case 'invalido':
      detalhe = <>Este QR Code não é de nenhum participante. Peça a mensagem do WhatsApp ou use “Buscar por nome”.</>;
      break;
    case 'outra_viagem':
      detalhe = <>Este QR Code é de outra viagem{r.viagem_correta ? <>: <strong>{r.viagem_correta}</strong></> : ''}. A pessoa NÃO foi registrada.</>;
      break;
    case 'sem_internet':
      detalhe = <>A presença <strong>NÃO foi registrada</strong>. Verifique a internet e leia o QR Code de novo.</>;
      break;
    default:
      detalhe = <>A presença <strong>NÃO foi registrada</strong>. {r.mensagem || 'Tente de novo em instantes.'}</>;
  }

  return (
    <div className={`ta-mot-resultado ${v.classe}`} role="alert" aria-live="assertive">
      <v.Icone size={110} strokeWidth={2.5} aria-hidden="true" />
      <div className="ta-mot-res-titulo">{v.titulo}</div>
      {r.nome && <div className="ta-mot-res-nome">{r.nome}</div>}
      <div className="ta-mot-res-detalhe">{detalhe}</div>
      {r.total != null && (
        <div className="ta-mot-res-contador">{r.presentes} de {r.total} presentes</div>
      )}
      <button ref={botao} type="button" className="ta-mot-botao-proximo" onClick={onProximo}>
        Ler próximo
      </button>
    </div>
  );
}
