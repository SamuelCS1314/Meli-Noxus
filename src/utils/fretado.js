// Máscaras, validações e chamadas à API usadas nas telas do fretado.
// As mesmas regras são conferidas de novo na API e no banco.
import { apiFetch } from '../services/api';

// Mude a data quando o texto da política de privacidade mudar: fica gravada em cada cadastro.
export const POLITICA_VERSAO = '2026-12-17';

const API_BASE = `${(import.meta.env.VITE_API_URL || '').replace(/\/$/, '')}/api`;

// Endereço completo de um caminho devolvido pela API (ex.: /api/fretado/qr/<token>.png)
export const urlDaApi = (caminho) => `${(import.meta.env.VITE_API_URL || '').replace(/\/$/, '')}${caminho}`;

export const soDigitos = (v) => (v || '').replace(/\D/g, '');

export function mascaraCpf(v) {
  const d = soDigitos(v).slice(0, 11);
  return d
    .replace(/^(\d{3})(\d)/, '$1.$2')
    .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1-$2');
}

export function mascaraCelular(v) {
  let d = soDigitos(v);
  if (d.length > 11 && d.startsWith('55')) d = d.slice(2); // colou com +55
  d = d.slice(0, 11);
  if (d.length <= 2) return d.length ? `(${d}` : '';
  if (d.length <= 7) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

export function cpfValido(v) {
  const d = soDigitos(v);
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  for (const tam of [9, 10]) {
    let soma = 0;
    for (let i = 0; i < tam; i += 1) soma += Number(d[i]) * (tam + 1 - i);
    if (((soma * 10) % 11) % 10 !== Number(d[tam])) return false;
  }
  return true;
}

export function celularValido(v) {
  let d = soDigitos(v);
  if (d.length === 13 && d.startsWith('55')) d = d.slice(2);
  return d.length === 11 && d[0] !== '0' && d[1] !== '0' && d[2] === '9';
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validarCadastro(f) {
  const erros = {};
  const nome = (f.nome || '').trim().replace(/\s+/g, ' ');
  if (!f.viagem) erros.viagem = 'Escolha a sua viagem.';
  if (!f.id_ponto) erros.id_ponto = 'Escolha onde você vai embarcar.';
  if (nome.length < 5 || !nome.includes(' ')) erros.nome = 'Digite seu nome completo (nome e sobrenome).';
  if (!cpfValido(f.cpf)) erros.cpf = 'CPF inválido. Confira os números.';
  if (!celularValido(f.telefone)) erros.telefone = 'Celular inválido. Use DDD + número, por exemplo (11) 91234-5678.';
  if (f.email && !EMAIL_RE.test(f.email.trim())) erros.email = 'E-mail inválido. Se não tiver e-mail, deixe em branco.';
  if (!f.consentimento) erros.consentimento = 'Para continuar, marque que você concorda com o uso dos seus dados.';
  return erros;
}

export const formatarDataBr = (iso) => (iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '');

export const formatarHora = (iso) =>
  iso ? new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }) : '';

export const formatarCpf = (v) => mascaraCpf(v);

export const formatarCelular = (v) => mascaraCelular(soDigitos(v).replace(/^55(?=\d{11}$)/, ''));

/** Erro de rede: o pedido NÃO chegou (ou a resposta não voltou). */
export class ErroConexao extends Error {
  constructor() {
    super('Sem conexão com a internet.');
    this.name = 'ErroConexao';
  }
}

/** Chamada pública (sem login), com tempo limite. Lança ErroConexao ou Error com .status e .campos. */
export async function chamarPublico(caminho, { method = 'GET', body, timeoutMs = 20000 } = {}) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new ErroConexao();
  const ctrl = new AbortController();
  const tempo = setTimeout(() => ctrl.abort(), timeoutMs);
  let resp;
  try {
    resp = await fetch(`${API_BASE}${caminho}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
  } catch {
    throw new ErroConexao();
  } finally {
    clearTimeout(tempo);
  }
  const dados = await resp.json().catch(() => null);
  if (!resp.ok) {
    const d = dados?.detail;
    const erro = new Error(
      typeof d === 'string' ? d : d?.mensagem || 'Não foi possível concluir agora. Tente de novo em alguns minutos.',
    );
    erro.status = resp.status;
    erro.campos = d?.campos || {};
    throw erro;
  }
  return dados;
}

/** Chamada com login (usa a renovação de sessão do apiFetch), com tempo limite. */
export async function chamarLogado(caminho, { method = 'GET', body, timeoutMs = 12000 } = {}) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new ErroConexao();
  const ctrl = new AbortController();
  const tempo = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await apiFetch(caminho, { method, body: body ? JSON.stringify(body) : undefined, signal: ctrl.signal });
  } catch (err) {
    // fetch falhou (sem rede) ou passou do tempo: a resposta não chegou
    if (err?.name === 'AbortError' || err instanceof TypeError) throw new ErroConexao();
    throw err;
  } finally {
    clearTimeout(tempo);
  }
}
