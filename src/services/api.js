// Cliente HTTP do front para a TA Hub API (FastAPI).
// Em dev, VITE_API_URL fica vazio e o Vite repassa /api para http://localhost:8000.
// Em produção, defina VITE_API_URL com a URL pública da API (ex.: https://minha-api.com).
const API_BASE = `${(import.meta.env.VITE_API_URL || '').replace(/\/$/, '')}/api`;
export const STORAGE_KEY = 'ta_hub_session';
export const EVENTO_DADOS = 'ta-hub-dados'; // disparado após criar/editar/excluir

export function getStoredSession() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved ? JSON.parse(saved) : null;
  } catch {
    return null;
  }
}

export function storeSession(session) {
  if (session) localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  else localStorage.removeItem(STORAGE_KEY);
  window.dispatchEvent(new Event('ta-hub-session'));
}

async function request(path, options = {}, token) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  return fetch(`${API_BASE}${path}`, { ...options, headers });
}

async function tentarRenovar(session) {
  if (!session?.refresh_token) return null;
  const r = await request('/auth/refresh', {
    method: 'POST',
    body: JSON.stringify({ refresh_token: session.refresh_token }),
  });
  if (!r.ok) return null;
  const nova = await r.json();
  storeSession(nova);
  return nova;
}

export async function apiFetch(path, options = {}) {
  let session = getStoredSession();
  let resp = await request(path, options, session?.token);

  // Token do Supabase expira em ~1h: tenta renovar uma vez antes de deslogar.
  if (resp.status === 401 && session?.token) {
    session = await tentarRenovar(session);
    if (session) resp = await request(path, options, session.token);
    else storeSession(null);
  }

  const metodo = (options.method || 'GET').toUpperCase();
  const alterou = resp.ok && metodo !== 'GET' && !path.startsWith('/auth');
  // Avisa dashboards, badges e listas que algo mudou no banco
  if (alterou) setTimeout(() => window.dispatchEvent(new CustomEvent(EVENTO_DADOS, { detail: { path, metodo } })), 0);

  if (resp.status === 204) return null;
  const data = await resp.json().catch(() => null);
  if (!resp.ok) {
    const msg =
      typeof data?.detail === 'string'
        ? data.detail
        : Array.isArray(data?.detail)
          ? `Dados inválidos: ${data.detail.map((d) => d.loc?.slice(-1)[0]).join(', ')}`
          : 'Erro ao falar com a API.';
    throw new Error(msg);
  }
  return data;
}
