"""
Testes de ponta a ponta do fretado (API real + banco local com a migration + n8n falso).
Antes: bash tests/integracao/subir_ambiente.sh   |   Rodar: pytest tests/integracao -v
"""
import concurrent.futures as cf
import random
import subprocess

import httpx
import pytest

API = "http://127.0.0.1:8000/api"
API_N8N_FORA = "http://127.0.0.1:8001/api"
API_SEM_WHATSAPP = "http://127.0.0.1:8002/api"
SUPA = "http://127.0.0.1:54321"
N8N = "http://127.0.0.1:5679"
CALLBACK = "segredo-callback-local-de-teste-com-mais-de-32-caracteres"

try:
    httpx.get(f"{API}/fretado/viagens", timeout=2)
except httpx.HTTPError:
    pytest.skip("Ambiente local não está no ar (rode tests/integracao/subir_ambiente.sh).", allow_module_level=True)


def sql(q: str) -> str:
    return subprocess.run(["psql", "-h", "/tmp", "-p", "54329", "-U", "postgres", "-d", "tahub", "-tAc", q],
                          capture_output=True, text=True, check=True).stdout.strip()


def gerar_cpf() -> str:
    while True:
        d = [random.randint(0, 9) for _ in range(9)]
        for tam in (9, 10):
            d.append((sum(d[i] * (tam + 1 - i) for i in range(tam)) * 10) % 11 % 10)
        cpf = "".join(map(str, d))
        if cpf != cpf[0] * 11:
            return f"{cpf[:3]}.{cpf[3:6]}.{cpf[6:9]}-{cpf[9:]}"


def ip_novo() -> dict:
    return {"x-forwarded-for": f"10.{random.randint(0, 255)}.{random.randint(0, 255)}.{random.randint(1, 254)}"}


def cadastro(**extra) -> dict:
    base = {"id_evento": 1, "id_rota": 1, "id_ponto": 1, "nome": "Maria da Silva", "cpf": gerar_cpf(),
            "telefone": "(11) 98765-4321", "email": "", "consentimento": True, "politica_versao": "2026-12-17"}
    base.update(extra)
    return base


def login(email: str) -> str:
    r = httpx.post(f"{API}/auth/login", json={"email": email, "senha": "senha123"})
    assert r.status_code == 200, r.text
    return r.json()["token"]


def recebidos() -> list:
    return httpx.get(f"{N8N}/_recebidos").json()


def token_de(cpf: str) -> str:
    return sql(f"select token from participantes_fretado where cpf = '{cpf.replace('.', '').replace('-', '')}'")


# ---------- 1. Cadastro ----------

def test_viagens_publicas_sem_rota_inativa_nem_evento_passado():
    v = httpx.get(f"{API}/fretado/viagens").json()
    pares = {(x["id_evento"], x["id_rota"]) for x in v}
    assert pares == {(1, 1), (2, 2)}
    assert "token" not in str(v) and "cpf" not in str(v)


def test_cadastro_valido_salva_e_chama_n8n():
    antes = len(recebidos())
    dados = cadastro()
    r = httpx.post(f"{API}/fretado/cadastro", json=dados, headers=ip_novo())
    assert r.status_code == 200, r.text
    assert r.json() == {"status": "cadastrado", "envio": "pendente", "primeiro_nome": "Maria"}
    payload = recebidos()[-1]
    assert len(recebidos()) == antes + 1
    assert payload["evento"] == "cadastro_confirmado"
    assert payload["telefone"] == "+5511987654321"
    assert payload["nome"] == "Maria da Silva"
    assert "Conexão de Talentos Santos" in payload["viagem"] and "Terminal Santos" in payload["viagem"]
    tok = token_de(dados["cpf"])
    assert payload["qr_code_url"].endswith(f"/api/fretado/qr/{tok}.png")
    # lead + inscrição + envio pendente
    cpf = dados["cpf"].replace(".", "").replace("-", "")
    assert sql(f"select origem||'/'||status_candidato from candidatos where cpf='{cpf}'") == "fretado/lead"
    assert sql(f"select count(*) from inscricoes i join candidatos c using (id_candidato) where c.cpf='{cpf}'") == "1"
    assert sql(f"select status||'/'||tentativas from envios_mensagem e join participantes_fretado p using (id_participante) where p.cpf='{cpf}'") == "pendente/1"
    # QR Code: PNG acessível pela URL do payload
    png = httpx.get(payload["qr_code_url"])
    assert png.status_code == 200 and png.headers["content-type"] == "image/png"
    assert png.content[:8] == b"\x89PNG\r\n\x1a\n"


