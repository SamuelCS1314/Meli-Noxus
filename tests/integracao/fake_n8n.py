"""n8n de mentira para testes: confere o header X-Webhook-Secret e guarda os payloads recebidos."""
from fastapi import FastAPI, Request, HTTPException

SEGREDO = "segredo-webhook-local-de-teste-com-mais-de-32-caracteres"
app = FastAPI()
recebidos: list[dict] = []


@app.post("/webhook/fretado-qrcode")
async def webhook(request: Request):
    if request.headers.get("x-webhook-secret") != SEGREDO:
        raise HTTPException(403, "segredo inválido")
    recebidos.append(await request.json())
    return {"recebido": True}


@app.get("/_recebidos")
async def listar():
    return recebidos
