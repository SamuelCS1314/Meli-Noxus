"""
TA Hub API (FastAPI) — camada entre o front (React) e o Supabase.

Como funciona:
- O login é feito no Supabase Auth; o front recebe o access_token do Supabase.
- Toda rota protegida repassa esse token para a API REST do Supabase (PostgREST).
  Assim o banco enxerga o usuário logado e as regras de RLS (app.pode_ler,
  app.pode_editar, app.eh_admin...) continuam valendo. A API nunca usa a
  service_role key.

Local:   uvicorn Api:app --reload --port 8000   (Api.py importa este arquivo)
Vercel:  este arquivo vira a função serverless /api (ver vercel.json)
"""

import asyncio
import base64
import hmac
import json
import os
import re
import unicodedata
from contextvars import ContextVar
from datetime import date, time
from pathlib import Path

import httpx
from dotenv import load_dotenv
from fastapi import APIRouter, Depends, FastAPI, HTTPException, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

load_dotenv()

# Ajudantes do fretado (api/_fretado.py). O caminho é ajustado para funcionar igual
# no uvicorn local (Api.py) e na função Python da Vercel.
import sys  # noqa: E402

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _fretado as fr  # noqa: E402

SUPABASE_URL = os.environ["SUPABASE_URL"].rstrip("/")
SUPABASE_KEY = os.environ["SUPABASE_PUBLISHABLE_KEY"]  # chave PÚBLICA, nunca a service_role
FRONT_URLS = [u.strip() for u in os.getenv("FRONT_URL", "http://localhost:5173").split(",") if u.strip()]
DIST_DIR = Path(__file__).resolve().parent.parent / "dist"  # build do Vite (uso local)

app = FastAPI(title="TA Hub API", version="2.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=FRONT_URLS,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Endereço do site que fez a requisição: os links de convite/recuperação voltam para ele.
_origem_site: ContextVar[str | None] = ContextVar("origem_site", default=None)


@app.middleware("http")
async def guardar_origem(request: Request, call_next):
    """Aceita a origem se estiver em FRONT_URL ou se for o próprio domínio que serve a API
    (mesma origem, como no Vercel). Assim um link nunca aponta para um site estranho."""
    origem = (request.headers.get("origin") or "").rstrip("/")
    host = request.headers.get("x-forwarded-host") or request.headers.get("host") or ""
    proprio = bool(host) and origem.split("://", 1)[-1] == host
    marca = _origem_site.set(origem if origem and (origem in FRONT_URLS or proprio) else None)
    try:
        return await call_next(request)
    finally:
        _origem_site.reset(marca)


router = APIRouter(prefix="/api")
bearer = HTTPBearer(auto_error=False)


# ================= AJUDANTES =================

def pegar_token(cred: HTTPAuthorizationCredentials | None = Depends(bearer)) -> str:
    """Exige o token de login do usuário em toda rota protegida."""
    if cred is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Faça login primeiro.")
    return cred.credentials


def auth_uid(token: str) -> str | None:
    """Lê o 'sub' (id do usuário no Supabase Auth) do token.
    Não valida assinatura: quem valida é o Supabase em cada chamada ao banco."""
    try:
        payload = token.split(".")[1]
        payload += "=" * (-len(payload) % 4)
        return json.loads(base64.urlsafe_b64decode(payload)).get("sub")
    except Exception:
        return None


def _mensagem_erro(r: httpx.Response, padrao: str) -> str:
    try:
        d = r.json()
        return d.get("detail") or d.get("message") or d.get("msg") or d.get("error_description") or padrao
    except ValueError:
        return padrao


async def banco(metodo: str, tabela: str, token: str, params=None, corpo=None):
    """Fala com o banco COMO o usuário logado, então as regras (RLS) valem."""
    headers = {"apikey": SUPABASE_KEY, "Authorization": f"Bearer {token}"}
    if metodo in ("POST", "PATCH", "DELETE"):
        headers["Prefer"] = "return=representation"

    async with httpx.AsyncClient(timeout=15) as client:
        r = await client.request(
            metodo, f"{SUPABASE_URL}/rest/v1/{tabela}", headers=headers, params=params, json=corpo
        )

    if r.status_code == 401:
        raise HTTPException(401, "Sessão expirada. Faça login novamente.")
    if r.status_code == 403:
        raise HTTPException(403, "Sem permissão para esta ação.")
    if r.status_code >= 400:
        raise HTTPException(r.status_code, _mensagem_erro(r, "Erro no banco."))
    return r.json() if r.content else None


async def auth(caminho: str, corpo: dict, params=None, erro: str = "E-mail ou senha inválidos.") -> dict:
    async with httpx.AsyncClient(timeout=15) as client:
        r = await client.post(
            f"{SUPABASE_URL}/auth/v1/{caminho}",
            params=params,
            headers={"apikey": SUPABASE_KEY},
            json=corpo,
        )
    if r.status_code != 200:
        if "banned" in r.text.lower():
            raise HTTPException(403, "Conta desativada. Fale com o administrador.")
        raise HTTPException(401, erro)
    return r.json()


async def montar_sessao(d: dict) -> dict:
    """Junta o token do Supabase Auth com o cadastro em public.usuarios."""
    token = d["access_token"]
    user = d.get("user") or {}
    cadastro = await banco("GET", "usuarios", token, params={
        "select": "id_usuario,nome,login,adm,ativo,senha_definida,perfis(codigo,nome)",
        "auth_id": f"eq.{user.get('id')}",
    })
    u = cadastro[0] if cadastro else None
    perfil = (u or {}).get("perfis") or {}
    if u and not u.get("ativo"):
        raise HTTPException(403, "Conta desativada. Fale com o administrador.")
    eh_admin = bool((u or {}).get("adm")) or perfil.get("codigo") == "admin"
    return {
        "id_usuario": (u or {}).get("id_usuario"),
        "email": user.get("email"),
        "nome": (u or {}).get("nome") or (user.get("email") or "").split("@")[0],
        "perfil": "Administrador" if (u or {}).get("adm") else perfil.get("nome", "Sem perfil"),
        "perfil_codigo": perfil.get("codigo"),
        "ativo": bool((u or {}).get("ativo")),
        "eh_admin": eh_admin,
        "pode_editar": eh_admin or perfil.get("codigo") in PERFIS_EDITORES,
        "pode_ver_candidatos": eh_admin or perfil.get("codigo") in PERFIS_CANDIDATOS,
        "senha_definida": (u or {}).get("senha_definida", True) is not False,
        "token": token,
        "refresh_token": d.get("refresh_token"),
        "expires_at": d.get("expires_at"),
    }


PERFIS_EDITORES = {"admin", "talent_attraction", "ta_ops"}  # igual a app.pode_editar()
PERFIS_CANDIDATOS = {"admin", "talent_attraction", "ta_ops", "pcd", "online"}  # app.pode_ver_candidatos()
EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]{2,}$")


def link_senha() -> str:
    """Página do front onde a pessoa define a senha (convite ou recuperação).
    Precisa estar em Auth > URL Configuration > Redirect URLs no Supabase."""
    base = _origem_site.get() or FRONT_URLS[0]
    return f"{base.rstrip('/')}/definir-senha"


async def edge_admin(token: str, corpo: dict) -> dict:
    """Chama a Edge Function admin-usuarios (única que usa a service_role, no Supabase)."""
    async with httpx.AsyncClient(timeout=30) as client:
        r = await client.post(
            f"{SUPABASE_URL}/functions/v1/admin-usuarios",
            headers={"apikey": SUPABASE_KEY, "Authorization": f"Bearer {token}"},
            json={**corpo, "redirect_to": link_senha()},
        )
    if r.status_code >= 400:
        raise HTTPException(r.status_code, _mensagem_erro(r, "Erro ao gerenciar usuário."))
    return r.json() if r.content else {}


async def exigir_admin(token: str = Depends(pegar_token)) -> str:
    """Barra quem não é administrador ativo (a Edge Function e o RLS também conferem)."""
    eu = await banco("GET", "usuarios", token, params={
        "select": "adm,ativo,perfis(codigo)", "auth_id": f"eq.{auth_uid(token)}",
    })
    if not eu or not eu[0]["ativo"] or not (eu[0]["adm"] or (eu[0].get("perfis") or {}).get("codigo") == "admin"):
        raise HTTPException(403, "Somente administradores podem acessar o gerenciamento de usuários.")
    return token


# ================= MODELOS =================

class Login(BaseModel):
    email: str
    senha: str = Field(min_length=1)


class Refresh(BaseModel):
    refresh_token: str


class DefinirSenha(BaseModel):
    senha: str = Field(min_length=8, max_length=72)


class Recuperar(BaseModel):
    email: str


class UsuarioNovo(BaseModel):
    email: str
    id_perfil: int
    nome: str | None = Field(default=None, max_length=120)


class UsuarioAtualiza(BaseModel):
    nome: str | None = Field(default=None, min_length=2, max_length=120)
    id_perfil: int | None = None


class EventoNovo(BaseModel):
    nome: str = Field(min_length=2)
    data_evento: date
    id_status: int
    id_local: int | None = None
    quantidade_vagas: int = Field(default=0, ge=0)
    descricao: str | None = None
    horario_inicio: time | None = None
    horario_fim: time | None = None
    responsaveis: list[int] = Field(default_factory=list)   # id_usuario
    instituicoes: list[int] = Field(default_factory=list)   # id_instituicao
    parceiros: list[int] = Field(default_factory=list)      # id_parceiro


class EventoAtualiza(BaseModel):
    nome: str | None = Field(default=None, min_length=2)
    data_evento: date | None = None
    id_status: int | None = None
    id_local: int | None = None
    quantidade_vagas: int | None = Field(default=None, ge=0)
    descricao: str | None = None
    horario_inicio: time | None = None
    horario_fim: time | None = None
    responsaveis: list[int] | None = None   # None = não mexe; [] = remove todos
    instituicoes: list[int] | None = None
    parceiros: list[int] | None = None


class ResponsavelNovo(BaseModel):
    nome: str = Field(min_length=2, max_length=120)
    email: str
    id_perfil: int


class ResponsavelAtualiza(BaseModel):
    nome: str | None = Field(default=None, min_length=2, max_length=120)
    email: str | None = None
    id_perfil: int | None = None
    ativo: bool | None = None


class CandidatoNovo(BaseModel):
    nome: str = Field(min_length=2, max_length=160)
    cpf: str | None = None
    telefone: str | None = None
    email: str | None = None
    data_nascimento: date | None = None
    endereco: str | None = None
    cidade: str | None = None
    estado: str | None = None
    status_candidato: str = "lead"
    origem: str | None = None


