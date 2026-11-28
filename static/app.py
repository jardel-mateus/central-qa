from flask import Flask, render_template, jsonify, request, redirect, url_for
import sqlite3, os, json, random
import pandas as pd
from datetime import datetime

app = Flask(__name__)

# ======== CONFIGURAÇÕES INICIAIS ========
DB_PATH = "qa.db"
PLANILHA_PATH = os.path.join("data", "Planejamento de Demandas para Testes.xlsx")
LOG_DB = "qa_logs.db"

os.makedirs("data", exist_ok=True)

# ======== FUNÇÕES BASE ========

def conectar_banco():
    conn = sqlite3.connect(DB_PATH)
    cur = conn.cursor()
    cur.execute("""
        CREATE TABLE IF NOT EXISTS projetos (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            nome TEXT,
            tipo TEXT,
            status TEXT,
            aprovados INTEGER,
            falhas INTEGER,
            reteste INTEGER,
            nao_testados INTEGER,
            responsavel TEXT,
            observacoes TEXT
        )
    """)
    conn.commit()
    return conn, cur

def registrar_log(acao, detalhe):
    conn = sqlite3.connect(LOG_DB)
    cur = conn.cursor()
    cur.execute("""
        CREATE TABLE IF NOT EXISTS logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            data TEXT,
            acao TEXT,
            detalhe TEXT
        )
    """)
    cur.execute("INSERT INTO logs (data, acao, detalhe) VALUES (?, ?, ?)",
                (datetime.now().strftime("%Y-%m-%d %H:%M:%S"), acao, detalhe))
    conn.commit()
    conn.close()


# ======== IMPORTAR PLANILHA ========

@app.route("/importar_planilha")
def importar_planilha():
    try:
        if not os.path.exists(PLANILHA_PATH):
            return jsonify({"erro": f"⚠️ Planilha não encontrada em {PLANILHA_PATH}"})
        
        df = pd.read_excel(PLANILHA_PATH)
        df.fillna("", inplace=True)

        conn, cur = conectar_banco()
        cur.execute("DELETE FROM projetos")

        for _, row in df.iterrows():
            nome = str(row.get("Demanda", "")).strip()
            resp = str(row.get("Responsável", "")).strip()
            obs = str(row.get("Observações", "")).strip()
            status = str(row.get("Status", "")).strip() or "Em andamento"

            cur.execute("""
                INSERT INTO projetos (nome, tipo, status, aprovados, falhas, reteste, nao_testados, responsavel, observacoes)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, (nome, "Funcional", status, 0, 0, 0, 0, resp, obs))

        conn.commit()
        conn.close()
        registrar_log("IMPORTAÇÃO", f"{len(df)} registros importados da planilha")
        return jsonify({"ok": True, "msg": f"{len(df)} demandas importadas com sucesso."})
    except Exception as e:
        return jsonify({"erro": str(e)})


# ======== DASHBOARD ========

@app.route("/")
def home():
    return redirect("/dashboard")

@app.route("/dashboard")
def dashboard():
    conn, cur = conectar_banco()
    cur.execute("SELECT nome, status, responsavel, aprovados, falhas, reteste, nao_testados FROM projetos")
    projetos = cur.fetchall()
    conn.close()

    total = len(projetos)
    concluidos = len([p for p in projetos if "concluído" in p[1].lower()])
    andamento = total - concluidos

    status_data = {
        "total": total,
        "concluidos": concluidos,
        "andamento": andamento
    }

    return render_template("dashboard.html", projetos=projetos, status_data=status_data)


# ======== PLANNER (KANBAN) ========

@app.route("/planner")
def planner():
    conn, cur = conectar_banco()
    cur.execute("SELECT * FROM projetos ORDER BY id DESC")
    projetos = cur.fetchall()
    conn.close()

    # Divide automaticamente pelos status conhecidos
    colunas = {
        "Backlog": [],
        "Mapeamento": [],
        "Execução": [],
        "Bugs": [],
        "Concluído": []
    }

    for p in projetos:
        status = str(p[3]).lower()
        if "backlog" in status:
            colunas["Backlog"].append(p)
        elif "mapeamento" in status:
            colunas["Mapeamento"].append(p)
        elif "execução" in status or "andamento" in status:
            colunas["Execução"].append(p)
        elif "bug" in status or "erro" in status:
            colunas["Bugs"].append(p)
        elif "concluído" in status:
            colunas["Concluído"].append(p)
        else:
            colunas["Execução"].append(p)

    return render_template("planner.html", colunas=colunas)


# ======== LOGS ========

@app.route("/logs")
def logs():
    conn = sqlite3.connect(LOG_DB)
    cur = conn.cursor()
    cur.execute("""
        CREATE TABLE IF NOT EXISTS logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            data TEXT,
            acao TEXT,
            detalhe TEXT
        )
    """)
    cur.execute("SELECT * FROM logs ORDER BY id DESC LIMIT 100")
    logs = cur.fetchall()
    conn.close()
    return render_template("logs.html", logs=logs)


# ======== IA GERAR CASOS ========

@app.route("/api/ia_gerar_casos", methods=["POST"])
def ia_gerar_casos():
    data = request.get_json()
    descricao = data.get("descricao", "")
    registrar_log("IA_GERAR_CASOS", descricao)

    locais = [
        "Verificar login com credenciais válidas e inválidas.",
        "Validar fluxo de cadastro e mensagens de erro.",
        "Testar filtros, exportação e paginação.",
        "Confirmar consistência de dados e responsividade."
    ]
    resposta_local = {"modo": "local", "resposta": random.sample(locais, 3)}

    try:
        import openai
        key_path = "config.json"
        api_key = os.getenv("OPENAI_API_KEY", "")
        if not api_key and os.path.exists(key_path):
            with open(key_path, "r", encoding="utf-8") as f:
                data = json.load(f)
                api_key = data.get("openai_api_key", "")

        if api_key:
            openai.api_key = api_key
            prompt = f"Gere 5 casos de teste bem detalhados sobre: {descricao}"
            completion = openai.ChatCompletion.create(
                model="gpt-4o-mini",
                messages=[{"role": "user", "content": prompt}]
            )
            resposta = completion.choices[0].message["content"]
            return jsonify({"modo": "online", "resposta": resposta})
        else:
            return jsonify(resposta_local)
    except Exception as e:
        return jsonify({"erro": str(e), "resposta": resposta_local})


# ======== RODAR APP ========
# ======== TELAS ANTIGAS RECONSTRUÍDAS ========

@app.route("/alocacao")
def alocacao():
    return render_template("alocacao.html")

@app.route("/roi")
def roi():
    return render_template("roi.html")

@app.route("/relatorios")
def relatorios():
    return render_template("relatorios.html")

@app.route("/config")
def config():
    return render_template("config.html")

@app.route("/ia")
def ia():
    return render_template("ia.html")

@app.route("/ia_assistant")
def ia_assistant():
    return render_template("ia_assistant.html")

@app.route("/ia_casos")
def ia_casos():
    return render_template("ia_center_v2.html")

@app.route("/ia_center")
def ia_center():
    return render_template("ia_center_v2.html")

if __name__ == "__main__":
    conectar_banco()
    print("🚀 CENTRAL QA v10 — Dashboard e Planner rodando em http://127.0.0.1:5080")
    app.run(debug=True, port=5080)
