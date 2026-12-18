# TA Hub — Mercado Livre (Protótipo Front-End)

Portal interno de gestão de eventos e atração de talentos (TA Ops / Talent Attraction).

## Como executar

```bash
npm install
npm run dev
```

## Rodando local (front + API + Supabase)

1. Copie `.env.example` para `.env` e preencha `SUPABASE_URL` e `SUPABASE_PUBLISHABLE_KEY`.
2. API (FastAPI):
   ```
   python -m venv .venv
   .venv\Scripts\pip install -r requirements.txt
   .venv\Scripts\python -m uvicorn Api:app --reload --port 8000
   ```
3. Front (Vite): `npm run dev` → http://localhost:5173 (o Vite repassa `/api` para a porta 8000).

Login: e-mail e senha de um usuário do Supabase Auth que tenha cadastro **ativo** em `public.usuarios`.
A API repassa o token do usuário ao Supabase, então as regras de RLS por perfil continuam valendo.

## Produção (Vercel)

Site e API no mesmo endereço: **https://meli-noxus-phi.vercel.app**
(a FastAPI roda como função Python em `api/index.py`; o `vercel.json` manda `/api/...` para ela).

Publicar uma nova versão (PowerShell, na pasta do projeto):

```
npx.cmd vercel deploy --prod
```

Variáveis na Vercel (Settings → Environment Variables): `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `FRONT_URL`.
Nenhuma chave secreta vai para a Vercel; a Service Role Key fica só na Edge Function do Supabase.

## Fretado com QR Code (cadastro público + WhatsApp + embarque)

- Cadastro público do participante: `/cadastro-fretado` (ou `/cadastro-fretado/{id_evento}/{id_rota}`)
- Política de privacidade: `/privacidade`
- Tela do motorista (login com perfil **Motorista**): `/motorista`
- Gestão (envios, reenvio e presenças): menu **Fretado (QR Code)** → `/fretado`

Instalação completa (banco, Vercel, n8n self-hosted com HTTPS, Evolution API e workflow):
**[docs/FRETADO.md](docs/FRETADO.md)**.
Arquivos: `supabase/migrations/20261217120000_fretado_qrcode.sql`, `n8n/workflow-fretado-qrcode.json`, `n8n/servidor/`.