class CandidatoAtualiza(BaseModel):
    nome: str | None = None
    cpf: str | None = None
    telefone: str | None = None
    email: str | None = None
    data_nascimento: date | None = None
    endereco: str | None = None
    cidade: str | None = None
    estado: str | None = None
    status_candidato: str | None = None
    origem: str | None = None


class ParceiroNovo(BaseModel):
    nome: str = Field(min_length=2, max_length=160)
    tipo_instituicao: str | None = None
    ativo: bool = True
    projetos: list[int] = Field(default_factory=list)


class ParceiroAtualiza(BaseModel):
    nome: str | None = Field(default=None, min_length=2, max_length=160)
    tipo_instituicao: str | None = None
    ativo: bool | None = None
    projetos: list[int] | None = None


class ProjetoNovo(BaseModel):
    nome: str = Field(min_length=2, max_length=160)
    descricao: str | None = None
    data_inicio: date | None = None
    data_fim: date | None = None
    status: str = "planejado"
    parceiros: list[int] = Field(default_factory=list)


class ProjetoAtualiza(BaseModel):
    nome: str | None = Field(default=None, min_length=2, max_length=160)
    descricao: str | None = None
    data_inicio: date | None = None
    data_fim: date | None = None
    status: str | None = None
    parceiros: list[int] | None = None


class LocalNovo(BaseModel):
    nome: str = Field(min_length=2, max_length=160)
    endereco: str = Field(min_length=3, max_length=240)
    cidade: str = Field(min_length=2, max_length=120)
    estado: str = Field(min_length=2, max_length=2)
    cep: str | None = None
    id_regiao: int | None = None
    latitude: float | None = None
    longitude: float | None = None


class LocalAtualiza(BaseModel):
    nome: str | None = Field(default=None, min_length=2, max_length=160)
    endereco: str | None = Field(default=None, min_length=3, max_length=240)
    cidade: str | None = Field(default=None, min_length=2, max_length=120)
    estado: str | None = Field(default=None, min_length=2, max_length=2)
    cep: str | None = None
    id_regiao: int | None = None
    latitude: float | None = None
    longitude: float | None = None


class RegiaoNova(BaseModel):
    nome: str = Field(min_length=2, max_length=120)
    estado: str = Field(min_length=2, max_length=2)


class InscricaoNova(BaseModel):
    id_evento: int
    id_candidato: int


class InscricaoStatus(BaseModel):
    status_participacao: str  # inscrito, confirmado, compareceu, faltou, cancelado


# ================= AUTENTICAÇÃO =================

@router.post("/auth/login", tags=["Autenticação"])
async def login(dados: Login):
    d = await auth("token", {"email": dados.email.strip().lower(), "password": dados.senha},
                   params={"grant_type": "password"})
    return await montar_sessao(d)


@router.post("/auth/refresh", tags=["Autenticação"])
async def refresh(dados: Refresh):
    d = await auth("token", {"refresh_token": dados.refresh_token},
                   params={"grant_type": "refresh_token"},
                   erro="Sessão expirada. Faça login novamente.")
    return await montar_sessao(d)


class VerificarLink(BaseModel):
    token_hash: str = Field(min_length=10, max_length=200)
    tipo: str


@router.post("/auth/verificar-link", tags=["Autenticação"])
async def verificar_link(dados: VerificarLink):
    """Troca o token do link (convite ou recuperação) por uma sessão.
    Só é chamado quando a pessoa clica em "Continuar", então pré-visualizações do
    WhatsApp/e-mail que abrem o link sozinhas não gastam o token de uso único."""
    if dados.tipo not in ("invite", "recovery"):
        raise HTTPException(422, "Tipo de link inválido.")
    async with httpx.AsyncClient(timeout=15) as client:
        r = await client.post(
            f"{SUPABASE_URL}/auth/v1/verify",
            headers={"apikey": SUPABASE_KEY},
            json={"type": dados.tipo, "token_hash": dados.token_hash},
        )
    if r.status_code != 200:
        if "banned" in r.text.lower():
            raise HTTPException(403, "Conta desativada. Fale com o administrador.")
        raise HTTPException(410, "Este link já foi usado ou expirou.")
    return await montar_sessao(r.json())


@router.post("/auth/definir-senha", tags=["Autenticação"])
async def definir_senha(dados: DefinirSenha, token: str = Depends(pegar_token)):
    """Primeiro acesso (convite) ou recuperação: a pessoa define a própria senha."""
    async with httpx.AsyncClient(timeout=15) as client:
        r = await client.put(
            f"{SUPABASE_URL}/auth/v1/user",
            headers={"apikey": SUPABASE_KEY, "Authorization": f"Bearer {token}"},
            json={"password": dados.senha},
        )
    if r.status_code == 401:
        raise HTTPException(401, "Link expirado. Peça um novo convite ou use 'Esqueci minha senha'.")
    if r.status_code >= 400:
        msg = _mensagem_erro(r, "Não foi possível salvar a senha.")
        if "different from the old" in msg:
            msg = "A nova senha precisa ser diferente da anterior."
        elif "weak" in msg.lower() or "pwned" in msg.lower() or "leaked" in msg.lower():
            msg = "Senha fraca ou já vazada na internet. Escolha outra."
        raise HTTPException(422, msg)
    await banco("POST", "rpc/confirmar_senha_definida", token, corpo={})
    return {"ok": True}


@router.post("/auth/recuperar", tags=["Autenticação"])
async def recuperar_senha(dados: Recuperar):
    """Envia o link de redefinição. Sempre responde igual, para não revelar quem tem conta."""
    email = dados.email.strip().lower()
    if not EMAIL_RE.match(email):
        raise HTTPException(422, "E-mail inválido.")
    async with httpx.AsyncClient(timeout=15) as client:
        r = await client.post(
            f"{SUPABASE_URL}/auth/v1/recover",
            params={"redirect_to": link_senha()},
            headers={"apikey": SUPABASE_KEY},
            json={"email": email},
        )
    if r.status_code == 429:
        raise HTTPException(429, "Muitas tentativas. Aguarde alguns minutos e tente de novo.")
    return {"ok": True, "mensagem": "Se o e-mail estiver cadastrado, você receberá um link para definir a senha."}


# ================= GERENCIAMENTO DE USUÁRIOS (ADMIN) =================

def status_conta(u: dict) -> str:
    if not u.get("ativo"):
        return "Desativado"
    if not u.get("auth_id") or not u.get("senha_definida"):
        return "Pendente"
    return "Ativo"


@router.get("/perfis", tags=["Usuários"])
async def listar_perfis(token: str = Depends(exigir_admin)):
    return await banco("GET", "perfis", token, params={"select": "id_perfil,codigo,nome,descricao", "order": "id_perfil"})


@router.get("/usuarios", tags=["Usuários"])
async def listar_usuarios(token: str = Depends(exigir_admin)):
    linhas = await banco("GET", "usuarios", token, params={
        "select": "id_usuario,auth_id,nome,login,adm,ativo,senha_definida,criado_em,atualizado_em,"
                  "id_perfil,perfis(codigo,nome)",
        "order": "nome",
    })
    uid = auth_uid(token)
    return [
        {
            "id_usuario": u["id_usuario"],
            "nome": u["nome"],
            "email": u["login"],
            "id_perfil": u["id_perfil"],
            "perfil": (u.get("perfis") or {}).get("nome"),
            "perfil_codigo": (u.get("perfis") or {}).get("codigo"),
            "adm": u["adm"],
            "status": status_conta(u),
            "convite_enviado": bool(u.get("auth_id")),
            "voce": u.get("auth_id") == uid,
            "criado_em": u["criado_em"],
        }
        for u in linhas
    ]


@router.post("/usuarios", status_code=201, tags=["Usuários"])
async def convidar_usuario(dados: UsuarioNovo, token: str = Depends(exigir_admin)):
    email = dados.email.strip().lower()
    if not EMAIL_RE.match(email):
        raise HTTPException(422, "E-mail inválido.")
    return await edge_admin(token, {"acao": "convidar", "email": email,
                                    "id_perfil": dados.id_perfil, "nome": dados.nome})


@router.patch("/usuarios/{id_usuario}", tags=["Usuários"])
async def atualizar_usuario(id_usuario: int, dados: UsuarioAtualiza, token: str = Depends(exigir_admin)):
    campos = dados.model_dump(exclude_none=True)
    if not campos:
        raise HTTPException(400, "Nada para atualizar.")
    if "id_perfil" in campos:
        perfil = await banco("GET", "perfis", token, params={"select": "codigo", "id_perfil": f"eq.{campos['id_perfil']}"})
        if not perfil:
            raise HTTPException(422, "Perfil de acesso inválido.")
        campos["adm"] = perfil[0]["codigo"] == "admin"
        alvo = await banco("GET", "usuarios", token, params={"select": "auth_id", "id_usuario": f"eq.{id_usuario}"})
        if alvo and alvo[0]["auth_id"] == auth_uid(token) and not campos["adm"]:
            raise HTTPException(400, "Você não pode tirar o seu próprio acesso de administrador.")
    dados_salvos = await banco("PATCH", "usuarios", token, params={"id_usuario": f"eq.{id_usuario}"}, corpo=campos)
    if not dados_salvos:
        raise HTTPException(404, "Usuário não encontrado.")
    return {"ok": True}


@router.post("/usuarios/{id_usuario}/{acao}", tags=["Usuários"])
async def acao_usuario(id_usuario: int, acao: str, token: str = Depends(exigir_admin)):
    if acao not in ("reenviar", "gerar_link", "desativar", "reativar"):
        raise HTTPException(404, "Ação desconhecida.")
    return await edge_admin(token, {"acao": acao, "id_usuario": id_usuario})


@router.delete("/usuarios/{id_usuario}", tags=["Usuários"])
async def excluir_usuario(id_usuario: int, token: str = Depends(exigir_admin)):
    return await edge_admin(token, {"acao": "excluir", "id_usuario": id_usuario})


# ================= CONTAGENS (badges do menu) =================

async def contar(tabela: str, token: str, filtros: dict | None = None) -> int:
    """Conta linhas no Supabase sem baixar os dados (HEAD + Prefer: count=exact)."""
    headers = {"apikey": SUPABASE_KEY, "Authorization": f"Bearer {token}", "Prefer": "count=exact"}
    async with httpx.AsyncClient(timeout=15) as client:
        r = await client.head(f"{SUPABASE_URL}/rest/v1/{tabela}", headers=headers,
                              params={"select": "*", **(filtros or {})})
    if r.status_code == 401:
        raise HTTPException(401, "Sessão expirada. Faça login novamente.")
    try:
        return int(r.headers.get("content-range", "*/0").split("/")[-1])
    except ValueError:
        return 0


