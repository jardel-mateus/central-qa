"""Inicialização recomendada para produção local/rede.
Use waitress em vez do servidor debug do Flask.
"""
import os
from waitress import serve
from app import app

host = os.environ.get("CENTRAL_QA_HOST", "0.0.0.0")
port = int(os.environ.get("CENTRAL_QA_PORT", "8080"))
threads = int(os.environ.get("CENTRAL_QA_THREADS", "8"))

print(f"Central QA iniciado em http://{host}:{port}")
serve(app, host=host, port=port, threads=threads)
