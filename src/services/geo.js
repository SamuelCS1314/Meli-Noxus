// Serviços de localização usados no cadastro de locais e no mapa de cobertura.
// - ViaCEP (https://viacep.com.br): endereço a partir do CEP, sem chave de API.
// - Nominatim / OpenStreetMap: coordenadas a partir do endereço, sem chave de API.
//   A política de uso pede no máximo 1 requisição por segundo, então as buscas
//   passam por uma fila e os resultados ficam guardados no navegador.

const CACHE_KEY = 'ta_hub_geo_cache_v1';
const INTERVALO_MS = 1100;

export const somenteDigitos = (v) => String(v ?? '').replace(/\D/g, '');

/** 01310100 -> 01310-100 (aceita parcial enquanto a pessoa digita) */
export function mascararCep(valor) {
  const d = somenteDigitos(valor).slice(0, 8);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
}

/** Endereço do CEP. Devolve { cep, logradouro, bairro, cidade, estado } ou lança Error com mensagem amigável. */
export async function buscarCep(cep) {
  const d = somenteDigitos(cep);
  if (d.length !== 8) throw new Error('O CEP precisa ter 8 dígitos.');
  let resp;
  try {
    resp = await fetch(`https://viacep.com.br/ws/${d}/json/`);
  } catch {
    throw new Error('Não foi possível consultar o CEP agora. Verifique a conexão e tente de novo.');
  }
  if (!resp.ok) throw new Error('CEP inválido.');
  const dados = await resp.json().catch(() => null);
  if (!dados || dados.erro) throw new Error('CEP não encontrado.');
  return {
    cep: mascararCep(d),
    logradouro: dados.logradouro || '',
    bairro: dados.bairro || '',
    cidade: dados.localidade || '',
    estado: (dados.uf || '').toUpperCase(),
  };
}

// ---------- Cache + fila do Nominatim ----------
function lerCache() {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY)) || {};
  } catch {
    return {};
  }
}
function gravarCache(chave, valor) {
  try {
    const c = lerCache();
    c[chave] = valor;
    localStorage.setItem(CACHE_KEY, JSON.stringify(c));
  } catch {
    /* navegador sem localStorage: segue sem cache */
  }
}

let fila = Promise.resolve();
let ultima = 0;
function naFila(tarefa) {
  const proxima = fila.then(async () => {
    const espera = ultima + INTERVALO_MS - Date.now();
    if (espera > 0) await new Promise((r) => setTimeout(r, espera));
    ultima = Date.now();
    return tarefa();
  });
  fila = proxima.catch(() => {});
  return proxima;
}

/** Uma busca no Nominatim. params: { q } ou campos estruturados. Devolve [lat, lng] ou null. */
export async function geocodificar(params) {
  const chave = JSON.stringify(params);
  const cache = lerCache();
  if (chave in cache) return cache[chave];

  const url = new URL('https://nominatim.openstreetmap.org/search');
  url.search = new URLSearchParams({
    format: 'json', limit: '1', countrycodes: 'br', 'accept-language': 'pt-BR', ...params,
  }).toString();

  const resultado = await naFila(async () => {
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`Falha ao buscar coordenadas (${resp.status}).`);
    const lista = await resp.json();
    return lista?.length ? [Number(lista[0].lat), Number(lista[0].lon)] : null;
  });
  gravarCache(chave, resultado); // guarda também "não encontrado" para não repetir a busca
  return resultado;
}

const arred = (n) => Math.round(n * 1e6) / 1e6;

// O Nominatim entende melhor o nome do estado do que a sigla
const NOME_UF = {
  AC: 'Acre', AL: 'Alagoas', AP: 'Amapá', AM: 'Amazonas', BA: 'Bahia', CE: 'Ceará', DF: 'Distrito Federal',
  ES: 'Espírito Santo', GO: 'Goiás', MA: 'Maranhão', MT: 'Mato Grosso', MS: 'Mato Grosso do Sul',
  MG: 'Minas Gerais', PA: 'Pará', PB: 'Paraíba', PR: 'Paraná', PE: 'Pernambuco', PI: 'Piauí',
  RJ: 'Rio de Janeiro', RN: 'Rio Grande do Norte', RS: 'Rio Grande do Sul', RO: 'Rondônia', RR: 'Roraima',
  SC: 'Santa Catarina', SP: 'São Paulo', SE: 'Sergipe', TO: 'Tocantins',
};
const nomeEstado = (uf) => NOME_UF[String(uf || '').toUpperCase()] || uf;

/**
 * Coordenadas de um local, da busca mais precisa para a menos precisa.
 * Devolve { latitude, longitude, precisao: 'endereço' | 'CEP' | 'cidade' } ou null.
 */
export async function coordenadasDoLocal({ endereco, cidade, estado, cep }) {
  const rua = String(endereco || '').split(/\s+-\s+/)[0].trim(); // "Rua X, 10 - Bairro" -> "Rua X, 10"
  const tentativas = [];
  if (rua && cidade && estado) tentativas.push(['endereço', { street: rua, city: cidade, state: nomeEstado(estado), country: 'Brasil' }]);
  if (somenteDigitos(cep).length === 8) tentativas.push(['CEP', { postalcode: mascararCep(cep), country: 'Brasil' }]);
  if (cidade && estado) tentativas.push(['cidade', { city: cidade, state: nomeEstado(estado), country: 'Brasil' }]);

  for (const [precisao, params] of tentativas) {
    const p = await geocodificar(params);
    if (p) return { latitude: arred(p[0]), longitude: arred(p[1]), precisao };
  }
  return null;
}

/**
 * Centro aproximado de uma região pelo nome, para regiões sem locais com coordenadas.
 * "Campinas e Região" -> "Campinas"; "São Paulo - Zona Leste" -> "Zona Leste, São Paulo".
 */
// Nomes de região que não são nome de cidade: usa a cidade de referência
const APELIDOS_REGIAO = { 'grande abc': 'Santo André', abc: 'Santo André' };

export async function coordenadasDaRegiao(nome, estado) {
  const base = String(nome || '').replace(/\s+e\s+regi[aã]o$/i, '').trim();
  const apelido = APELIDOS_REGIAO[base.toLowerCase()];
  if (apelido) {
    const p = await geocodificar({ q: `${apelido}, ${nomeEstado(estado)}, Brasil` });
    if (p) return p;
  }
  const partes = base.split(/\s+-\s+/);
  const variantes = [];
  if (partes.length > 1) variantes.push(`${partes.slice(1).join(' ')}, ${partes[0]}`);
  variantes.push(base);
  if (partes.length > 1) variantes.push(partes[0]);

  for (const v of [...new Set(variantes)]) {
    const p = await geocodificar({ q: `${v}, ${nomeEstado(estado)}, Brasil` });
    if (p) return p;
  }
  return null;
}
