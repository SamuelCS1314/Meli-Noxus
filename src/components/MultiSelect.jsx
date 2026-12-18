import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X, ChevronDown, Search, Check } from 'lucide-react';

/**
 * Seleção múltipla com busca e "chips".
 * opcoes: [{ value, label, detalhe? }]   valor: array de values
 */
export default function MultiSelect({
  opcoes = [],
  valor = [],
  onChange,
  placeholder = 'Selecionar...',
  vazio = 'Nenhuma opção encontrada.',
  id,
  disabled = false,
}) {
  const [aberto, setAberto] = useState(false);
  const [busca, setBusca] = useState('');
  const raiz = useRef(null);
  const campoBusca = useRef(null);

  useEffect(() => {
    const fora = (e) => raiz.current && !raiz.current.contains(e.target) && setAberto(false);
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, []);

  useEffect(() => {
    if (aberto) campoBusca.current?.focus();
    else setBusca('');
  }, [aberto]);

  const selecionados = useMemo(
    () => valor.map((v) => opcoes.find((o) => o.value === v) || { value: v, label: `#${v}` }),
    [valor, opcoes]
  );

  const filtradas = useMemo(() => {
    const t = busca.trim().toLowerCase();
    return opcoes.filter(
      (o) => !t || o.label.toLowerCase().includes(t) || (o.detalhe || '').toLowerCase().includes(t)
    );
  }, [opcoes, busca]);

  const alternar = (v) => onChange(valor.includes(v) ? valor.filter((x) => x !== v) : [...valor, v]);
  const remover = (v, e) => {
    e.stopPropagation();
    onChange(valor.filter((x) => x !== v));
  };

  return (
    <div className={`ta-multi ${disabled ? 'disabled' : ''}`} ref={raiz}>
      <div
        id={id}
        role="combobox"
        aria-expanded={aberto}
        aria-haspopup="listbox"
        tabIndex={disabled ? -1 : 0}
        className={`ta-multi-campo ${aberto ? 'aberto' : ''}`}
        onClick={() => !disabled && setAberto((a) => !a)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
            e.preventDefault();
            setAberto(true);
          }
        }}
      >
        {selecionados.length === 0 ? (
          <span className="ta-multi-placeholder">{placeholder}</span>
        ) : (
          selecionados.map((s) => (
            <span key={s.value} className="ta-chip">
              {s.label}
              {!disabled && (
                <button type="button" aria-label={`Remover ${s.label}`} onClick={(e) => remover(s.value, e)}>
                  <X size={12} />
                </button>
              )}
            </span>
          ))
        )}
        <span className="ms-auto d-flex align-items-center gap-1 ps-1">
          {selecionados.length > 1 && <span className="ta-multi-contador">{selecionados.length}</span>}
          <ChevronDown size={16} className="text-secondary" />
        </span>
      </div>

      {aberto && (
        <div className="ta-multi-menu" role="listbox" aria-multiselectable="true">
          <div className="ta-multi-busca">
            <Search size={14} />
            <input
              ref={campoBusca}
              value={busca}
              placeholder="Buscar..."
              onChange={(e) => setBusca(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setAberto(false);
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (filtradas[0]) alternar(filtradas[0].value);
                }
              }}
            />
          </div>
          <div className="ta-multi-lista">
            {filtradas.length === 0 ? (
              <div className="ta-multi-vazio">{vazio}</div>
            ) : (
              filtradas.map((o) => {
                const marcado = valor.includes(o.value);
                return (
                  <button
                    type="button"
                    key={o.value}
                    role="option"
                    aria-selected={marcado}
                    className={`ta-multi-opcao ${marcado ? 'marcado' : ''}`}
                    onClick={() => alternar(o.value)}
                  >
                    <span className="ta-multi-check">{marcado && <Check size={12} />}</span>
                    <span className="flex-grow-1 text-start">
                      {o.label}
                      {o.detalhe && <span className="ta-card-sub d-block" style={{ fontSize: '0.72rem' }}>{o.detalhe}</span>}
                    </span>
                  </button>
                );
              })
            )}
          </div>
          {valor.length > 0 && (
            <div className="ta-multi-rodape">
              <button type="button" onClick={() => onChange([])}>Limpar seleção</button>
              <button type="button" className="fw-semibold" onClick={() => setAberto(false)}>Concluir</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