@pytest.mark.parametrize("campo,valor", [
    ("cpf", "123.456.789-00"),          # dígito verificador errado
    ("cpf", "111.111.111-11"),
    ("telefone", "(11) 3456-7890"),     # fixo
    ("telefone", "98765-4321"),         # sem DDD
    ("nome", "Ana"),                    # sem sobrenome
    ("email", "maria@"),
    ("consentimento", False),
])
def test_cadastro_invalido(campo, valor):
    r = httpx.post(f"{API}/fretado/cadastro", json=cadastro(**{campo: valor}), headers=ip_novo())
    assert r.status_code == 422
    assert campo in r.json()["detail"]["campos"]


def test_cadastro_ponto_de_outra_rota_e_viagem_fechada():
    r = httpx.post(f"{API}/fretado/cadastro", json=cadastro(id_ponto=3), headers=ip_novo())
    assert r.status_code == 422 and "id_ponto" in r.json()["detail"]["campos"]
    r = httpx.post(f"{API}/fretado/cadastro", json=cadastro(id_evento=1, id_rota=3, id_ponto=4), headers=ip_novo())
    assert r.status_code == 409  # rota inativa
    r = httpx.post(f"{API}/fretado/cadastro", json=cadastro(id_evento=3, id_rota=1), headers=ip_novo())
    assert r.status_code == 409  # evento passado


def test_honeypot_bloqueia_robo():
    r = httpx.post(f"{API}/fretado/cadastro", json=cadastro(site="http://spam"), headers=ip_novo())
    assert r.status_code == 422
    assert sql("select count(*) from participantes_fretado where nome = 'Maria da Silva' and cpf is null") == "0"


def test_cadastro_duplicado_nao_expoe_dados():
    dados = cadastro(nome="João Pereira", telefone="(21) 99876-5432")
    assert httpx.post(f"{API}/fretado/cadastro", json=dados, headers=ip_novo()).status_code == 200
    antes = len(recebidos())
    outro = dict(dados, nome="Outra Pessoa", telefone="(31) 91111-2222", id_rota=1)
    r = httpx.post(f"{API}/fretado/cadastro", json=outro, headers=ip_novo())
    assert r.status_code == 200
    assert r.json() == {"status": "ja_cadastrado", "whatsapp": True}
    # envio ainda pendente há menos de 2 min: não reenvia (evita spam no WhatsApp da pessoa)
    assert len(recebidos()) == antes
    cpf = dados["cpf"].replace(".", "").replace("-", "")
    assert sql(f"select count(*) from participantes_fretado where cpf='{cpf}'") == "1"
    assert sql(f"select telefone from participantes_fretado where cpf='{cpf}'") == "+5521998765432"


def test_cadastro_duplicado_reenvia_para_o_numero_original_quando_houve_erro():
    dados = cadastro(nome="Carla Souza", telefone="(11) 97777-6666")
    r = httpx.post(f"{API_N8N_FORA}/fretado/cadastro", json=dados, headers=ip_novo())
    assert r.json()["envio"] == "erro"
    antes = len(recebidos())
    r = httpx.post(f"{API}/fretado/cadastro", json=dict(dados, telefone="(11) 95555-4444"), headers=ip_novo())
    assert r.json() == {"status": "ja_cadastrado", "whatsapp": True}
    assert len(recebidos()) == antes + 1
    assert recebidos()[-1]["telefone"] == "+5511977776666"  # número do 1º cadastro, não o digitado agora


