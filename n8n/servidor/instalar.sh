#!/bin/bash
# =====================================================================
# Instala o servidor do WhatsApp do fretado: n8n + Evolution API + HTTPS (Caddy).
# Feito para uma máquina Ubuntu 22.04/24.04 (ex.: Oracle Cloud "Always Free").
#
# Como usar (como root, na pasta deste arquivo):
#   sudo API_TAHUB_URL=https://seu-projeto.vercel.app \
#        N8N_WEBHOOK_SECRET=... N8N_CALLBACK_SECRET=... bash instalar.sh
#
# - N8N_WEBHOOK_SECRET e N8N_CALLBACK_SECRET precisam ser IGUAIS aos da Vercel.
#   Se não forem informados, o script gera novos e mostra no final (aí copie para a Vercel).
# - Os domínios são gerados sozinhos com o IP da máquina (serviço gratuito sslip.io):
#   https://n8n.<ip-com-tracos>.sslip.io e https://evo.<ip-com-tracos>.sslip.io
# - Pode rodar de novo sem problema: ele reaproveita os segredos já gravados.
# Requisito: portas 80 e 443 liberadas na rede da nuvem (na Oracle: Security List da VCN).
# =====================================================================
set -euo pipefail
exec > >(tee -a /var/log/tahub-fretado-instalacao.log) 2>&1

[ "$(id -u)" = "0" ] || { echo "Rode como root (sudo)."; exit 1; }

PASTA=/opt/tahub-fretado
AQUI="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" 2>/dev/null && pwd || echo /tmp)"
API_TAHUB_URL="${API_TAHUB_URL:-https://meli-noxus-phi.vercel.app}"
API_TAHUB_URL="${API_TAHUB_URL%/}"
INSTANCIA="${EVOLUTION_INSTANCIA:-tahub-fretado}"
mkdir -p "$PASTA"
chmod 700 "$PASTA"

echo "==> 1/7 Segredos"
gera() { openssl rand -hex 32; }
[ -f "$PASTA/.env" ] && set -a && . "$PASTA/.env" && set +a
N8N_WEBHOOK_SECRET="${N8N_WEBHOOK_SECRET:-$(gera)}"
N8N_CALLBACK_SECRET="${N8N_CALLBACK_SECRET:-$(gera)}"
EVOLUTION_API_KEY="${EVOLUTION_API_KEY:-$(gera)}"
N8N_ENCRYPTION_KEY="${N8N_ENCRYPTION_KEY:-$(gera)}"
EVOLUTION_DB_SENHA="${EVOLUTION_DB_SENHA:-$(gera)}"