@router.get("/contagens", tags=["Dashboard"])
async def contagens(token: str = Depends(pegar_token)):
    nomes = {
        "eventos": ("eventos", None),
        "candidatos": ("candidatos", None),
        "leads": ("candidatos", {"status_candidato": "eq.lead"}),
        "parceiros": ("parceiros", {"ativo": "eq.true"}),
        "projetos": ("projetos", None),
        "regioes": ("regioes", None),
        "responsaveis": ("usuarios", {"ativo": "eq.true"}),
    }
    valores = await asyncio.gather(*(contar(t, token, f) for t, f in nomes.values()))
    return dict(zip(nomes, valores))


# ================= DASHBOARD =================

ORDEM_STATUS = ["Planejado", "Confirmado", "Em andamento", "Realizado", "Adiado", "Cancelado"]
DIAS_SEMANA = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"]
MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"]
ROTULO_ORIGEM = {"evento": "Evento presencial", "online": "Online", "parceiro": "Parceiro",
                 "indicacao": "Indicação", "fretado": "Fretado", "outro": "Outro", None: "Não informado"}
ROTULO_CANDIDATO = {"lead": "Lead", "em_processo": "Em processo", "contratado": "Contratado",
                    "descartado": "Descartado"}


def _data(valor) -> date | None:
    try:
        return date.fromisoformat(str(valor)[:10]) if valor else None
    except ValueError:
        return None


def _br(valor) -> str:
    d = _data(valor)
    return d.strftime("%d/%m/%Y") if d else ""


@router.get("/dashboard", tags=["Dashboard"])
async def dashboard(de: date | None = None, ate: date | None = None, id_regiao: int | None = None,
                    status_evento: str | None = None, token: str = Depends(pegar_token)):
    """Indicadores e gráficos calculados a partir dos dados reais, com filtros."""
    eventos = await banco("GET", "eventos", token, params={
        "select": "id_evento,nome,data_evento,quantidade_vagas,status_eventos(nome),"
                  "locais(nome,cidade,estado,id_regiao,regioes(nome,estado)),inscricoes(status_participacao)",
        "order": "data_evento",
    })
    candidatos = await banco("GET", "candidatos", token,
                             params={"select": "id_candidato,status_candidato,origem,criado_em"})
    regioes = await banco("GET", "regioes", token, params={"select": "id_regiao,nome,estado", "order": "nome"})
    parceiros_ativos = await contar("parceiros", token, {"ativo": "eq.true"})
    hoje = date.today()

    def passa(e: dict) -> bool:
        d = _data(e["data_evento"])
        loc = e.get("locais") or {}
        if de and (not d or d < de):
            return False
        if ate and (not d or d > ate):
            return False
        if id_regiao and loc.get("id_regiao") != id_regiao:
            return False
        if status_evento and (e.get("status_eventos") or {}).get("nome") != status_evento:
            return False
        return True

    filtrados = [e for e in eventos if passa(e)]

    def st(e: dict) -> str:
        return (e.get("status_eventos") or {}).get("nome", "Sem status")

    por_status = {s: 0 for s in ORDEM_STATUS}
    por_mes: dict[str, dict] = {}
    por_dia = {d: 0 for d in DIAS_SEMANA}
    por_regiao: dict = {}
    inscritos = compareceram = vagas = 0
    regioes_alcancadas = set()
    proximos = []

    for e in filtrados:
        s = st(e)
        por_status[s] = por_status.get(s, 0) + 1
        d = _data(e["data_evento"])
        if d:
            chave = d.strftime("%Y-%m")
            m = por_mes.setdefault(chave, {"mes": chave, "rotulo": f"{MESES[d.month - 1]}/{d:%y}",
                                           "total": 0, "realizados": 0})
            m["total"] += 1
            if s == "Realizado":
                m["realizados"] += 1
            por_dia[DIAS_SEMANA[d.weekday()]] += 1
            if d >= hoje and s not in ("Realizado", "Cancelado"):
                proximos.append(e)
        loc = e.get("locais") or {}
        reg = loc.get("regioes")
        id_reg = loc.get("id_regiao")
        if id_reg:
            regioes_alcancadas.add(id_reg)
        nome_reg = f'{reg["nome"]} - {reg["estado"]}' if reg else "Sem local definido"
        r = por_regiao.setdefault(id_reg, {"id_regiao": id_reg, "regiao": nome_reg, "total": 0})
        r["total"] += 1
        vagas += e.get("quantidade_vagas") or 0
        for i in e.get("inscricoes") or []:
            inscritos += 1
            if i["status_participacao"] == "compareceu":
                compareceram += 1

    def cand_passa(c: dict) -> bool:
        d = _data(c.get("criado_em"))
        return not ((de and (not d or d < de)) or (ate and (not d or d > ate)))

    cand = [c for c in candidatos if cand_passa(c)]
    cand_status: dict[str, int] = {k: 0 for k in ROTULO_CANDIDATO}
    cand_origem: dict = {}
    for c in cand:
        cand_status[c["status_candidato"]] = cand_status.get(c["status_candidato"], 0) + 1
        o = c.get("origem")
        cand_origem[o] = cand_origem.get(o, 0) + 1

    proximos.sort(key=lambda e: e["data_evento"])
    realizados = por_status.get("Realizado", 0)
    return {
        "filtros": {
            "regioes": [{"id_regiao": r["id_regiao"], "nome": f'{r["nome"]} - {r["estado"]}'} for r in regioes],
            "status": ORDEM_STATUS,
        },
        "indicadores": {
            "eventos_total": len(filtrados),
            "eventos_realizados": realizados,
            "eventos_futuros": len(proximos),
            "eventos_cancelados": por_status.get("Cancelado", 0),
            "vagas_total": vagas,
            "inscritos": inscritos,
            "compareceram": compareceram,
            "taxa_comparecimento": round(compareceram * 100 / inscritos) if inscritos else None,
            "regioes_alcancadas": len(regioes_alcancadas),
            "candidatos_total": len(cand),
            "leads": cand_status.get("lead", 0),
            "contratados": cand_status.get("contratado", 0),
            "parceiros_ativos": parceiros_ativos,
        },
        "graficos": {
            "por_mes": [por_mes[k] for k in sorted(por_mes)],
            "por_status": [{"status": s, "total": n} for s, n in por_status.items()],
            "por_dia_semana": [{"dia": d, "total": n} for d, n in por_dia.items()],
            "por_regiao": sorted(por_regiao.values(), key=lambda r: -r["total"]),
            "candidatos_por_status": [{"status": k, "rotulo": ROTULO_CANDIDATO.get(k, k), "total": n}
                                      for k, n in cand_status.items()],
            "candidatos_por_origem": sorted(
                [{"origem": k or "nao_informado", "rotulo": ROTULO_ORIGEM.get(k, k), "total": n}
                 for k, n in cand_origem.items()], key=lambda x: -x["total"]),
        },
        "proximos_eventos": [
            {"id_evento": e["id_evento"], "nome": e["nome"], "data_evento": e["data_evento"], "status": st(e),
             "cidade": (e.get("locais") or {}).get("cidade"), "estado": (e.get("locais") or {}).get("estado")}
            for e in proximos[:5]
        ],
        # compatibilidade com a versão anterior do front
        "eventos_realizados": realizados,
        "leads_gerados": cand_status.get("lead", 0),
        "canais_atracao": {"presenciais": len(filtrados), "online": 0},
    }


# ================= PESQUISA GLOBAL =================

def _termos(q: str) -> list[str]:
    """Separa as palavras, tira acentos (a busca no banco também é sem acento) e caracteres
    que quebrariam o filtro do PostgREST."""
    sem_acento = "".join(c for c in unicodedata.normalize("NFD", q.lower()) if unicodedata.category(c) != "Mn")
    limpo = re.sub(r"[^\w\s@.-]", " ", sem_acento, flags=re.UNICODE)
    return [t for t in limpo.split() if len(t) >= 2][:5]


def _filtro(termos: list[str]) -> dict:
    """Cada palavra precisa aparecer no texto de busca (coluna calculada public.busca, sem acentos)."""
    return {"and": f"({','.join(f'busca.ilike.*{t}*' for t in termos)})"}


@router.get("/busca", tags=["Pesquisa"])
async def busca(q: str = "", token: str = Depends(pegar_token)):
    termos = _termos(q)
    vazio = {"termo": q, "eventos": [], "parcerias": [], "regioes": [], "candidatos": []}
    if not termos:
        return vazio

    eventos, parceiros, projetos, regioes, candidatos, locais = await asyncio.gather(
        banco("GET", "v_eventos_detalhe", token, params={
            "select": "id_evento,nome,data_evento,status,cidade", **_filtro(termos),
            "order": "data_evento.desc", "limit": "6"}),
        banco("GET", "parceiros", token, params={
            "select": "id_parceiro,nome,tipo_instituicao,ativo", **_filtro(termos), "order": "nome", "limit": "5"}),
        banco("GET", "projetos", token, params={
            "select": "id_projeto,nome,status", **_filtro(termos), "order": "nome", "limit": "3"}),
        banco("GET", "regioes", token, params={
            "select": "id_regiao,nome,estado", **_filtro(termos), "order": "nome", "limit": "5"}),
        banco("GET", "candidatos", token, params={
            "select": "id_candidato,nome,email,cidade,status_candidato", **_filtro(termos),
            "order": "nome", "limit": "6"}),
        banco("GET", "locais", token, params={
            "select": "id_local,nome,cidade,estado", **_filtro(termos), "order": "nome", "limit": "4"}),
    )
    return {
        "termo": q,
        "eventos": [{"id": e["id_evento"], "titulo": e["nome"],
                     "detalhe": " · ".join(filter(None, [_br(e.get("data_evento")), e.get("status"), e.get("cidade")])),
                     "link": f"/eventos?id={e['id_evento']}"} for e in eventos],
        "parcerias": [{"id": p["id_parceiro"], "titulo": p["nome"],
                       "detalhe": " · ".join(filter(None, ["Parceiro", p.get("tipo_instituicao"),
                                                           None if p.get("ativo", True) else "desativado"])),
                       "link": f"/parceiros?id={p['id_parceiro']}"} for p in parceiros]
                     + [{"id": p["id_projeto"], "titulo": p["nome"], "detalhe": f"Projeto · {p['status']}",
                         "link": f"/parceiros?aba=projetos&id={p['id_projeto']}"} for p in projetos],
        "regioes": [{"id": r["id_regiao"], "titulo": f"{r['nome']} - {r['estado']}", "detalhe": "Região",
                     "link": f"/locais-regioes?regiao={r['nome']} - {r['estado']}"} for r in regioes]
                   + [{"id": l["id_local"], "titulo": l["nome"] or l["cidade"],
                       "detalhe": f"Local · {l['cidade']}/{l['estado']}",
                       "link": f"/locais-regioes?local={l['id_local']}"} for l in locais],
        "candidatos": [{"id": c["id_candidato"], "titulo": c["nome"],
                        "detalhe": " · ".join(filter(None, [ROTULO_CANDIDATO.get(c["status_candidato"]),
                                                            c.get("cidade"), c.get("email")])),
                        "link": ("/candidatos?aba=leads&" if c["status_candidato"] == "lead" else "/candidatos?")
                                + f"id={c['id_candidato']}"} for c in candidatos],
    }