def test_dois_cadastros_iguais_ao_mesmo_tempo_geram_um_so():
    dados = cadastro(nome="Pedro Lima")
    with cf.ThreadPoolExecutor(8) as ex:
        res = list(ex.map(lambda _: httpx.post(f"{API}/fretado/cadastro", json=dados, headers=ip_novo(), timeout=20),
                          range(8)))
    st = sorted(r.json()["status"] for r in res)
    assert st.count("cadastrado") == 1 and st.count("ja_cadastrado") == 7
    cpf = dados["cpf"].replace(".", "").replace("-", "")
    assert sql(f"select count(*) from participantes_fretado where cpf='{cpf}'") == "1"


def test_rate_limit_por_ip():
    ip = ip_novo()
    codigos = [httpx.post(f"{API}/fretado/cadastro", json=cadastro(nome="Teste Limite"), headers=ip).status_code
               for _ in range(11)]
    assert codigos[:10] == [200] * 10
    assert codigos[10] == 429


# ---------- 2. n8n fora do ar e reenvio ----------

def test_n8n_fora_do_ar_mantem_cadastro_e_permite_reenvio():
    dados = cadastro(nome="Lucas Andrade")
    r = httpx.post(f"{API_N8N_FORA}/fretado/cadastro", json=dados, headers=ip_novo())
    assert r.status_code == 200 and r.json()["status"] == "cadastrado" and r.json()["envio"] == "erro"
    cpf = dados["cpf"].replace(".", "").replace("-", "")
    idp = sql(f"select id_participante from participantes_fretado where cpf='{cpf}'")
    assert sql(f"select status from envios_mensagem where id_participante={idp}") == "erro"
    assert "fora do ar" in sql(f"select ultimo_erro from envios_mensagem where id_participante={idp}")

    adm = {"Authorization": f"Bearer {login('admin@teste.com')}"}
    # reenvio pela API que também está sem n8n: continua erro, e avisa
    r = httpx.post(f"{API_N8N_FORA}/fretado/gestao/participantes/{idp}/reenviar", headers=adm)
    assert r.status_code == 502
    # n8n voltou: reenvio individual
    antes = len(recebidos())
    r = httpx.post(f"{API}/fretado/gestao/participantes/{idp}/reenviar", headers=adm)
    assert r.status_code == 200 and r.json()["envio"] == "pendente"
    assert len(recebidos()) == antes + 1
    assert sql(f"select status||'/'||tentativas from envios_mensagem where id_participante={idp}") == "pendente/3"

    # reenvio em lote dos que estão com erro
    httpx.post(f"{API_N8N_FORA}/fretado/cadastro", json=cadastro(nome="Lote Um"), headers=ip_novo())
    httpx.post(f"{API_N8N_FORA}/fretado/cadastro", json=cadastro(nome="Lote Dois"), headers=ip_novo())
    r = httpx.post(f"{API}/fretado/gestao/reenviar-erros", params={"id_evento": 1, "id_rota": 1}, headers=adm)
    assert r.status_code == 200 and r.json()["pendente"] >= 2 and r.json()["erro"] == 0


