import React, { useEffect, useRef } from 'react';
import QrScanner from 'qr-scanner';

// Motivos de falha da câmera, para mostrar instruções claras ao motorista
export function motivoErroCamera(err) {
  const texto = `${err?.name || ''} ${err?.message || err || ''}`;
  if (typeof window !== 'undefined' && !window.isSecureContext) return 'https';
  if (/NotAllowed|Permission|denied|SecurityError/i.test(texto)) return 'negada';
  if (/NotFound|not found|no camera|Overconstrained/i.test(texto)) return 'sem_camera';
  if (/NotReadable|TrackStart|in use|Could not start/i.test(texto)) return 'ocupada';
  return 'desconhecido';
}

// A biblioteca responde "Camera not found" até quando a permissão foi negada.
// Pede a câmera direto ao navegador só para saber o motivo real e fecha em seguida.
async function descobrirMotivo(err) {
  const motivo = motivoErroCamera(err);
  if (motivo !== 'sem_camera' && motivo !== 'desconhecido') return motivo;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: true });
    stream.getTracks().forEach((t) => t.stop());
    return motivo;
  } catch (e) {
    return motivoErroCamera(e);
  }
}

/**
 * Lê QR Codes com a câmera traseira (Android e iPhone).
 * - ativo=false pausa a leitura (ex.: enquanto o resultado está na tela).
 * - onLeitura(texto) é chamado uma vez por leitura; o componente pausa sozinho em seguida.
 */
export default function LeitorQr({ ativo, onLeitura, onErro, onPronto }) {
  const videoRef = useRef(null);
  const scannerRef = useRef(null);
  const callbacks = useRef({ onLeitura, onErro, onPronto });
  callbacks.current = { onLeitura, onErro, onPronto };
  const ativoRef = useRef(ativo);
  ativoRef.current = ativo;

  useEffect(() => {
    let cancelado = false;
    const scanner = new QrScanner(
      videoRef.current,
      (resultado) => {
        if (!ativoRef.current) return;
        ativoRef.current = false; // evita disparar duas vezes antes do React atualizar
        scanner.pause();
        callbacks.current.onLeitura?.(resultado.data);
      },
      {
        preferredCamera: 'environment',
        returnDetailedScanResult: true,
        highlightScanRegion: true,
        highlightCodeOutline: true,
        maxScansPerSecond: 10,
      },
    );
    scannerRef.current = scanner;

    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      callbacks.current.onErro?.(window.isSecureContext ? 'sem_camera' : 'https');
      return () => scanner.destroy();
    }

    scanner.start()
      .then(() => {
        if (cancelado) return;
        if (!ativoRef.current) scanner.pause();
        callbacks.current.onPronto?.();
      })
      .catch(async (err) => {
        if (cancelado) return;
        callbacks.current.onErro?.(await descobrirMotivo(err));
      });

    return () => {
      cancelado = true;
      scanner.destroy();
      scannerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const scanner = scannerRef.current;
    if (!scanner) return;
    if (ativo) scanner.start().catch(async (err) => callbacks.current.onErro?.(await descobrirMotivo(err)));
    else scanner.pause();
  }, [ativo]);

  return (
    <div className="ta-mot-camera">
      {/* playsInline + muted: obrigatórios para o vídeo rodar dentro da página no iPhone */}
      <video ref={videoRef} playsInline muted aria-label="Imagem da câmera para ler o QR Code" />
    </div>
  );
}
