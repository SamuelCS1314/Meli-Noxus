"""Testes rápidos dos ajudantes do fretado (sem banco). Rodar: pytest tests/test_fretado_unit.py"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "api"))
import _fretado as fr  # noqa: E402


def test_cpf():
    assert fr.cpf_valido("529.982.247-25")
    assert fr.cpf_valido("52998224725")
    assert not fr.cpf_valido("529.982.247-24")
    assert not fr.cpf_valido("111.111.111-11")
    assert not fr.cpf_valido("123")


def test_celular():
    assert fr.normalizar_celular("(11) 98765-4321") == "+5511987654321"
    assert fr.normalizar_celular("+55 21 99876-5432") == "+5521998765432"
    assert fr.normalizar_celular("5511987654321") == "+5511987654321"
    assert fr.normalizar_celular("(11) 3456-7890") is None      # fixo
    assert fr.normalizar_celular("(11) 88765-4321") is None     # não começa com 9
    assert fr.normalizar_celular("(01) 98765-4321") is None     # DDD inválido


def test_validar_cadastro():
    assert fr.validar_cadastro("Maria Silva", "529.982.247-25", "11987654321", "", True) == {}
    erros = fr.validar_cadastro("Ana", "1", "1", "x@", False)
    assert set(erros) == {"nome", "cpf", "telefone", "email", "consentimento"}


def test_qr_contem_so_o_token():
    tok = "a" * 64
    png = fr.gerar_qr_png(tok)
    assert png[:8] == b"\x89PNG\r\n\x1a\n"
    payload = fr.montar_payload({"id_participante": 7, "nome": "Maria Silva", "telefone": "+5511987654321",
                                 "email": None, "viagem": "Evento X", "token": tok}, "https://site.com/")
    assert payload == {"evento": "cadastro_confirmado", "participante_id": "7", "nome": "Maria Silva",
                       "telefone": "+5511987654321", "email": "", "viagem": "Evento X",
                       "qr_code_url": f"https://site.com/api/fretado/qr/{tok}.png"}


def test_token_e_ip():
    assert fr.token_valido("0" * 64) and not fr.token_valido("G" * 64) and not fr.token_valido("abc")
    assert fr.hash_ip("1.2.3.4", "k" * 32) != "1.2.3.4" and len(fr.hash_ip("1.2.3.4", "k" * 32)) == 64
    assert fr.ip_do_cliente({"x-forwarded-for": "9.9.9.9, 10.0.0.1"}, "127.0.0.1") == "9.9.9.9"
