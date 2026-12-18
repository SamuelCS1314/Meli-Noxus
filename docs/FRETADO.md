# Fretado com QR Code: instalação e configuração

Fluxo completo:

```
Participante (celular) ─► /cadastro-fretado ─► API (Vercel) ─► Supabase (salva)
                                                   │
                                                   └─► n8n (webhook + segredo) ─► Evolution API ─► WhatsApp com o QR Code
                                                                │
                              API /api/fretado/n8n/status ◄─────┘ (enviado ou erro)

Motorista (celular) ─► /motorista ─► lê o QR com a câmera ─► API ─► Supabase (presença única)
```

- **Viagem** = evento + rota (tabela `eventos_rotas`, que já existia). Os pontos de embarque vêm de `pontos_embarque`.
- O QR Code tem **só um token aleatório** de 64 caracteres. Não tem nome, telefone nem CPF.
- Nenhum segredo fica no navegador. O n8n não acessa o banco: ele conversa só com a API.

### Modo sem WhatsApp (gratuito, sem servidor)

Se a variável `N8N_WEBHOOK_URL` **não existir** na Vercel, o sistema funciona sem n8n e sem WhatsApp:

- logo depois do cadastro, o participante **vê o próprio QR Code na tela**, com os botões
  **Baixar QR Code** e **Enviar para o meu WhatsApp** (compartilha a imagem pelo celular);
- se a pessoa perder o QR Code, a equipe abre o menu **Fretado (QR Code)**, toca no ícone de QR Code
  do participante e mostra ou baixa a imagem;
- por segurança, um cadastro repetido (mesmo CPF) **não** mostra o QR Code de novo;
- a leitura pelo motorista funciona igual.

Para ligar o WhatsApp depois, basta criar `N8N_WEBHOOK_URL` na Vercel (seções 3 a 5) e publicar de novo.

---

## 1. Banco de dados (Supabase)

1. Abra o Supabase → **SQL Editor** → **New query**.
2. Cole todo o conteúdo de `supabase/migrations/20261217120000_fretado_qrcode.sql` e clique **Run**.
   Pode rodar mais de uma vez sem problema.
3. Gere o segredo da API (no seu computador, em qualquer terminal com Python):
   ```
   python -c "import secrets; print(secrets.token_urlsafe(48))"
   ```
4. Ainda no SQL Editor, grave **só o hash** desse segredo no banco (troque o texto):
   ```sql
   select app.definir_segredo('api', 'COLE_AQUI_O_SEGREDO_GERADO');
   ```
   Guarde o mesmo valor: ele vai na variável `API_RPC_SECRET` da Vercel (passo 2).
   Depois, apague essa consulta do histórico do SQL Editor.

O que a migration cria:

| Item | Para que serve |
|---|---|
| Perfil `motorista` | Usuário que só acessa a tela de embarque |
| `participantes_fretado` | Cadastro, consentimento LGPD (data e versão da política) e token do QR Code |
| `envios_mensagem` | Status do WhatsApp: pendente, enviado ou erro, com tentativas e motivo do erro |
| `presencas` | Participante, viagem, sentido (ida/volta), motorista, data/hora e método (QR ou manual). **Uma por participante + sentido** |
| Funções `fretado_*` | Cadastro, reenvio, leitura do QR e busca manual, todas com as validações no banco |

> A migration também muda `app.pode_ler()` para o perfil `motorista` **não** ler eventos, locais, usuários etc.
> Os outros perfis continuam como estavam.

## 2. Variáveis na Vercel e publicação

Na Vercel: **Settings → Environment Variables**. Adicione (veja os comentários em `.env.example`):

| Variável | Valor |
|---|---|
| `API_RPC_SECRET` | O segredo do passo 1.3 |
| `N8N_WEBHOOK_URL` | `https://n8n.seudominio.com.br/webhook/fretado-qrcode` (Production URL do passo 5) |
| `N8N_WEBHOOK_SECRET` | Um segredo novo (`openssl rand -base64 36`) |
| `N8N_CALLBACK_SECRET` | Outro segredo novo, **diferente** do anterior |
| `PUBLIC_API_URL` | `https://meli-noxus-phi.vercel.app` |
| `VITE_PRIVACIDADE_CONTROLADOR` | Nome da empresa responsável pelos dados |
| `VITE_PRIVACIDADE_CONTATO` | E-mail do encarregado de dados (DPO) |

Publique (PowerShell, na pasta do projeto):

```
npm install
npx.cmd vercel deploy --prod
```

A Vercel já entrega o site em **HTTPS**, que é obrigatório para a câmera do motorista funcionar.

## 3. Servidor do n8n e da Evolution API (self-hosted, com HTTPS)

### Opção gratuita e automática (Oracle Cloud "Always Free")

