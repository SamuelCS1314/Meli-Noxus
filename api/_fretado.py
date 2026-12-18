"""
Ajudantes do fretado com QR Code (validações, QR Code em PNG e chamada ao webhook do n8n).

O nome começa com "_" de propósito: na Vercel, arquivos em api/ que começam com "_"
não viram uma função separada; eles só são importados por api/index.py.
Aqui não há acesso ao banco: as rotas ficam em api/index.py.
"""

import hashlib
import hmac
import io
import re

import httpx
import segno

TOKEN_RE = re.compile(r"^[0-9a-f]{64}$")
EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]{2,}$")


def so_digitos(texto: str | None) -> str:
    return re.sub(r"\D", "", texto or "")


def cpf_valido(cpf: str | None) -> bool:
    """Confere os dois dígitos verificadores do CPF."""
    d = so_digitos(cpf)
    if len(d) != 11 or d == d[0] * 11:
        return False
    for tamanho in (9, 10):
        soma = sum(int(d[i]) * (tamanho + 1 - i) for i in range(tamanho))
        dv = (soma * 10) % 11 % 10
        if dv != int(d[tamanho]):
            return False
    return True


def normalizar_celular(texto: str | None) -> str | None:
    """Aceita "(11) 99999-9999", "11999999999", "+55 11 99999-9999"...
    Devolve "+5511999999999" ou None se não for um celular brasileiro válido."""
    d = so_digitos(texto)
    if len(d) == 13 and d.startswith("55"):
        d = d[2:]
    if len(d) != 11:
        return None
    ddd, numero = d[:2], d[2:]
    if ddd[0] == "0" or ddd[1] == "0" or numero[0] != "9":
        return None
    return f"+55{d}"


def normalizar_nome(texto: str | None) -> str:
    return re.sub(r"\s+", " ", (texto or "").strip())


def validar_cadastro(nome: str, cpf: str, telefone: str, email: str | None, consentimento: bool) -> dict[str, str]:
    """Devolve {campo: mensagem} com os erros encontrados (vazio = tudo certo)."""
    erros: dict[str, str] = {}
    n = normalizar_nome(nome)
    if len(n) < 5 or " " not in n:
        erros["nome"] = "Digite seu nome completo (nome e sobrenome)."
    elif len(n) > 160:
        erros["nome"] = "O nome está muito grande."
    if not cpf_valido(cpf):
        erros["cpf"] = "CPF inválido. Confira os números."
    if not normalizar_celular(telefone):
        erros["telefone"] = "Celular inválido. Use DDD + número, por exemplo (11) 91234-5678."
    e = (email or "").strip()
    if e and (len(e) > 160 or not EMAIL_RE.match(e)):
        erros["email"] = "E-mail inválido. Se não tiver e-mail, deixe em branco."
    if consentimento is not True:
        erros["consentimento"] = "Para continuar, marque que você concorda com o uso dos seus dados."
    return erros


def hash_ip(ip: str, chave: str) -> str:
    """O IP não é guardado: só um HMAC dele (serve apenas para o limite de tentativas)."""
    return hmac.new(chave.encode(), (ip or "sem-ip").encode(), hashlib.sha256).hexdigest()


def ip_do_cliente(headers, host_cliente: str | None) -> str:
    """Na Vercel o IP real vem em x-forwarded-for (primeiro da lista)."""
    encaminhado = headers.get("x-forwarded-for") or headers.get("x-real-ip") or ""
    return encaminhado.split(",")[0].strip() or (host_cliente or "")


def token_valido(token: str | None) -> bool:
    return bool(token) and bool(TOKEN_RE.match(token))


def gerar_qr_png(token: str) -> bytes:
    """QR Code com APENAS o token (sem nome, telefone ou CPF)."""
    qr = segno.make(token, error="m", micro=False)
    buf = io.BytesIO()
    qr.save(buf, kind="png", scale=12, border=4, dark="#000000", light="#FFFFFF")
    return buf.getvalue()


def montar_payload(dados: dict, base_publica: str) -> dict:
    """Payload enviado ao webhook do n8n (modelo combinado)."""
    return {
        "evento": "cadastro_confirmado",
        "participante_id": str(dados["id_participante"]),
        "nome": dados["nome"],
        "telefone": dados["telefone"],
        "email": dados.get("email") or "",
        "viagem": dados.get("viagem") or "",
        "qr_code_url": f"{base_publica.rstrip('/')}/api/fretado/qr/{dados['token']}.png",
    }


async def chamar_webhook(url: str, segredo: str, payload: dict, timeout: float = 10.0) -> str | None:
    """Chama o webhook do n8n. Devolve None se deu certo, ou a mensagem de erro."""
    if not url or not segredo:
        return "Webhook do n8n não configurado (N8N_WEBHOOK_URL / N8N_WEBHOOK_SECRET)."
    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            r = await client.post(url, json=payload, headers={"X-Webhook-Secret": segredo})
    except httpx.TimeoutException:
        return "n8n não respondeu a tempo."
    except httpx.HTTPError as exc:
        return f"n8n fora do ar ({exc.__class__.__name__})."
    if r.status_code >= 300:
        return f"n8n respondeu com erro HTTP {r.status_code}."
    return None