echo "==> 2/7 IP público e domínios"
IP="${IP_PUBLICO:-$(curl -fsS --max-time 15 https://checkip.amazonaws.com | tr -d '[:space:]')}"
[[ "$IP" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "Não consegui descobrir o IP público."; exit 1; }
N8N_DOMINIO="${N8N_DOMINIO:-n8n.${IP//./-}.sslip.io}"
EVOLUTION_DOMINIO="${EVOLUTION_DOMINIO:-evo.${IP//./-}.sslip.io}"

cat > "$PASTA/.env" <<EOF
N8N_DOMINIO=$N8N_DOMINIO
EVOLUTION_DOMINIO=$EVOLUTION_DOMINIO
N8N_ENCRYPTION_KEY=$N8N_ENCRYPTION_KEY
EVOLUTION_API_KEY=$EVOLUTION_API_KEY
EVOLUTION_DB_SENHA=$EVOLUTION_DB_SENHA
N8N_WEBHOOK_SECRET=$N8N_WEBHOOK_SECRET
N8N_CALLBACK_SECRET=$N8N_CALLBACK_SECRET
EOF
chmod 600 "$PASTA/.env"

echo "==> 3/7 Firewall da máquina (portas 80 e 443) e memória extra (swap)"
if command -v iptables >/dev/null; then
  for p in 80 443; do
    iptables -C INPUT -p tcp --dport "$p" -j ACCEPT 2>/dev/null || iptables -I INPUT 1 -p tcp --dport "$p" -j ACCEPT
  done
  command -v netfilter-persistent >/dev/null && netfilter-persistent save || true
fi
if command -v ufw >/dev/null && ufw status | grep -q active; then ufw allow 80/tcp; ufw allow 443/tcp; fi
if ! swapon --show | grep -q . && [ "$(awk '/MemTotal/{print $2}' /proc/meminfo)" -lt 4000000 ]; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

echo "==> 4/7 Docker"
if ! command -v docker >/dev/null; then
  curl -fsSL https://get.docker.com | sh
fi
systemctl enable --now docker

echo "==> 5/7 Arquivos do servidor"
copia_ou_embutido() {  # $1 = arquivo ao lado do script, $2 = conteúdo em base64 (versão de arquivo único)
  if [ -n "${2:-}" ]; then echo "$2" | base64 -d; elif [ -f "$1" ]; then cat "$1"; else echo "Arquivo $1 não encontrado." >&2; exit 1; fi
}
copia_ou_embutido "$AQUI/docker-compose.yml" "${COMPOSE_B64:-}" > "$PASTA/docker-compose.yml"
copia_ou_embutido "$AQUI/Caddyfile" "${CADDYFILE_B64:-}" > "$PASTA/Caddyfile"
copia_ou_embutido "$AQUI/../workflow-fretado-qrcode.json" "${WORKFLOW_B64:-}" > "$PASTA/workflow-original.json"

# Workflow pronto para importar: credenciais ligadas, Evolution pela rede interna do Docker
python3 - "$PASTA" "$API_TAHUB_URL" "$INSTANCIA" <<'PY'
import json, sys, os
pasta, api, instancia = sys.argv[1:4]
env = dict(l.strip().split("=", 1) for l in open(os.path.join(pasta, ".env")) if "=" in l)
w = json.load(open(os.path.join(pasta, "workflow-original.json")))
w["id"], w["active"] = "wfTahubFretado01", False
cred = {
    "Webhook - cadastro": ("credWebhook00001", "TA Hub - segredo do webhook"),
    "Enviar WhatsApp (Evolution API)": ("credEvolution001", "Evolution API - apikey"),
    "Avisar TA Hub: enviado": ("credCallback0001", "TA Hub - segredo do retorno"),
    "Avisar TA Hub: erro": ("credCallback0001", "TA Hub - segredo do retorno"),
}
for n in w["nodes"]:
    if n["name"] in cred:
        cid, cnome = cred[n["name"]]
        n["credentials"] = {"httpHeaderAuth": {"id": cid, "name": cnome}}
    if n["name"] == "Configuração":
        for a in n["parameters"]["assignments"]["assignments"]:
            a["value"] = {"evolution_url": "http://evolution:8080", "evolution_instancia": instancia,
                          "api_tahub_url": api}.get(a["name"], a["value"])
json.dump([w], open(os.path.join(pasta, "workflow.json"), "w"), ensure_ascii=False)
json.dump([
    {"id": "credWebhook00001", "name": "TA Hub - segredo do webhook", "type": "httpHeaderAuth",
     "data": {"name": "X-Webhook-Secret", "value": env["N8N_WEBHOOK_SECRET"]}},
    {"id": "credEvolution001", "name": "Evolution API - apikey", "type": "httpHeaderAuth",
     "data": {"name": "apikey", "value": env["EVOLUTION_API_KEY"]}},
    {"id": "credCallback0001", "name": "TA Hub - segredo do retorno", "type": "httpHeaderAuth",
     "data": {"name": "X-Callback-Secret", "value": env["N8N_CALLBACK_SECRET"]}},
], open(os.path.join(pasta, "credenciais.json"), "w"))
PY
chmod 600 "$PASTA"/*.json

echo "==> 6/7 Subindo os serviços (a primeira vez demora alguns minutos)"
cd "$PASTA"
docker compose pull -q
docker compose up -d

espera() {  # $1 = serviço, $2 = URL interna
  for _ in $(seq 1 90); do
    docker compose exec -T "$1" node -e "fetch('$2').then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))" 2>/dev/null && return 0
    sleep 5
  done
  echo "O serviço $1 não respondeu. Veja: docker compose logs $1"; exit 1
}
espera n8n http://localhost:5678/healthz
# Copia pelo próprio usuário do n8n (assim ele consegue ler os arquivos)
docker compose exec -T n8n sh -c 'umask 077; cat > /tmp/credenciais.json' < credenciais.json
docker compose exec -T n8n sh -c 'umask 077; cat > /tmp/workflow.json' < workflow.json
docker compose exec -T n8n n8n import:credentials --input=/tmp/credenciais.json
docker compose exec -T n8n n8n import:workflow --input=/tmp/workflow.json
docker compose exec -T n8n n8n publish:workflow --id=wfTahubFretado01
docker compose exec -T n8n rm -f /tmp/credenciais.json /tmp/workflow.json
rm -f credenciais.json workflow-original.json
docker compose restart n8n
espera n8n http://localhost:5678/healthz

echo "==> 7/7 Instância do WhatsApp na Evolution API"
espera evolution http://localhost:8080/
docker compose exec -T -e K="$EVOLUTION_API_KEY" -e I="$INSTANCIA" evolution node -e "
fetch('http://localhost:8080/instance/create', {method: 'POST',
  headers: {apikey: process.env.K, 'Content-Type': 'application/json'},
  body: JSON.stringify({instanceName: process.env.I, integration: 'WHATSAPP-BAILEYS', qrcode: true})})
  .then(r => r.text()).then(t => console.log(t.includes('already in use') ? 'Instância já existia.' : 'Instância criada.'))
  .catch(e => console.log('Aviso: ' + e))"

cat > /root/tahub-fretado-LEIA.txt <<EOF
TA Hub - servidor do WhatsApp do fretado (NÃO compartilhe este arquivo)

1) Coloque na Vercel (Settings > Environment Variables):
   N8N_WEBHOOK_URL     = https://$N8N_DOMINIO/webhook/fretado-qrcode
   N8N_WEBHOOK_SECRET  = $N8N_WEBHOOK_SECRET
   N8N_CALLBACK_SECRET = $N8N_CALLBACK_SECRET

2) Conecte o WhatsApp: abra https://$EVOLUTION_DOMINIO/manager
   Server URL: https://$EVOLUTION_DOMINIO   |   API Key: $EVOLUTION_API_KEY
   Abra a instância "$INSTANCIA", clique em "Get QR Code" e leia com o WhatsApp
   do número que vai enviar as mensagens (Aparelhos conectados > Conectar aparelho).

3) Painel do n8n: https://$N8N_DOMINIO (no primeiro acesso, crie seu usuário).
EOF
chmod 600 /root/tahub-fretado-LEIA.txt
echo
cat /root/tahub-fretado-LEIA.txt
echo "Pronto. Este resumo ficou salvo em /root/tahub-fretado-LEIA.txt"