def test_retorno_do_n8n_com_e_sem_segredo():
    dados = cadastro(nome="Bruna Costa")
    httpx.post(f"{API}/fretado/cadastro", json=dados, headers=ip_novo())
    cpf = dados["cpf"].replace(".", "").replace("-", "")
    idp = int(sql(f"select id_participante from participantes_fretado where cpf='{cpf}'"))
    corpo = {"participante_id": idp, "status": "enviado", "id_mensagem": "3EB0ABC"}
    assert httpx.post(f"{API}/fretado/n8n/status", json=corpo).status_code == 401
    assert httpx.post(f"{API}/fretado/n8n/status", json=corpo,
                      headers={"X-Callback-Secret": "x" * 40}).status_code == 401
    r = httpx.post(f"{API}/fretado/n8n/status", json=corpo, headers={"X-Callback-Secret": CALLBACK})
    assert r.status_code == 200
    assert sql(f"select status||'/'||id_mensagem_provedor from envios_mensagem where id_participante={idp}") == "enviado/3EB0ABC"
    r = httpx.post(f"{API}/fretado/n8n/status", json={"participante_id": idp, "status": "erro", "erro": "número sem WhatsApp"},
                   headers={"X-Callback-Secret": CALLBACK})
    assert r.status_code == 200
    assert sql(f"select status||'/'||ultimo_erro from envios_mensagem where id_participante={idp}") == "erro/número sem WhatsApp"
    r = httpx.post(f"{API}/fretado/n8n/status", json={"participante_id": 999999, "status": "enviado"},
                   headers={"X-Callback-Secret": CALLBACK})
    assert r.status_code == 404


# ---------- 3. Leitura do QR Code ----------

@pytest.fixture(scope="module")
def motorista():
    return {"Authorization": f"Bearer {login('motorista@teste.com')}"}


def novo_participante(**extra) -> str:
    dados = cadastro(**extra)
    assert httpx.post(f"{API}/fretado/cadastro", json=dados, headers=ip_novo()).status_code == 200
    return token_de(dados["cpf"])


def ler(cab, token, evento=1, rota=1, sentido="ida"):
    return httpx.post(f"{API}/fretado/motorista/presenca", headers=cab,
                      json={"token": token, "id_evento": evento, "id_rota": rota, "sentido": sentido})


def test_qr_valido_repetido_invalido_outra_viagem_e_volta(motorista):
    tok = novo_participante(nome="Rafael Gomes")
    r = ler(motorista, tok)
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["resultado"] == "confirmada" and d["nome"] == "Rafael Gomes" and d["presentes"] >= 1
    assert d["total"] >= d["presentes"]

    r2 = ler(motorista, tok).json()
    assert r2["resultado"] == "repetida" and r2["primeira_leitura"] == d["registrado_em"]

    assert ler(motorista, "a" * 64).json()["resultado"] == "invalido"
    assert ler(motorista, "texto qualquer").json()["resultado"] == "invalido"
    assert ler(motorista, "https://site.com/?x=1").json()["resultado"] == "invalido"

    outra = ler(motorista, tok, evento=2, rota=2).json()
    assert outra["resultado"] == "outra_viagem" and "nome" not in outra

    assert ler(motorista, tok, sentido="volta").json()["resultado"] == "confirmada"
    assert ler(motorista, tok, sentido="volta").json()["resultado"] == "repetida"
    # presença marcou a inscrição do evento como "compareceu"
    assert sql(f"select i.status_participacao from inscricoes i join participantes_fretado p on p.id_candidato=i.id_candidato "
               f"and p.id_evento=i.id_evento where p.token='{tok}'") == "compareceu"
    assert sql(f"select count(*) from presencas p join participantes_fretado f using (id_participante) where f.token='{tok}'") == "2"


def test_leituras_simultaneas_geram_uma_presenca(motorista):
    tok = novo_participante(nome="Simultaneo Teste")
    with cf.ThreadPoolExecutor(20) as ex:
        res = list(ex.map(lambda _: ler(motorista, tok).json()["resultado"], range(20)))
    assert res.count("confirmada") == 1 and res.count("repetida") == 19
    assert sql(f"select count(*) from presencas p join participantes_fretado f using (id_participante) "
               f"where f.token='{tok}' and sentido='ida'") == "1"