# ================= OPÇÕES PARA FORMULÁRIOS =================

@router.get("/opcoes", tags=["Formulários"])
async def opcoes(token: str = Depends(pegar_token)):
    return {
        "status": await banco("GET", "status_eventos", token,
                              params={"select": "id_status,nome", "order": "id_status"}),
        "locais": await banco("GET", "locais", token,
                              params={"select": "id_local,nome,cidade,estado", "order": "nome"}),
        # motoristas não entram na lista de responsáveis por eventos
        "usuarios": await banco("GET", "usuarios", token,
                                params={"select": "id_usuario,nome,login,perfis!inner(nome)", "ativo": "eq.true",
                                        "perfis.codigo": "neq.motorista", "order": "nome"}),
        "instituicoes": await banco("GET", "instituicoes", token,
                                    params={"select": "id_instituicao,nome", "order": "nome"}),
        "parceiros": await banco("GET", "parceiros", token,
                                 params={"select": "id_parceiro,nome", "ativo": "eq.true", "order": "nome"}),
        "projetos": await banco("GET", "projetos", token,
                                params={"select": "id_projeto,nome", "order": "nome"}),
    }


# ================= EVENTOS =================

VINCULOS_EVENTO = [
    ("responsaveis", "eventos_responsaveis", "id_usuario"),
    ("instituicoes", "eventos_instituicoes", "id_instituicao"),
    ("parceiros", "eventos_parceiros", "id_parceiro"),
]


async def gravar_vinculos(token: str, tabela: str, chave: str, coluna: str, valor: int, ids: list[int]):
    """Substitui os vínculos (apaga os antigos e grava a lista nova)."""
    await banco("DELETE", tabela, token, params={chave: f"eq.{valor}"})
    if ids:
        await banco("POST", tabela, token, corpo=[{chave: valor, coluna: i} for i in dict.fromkeys(ids)])


@router.get("/eventos", tags=["Eventos"])
async def listar_eventos(token: str = Depends(pegar_token)):
    return await banco("GET", "v_eventos_detalhe", token,
                       params={"select": "*", "order": "data_evento.desc"})


@router.get("/eventos/{id_evento}", tags=["Eventos"])
async def buscar_evento(id_evento: int, token: str = Depends(pegar_token)):
    dados = await banco("GET", "eventos", token, params={
        "select": "*,locais(*),status_eventos(nome),"
                  "eventos_responsaveis(usuarios(id_usuario,nome)),"
                  "eventos_instituicoes(instituicoes(id_instituicao,nome)),"
                  "eventos_parceiros(parceiros(id_parceiro,nome)),"
                  "eventos_rotas(rotas_fretado(*,pontos_embarque(*)))",
        "id_evento": f"eq.{id_evento}",
    })
    if not dados:
        raise HTTPException(404, "Evento não encontrado.")
    e = dados[0]
    e["responsaveis"] = [v["usuarios"] for v in e.pop("eventos_responsaveis", []) if v.get("usuarios")]
    e["instituicoes"] = [v["instituicoes"] for v in e.pop("eventos_instituicoes", []) if v.get("instituicoes")]
    e["parceiros"] = [v["parceiros"] for v in e.pop("eventos_parceiros", []) if v.get("parceiros")]
    detalhe = await banco("GET", "v_eventos_detalhe", token, params={
        "select": "total_inscritos,total_compareceram", "id_evento": f"eq.{id_evento}"})
    e.update(detalhe[0] if detalhe else {})
    return e


@router.post("/eventos", status_code=201, tags=["Eventos"])
async def criar_evento(evento: EventoNovo, token: str = Depends(pegar_token)):
    corpo = evento.model_dump(mode="json", exclude_none=True,
                              exclude={"responsaveis", "instituicoes", "parceiros"})
    uid = auth_uid(token)
    if uid:
        eu = await banco("GET", "usuarios", token, params={"select": "id_usuario", "auth_id": f"eq.{uid}"})
        if eu:
            corpo["criado_por"] = eu[0]["id_usuario"]

    novo = (await banco("POST", "eventos", token, corpo=corpo))[0]
    for campo, tabela, coluna in VINCULOS_EVENTO:
        ids = getattr(evento, campo)
        if ids:
            await banco("POST", tabela, token,
                        corpo=[{"id_evento": novo["id_evento"], coluna: i} for i in dict.fromkeys(ids)])
    return novo


@router.patch("/eventos/{id_evento}", tags=["Eventos"])
async def atualizar_evento(id_evento: int, evento: EventoAtualiza, token: str = Depends(pegar_token)):
    # exclude_unset: permite limpar local, horários e descrição (enviando null);
    # campos obrigatórios nunca viram null
    campos = evento.model_dump(mode="json", exclude_unset=True,
                               exclude={"responsaveis", "instituicoes", "parceiros"})
    for obrigatorio in ("nome", "data_evento", "id_status", "quantidade_vagas"):
        if campos.get(obrigatorio, 0) is None:
            campos.pop(obrigatorio)
    listas = {c: getattr(evento, c) for c, _, _ in VINCULOS_EVENTO if getattr(evento, c) is not None}
    if not campos and not listas:
        raise HTTPException(400, "Nada para atualizar.")

    if campos:
        dados = await banco("PATCH", "eventos", token, params={"id_evento": f"eq.{id_evento}"}, corpo=campos)
        if not dados:
            raise HTTPException(404, "Evento não encontrado ou sem permissão.")
        atual = dados[0]
    else:
        existe = await banco("GET", "eventos", token, params={"select": "*", "id_evento": f"eq.{id_evento}"})
        if not existe:
            raise HTTPException(404, "Evento não encontrado ou sem permissão.")
        atual = existe[0]

    for campo, tabela, coluna in VINCULOS_EVENTO:
        if campo in listas:
            await gravar_vinculos(token, tabela, "id_evento", coluna, id_evento, listas[campo])
    return atual


@router.delete("/eventos/{id_evento}", status_code=204, tags=["Eventos"])
async def remover_evento(id_evento: int, token: str = Depends(pegar_token)):
    existe = await banco("GET", "eventos", token, params={"select": "id_evento", "id_evento": f"eq.{id_evento}"})
    if not existe:
        raise HTTPException(404, "Evento não encontrado ou sem permissão.")
    inscritos = await banco("GET", "inscricoes", token,
                            params={"select": "id_inscricao", "id_evento": f"eq.{id_evento}", "limit": "1"})
    if inscritos:
        raise HTTPException(409, "Este evento tem inscrições e não pode ser apagado. Mude o status para Cancelado.")
    # vínculos (responsáveis, instituições, parceiros, rotas) têm ON DELETE CASCADE
    dados = await banco("DELETE", "eventos", token, params={"id_evento": f"eq.{id_evento}"})
    if not dados:
        raise HTTPException(404, "Evento não encontrado ou sem permissão.")


# ================= LOCAIS E REGIÕES =================

STATUS_COBERTURA = {"saturada": "Saturada", "sem_cobertura": "Potencial"}  # baixa/media -> Atendida


@router.get("/regioes", tags=["Locais e Regiões"])
async def listar_regioes(token: str = Depends(pegar_token)):
    cobertura = await banco("GET", "v_cobertura_regioes", token, params={"select": "*", "order": "regiao"})
    locais = await banco("GET", "locais", token, params={
        "select": "id_regiao,eventos(eventos_parceiros(parceiros(nome)))",
        "id_regiao": "not.is.null",
    })

    parceiros_por_regiao: dict[int, set[str]] = {}
    for loc in locais:
        nomes = parceiros_por_regiao.setdefault(loc["id_regiao"], set())
        for ev in loc.get("eventos") or []:
            for ep in ev.get("eventos_parceiros") or []:
                if ep.get("parceiros"):
                    nomes.add(ep["parceiros"]["nome"])

    return [
        {
            "id": r["id_regiao"],
            "regiao": f'{r["regiao"]} - {r["estado"]}' if r.get("estado") else r["regiao"],
            "status": STATUS_COBERTURA.get(r["nivel_cobertura"], "Atendida"),
            "nivel_cobertura": r["nivel_cobertura"],
            "total_locais": r["total_locais"],
            "eventos_realizados": r["eventos_realizados"],
            "eventos_futuros": r["eventos_futuros"],
            "estado": r.get("estado"),
            "nome": r["regiao"],
            "parceiro": ", ".join(sorted(parceiros_por_regiao.get(r["id_regiao"], set()))),
        }
        for r in cobertura
    ]


UF_RE = re.compile(r"^[A-Z]{2}$")


def _limpar_local(campos: dict):
    for k in ("nome", "endereco", "cidade", "cep"):
        if isinstance(campos.get(k), str):
            campos[k] = campos[k].strip() or None
    if campos.get("estado"):
        campos["estado"] = campos["estado"].strip().upper()
        if not UF_RE.match(campos["estado"]):
            raise HTTPException(422, "UF inválida (use 2 letras, ex.: SP).")
    for k in ("endereco", "cidade", "estado"):
        if k in campos and not campos[k]:
            raise HTTPException(422, "Endereço, cidade e UF são obrigatórios.")
    if campos.get("cep"):
        digitos = re.sub(r"\D", "", campos["cep"])
        if len(digitos) != 8:
            raise HTTPException(422, "CEP deve ter 8 dígitos.")
        campos["cep"] = f"{digitos[:5]}-{digitos[5:]}"
    lat, lng = campos.get("latitude"), campos.get("longitude")
    if lat is not None and not -90 <= lat <= 90:
        raise HTTPException(422, "Latitude deve estar entre -90 e 90.")
    if lng is not None and not -180 <= lng <= 180:
        raise HTTPException(422, "Longitude deve estar entre -180 e 180.")


def _erro_duplicado(exc: HTTPException):
    if exc.status_code == 409:  # violação do índice único locais_endereco_cidade_uk
        raise HTTPException(409, "Já existe um local com este endereço nesta cidade.")
    raise exc