O script `n8n/servidor/instalar.sh` faz tudo sozinho numa máquina Ubuntu: instala o Docker,
sobe n8n + Evolution API + HTTPS, importa e ativa o workflow com as credenciais e cria a
instância do WhatsApp. Não precisa comprar domínio: ele usa o serviço gratuito sslip.io
(`https://n8n.<ip-com-tracos>.sslip.io`).

1. Crie uma conta em cloud.oracle.com (plano Always Free; pedem cartão só para verificação).
2. **Compute → Instances → Create instance**:
   - Image: **Ubuntu 24.04**; Shape: **Ampere VM.Standard.A1.Flex** com 2 OCPU e 12 GB
     (gratuito). Se aparecer "Out of capacity", tente outro Availability Domain mais tarde.
   - Em **Advanced options → Management → Cloud-init script**, cole o arquivo de instalação
     (o `instalar.sh` com os segredos no início, ou rode depois por SSH:
     `sudo N8N_WEBHOOK_SECRET=... N8N_CALLBACK_SECRET=... bash instalar.sh`).
3. Libere as portas na rede da Oracle: na instância, abra a **Subnet → Security List →
   Add Ingress Rules**: Source `0.0.0.0/0`, TCP, Destination Port `80,443`.
4. Espere uns 10 minutos. O resumo fica em `/root/tahub-fretado-LEIA.txt`, com a URL do
   webhook para a Vercel (`N8N_WEBHOOK_URL`) e o acesso ao painel da Evolution.
5. Conecte o WhatsApp (seção 4) pelo painel `https://evo.<ip-com-tracos>.sslip.io/manager`.

Com essa opção, as seções 3 (restante) e 5 já ficam feitas pelo script.

### Opção com servidor e domínio próprios

Você precisa de:
- um servidor Linux (VPS) com Docker, por exemplo 2 vCPU e 4 GB de RAM;
- dois subdomínios com **registro A** apontando para o IP do servidor, como `n8n.seudominio.com.br` e `evolution.seudominio.com.br`;
- as portas 80 e 443 abertas.

No servidor:

```
mkdir -p ~/tahub-fretado && cd ~/tahub-fretado
```

Copie para essa pasta os 3 arquivos de `n8n/servidor/` (`docker-compose.yml`, `Caddyfile` e `servidor.env.example`). Depois:

```
cp servidor.env.example .env
nano .env
```

Preencha os domínios e gere as chaves com `openssl rand -base64 36`. Em seguida:

```
docker compose up -d
```

Em 1 ou 2 minutos, o Caddy emite os certificados HTTPS sozinho. Abra `https://n8n.seudominio.com.br` e crie o usuário dono do n8n.

> Se você já tem um n8n rodando, use só o workflow (passo 5). O workflow foi testado no n8n **2.50.15**.

## 4. Conectar o número de WhatsApp na Evolution API

1. Use um **número dedicado** (um chip só para isso), nunca o número pessoal de alguém.
2. Abra `https://evolution.seudominio.com.br/manager` e entre com a `EVOLUTION_API_KEY`.
3. **Create instance** com o nome `tahub-fretado` e a integração **Baileys**.
4. Clique em **Connect / Get QR Code** e leia o QR com o WhatsApp do número dedicado (Aparelhos conectados → Conectar aparelho).
5. Quando o status ficar **open/connected**, mande uma mensagem de teste pelo manager.

Para diminuir o risco de bloqueio (a Evolution API não é oficial):
- O workflow espera de 3 a 8 segundos antes de cada envio e mostra "digitando" antes de enviar.
- Evite cadastrar centenas de pessoas no mesmo minuto. Divulgue o link aos poucos.
- Peça para os participantes salvarem o número. Números que recebem respostas têm menos risco.

## 5. Importar e configurar o workflow no n8n

1. No n8n: **Workflows → Create → ⋯ → Import from File** e escolha `n8n/workflow-fretado-qrcode.json`.
2. Crie 3 credenciais do tipo **Header Auth** (menu Credentials → Add credential → Header Auth):

   | Nome da credencial | Name (header) | Value |
   |---|---|---|
   | TA Hub - segredo do webhook | `X-Webhook-Secret` | o mesmo `N8N_WEBHOOK_SECRET` da Vercel |
   | Evolution API - apikey | `apikey` | a `EVOLUTION_API_KEY` do servidor |
   | TA Hub - segredo do retorno | `X-Callback-Secret` | o mesmo `N8N_CALLBACK_SECRET` da Vercel |

3. Abra cada nó e escolha a credencial:
   - **Webhook - cadastro** → Authentication: Header Auth → *TA Hub - segredo do webhook*
   - **Enviar WhatsApp (Evolution API)** → *Evolution API - apikey*
   - **Avisar TA Hub: enviado** e **Avisar TA Hub: erro** → *TA Hub - segredo do retorno*
4. No nó **Configuração**, preencha:
   - `evolution_url`: `https://evolution.seudominio.com.br`
   - `evolution_instancia`: `tahub-fretado`
   - `api_tahub_url`: `https://meli-noxus-phi.vercel.app`