def test_busca_manual_e_presenca_manual(motorista):
    sobrenome = "".join(random.choices("bcdfghjklmnpqrstvxz", k=8))
    novo_participante(nome=f"Fernanda Araújo {sobrenome.title()}")
    r = httpx.get(f"{API}/fretado/motorista/participantes", headers=motorista,
                  params={"id_evento": 1, "id_rota": 1, "busca": f"fernanda araujo {sobrenome}"})
    assert r.status_code == 200
    lista = r.json()
    assert len(lista) == 1 and set(lista[0]) == {"id_participante", "nome", "ponto", "ida_em", "volta_em"}
    corpo = {"id_participante": lista[0]["id_participante"], "id_evento": 1, "id_rota": 1, "sentido": "ida"}
    assert httpx.post(f"{API}/fretado/motorista/presenca-manual", headers=motorista, json=corpo).json()["resultado"] == "confirmada"
    assert httpx.post(f"{API}/fretado/motorista/presenca-manual", headers=motorista, json=corpo).json()["resultado"] == "repetida"
    corpo["id_evento"], corpo["id_rota"] = 2, 2
    assert httpx.post(f"{API}/fretado/motorista/presenca-manual", headers=motorista, json=corpo).json()["resultado"] == "outra_viagem"


def test_qr_png_de_token_inexistente_da_404():
    assert httpx.get(f"{API}/fretado/qr/{'b' * 64}.png").status_code == 404
    assert httpx.get(f"{API}/fretado/qr/../../etc.png").status_code == 404


# ---------- 4. Acesso sem login / sem perfil ----------

def test_tela_do_motorista_exige_login_e_perfil():
    assert httpx.get(f"{API}/fretado/motorista/viagens").status_code == 401
    r = ler({"Authorization": "Bearer token-falso"}, "a" * 64)
    assert r.status_code == 401
    divulg = {"Authorization": f"Bearer {login('divulgacao@teste.com')}"}
    assert httpx.get(f"{API}/fretado/motorista/viagens", headers=divulg).status_code == 403
    assert ler(divulg, "a" * 64).status_code == 403
    r = httpx.post(f"{API}/auth/login", json={"email": "motorista.inativo@teste.com", "senha": "senha123"})
    assert r.status_code == 403


def test_motorista_nao_le_o_resto_do_sistema(motorista):
    h = {"apikey": "chave-publica-teste", **motorista}
    for tabela in ("eventos", "locais", "rotas_fretado", "candidatos", "participantes_fretado"):
        assert httpx.get(f"{SUPA}/rest/v1/{tabela}", headers=h).json() == [], tabela
    # só enxerga o próprio cadastro em usuarios
    assert [u["login"] for u in httpx.get(f"{SUPA}/rest/v1/usuarios", headers=h).json()] == ["motorista@teste.com"]
    assert httpx.get(f"{API}/fretado/gestao/participantes", headers=motorista,
                     params={"id_evento": 1, "id_rota": 1}).json() == []
    assert httpx.get(f"{API}/fretado/motorista/viagens", headers=motorista).status_code == 200


def test_divulgacao_nao_ve_dados_pessoais_nem_reenvia():
    divulg = {"Authorization": f"Bearer {login('divulgacao@teste.com')}"}
    assert httpx.get(f"{API}/fretado/gestao/participantes", headers=divulg,
                     params={"id_evento": 1, "id_rota": 1}).json() == []
    idp = sql("select min(id_participante) from participantes_fretado")
    assert httpx.post(f"{API}/fretado/gestao/participantes/{idp}/reenviar", headers=divulg).status_code == 404


