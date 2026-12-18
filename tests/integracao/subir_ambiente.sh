#!/usr/bin/env bash
# Sobe um ambiente LOCAL de teste (Linux): Postgres + PostgREST + Supabase falso + n8n falso + 2 APIs.
# Requisitos: PostgreSQL 16 (initdb/pg_ctl), binário do PostgREST 12 em $POSTGREST, Python com requirements + pytest pyjwt.
# Uso: POSTGREST=/caminho/postgrest PYTHON=/caminho/python bash tests/integracao/subir_ambiente.sh
set -euo pipefail
AQUI="$(cd "$(dirname "$0")" && pwd)"
RAIZ="$(cd "$AQUI/../.." && pwd)"
PY="${PYTHON:-python3}"
PG_BIN="${PG_BIN:-/usr/lib/postgresql/16/bin}"
DADOS="${PG_DADOS:-/var/tmp/pgteste}"
P="psql -h /tmp -p 54329 -U postgres -v ON_ERROR_STOP=1 -q"

if ! pg_isready -h /tmp -p 54329 >/dev/null 2>&1; then
  mkdir -p "$DADOS" && chown postgres "$DADOS"
  [ -d "$DADOS/data" ] || su postgres -c "$PG_BIN/initdb -D $DADOS/data -U postgres --auth=trust -E UTF8 >/dev/null"
  su postgres -c "$PG_BIN/pg_ctl -D $DADOS/data -o '-p 54329 -k /tmp' -l $DADOS/log start"
fi

$P -c "drop database if exists tahub with (force)" -c "create database tahub"
$P -d tahub -f "$AQUI/00_base_supabase.sql"
$P -d tahub -1 -f "$RAIZ"/supabase/migrations/20261217120000_fretado_qrcode.sql
$P -d tahub -f "$AQUI/02_dados_teste.sql" >/dev/null

pkill -f "postgrest $AQUI" 2>/dev/null || true
pkill -f "uvicorn fake_supabase" 2>/dev/null || true
pkill -f "uvicorn fake_n8n" 2>/dev/null || true
pkill -f "uvicorn Api:app --port 800" 2>/dev/null || true
sleep 1

(cd "$AQUI" && exec env setsid "${POSTGREST:-postgrest}" "$AQUI/postgrest.conf") > /tmp/teste-postgrest.log 2>&1 < /dev/null &
(cd "$AQUI" && exec env setsid "$PY" -m uvicorn fake_supabase:app --port 54321) > /tmp/teste-supabase.log 2>&1 < /dev/null &
(cd "$AQUI" && exec env setsid "$PY" -m uvicorn fake_n8n:app --port 5679) > /tmp/teste-n8n.log 2>&1 < /dev/null &

export SUPABASE_URL=http://127.0.0.1:54321 SUPABASE_PUBLISHABLE_KEY=chave-publica-teste FRONT_URL=http://localhost:5173
export API_RPC_SECRET=segredo-api-local-de-teste-com-mais-de-32-caracteres
export N8N_WEBHOOK_SECRET=segredo-webhook-local-de-teste-com-mais-de-32-caracteres
export N8N_CALLBACK_SECRET=segredo-callback-local-de-teste-com-mais-de-32-caracteres
export PUBLIC_API_URL=http://127.0.0.1:8000 FRETADO_TIMEOUT_WEBHOOK=3
# API 8000: n8n no ar | API 8001: n8n fora do ar (porta fechada) | API 8002: modo sem WhatsApp
(cd "$RAIZ" && exec env N8N_WEBHOOK_URL=http://127.0.0.1:5679/webhook/fretado-qrcode setsid "$PY" -m uvicorn Api:app --port 8000) > /tmp/teste-api.log 2>&1 < /dev/null &
(cd "$RAIZ" && exec env N8N_WEBHOOK_URL=http://127.0.0.1:5999/webhook/fretado-qrcode setsid "$PY" -m uvicorn Api:app --port 8001) > /tmp/teste-api-off.log 2>&1 < /dev/null &
(cd "$RAIZ" && exec env N8N_WEBHOOK_URL= setsid "$PY" -m uvicorn Api:app --port 8002) > /tmp/teste-api-sem-whatsapp.log 2>&1 < /dev/null &
sleep 4
curl -sf http://127.0.0.1:8000/api/fretado/viagens >/dev/null && echo "Ambiente de teste no ar."