5. Para mudar o texto da mensagem, edite o nó **Montar mensagem**.
6. Clique **Save** e depois **Publish** (ou ative o botão **Active**).
7. Abra o nó **Webhook - cadastro**, copie a **Production URL** e coloque em `N8N_WEBHOOK_URL` na Vercel. Publique de novo (passo 2).

O que cada nó faz:

| Nó | Função |
|---|---|
| Webhook - cadastro | Recebe o cadastro. Sem o header `X-Webhook-Secret` correto, responde 403 |
| Payload válido? | Confere evento, id, celular +55 e URL do QR. Se não bater, responde 400 |
| Responder 202 | Libera a API na hora (o envio continua em segundo plano) |
| Intervalo anti-bloqueio | Espera de 3 a 8 segundos |
| Enviar WhatsApp | `POST /message/sendMedia` com a imagem do QR e a legenda. Tenta 3 vezes |
| Avisar TA Hub: enviado / erro | Devolve o status para a API. Número sem WhatsApp vira "Este número não tem WhatsApp" |

## 6. Cadastrar motoristas e abrir as viagens

1. **Motoristas:** em **Gerenciamento de usuários → Adicionar usuário**, use o perfil **Motorista**. A pessoa recebe o convite, define a senha e, ao entrar, cai direto na tela de embarque.
2. **Viagens:** cada rota vinculada a um evento vira uma viagem. Hoje as rotas, os pontos de embarque e o vínculo evento ↔ rota ficam nas tabelas `rotas_fretado`, `pontos_embarque` e `eventos_rotas` (pelo Table Editor do Supabase). O cadastro abre se a rota estiver ativa e o evento for de hoje em diante, e não estiver cancelado nem realizado.
3. **Link do cadastro:** no menu **Fretado (QR Code)**, use o botão de copiar ao lado de cada viagem. Ele copia, por exemplo, `https://meli-noxus-phi.vercel.app/cadastro-fretado/1/1`. O endereço `/cadastro-fretado` sem números mostra todas as viagens abertas.

## 7. Reenvio quando o n8n falha

- Se o n8n estiver fora do ar, o cadastro **continua salvo**, o envio fica como **Erro** e o participante vê "nossa equipe vai reenviar".
- Em **Fretado (QR Code) → Participantes**:
  - o botão ✈ reenvia para uma pessoa;
  - **Reenviar com erro** reenvia para todos com erro (até 50 por vez).
- Se a pessoa tentar se cadastrar de novo, ela vê "Você já tem cadastro", sem nenhum dado pessoal. O QR é reenviado **para o número do primeiro cadastro**, no máximo 1 vez a cada 10 minutos e 5 vezes no total.

## 8. Teste manual antes do evento (celulares reais)

| Teste | Como | Esperado |
|---|---|---|
| Cadastro | Abra o link no celular e cadastre seu próprio número | Tela "Cadastro confirmado!" e mensagem no WhatsApp com o QR em até 1 minuto |
| Status | Menu Fretado → Participantes | WhatsApp "Enviado" |
| Número sem WhatsApp | Cadastre um celular válido sem WhatsApp | Status "Erro: Este número não tem WhatsApp" |
| n8n fora | No n8n, desative o workflow e cadastre alguém | Cadastro salvo e status "Erro". Reative o workflow e clique ✈: vira "Enviado" |
| Motorista Android | Chrome → `/motorista` → viagem → IDA → leia o QR da tela de outro celular | Tela verde com o nome |
| Repetido | Leia o mesmo QR de novo | Tela amarela com o horário da 1ª leitura |
| Outra viagem | Leia um QR de outra viagem | Tela vermelha "OUTRA VIAGEM" |
| iPhone | Safari → `/motorista` → permita a câmera | Mesmo resultado do Android |
| Câmera negada | Negue a permissão | Instruções para liberar no Android e no iPhone + "Buscar por nome" |
| Sem internet | Ative o modo avião e leia um QR | Faixa vermelha "SEM INTERNET" e tela cinza "presença NÃO foi registrada" |
| Volta | Troque para VOLTA e leia o mesmo QR | Verde (a volta é registrada à parte) |

## 9. Testes automáticos (para desenvolvedores, Linux)

```
pip install -r requirements.txt pytest pyjwt
POSTGREST=/caminho/do/postgrest PYTHON=python3 bash tests/integracao/subir_ambiente.sh
pytest tests -v
```

O script sobe um ambiente local com Postgres 16, PostgREST 12, uma imitação do Supabase Auth, um n8n falso e a API, e aplica a migration. Os testes cobrem:
- cadastro válido, inválido e duplicado;
- rate limit;
- n8n fora do ar e reenvio;
- retorno do n8n com e sem segredo;
- QR válido, repetido, inválido e de outra viagem, e 20 leituras simultâneas;
- busca manual;
- acesso sem login e sem perfil;
- a chave pública sozinha não acessa nada.