@router.get("/locais", tags=["Locais e Regiões"])
async def listar_locais(token: str = Depends(pegar_token)):
    linhas = await banco("GET", "locais", token, params={
        "select": "*,regioes(nome,estado),eventos(count)", "order": "nome"})
    for l in linhas:
        reg = l.pop("regioes", None)
        l["regiao"] = f'{reg["nome"]} - {reg["estado"]}' if reg else None
        l["total_eventos"] = _contagem(l.pop("eventos", None))
    return linhas


@router.get("/locais/{id_local}", tags=["Locais e Regiões"])
async def detalhe_local(id_local: int, token: str = Depends(pegar_token)):
    dados = await banco("GET", "locais", token, params={
        "select": "*,regioes(nome,estado),eventos(id_evento,nome,data_evento,status_eventos(nome))",
        "id_local": f"eq.{id_local}"})
    if not dados:
        raise HTTPException(404, "Local não encontrado.")
    l = dados[0]
    reg = l.pop("regioes", None)
    l["regiao"] = f'{reg["nome"]} - {reg["estado"]}' if reg else None
    l["eventos"] = sorted(
        [{"id_evento": e["id_evento"], "nome": e["nome"], "data_evento": e["data_evento"],
          "status": (e.get("status_eventos") or {}).get("nome")} for e in l.get("eventos") or []],
        key=lambda e: e["data_evento"], reverse=True)
    return l


@router.post("/locais", status_code=201, tags=["Locais e Regiões"])
async def criar_local(dados: LocalNovo, token: str = Depends(pegar_token)):
    corpo = dados.model_dump(mode="json", exclude_none=True)
    _limpar_local(corpo)
    try:
        return (await banco("POST", "locais", token, corpo=corpo))[0]
    except HTTPException as exc:
        _erro_duplicado(exc)


@router.patch("/locais/{id_local}", tags=["Locais e Regiões"])
async def atualizar_local(id_local: int, dados: LocalAtualiza, token: str = Depends(pegar_token)):
    campos = dados.model_dump(mode="json", exclude_unset=True)
    if not campos:
        raise HTTPException(400, "Nada para atualizar.")
    _limpar_local(campos)
    try:
        linhas = await banco("PATCH", "locais", token, params={"id_local": f"eq.{id_local}"}, corpo=campos)
    except HTTPException as exc:
        _erro_duplicado(exc)
    if not linhas:
        raise HTTPException(404, "Local não encontrado ou sem permissão.")
    return linhas[0]


@router.delete("/locais/{id_local}", tags=["Locais e Regiões"])
async def excluir_local(id_local: int, token: str = Depends(pegar_token)):
    if await contar("eventos", token, {"id_local": f"eq.{id_local}"}):
        raise HTTPException(409, "Este local tem eventos vinculados e não pode ser excluído. "
                                 "Troque o local desses eventos primeiro.")
    if not await banco("DELETE", "locais", token, params={"id_local": f"eq.{id_local}"}):
        raise HTTPException(404, "Local não encontrado ou sem permissão.")
    return {"ok": True}


@router.post("/regioes", status_code=201, tags=["Locais e Regiões"])
async def criar_regiao(dados: RegiaoNova, token: str = Depends(pegar_token)):
    nome, uf = dados.nome.strip(), dados.estado.strip().upper()
    if not UF_RE.match(uf):
        raise HTTPException(422, "UF inválida (use 2 letras, ex.: SP).")
    if await banco("GET", "regioes", token, params={"select": "id_regiao", "nome": f"ilike.{nome}", "estado": f"eq.{uf}"}):
        raise HTTPException(409, "Já existe uma região com este nome nesta UF.")
    return (await banco("POST", "regioes", token, corpo={"nome": nome, "estado": uf}))[0]


@router.patch("/regioes/{id_regiao}", tags=["Locais e Regiões"])
async def atualizar_regiao(id_regiao: int, dados: RegiaoNova, token: str = Depends(pegar_token)):
    nome, uf = dados.nome.strip(), dados.estado.strip().upper()
    if not UF_RE.match(uf):
        raise HTTPException(422, "UF inválida (use 2 letras, ex.: SP).")
    dup = await banco("GET", "regioes", token, params={"select": "id_regiao", "nome": f"ilike.{nome}", "estado": f"eq.{uf}"})
    if [d for d in dup if d["id_regiao"] != id_regiao]:
        raise HTTPException(409, "Já existe uma região com este nome nesta UF.")
    linhas = await banco("PATCH", "regioes", token, params={"id_regiao": f"eq.{id_regiao}"},
                         corpo={"nome": nome, "estado": uf})
    if not linhas:
        raise HTTPException(404, "Região não encontrada ou sem permissão.")
    return linhas[0]


# ================= RESPONSÁVEIS (tabela usuarios) =================
# Responsável = linha de public.usuarios. Pode existir sem login (sem auth_id): aparece nos
# eventos e, se um dia precisar entrar no sistema, o admin envia o convite em Gerenciamento de usuários.

def _contagem(lista) -> int:
    return (lista or [{}])[0].get("count", 0)


@router.get("/responsaveis", tags=["Responsáveis"])
async def listar_responsaveis(token: str = Depends(pegar_token)):
    linhas = await banco("GET", "usuarios", token, params={
        "select": "id_usuario,nome,login,ativo,auth_id,id_perfil,criado_em,perfis(nome),eventos_responsaveis(count)",
        "order": "nome",
    })
    return [{
        "id_usuario": u["id_usuario"], "nome": u["nome"], "email": u["login"], "ativo": u["ativo"],
        "id_perfil": u["id_perfil"], "perfil": (u.get("perfis") or {}).get("nome"),
        "tem_acesso": bool(u.get("auth_id")), "criado_em": u["criado_em"],
        "total_eventos": _contagem(u.get("eventos_responsaveis")),
    } for u in linhas]


@router.get("/responsaveis/{id_usuario}", tags=["Responsáveis"])
async def detalhe_responsavel(id_usuario: int, token: str = Depends(pegar_token)):
    dados = await banco("GET", "usuarios", token, params={
        "select": "id_usuario,nome,login,ativo,auth_id,criado_em,perfis(nome),"
                  "eventos_responsaveis(eventos(id_evento,nome,data_evento,status_eventos(nome)))",
        "id_usuario": f"eq.{id_usuario}",
    })
    if not dados:
        raise HTTPException(404, "Responsável não encontrado.")
    u = dados[0]
    eventos = [{"id_evento": v["eventos"]["id_evento"], "nome": v["eventos"]["nome"],
                "data_evento": v["eventos"]["data_evento"],
                "status": (v["eventos"].get("status_eventos") or {}).get("nome")}
               for v in u.get("eventos_responsaveis") or [] if v.get("eventos")]
    return {
        "id_usuario": u["id_usuario"], "nome": u["nome"], "email": u["login"], "ativo": u["ativo"],
        "perfil": (u.get("perfis") or {}).get("nome"), "tem_acesso": bool(u.get("auth_id")),
        "criado_em": u["criado_em"], "eventos": sorted(eventos, key=lambda e: e["data_evento"], reverse=True),
    }


@router.post("/responsaveis", status_code=201, tags=["Responsáveis"])
async def criar_responsavel(dados: ResponsavelNovo, token: str = Depends(exigir_admin)):
    email = dados.email.strip().lower()
    if not EMAIL_RE.match(email):
        raise HTTPException(422, "E-mail inválido.")
    if await banco("GET", "usuarios", token, params={"select": "id_usuario", "login": f"ilike.{email}"}):
        raise HTTPException(409, "Já existe um responsável ou usuário com este e-mail.")
    perfil = await banco("GET", "perfis", token, params={"select": "codigo", "id_perfil": f"eq.{dados.id_perfil}"})
    if not perfil:
        raise HTTPException(422, "Área/perfil inválido.")
    if perfil[0]["codigo"] == "admin":
        raise HTTPException(400, "Para criar um administrador, use o Gerenciamento de usuários (convite).")
    novo = await banco("POST", "usuarios", token, corpo={
        "nome": dados.nome.strip(), "login": email, "id_perfil": dados.id_perfil,
        "ativo": True, "adm": False, "senha_definida": True,
    })
    return novo[0]


@router.patch("/responsaveis/{id_usuario}", tags=["Responsáveis"])
async def atualizar_responsavel(id_usuario: int, dados: ResponsavelAtualiza, token: str = Depends(exigir_admin)):
    atual = await banco("GET", "usuarios", token,
                        params={"select": "id_usuario,auth_id,login,adm", "id_usuario": f"eq.{id_usuario}"})
    if not atual:
        raise HTTPException(404, "Responsável não encontrado.")
    atual = atual[0]
    campos = {}
    if dados.nome is not None:
        campos["nome"] = dados.nome.strip()
    if dados.email is not None:
        email = dados.email.strip().lower()
        if email != atual["login"]:
            if atual["auth_id"]:
                raise HTTPException(400, "Esta pessoa já tem login no sistema; o e-mail não pode ser trocado aqui.")
            if not EMAIL_RE.match(email):
                raise HTTPException(422, "E-mail inválido.")
            if await banco("GET", "usuarios", token, params={"select": "id_usuario", "login": f"ilike.{email}"}):
                raise HTTPException(409, "Já existe um responsável ou usuário com este e-mail.")
            campos["login"] = email
    if dados.id_perfil is not None:
        perfil = await banco("GET", "perfis", token, params={"select": "codigo", "id_perfil": f"eq.{dados.id_perfil}"})
        if not perfil:
            raise HTTPException(422, "Área/perfil inválido.")
        if (perfil[0]["codigo"] == "admin") != bool(atual["adm"]):
            raise HTTPException(400, "Acesso de administrador é alterado em Gerenciamento de usuários.")
        campos["id_perfil"] = dados.id_perfil
    if dados.ativo is not None:
        if atual["auth_id"]:
            # tem login: desativar/reativar também bloqueia o acesso (Edge Function com service role)
            await edge_admin(token, {"acao": "reativar" if dados.ativo else "desativar", "id_usuario": id_usuario})
        else:
            campos["ativo"] = dados.ativo
    if not campos and dados.ativo is None:
        raise HTTPException(400, "Nada para atualizar.")
    if campos:
        await banco("PATCH", "usuarios", token, params={"id_usuario": f"eq.{id_usuario}"}, corpo=campos)
    return {"ok": True}


# ================= CANDIDATOS E LEADS =================

STATUS_CANDIDATO = {"lead", "em_processo", "contratado", "descartado"}
ORIGENS = {"evento", "online", "parceiro", "indicacao", "fretado", "outro"}


