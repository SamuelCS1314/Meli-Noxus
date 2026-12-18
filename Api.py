# Ponto de entrada local: uvicorn Api:app --reload --port 8000
# O código da API fica em api/index.py (é o mesmo arquivo que a Vercel publica como função).
from api.index import app  # noqa: F401
