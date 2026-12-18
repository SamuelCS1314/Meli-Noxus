import React, { useRef, useState } from 'react';
import { Form, Button, Spinner } from 'react-bootstrap';
import { MapPin, Search } from 'lucide-react';
import { buscarCep, coordenadasDoLocal, mascararCep, somenteDigitos } from '../services/geo';

const normalizar = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** Região sugerida para a cidade: só quando há exatamente uma região da UF com o nome da cidade. */
function regiaoDaCidade(regioes = [], cidade, estado) {
  const c = normalizar(cidade);
  if (!c) return null;
  const candidatas = regioes.filter((r) => r.estado === estado && normalizar(r.nome).includes(c));
  return candidatas.length === 1 ? String(candidatas[0].id) : null;
}

/**
 * Campo de CEP do cadastro de local.
 * Com 8 dígitos, busca o endereço no ViaCEP e preenche endereço, cidade, UF, região (quando dá para
 * saber) e as coordenadas para o mapa.
 */
export default function CampoCep({ c, form, setCampo, id, disabled }) {
  const [estado, setEstado] = useState({ tipo: '', texto: '' }); // tipo: '' | 'buscando' | 'ok' | 'aviso' | 'erro'
  const ultimoCep = useRef(somenteDigitos(form.cep)); // não busca de novo ao abrir a edição de um local
  const enderecoAuto = useRef('');

  const preencherCoordenadas = async (dados) => {
    const coords = await coordenadasDoLocal(dados);
    if (!coords) return null;
    setCampo('latitude', coords.latitude);
    setCampo('longitude', coords.longitude);
    return coords;
  };

  const buscar = async (cepDigitado, forcarEndereco = false) => {
    const digitos = somenteDigitos(cepDigitado);
    if (digitos.length !== 8) return;
    ultimoCep.current = digitos;
    setEstado({ tipo: 'buscando', texto: 'Buscando endereço pelo CEP...' });
    try {
      const end = await buscarCep(digitos);
      if (ultimoCep.current !== digitos) return; // a pessoa digitou outro CEP enquanto buscava

      const enderecoAtual = form.endereco || '';
      const podeTrocarEndereco = forcarEndereco || !enderecoAtual.trim() || enderecoAtual === enderecoAuto.current;
      let endereco = enderecoAtual;
      if (end.logradouro && podeTrocarEndereco) {
        endereco = end.bairro ? `${end.logradouro} - ${end.bairro}` : end.logradouro;
        enderecoAuto.current = endereco;
        setCampo('endereco', endereco);
      }
      setCampo('cidade', end.cidade);
      setCampo('estado', end.estado);
      const regiao = !form.id_regiao && regiaoDaCidade(c.regioes, end.cidade, end.estado);
      if (regiao) setCampo('id_regiao', regiao);

      setEstado({ tipo: 'buscando', texto: 'Endereço encontrado. Buscando a posição no mapa...' });
      let coords = null;
      try {
        coords = await preencherCoordenadas({ endereco, cidade: end.cidade, estado: end.estado, cep: digitos });
      } catch {
        coords = null;
      }

      const partes = [`${end.cidade}/${end.estado}`];
      if (!end.logradouro) partes.push('CEP geral da cidade: preencha o endereço');
      else if (podeTrocarEndereco) partes.push('complete o endereço com o número');
      if (regiao) partes.push('região sugerida pela cidade');
      if (coords) {
        setEstado({ tipo: 'ok', texto: `${partes.join(' · ')}. Coordenadas preenchidas (precisão: ${coords.precisao}).` });
      } else {
        setEstado({ tipo: 'aviso', texto: `${partes.join(' · ')}. Não encontramos as coordenadas; informe-as manualmente se quiser o local no mapa.` });
      }
    } catch (err) {
      setEstado({ tipo: 'erro', texto: err.message });
    }
  };

  const recalcularCoordenadas = async () => {
    setEstado({ tipo: 'buscando', texto: 'Buscando a posição do endereço no mapa...' });
    try {
      const coords = await preencherCoordenadas(form);
      setEstado(coords
        ? { tipo: 'ok', texto: `Coordenadas atualizadas (precisão: ${coords.precisao}).` }
        : { tipo: 'aviso', texto: 'Não encontramos este endereço no mapa. Confira o endereço ou informe as coordenadas.' });
    } catch (err) {
      setEstado({ tipo: 'erro', texto: err.message });
    }
  };

  const aoDigitar = (e) => {
    const valor = mascararCep(e.target.value);
    setCampo('cep', valor);
    const digitos = somenteDigitos(valor);
    if (digitos.length === 8 && digitos !== ultimoCep.current) buscar(digitos);
    if (digitos.length < 8) setEstado({ tipo: '', texto: '' });
  };

  const buscando = estado.tipo === 'buscando';
  const cepCompleto = somenteDigitos(form.cep).length === 8;
  const cor = { ok: 'text-success', aviso: 'text-warning-emphasis', erro: 'text-danger' }[estado.tipo] || 'ta-card-sub';

  return (
    <>
      <div className="d-flex gap-2">
        <Form.Control id={id} disabled={disabled} className="ta-input" inputMode="numeric" autoComplete="postal-code"
          placeholder={c.placeholder} value={form.cep ?? ''} onChange={aoDigitar} maxLength={9} />
        <Button type="button" className="btn-ml-outline d-flex align-items-center gap-1 text-nowrap"
          disabled={disabled || buscando || !cepCompleto} onClick={() => buscar(form.cep, true)} title="Preencher endereço e coordenadas pelo CEP">
          {buscando ? <Spinner size="sm" /> : <Search size={14} />} Buscar
        </Button>
      </div>
      <Form.Text className={`d-block ${cor}`} role="status" aria-live="polite">
        {estado.texto || 'Digite o CEP para preencher endereço, cidade, UF e coordenadas.'}
      </Form.Text>
      {(estado.tipo === 'ok' || estado.tipo === 'aviso') && (
        <Button type="button" variant="link" size="sm" className="ta-acao p-0 d-flex align-items-center gap-1"
          onClick={recalcularCoordenadas}>
          <MapPin size={13} /> Recalcular coordenadas com o endereço atual
        </Button>
      )}
    </>
  );
}