async def validar_candidato(token: str, campos: dict, id_atual: int | None = None):
    if campos.get("nome") is not None and len(campos["nome"].strip()) < 2:
        raise HTTPException(422, "Informe o nome.")
    if "status_candidato" in campos and campos["status_candidato"] not in STATUS_CANDIDATO:
        raise HTTPException(422, "Status inválido.")
    if campos.get("origem") and campos["origem"] not in ORIGENS:
        raise HTTPException(422, "Origem inválida.")
    if campos.get("email"):
        campos["email"] = campos["email"].strip().lower()
        if not EMAIL_RE.match(campos["email"]):
            raise HTTPException(422, "E-mail inválido.")
        dup = await banco("GET", "candidatos", token,
                          params={"select": "id_candidato", "email": f"ilike.{campos['email']}"})
        if [d for d in dup if d["id_candidato"] != id_atual]:
            raise HTTPException(409, "Já existe um candidato/lead com este e-mail.")
    if campos.get("cpf"):
        campos["cpf"] = re.sub(r"\D", "", campos["cpf"])
        if len(campos["cpf"]) != 11:
            raise HTTPException(422, "CPF deve ter 11 dígitos.")
        dup = await banco("GET", "candidatos", token, params={"select": "id_candidato", "cpf": f"eq.{campos['cpf']}"})
        if [d for d in dup if d["id_candidato"] != id_atual]:
            raise HTTPException(409, "Já existe um candidato/lead com este CPF.")
    if campos.get("estado"):
        campos["estado"] = campos["estado"].strip().upper()[:2]
    for k in ("email", "cpf", "telefone", "cidade", "estado", "endereco", "origem", "data_nascimento"):
        if k in campos and campos[k] == "":
            campos[k] = None


@router.get("/candidatos", tags=["Candidatos"])
async def listar_candidatos(status_candidato: str | None = None, token: str = Depends(pegar_token)):
    params = {"select": "*,inscricoes(count)", "order": "criado_em.desc"}
    if status_candidato:
        params["status_candidato"] = f"eq.{status_candidato}"
    linhas = await banco("GET", "candidatos", token, params=params)
    for c in linhas:
        c["total_inscricoes"] = _contagem(c.pop("inscricoes", None))
    return linhas


@router.get("/candidatos/{id_candidato}", tags=["Candidatos"])
async def detalhe_candidato(id_candidato: int, token: str = Depends(pegar_token)):
    dados = await banco("GET", "candidatos", token, params={
        "select": "*,inscricoes(id_inscricao,status_participacao,data_inscricao,eventos(id_evento,nome,data_evento))",
        "id_candidato": f"eq.{id_candidato}",
    })
    if not dados:
        raise HTTPException(404, "Candidato não encontrado ou sem permissão.")
    return dados[0]


@router.post("/candidatos", status_code=201, tags=["Candidatos"])
async def criar_candidato(candidato: CandidatoNovo, token: str = Depends(pegar_token)):
    campos = candidato.model_dump(mode="json", exclude_none=True)
    await validar_candidato(token, campos)
    return (await banco("POST", "candidatos", token, corpo=campos))[0]


@router.patch("/candidatos/{id_candidato}", tags=["Candidatos"])
async def atualizar_candidato(id_candidato: int, candidato: CandidatoAtualiza, token: str = Depends(pegar_token)):
    campos = candidato.model_dump(mode="json", exclude_unset=True)
    if not campos:
        raise HTTPException(400, "Nada para atualizar.")
    await validar_candidato(token, campos, id_candidato)
    dados = await banco("PATCH", "candidatos", token, params={"id_candidato": f"eq.{id_candidato}"}, corpo=campos)
    if not dados:
        raise HTTPException(404, "Candidato não encontrado ou sem permissão.")
    return dados[0]


@router.delete("/candidatos/{id_candidato}", tags=["Candidatos"])
async def excluir_candidato(id_candidato: int, token: str = Depends(exigir_admin)):
    if await contar("inscricoes", token, {"id_candidato": f"eq.{id_candidato}"}):
        raise HTTPException(409, "Este candidato tem inscrições em eventos e não pode ser excluído. "
                                 "Mude o status para Descartado.")
    if not await banco("DELETE", "candidatos", token, params={"id_candidato": f"eq.{id_candidato}"}):
        raise HTTPException(404, "Candidato não encontrado ou sem permissão.")
    return {"ok": True}


# ================= PARCEIROS =================

async def nome_unico(token: str, tabela: str, chave: str, nome: str, id_atual: int | None, rotulo: str):
    dup = await banco("GET", tabela, token, params={"select": chave, "nome": f"ilike.{nome.strip()}"})
    if [d for d in dup if d[chave] != id_atual]:
        raise HTTPException(409, f"Já existe {rotulo} com este nome.")


@router.get("/parceiros", tags=["Parceiros"])
async def listar_parceiros(token: str = Depends(pegar_token)):
    linhas = await banco("GET", "parceiros", token, params={
        "select": "*,eventos_parceiros(count),parceiros_projetos(projetos(id_projeto,nome))", "order": "nome"})
    for p in linhas:
        p["total_eventos"] = _contagem(p.pop("eventos_parceiros", None))
        p["projetos"] = [v["projetos"] for v in p.pop("parceiros_projetos", []) if v.get("projetos")]
    return linhas


@router.get("/parceiros/{id_parceiro}", tags=["Parceiros"])
async def detalhe_parceiro(id_parceiro: int, token: str = Depends(pegar_token)):
    dados = await banco("GET", "parceiros", token, params={
        "select": "*,parceiros_projetos(projetos(id_projeto,nome,status)),"
                  "eventos_parceiros(eventos(id_evento,nome,data_evento))",
        "id_parceiro": f"eq.{id_parceiro}"})
    if not dados:
        raise HTTPException(404, "Parceiro não encontrado.")
    p = dados[0]
    p["projetos"] = [v["projetos"] for v in p.pop("parceiros_projetos", []) if v.get("projetos")]
    p["eventos"] = sorted([v["eventos"] for v in p.pop("eventos_parceiros", []) if v.get("eventos")],
                          key=lambda e: e["data_evento"], reverse=True)
    return p


@router.post("/parceiros", status_code=201, tags=["Parceiros"])
async def criar_parceiro(dados: ParceiroNovo, token: str = Depends(pegar_token)):
    await nome_unico(token, "parceiros", "id_parceiro", dados.nome, None, "um parceiro")
    corpo = dados.model_dump(exclude={"projetos"}, exclude_none=True)
    corpo["nome"] = corpo["nome"].strip()
    novo = (await banco("POST", "parceiros", token, corpo=corpo))[0]
    if dados.projetos:
        await gravar_vinculos(token, "parceiros_projetos", "id_parceiro", "id_projeto",
                              novo["id_parceiro"], dados.projetos)
    return novo


@router.patch("/parceiros/{id_parceiro}", tags=["Parceiros"])
async def atualizar_parceiro(id_parceiro: int, dados: ParceiroAtualiza, token: str = Depends(pegar_token)):
    campos = dados.model_dump(exclude={"projetos"}, exclude_unset=True)
    if "nome" in campos:
        await nome_unico(token, "parceiros", "id_parceiro", campos["nome"], id_parceiro, "um parceiro")
        campos["nome"] = campos["nome"].strip()
    if not campos and dados.projetos is None:
        raise HTTPException(400, "Nada para atualizar.")
    if campos and not await banco("PATCH", "parceiros", token,
                                  params={"id_parceiro": f"eq.{id_parceiro}"}, corpo=campos):
        raise HTTPException(404, "Parceiro não encontrado ou sem permissão.")
    if dados.projetos is not None:
        await gravar_vinculos(token, "parceiros_projetos", "id_parceiro", "id_projeto", id_parceiro, dados.projetos)
    return {"ok": True}


@router.delete("/parceiros/{id_parceiro}", tags=["Parceiros"])
async def excluir_parceiro(id_parceiro: int, token: str = Depends(exigir_admin)):
    if await contar("eventos_parceiros", token, {"id_parceiro": f"eq.{id_parceiro}"}):
        raise HTTPException(409, "Este parceiro participa de eventos e não pode ser excluído. Desative-o.")
    if not await banco("DELETE", "parceiros", token, params={"id_parceiro": f"eq.{id_parceiro}"}):
        raise HTTPException(404, "Parceiro não encontrado ou sem permissão.")
    return {"ok": True}


# ================= PROJETOS =================

STATUS_PROJETO = {"planejado", "ativo", "pausado", "concluido", "cancelado"}


def validar_projeto(campos: dict):
    if "status" in campos and campos["status"] not in STATUS_PROJETO:
        raise HTTPException(422, "Status inválido.")
    ini, fim = campos.get("data_inicio"), campos.get("data_fim")
    if ini and fim and fim < ini:
        raise HTTPException(422, "A data de término não pode ser antes do início.")


@router.get("/projetos", tags=["Projetos"])
async def listar_projetos(token: str = Depends(pegar_token)):
    linhas = await banco("GET", "projetos", token, params={
        "select": "*,parceiros_projetos(parceiros(id_parceiro,nome))", "order": "data_inicio.desc.nullslast"})
    for p in linhas:
        p["parceiros"] = [v["parceiros"] for v in p.pop("parceiros_projetos", []) if v.get("parceiros")]
    return linhas


@router.get("/projetos/{id_projeto}", tags=["Projetos"])
async def detalhe_projeto(id_projeto: int, token: str = Depends(pegar_token)):
    dados = await banco("GET", "projetos", token, params={
        "select": "*,parceiros_projetos(parceiros(id_parceiro,nome,tipo_instituicao))",
        "id_projeto": f"eq.{id_projeto}"})
    if not dados:
        raise HTTPException(404, "Projeto não encontrado.")
    p = dados[0]
    p["parceiros"] = [v["parceiros"] for v in p.pop("parceiros_projetos", []) if v.get("parceiros")]
    return p


@router.post("/projetos", status_code=201, tags=["Projetos"])
async def criar_projeto(dados: ProjetoNovo, token: str = Depends(pegar_token)):
    corpo = dados.model_dump(mode="json", exclude={"parceiros"}, exclude_none=True)
    validar_projeto(corpo)
    await nome_unico(token, "projetos", "id_projeto", dados.nome, None, "um projeto")
    corpo["nome"] = corpo["nome"].strip()
    novo = (await banco("POST", "projetos", token, corpo=corpo))[0]
    if dados.parceiros:
        await gravar_vinculos(token, "parceiros_projetos", "id_projeto", "id_parceiro",
                              novo["id_projeto"], dados.parceiros)
    return novo