def test_chave_publica_sozinha_nao_acessa_nada():
    h = {"apikey": "chave-publica-teste"}
    for tabela in ("participantes_fretado", "envios_mensagem", "presencas"):
        r = httpx.get(f"{SUPA}/rest/v1/{tabela}", headers=h)
        assert r.status_code in (401, 403), (tabela, r.status_code)
    r = httpx.post(f"{SUPA}/rest/v1/rpc/fretado_cadastrar", headers=h, json={
        "p_chave": "chute" * 10, "p_ip_hash": "x", "p_id_evento": 1, "p_id_rota": 1, "p_id_ponto": 1,
        "p_nome": "Hacker Teste", "p_cpf": "52998224725", "p_telefone": "+5511999999999", "p_email": None,
        "p_consentimento": True, "p_politica_versao": "x"})
    assert r.status_code in (401, 403)
    r = httpx.post(f"{SUPA}/rest/v1/rpc/fretado_registrar_presenca", headers=h,
                   json={"p_token": "a" * 64, "p_id_evento": 1, "p_id_rota": 1, "p_sentido": "ida"})
    assert r.status_code in (401, 403)
    r = httpx.post(f"{SUPA}/rest/v1/rpc/definir_segredo", headers=h, json={"p_nome": "api", "p_valor": "x" * 40})
    assert r.status_code == 404


# ---------- 4. Modo sem WhatsApp (sem N8N_WEBHOOK_URL) ----------

def test_config_informa_se_o_whatsapp_esta_ligado():
    assert httpx.get(f"{API}/fretado/config").json() == {"whatsapp": True}
    assert httpx.get(f"{API_SEM_WHATSAPP}/fretado/config").json() == {"whatsapp": False}


def test_sem_whatsapp_mostra_qr_na_tela_e_nao_chama_n8n():
    antes = len(recebidos())
    dados = cadastro(nome="Lucas Sem Zap")
    r = httpx.post(f"{API_SEM_WHATSAPP}/fretado/cadastro", json=dados, headers=ip_novo())
    assert r.status_code == 200, r.text
    corpo = r.json()
    assert corpo["status"] == "cadastrado" and corpo["whatsapp"] is False and corpo["envio"] == "desligado"
    token = token_de(dados["cpf"])
    assert corpo["qr_code_url"] == f"/api/fretado/qr/{token}.png"
    img = httpx.get(f"http://127.0.0.1:8002{corpo['qr_code_url']}")
    assert img.status_code == 200 and img.content[:8] == b"\x89PNG\r\n\x1a\n"
    assert len(recebidos()) == antes  # nada foi enviado ao n8n
    cpf = dados["cpf"].replace(".", "").replace("-", "")
    st = sql("select e.status || '|' || e.tentativas from envios_mensagem e join participantes_fretado p "
             f"using (id_participante) where p.cpf='{cpf}'")
    assert st == "pendente|0"  # não marca erro nem conta tentativa

    # cadastro repetido NUNCA devolve o QR Code (quem sabe só o CPF não pega o QR de outra pessoa)
    r2 = httpx.post(f"{API_SEM_WHATSAPP}/fretado/cadastro", json=dict(dados, nome="Outra Pessoa"), headers=ip_novo())
    assert r2.json() == {"status": "ja_cadastrado", "whatsapp": False}


def test_sem_whatsapp_gestao_mostra_qr_e_bloqueia_reenvio():
    dados = cadastro(nome="Paula Gestao Qr")
    assert httpx.post(f"{API_SEM_WHATSAPP}/fretado/cadastro", json=dados, headers=ip_novo()).status_code == 200
    cab = {"Authorization": f"Bearer {login('admin@teste.com')}"}
    lista = httpx.get(f"{API_SEM_WHATSAPP}/fretado/gestao/participantes?id_evento=1&id_rota=1", headers=cab).json()
    p = next(x for x in lista if x["cpf"] == dados["cpf"].replace(".", "").replace("-", ""))
    assert p["qr_code_url"] == f"/api/fretado/qr/{token_de(dados['cpf'])}.png" and "token" not in p
    r = httpx.post(f"{API_SEM_WHATSAPP}/fretado/gestao/participantes/{p['id_participante']}/reenviar", headers=cab)
    assert r.status_code == 409
    r = httpx.post(f"{API_SEM_WHATSAPP}/fretado/gestao/reenviar-erros?id_evento=1&id_rota=1", headers=cab)
    assert r.status_code == 409
