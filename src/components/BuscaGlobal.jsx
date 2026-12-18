import React, { useEffect, useRef, useState } from 'react';
import { Form, Spinner } from 'react-bootstrap';
import { useNavigate } from 'react-router-dom';
import { Search, X, CalendarDays, Briefcase, MapPin, User } from 'lucide-react';
import { apiFetch } from '../services/api';

const GRUPOS = [
  { chave: 'eventos', titulo: 'Eventos', icon: CalendarDays },
  { chave: 'parcerias', titulo: 'Parcerias e projetos', icon: Briefcase },
  { chave: 'regioes', titulo: 'Locais e regiões', icon: MapPin },
  { chave: 'candidatos', titulo: 'Candidatos e leads', icon: User },
];

/**
 * Pesquisa global: consulta o Supabase (via /api/busca) com debounce e mostra
 * os resultados agrupados. O termo também continua filtrando a lista da tela atual.
 */
export default function BuscaGlobal({ termo, onTermoChange }) {
  const navigate = useNavigate();
  const [resultado, setResultado] = useState(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  const [aberto, setAberto] = useState(false);
  const [ativo, setAtivo] = useState(-1); // item destacado pelo teclado
  const caixa = useRef(null);
  const ultimaBusca = useRef(0);

  // debounce de 300 ms; ignora respostas antigas
  useEffect(() => {
    const q = termo.trim();
    if (q.length < 2) {
      setResultado(null);
      setCarregando(false);
      setErro('');
      return undefined;
    }
    setCarregando(true);
    const id = ++ultimaBusca.current;
    const timer = setTimeout(() => {
      apiFetch(`/busca?q=${encodeURIComponent(q)}`)
        .then((r) => id === ultimaBusca.current && (setResultado(r), setErro('')))
        .catch((e) => id === ultimaBusca.current && setErro(e.message))
        .finally(() => id === ultimaBusca.current && setCarregando(false));
    }, 300);
    return () => clearTimeout(timer);
  }, [termo]);

  // fecha ao clicar fora
  useEffect(() => {
    const fora = (e) => caixa.current && !caixa.current.contains(e.target) && setAberto(false);
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, []);

  const itens = resultado
    ? GRUPOS.flatMap((g) => (resultado[g.chave] || []).map((item) => ({ ...item, grupo: g.chave })))
    : [];
  useEffect(() => setAtivo(-1), [resultado]);

  const abrir = (item) => {
    setAberto(false);
    onTermoChange('');
    navigate(item.link);
  };

  const limpar = () => {
    onTermoChange('');
    setResultado(null);
    setAberto(false);
  };

  const teclado = (e) => {
    if (e.key === 'Escape') {
      setAberto(false);
      e.currentTarget.blur();
    } else if (e.key === 'ArrowDown' && itens.length) {
      e.preventDefault();
      setAberto(true);
      setAtivo((a) => (a + 1) % itens.length);
    } else if (e.key === 'ArrowUp' && itens.length) {
      e.preventDefault();
      setAtivo((a) => (a <= 0 ? itens.length - 1 : a - 1));
    } else if (e.key === 'Enter' && ativo >= 0 && itens[ativo]) {
      e.preventDefault();
      abrir(itens[ativo]);
    }
  };

  const mostrar = aberto && termo.trim().length >= 2;
  let indice = -1;

  return (
    <div className="ta-search-wrapper ta-busca" ref={caixa}>
      <Form onSubmit={(e) => e.preventDefault()} role="search">
        <Search size={16} className="ta-busca-icone" aria-hidden />
        <Form.Control
          type="text"
          className="ta-search-input"
          placeholder="Buscar evento, parceiro, local, região ou candidato"
          value={termo}
          onChange={(e) => {
            onTermoChange(e.target.value);
            setAberto(true);
          }}
          onFocus={() => setAberto(true)}
          onKeyDown={teclado}
          aria-label="Buscar evento, parceiro, região ou candidato"
          aria-expanded={mostrar}
          aria-controls="ta-busca-resultados"
          autoComplete="off"
        />
        {carregando && <Spinner size="sm" className="ta-busca-spinner" aria-label="Buscando" />}
        {termo && !carregando && (
          <button type="button" className="ta-busca-limpar" onClick={limpar} aria-label="Limpar pesquisa">
            <X size={15} />
          </button>
        )}
      </Form>

      {mostrar && (
        <div className="ta-busca-menu" id="ta-busca-resultados" role="listbox">
          {erro ? (
            <div className="ta-busca-vazio text-danger">{erro}</div>
          ) : !resultado ? (
            <div className="ta-busca-vazio">Buscando...</div>
          ) : itens.length === 0 ? (
            <div className="ta-busca-vazio">Nenhum resultado para "{termo.trim()}".</div>
          ) : (
            GRUPOS.filter((g) => resultado[g.chave]?.length).map(({ chave, titulo, icon: Icon }) => (
              <div key={chave} className="ta-busca-grupo">
                <div className="ta-busca-titulo">
                  {titulo} <span>({resultado[chave].length})</span>
                </div>
                {resultado[chave].map((item) => {
                  indice += 1;
                  const meu = indice;
                  return (
                    <button
                      type="button"
                      key={`${chave}-${item.link}`}
                      role="option"
                      aria-selected={ativo === meu}
                      className={`ta-busca-item ${ativo === meu ? 'ativo' : ''}`}
                      onMouseEnter={() => setAtivo(meu)}
                      onClick={() => abrir(item)}
                    >
                      <Icon size={15} className="flex-shrink-0" />
                      <span className="text-truncate">
                        <span className="fw-semibold">{item.titulo}</span>
                        {item.detalhe && <span className="ta-busca-detalhe">{item.detalhe}</span>}
                      </span>
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
