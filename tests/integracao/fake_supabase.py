"""Imitação mínima do Supabase para testes locais: /auth/v1/token e /rest/v1 (PostgREST)."""
import subprocess, time
import httpx, jwt
from fastapi import FastAPI, Request, Response
from fastapi.responses import JSONResponse

SEGREDO = "segredo-jwt-local-de-teste-com-32-caracteres-ou-mais"
PGRST = "http://127.0.0.1:3000"
app = FastAPI()

def emitir(uid, email):
    exp = int(time.time()) + 3600
    tok = jwt.encode({"sub": uid, "role": "authenticated", "email": email, "exp": exp}, SEGREDO, algorithm="HS256")
    return {"access_token": tok, "refresh_token": f"rt:{uid}:{email}", "expires_at": exp, "user": {"id": uid, "email": email}}

def buscar_usuario(email):
    out = subprocess.run(["psql", "-h", "/tmp", "-p", "54329", "-U", "postgres", "-d", "tahub", "-tAc",
                          "select id from auth.users where email = '%s'" % email.replace("'", "")], capture_output=True, text=True)
    return out.stdout.strip() or None

@app.post("/auth/v1/token")
async def token(request: Request, grant_type: str):
    d = await request.json()
    if grant_type == "password":
        uid = buscar_usuario(d.get("email", ""))
        if not uid or d.get("password") != "senha123":
            return JSONResponse({"error_description": "Invalid login credentials"}, 400)
        return emitir(uid, d["email"])
    _, uid, email = d.get("refresh_token", "x:x:x").split(":", 2)
    return emitir(uid, email)

ANON = jwt.encode({"role": "anon"}, SEGREDO, algorithm="HS256")

@app.api_route("/rest/v1/{caminho:path}", methods=["GET", "POST", "PATCH", "DELETE", "HEAD"])
async def rest(caminho: str, request: Request):
    auth = request.headers.get("authorization") or f"Bearer {ANON}"
    headers = {"Authorization": auth, "Content-Type": "application/json"}
    for h in ("prefer", "accept"):
        if h in request.headers:
            headers[h] = request.headers[h]
    async with httpx.AsyncClient() as c:
        r = await c.request(request.method, f"{PGRST}/{caminho}", params=request.query_params,
                            content=await request.body(), headers=headers)
    extra = {k: v for k, v in r.headers.items() if k.lower() in ("content-range",)}
    return Response(r.content, r.status_code, headers=extra, media_type=r.headers.get("content-type"))
