import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../services/api';
import useDadosAtualizados from './useDadosAtualizados';

// Totais para os badges do menu. Atualiza quando algo é salvo, quando a aba volta e a cada minuto.
export default function useContagens() {
  const [contagens, setContagens] = useState(null);
  const nova = useRef(null);
  const carregar = useCallback(() => {
    clearTimeout(nova.current);
    apiFetch('/contagens')
      .then(setContagens)
      // falhou (rede, sessão renovando...): tenta de novo em 5 s em vez de esperar 1 minuto
      .catch(() => { nova.current = setTimeout(carregar, 5000); });
  }, []);
  useEffect(() => {
    carregar();
    return () => clearTimeout(nova.current);
  }, [carregar]);
  useDadosAtualizados(carregar, 60000);
  return contagens;
}
