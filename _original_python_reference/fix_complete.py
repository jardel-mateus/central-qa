import sqlite3
import os
import json

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(BASE_DIR, "data")
os.makedirs(DATA_DIR, exist_ok=True)

DB_IA = os.path.join(DATA_DIR, "ia_center.db")

print("🔧 Configurando sistema completo...")

# ============================================
# 1. CRIAR CONFIG.JSON
# ============================================
config = {
    "provider": "lmstudio",
    "model": "llama-3.1-8b-instruct",
    "temp": 0.7,
    "max_tokens": 2000,
    "endpoint": "http://localhost:1234",
    "system_prompt": "Você é um assistente avançado de QA.",
    "openai_key": ""
}

with open("config.json", "w") as f:
    json.dump(config, f, indent=2)
print("✅ config.json criado")

# ============================================
# 2. RECRIAR BANCO DE DADOS COMPLETO
# ============================================
if os.path.exists(DB_IA):
    os.remove(DB_IA)
    print("🗑️  Banco antigo removido")

conn = sqlite3.connect(DB_IA)
cur = conn.cursor()

# Tabela de chats
cur.execute("""
    CREATE TABLE IF NOT EXISTS chats (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT,
        is_archived INTEGER DEFAULT 0,
        tags TEXT,
        summary TEXT
    )
""")

# Tabela de mensagens
cur.execute("""
    CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        chat_id INTEGER NOT NULL,
        role TEXT NOT NULL,
        text TEXT NOT NULL,
        created_at TEXT NOT NULL,
        tokens INTEGER DEFAULT 0,
        model TEXT,
        temperature REAL,
        FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE
    )
""")

# Tabela de anexos
cur.execute("""
    CREATE TABLE IF NOT EXISTS anexos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        chat_id INTEGER NOT NULL,
        filename TEXT NOT NULL,
        mime TEXT,
        size INTEGER,
        content_base64 TEXT,
        extracted TEXT,
        summary TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE
    )
""")

# Tabela de prompts salvos
cur.execute("""
    CREATE TABLE IF NOT EXISTS prompts_salvos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        titulo TEXT NOT NULL,
        conteudo TEXT NOT NULL,
        categoria TEXT,
        tags TEXT,
        created_at TEXT NOT NULL
    )
""")

conn.commit()
conn.close()

print("✅ Banco de dados criado com todas as colunas")

# ============================================
# 3. CRIAR SCRIPT DE INICIALIZAÇÃO
# ============================================
start_script = """@echo off
title IA Center - Inicializacao
color 0A

echo ========================================
echo  INICIANDO IA CENTER
echo ========================================
echo.
echo Verificando LM Studio...
echo.
echo IMPORTANTE:
echo 1. Abra o LM Studio
echo 2. Va em "Local Server"
echo 3. Clique em "Start Server"
echo 4. Aguarde aparecer "Server running"
echo.
pause
echo.
echo Iniciando aplicacao...
python app.py
pause
"""

with open("start.bat", "w") as f:
    f.write(start_script)

print("✅ start.bat criado")

print("\n" + "="*50)
print("✅ SISTEMA CONFIGURADO COM SUCESSO!")
print("="*50)
print("\nPRÓXIMOS PASSOS:")
print("\n1. BAIXE O LM STUDIO:")
print("   https://lmstudio.ai/")
print("\n2. NO LM STUDIO:")
print("   - Busque: llama-3.1-8b-instruct")
print("   - Clique em Download")
print("   - Aguarde terminar")
print("\n3. INICIE O SERVIDOR:")
print("   - Va em 'Local Server' (icone)")
print("   - Selecione o modelo")
print("   - Clique 'Start Server'")
print("\n4. EXECUTE:")
print("   start.bat")
print("\nOU execute diretamente:")
print("   python app.py")
print("\n5. ACESSE:")
print("   http://localhost:5080/ia_center")
print("\n" + "="*50)