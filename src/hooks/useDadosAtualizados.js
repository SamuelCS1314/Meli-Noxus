import { useEffect, useRef } from 'react';
import { EVENTO_DADOS } from '../services/api';

// Chama `recarregar` quando qualquer tela cria/edita/exclui algo,
// quando a aba volta a ficar visível e, opcionalmente, a cada `intervaloMs`.
export default function useDadosAtualizados(recarregar, intervaloMs = 0) {
  const ref = useRef(recarregar);
  ref.current = recarregar;

  useEffect(() => {
    const chamar = () => ref.current();
    const aoVoltar = () => document.visibilityState === 'visible' && chamar();
    window.addEventListener(EVENTO_DADOS, chamar);
    document.addEventListener('visibilitychange', aoVoltar);
    const timer = intervaloMs ? setInterval(chamar, intervaloMs) : null;
    return () => {
      window.removeEventListener(EVENTO_DADOS, chamar);
      document.removeEventListener('visibilitychange', aoVoltar);
      if (timer) clearInterval(timer);
    };
  }, [intervaloMs]);
}