@router.patch("/projetos/{id_projeto}", tags=["Projetos"])
async def atualizar_projeto(id_projeto: int, dados: ProjetoAtualiza, token: str = Depends(pegar_token)):
    campos = dados.model_dump(mode="json", exclude={"parceiros"}, exclude_unset=True)
    validar_projeto(campos)
    if "nome" in campos:
        await nome_unico(token, "projetos", "id_projeto", campos["nome"], id_projeto, "um projeto")
        campos["nome"] = campos["nome"].strip()
    if not campos and dados.parceiros is None:
        raise HTTPException(400, "Nada para atualizar.")
    if campos and not await banco("PATCH", "projetos", token,
                                  params={"id_projeto": f"eq.{id_projeto}"}, corpo=campos):
        raise HTTPException(404, "Projeto não encontrado ou sem permissão.")
    if dados.parceiros is not None:
        await gravar_vinculos(token, "parceiros_projetos", "id_projeto", "id_parceiro", id_projeto, dados.parceiros)
    return {"ok": True}


@router.delete("/projetos/{id_projeto}", tags=["Projetos"])
async def excluir_projeto(id_projeto: int, token: str = Depends(exigir_admin)):
    # parceiros_projetos tem ON DELETE CASCADE: só os vínculos somem, os parceiros continuam
    if not await banco("DELETE", "projetos", token, params={"id_projeto": f"eq.{id_projeto}"}):
        raise HTTPException(404, "Projeto não encontrado ou sem permissão.")
    return {"ok": True}


# ================= INSCRIÇÕES =================

@router.get("/eventos/{id_evento}/inscricoes", tags=["Inscrições"])
async def listar_inscricoes(id_evento: int, token: str = Depends(pegar_token)):
    return await banco("GET", "inscricoes", token, params={
        "select": "*,candidatos(nome,telefone,email)",
        "id_evento": f"eq.{id_evento}",
    })


@router.post("/inscricoes", status_code=201, tags=["Inscrições"])
async def inscrever(inscricao: InscricaoNova, token: str = Depends(pegar_token)):
    evento = await banco("GET", "eventos", token, params={
        "select": "quantidade_vagas", "id_evento": f"eq.{inscricao.id_evento}",
    })
    if not evento:
        raise HTTPException(404, "Evento não encontrado.")

    ativas = await banco("GET", "inscricoes", token, params={
        "select": "id_inscricao",
        "id_evento": f"eq.{inscricao.id_evento}",
        "status_participacao": "neq.cancelado",
    })
    if len(ativas) >= evento[0]["quantidade_vagas"]:
        raise HTTPException(409, "Evento sem vagas disponíveis.")

    return (await banco("POST", "inscricoes", token, corpo=inscricao.model_dump()))[0]


@router.patch("/inscricoes/{id_inscricao}", tags=["Inscrições"])
async def mudar_status(id_inscricao: int, corpo: InscricaoStatus, token: str = Depends(pegar_token)):
    dados = await banco("PATCH", "inscricoes", token,
                        params={"id_inscricao": f"eq.{id_inscricao}"}, corpo=corpo.model_dump())
    if not dados:
        raise HTTPException(404, "Inscrição não encontrada ou sem permissão.")
    return dados[0]


# ================= FRETADO COM QR CODE =================
# Fluxo: cadastro público -> banco -> webhook do n8n -> WhatsApp (Evolution API) com o QR Code
#        -> n8n devolve o status em /api/fretado/n8n/status -> motorista lê o QR no embarque.
# Segredos só no servidor (variáveis de ambiente). O navegador nunca fala com o n8n.

API_RPC_SECRET = os.getenv("API_RPC_SECRET", "")              # o banco guarda só o hash (app.definir_segredo)
N8N_WEBHOOK_URL = os.getenv("N8N_WEBHOOK_URL", "")             # ex.: https://n8n.seudominio.com.br/webhook/fretado-qrcode
N8N_WEBHOOK_SECRET = os.getenv("N8N_WEBHOOK_SECRET", "")       # header X-Webhook-Secret enviado ao n8n
N8N_CALLBACK_SECRET = os.getenv("N8N_CALLBACK_SECRET", "")     # header X-Callback-Secret que o n8n manda de volta
PUBLIC_API_URL = (os.getenv("PUBLIC_API_URL") or FRONT_URLS[0]).rstrip("/")  # base HTTPS pública do QR Code
FRETADO_TIMEOUT_WEBHOOK = float(os.getenv("FRETADO_TIMEOUT_WEBHOOK", "10"))
# Sem N8N_WEBHOOK_URL o sistema funciona no "modo sem WhatsApp": o QR Code aparece na tela
# logo depois do cadastro (e na gestão), e nada é enviado nem marcado como erro.
WHATSAPP_ATIVO = bool(N8N_WEBHOOK_URL and N8N_WEBHOOK_SECRET)

MSG_INSTAVEL = "Sistema instável. Tente de novo em alguns minutos."


def _exigir_config_fretado():
    if len(API_RPC_SECRET) < 32:
        raise HTTPException(503, "Cadastro do fretado não configurado no servidor (API_RPC_SECRET).")


async def rpc_publico(funcao: str, corpo: dict):
    """Chama uma função do banco SEM usuário logado (papel anon, só a chave pública).
    As funções que mexem em dados exigem p_chave = API_RPC_SECRET (o banco confere o hash)."""
    async with httpx.AsyncClient(timeout=15) as client:
        r = await client.post(f"{SUPABASE_URL}/rest/v1/rpc/{funcao}",
                              headers={"apikey": SUPABASE_KEY}, json=corpo)
    if r.status_code in (401, 403):
        # segredo errado ou função sem permissão: é erro de configuração do servidor
        raise HTTPException(503, "Servidor sem permissão no banco. Confira API_RPC_SECRET e a migration.")
    if r.status_code >= 400:
        raise HTTPException(502, MSG_INSTAVEL)
    return r.json() if r.content else None


async def disparar_envio(id_participante: int, publico: bool = False) -> str:
    """Marca o envio como pendente, chama o n8n e, se o n8n falhar, marca como erro.
    O cadastro continua salvo em qualquer caso. Devolve: pendente | erro | aguarde | desligado."""
    if not WHATSAPP_ATIVO:
        return "desligado"
    dados = await rpc_publico("fretado_iniciar_envio", {
        "p_chave": API_RPC_SECRET, "p_id_participante": id_participante, "p_publico": publico,
    })
    if not dados or not dados.get("permitido"):
        return "aguarde"
    erro = await fr.chamar_webhook(N8N_WEBHOOK_URL, N8N_WEBHOOK_SECRET,
                                   fr.montar_payload(dados, PUBLIC_API_URL), FRETADO_TIMEOUT_WEBHOOK)
    if erro:
        await rpc_publico("fretado_marcar_envio", {
            "p_chave": API_RPC_SECRET, "p_id_participante": id_participante, "p_status": "erro", "p_erro": erro,
        })
        return "erro"
    return "pendente"  # o n8n avisa depois se foi "enviado" ou "erro"


class CadastroFretado(BaseModel):
    id_evento: int
    id_rota: int
    id_ponto: int
    nome: str = Field(max_length=200)
    cpf: str = Field(max_length=20)
    telefone: str = Field(max_length=25)
    email: str | None = Field(default=None, max_length=200)
    consentimento: bool = False
    politica_versao: str = Field(default="", max_length=40)
    site: str | None = Field(default=None, max_length=200)  # armadilha para robôs: pessoas não veem este campo


class StatusEnvioN8n(BaseModel):
    participante_id: int
    status: str
    erro: str | None = Field(default=None, max_length=2000)
    id_mensagem: str | None = Field(default=None, max_length=200)


class LeituraQr(BaseModel):
    token: str = Field(max_length=500)
    id_evento: int
    id_rota: int
    sentido: str


class PresencaManual(BaseModel):
    id_participante: int
    id_evento: int
    id_rota: int
    sentido: str


ERROS_CAMPO = {
    "nome": "Digite seu nome completo (nome e sobrenome).",
    "cpf": "CPF inválido. Confira os números.",
    "telefone": "Celular inválido. Use DDD + número, por exemplo (11) 91234-5678.",
    "email": "E-mail inválido. Se não tiver e-mail, deixe em branco.",
    "consentimento": "Para continuar, marque que você concorda com o uso dos seus dados.",
    "id_ponto": "Escolha o ponto de embarque.",
}


@router.get("/fretado/config", tags=["Fretado (público)"])
async def fretado_config():
    """Diz às telas se o QR Code vai pelo WhatsApp ou só aparece na tela (modo sem WhatsApp)."""
    return {"whatsapp": WHATSAPP_ATIVO}


@router.get("/fretado/viagens", tags=["Fretado (público)"])
async def fretado_viagens_publicas():
    """Viagens com cadastro aberto (evento + rota + pontos de embarque). Sem dados pessoais."""
    return await rpc_publico("fretado_viagens_abertas", {})


@router.post("/fretado/cadastro", tags=["Fretado (público)"])
async def fretado_cadastro(dados: CadastroFretado, request: Request):
    _exigir_config_fretado()
    if dados.site:  # robô preencheu o campo escondido
        raise HTTPException(422, "Não foi possível enviar. Atualize a página e tente de novo.")

    erros = fr.validar_cadastro(dados.nome, dados.cpf, dados.telefone, dados.email, dados.consentimento)
    if erros:
        raise HTTPException(422, {"mensagem": "Confira os campos destacados.", "campos": erros})

    ip = fr.ip_do_cliente(request.headers, request.client.host if request.client else None)
    r = await rpc_publico("fretado_cadastrar", {
        "p_chave": API_RPC_SECRET,
        "p_ip_hash": fr.hash_ip(ip, API_RPC_SECRET),
        "p_id_evento": dados.id_evento,
        "p_id_rota": dados.id_rota,
        "p_id_ponto": dados.id_ponto,
        "p_nome": fr.normalizar_nome(dados.nome),
        "p_cpf": fr.so_digitos(dados.cpf),
        "p_telefone": fr.normalizar_celular(dados.telefone),
        "p_email": (dados.email or "").strip().lower() or None,
        "p_consentimento": dados.consentimento,
        "p_politica_versao": dados.politica_versao,
    })
    resultado = (r or {}).get("resultado")

    if resultado == "limite":
        raise HTTPException(429, "Muitas tentativas seguidas. Espere 10 minutos e tente de novo.")
    if resultado == "viagem_indisponivel":
        raise HTTPException(409, "As inscrições para esta viagem estão fechadas.")
    if resultado == "invalido":
        campo = r.get("campo", "")
        raise HTTPException(422, {"mensagem": "Confira os campos destacados.",
                                  "campos": {campo: ERROS_CAMPO.get(campo, "Valor inválido.")}})
    if resultado == "duplicado":
        # Não mostra nenhum dado de quem já está cadastrado. Reenvia para o WhatsApp do 1º cadastro.
        await disparar_envio(r["id_participante"], publico=True)
        return {"status": "ja_cadastrado", "whatsapp": WHATSAPP_ATIVO}
    if resultado != "criado":
        raise HTTPException(502, MSG_INSTAVEL)

    envio = await disparar_envio(r["id_participante"])
    resposta = {"status": "cadastrado", "envio": envio, "primeiro_nome": r["nome"].split(" ")[0]}
    if not WHATSAPP_ATIVO:
        # Modo sem WhatsApp: o QR Code aparece na tela. Só quem acabou de se cadastrar recebe
        # (nunca no cadastro duplicado, senão quem soubesse o CPF pegaria o QR de outra pessoa).
        resposta.update(whatsapp=False, qr_code_url=f"/api/fretado/qr/{r['token']}.png")
    return resposta


@router.get("/fretado/qr/{token}.png", tags=["Fretado (público)"], include_in_schema=False)
async def fretado_qr_png(token: str):
    """Imagem do QR Code que o provedor de WhatsApp baixa. O endereço contém um token
    aleatório de 256 bits, então não dá para adivinhar o de outra pessoa."""
    _exigir_config_fretado()
    token = token.lower()
    if not fr.token_valido(token) or not await rpc_publico("fretado_token_existe",
                                                           {"p_chave": API_RPC_SECRET, "p_token": token}):
        raise HTTPException(404, "QR Code não encontrado.")
    return Response(content=fr.gerar_qr_png(token), media_type="image/png", headers={
        "Cache-Control": "private, max-age=3600",
        "X-Robots-Tag": "noindex, nofollow",
        "Referrer-Policy": "no-referrer",
    })


@router.post("/fretado/n8n/status", tags=["Fretado (n8n)"])
async def fretado_status_n8n(dados: StatusEnvioN8n, request: Request):
    """O n8n informa o resultado do envio. Protegido pelo header X-Callback-Secret."""
    _exigir_config_fretado()
    recebido = request.headers.get("x-callback-secret", "")
    if len(N8N_CALLBACK_SECRET) < 32 or not hmac.compare_digest(recebido, N8N_CALLBACK_SECRET):
        raise HTTPException(401, "Segredo inválido.")
    if dados.status not in ("enviado", "erro"):
        raise HTTPException(422, "Status deve ser 'enviado' ou 'erro'.")
    achou = await rpc_publico("fretado_marcar_envio", {
        "p_chave": API_RPC_SECRET, "p_id_participante": dados.participante_id, "p_status": dados.status,
        "p_erro": dados.erro, "p_id_mensagem": dados.id_mensagem,
    })
    if not achou:
        raise HTTPException(404, "Participante não encontrado.")
    return {"ok": True}


# ---------- Motorista (login + perfil motorista ou admin; o banco confere) ----------

def _sentido(s: str) -> str:
    if s not in ("ida", "volta"):
        raise HTTPException(422, "Sentido deve ser 'ida' ou 'volta'.")
    return s


@router.get("/fretado/motorista/viagens", tags=["Fretado (motorista)"])
async def motorista_viagens(token: str = Depends(pegar_token)):
    return await banco("POST", "rpc/fretado_motorista_viagens", token, corpo={})


@router.post("/fretado/motorista/presenca", tags=["Fretado (motorista)"])
async def motorista_presenca(dados: LeituraQr, token: str = Depends(pegar_token)):
    """Registro atômico no banco: confere token, viagem e permissão do motorista."""
    return await banco("POST", "rpc/fretado_registrar_presenca", token, corpo={
        "p_token": dados.token.strip(), "p_id_evento": dados.id_evento, "p_id_rota": dados.id_rota,
        "p_sentido": _sentido(dados.sentido),
    })


@router.post("/fretado/motorista/presenca-manual", tags=["Fretado (motorista)"])
async def motorista_presenca_manual(dados: PresencaManual, token: str = Depends(pegar_token)):
    return await banco("POST", "rpc/fretado_presenca_manual", token, corpo={
        "p_id_participante": dados.id_participante, "p_id_evento": dados.id_evento,
        "p_id_rota": dados.id_rota, "p_sentido": _sentido(dados.sentido),
    })


@router.get("/fretado/motorista/participantes", tags=["Fretado (motorista)"])
async def motorista_participantes(id_evento: int, id_rota: int, busca: str = "", token: str = Depends(pegar_token)):
    return await banco("POST", "rpc/fretado_buscar_participantes", token, corpo={
        "p_id_evento": id_evento, "p_id_rota": id_rota, "p_busca": busca[:80],
    })


# ---------- Gestão (equipe que pode ver candidatos; o RLS do banco confere) ----------

@router.get("/fretado/gestao/viagens", tags=["Fretado (gestão)"])
async def gestao_viagens(token: str = Depends(pegar_token)):
    viagens = await banco("GET", "eventos_rotas", token, params={
        "select": "id_evento,id_rota,eventos(nome,data_evento,status_eventos(nome)),rotas_fretado(nome,ativa)",
    })
    participantes = await banco("GET", "participantes_fretado", token, params={
        "select": "id_evento,id_rota,envios_mensagem(status),presencas(sentido)",
    })
    resumo: dict = {}
    for p in participantes:
        c = resumo.setdefault((p["id_evento"], p["id_rota"]),
                              {"total": 0, "enviados": 0, "erros": 0, "pendentes": 0, "ida": 0, "volta": 0})
        c["total"] += 1
        st = (p.get("envios_mensagem") or {}).get("status")
        c[{"enviado": "enviados", "erro": "erros"}.get(st, "pendentes")] += 1
        for pr in p.get("presencas") or []:
            c[pr["sentido"]] += 1
    saida = []
    for v in viagens:
        ev, ro = v.get("eventos") or {}, v.get("rotas_fretado") or {}
        saida.append({
            "id_evento": v["id_evento"], "id_rota": v["id_rota"],
            "evento": ev.get("nome"), "data_evento": ev.get("data_evento"),
            "status_evento": (ev.get("status_eventos") or {}).get("nome"),
            "rota": ro.get("nome"), "rota_ativa": ro.get("ativa"),
            **resumo.get((v["id_evento"], v["id_rota"]),
                         {"total": 0, "enviados": 0, "erros": 0, "pendentes": 0, "ida": 0, "volta": 0}),
        })
    return sorted(saida, key=lambda x: (x["data_evento"] or "", x["evento"] or "", x["rota"] or ""), reverse=True)


@router.get("/fretado/gestao/participantes", tags=["Fretado (gestão)"])
async def gestao_participantes(id_evento: int, id_rota: int, token: str = Depends(pegar_token)):
    linhas = await banco("GET", "participantes_fretado", token, params={
        "select": "id_participante,nome,cpf,telefone,email,criado_em,consentimento_em,token,"
                  "pontos_embarque(nome),envios_mensagem(status,tentativas,ultimo_erro,enviado_em,atualizado_em),"
                  "presencas(sentido,registrado_em,metodo)",
        "id_evento": f"eq.{id_evento}", "id_rota": f"eq.{id_rota}", "order": "nome",
    })
    for p in linhas:
        p["ponto"] = (p.pop("pontos_embarque", None) or {}).get("nome")
        p["envio"] = p.pop("envios_mensagem", None) or {"status": "pendente", "tentativas": 0}
        pres = {x["sentido"]: x for x in p.pop("presencas", None) or []}
        p["ida_em"] = (pres.get("ida") or {}).get("registrado_em")
        p["volta_em"] = (pres.get("volta") or {}).get("registrado_em")
        p["qr_code_url"] = f"/api/fretado/qr/{p.pop('token')}.png"
    return linhas


async def _participante_visivel(id_participante: int, token: str):
    """Só reenvia quem o usuário logado pode ver (RLS: pode_ver_candidatos)."""
    achou = await banco("GET", "participantes_fretado", token, params={
        "select": "id_participante,id_evento,id_rota,envios_mensagem(status)", "id_participante": f"eq.{id_participante}",
    })
    if not achou:
        raise HTTPException(404, "Participante não encontrado ou sem permissão.")
    return achou[0]


@router.post("/fretado/gestao/participantes/{id_participante}/reenviar", tags=["Fretado (gestão)"])
async def gestao_reenviar(id_participante: int, token: str = Depends(pegar_token)):
    _exigir_config_fretado()
    await _participante_visivel(id_participante, token)
    if not WHATSAPP_ATIVO:
        raise HTTPException(409, "O envio pelo WhatsApp não está configurado. Use o botão do QR Code para mostrar ou baixar a imagem.")
    envio = await disparar_envio(id_participante)
    if envio == "erro":
        raise HTTPException(502, "O n8n não respondeu. O envio ficou como 'erro'; tente de novo mais tarde.")
    return {"ok": True, "envio": envio}


@router.post("/fretado/gestao/reenviar-erros", tags=["Fretado (gestão)"])
async def gestao_reenviar_erros(id_evento: int, id_rota: int, token: str = Depends(pegar_token)):
    """Reenvia (até 50 por vez) os participantes da viagem cujo envio está como 'erro'."""
    _exigir_config_fretado()
    if not WHATSAPP_ATIVO:
        raise HTTPException(409, "O envio pelo WhatsApp não está configurado.")
    linhas = await banco("GET", "participantes_fretado", token, params={
        "select": "id_participante,envios_mensagem!inner(status)",
        "id_evento": f"eq.{id_evento}", "id_rota": f"eq.{id_rota}",
        "envios_mensagem.status": "eq.erro", "limit": "50",
    })
    resultado = {"pendente": 0, "erro": 0, "aguarde": 0}
    for p in linhas:
        resultado[await disparar_envio(p["id_participante"])] += 1
        if resultado["erro"] and not resultado["pendente"]:
            break  # o n8n está fora do ar: não adianta insistir nos próximos
    return {"tentados": sum(resultado.values()), **resultado}


app.include_router(router)


# ================= SERVIR O FRONT-END (dist/) =================

if (DIST_DIR / "assets").exists():
    app.mount("/assets", StaticFiles(directory=DIST_DIR / "assets"), name="assets")


@app.get("/{full_path:path}", include_in_schema=False)
async def serve_spa(full_path: str) -> FileResponse:
    if full_path.startswith("api/"):
        raise HTTPException(404, "Endpoint não encontrado.")
    target = DIST_DIR / full_path
    if full_path and target.is_file():
        return FileResponse(target)
    index_file = DIST_DIR / "index.html"
    if not index_file.exists():
        raise HTTPException(404, "Build do front-end não encontrado. Execute 'npm run build' primeiro.")
    return FileResponse(index_file)
