# ================================================================
#  STARA - DASHBOARD API
#  Integração isolada para Overview / Cronograma / Projetos / Equipe
#  NÃO alterar o app.py original
#  Autor: Jardel Mateus Dias de Oliveira
# ================================================================

from flask import Blueprint, jsonify, request
import sqlite3
from datetime import datetime

dashboard_api = Blueprint("dashboard_api", __name__)

# ---------------------------------------------------------------
# FUNÇÃO INTERNA PARA ACESSAR O BANCO CENTRALQA.DB
# ---------------------------------------------------------------
def db():
    conn = sqlite3.connect("data/centralqa.db")
    conn.row_factory = sqlite3.Row
    return conn

# ================================================================
# 🔶 1) API — LISTAR PLANNER (base de tudo)
# ================================================================
@dashboard_api.get("/dashboard/planner")
def get_planner():
    conn = db()
    cur = conn.cursor()

    cur.execute("""
        SELECT 
            id,
            demanda,
            responsavel,
            tipo,
            status,
            progresso,
            data_inicial,
            data_final,
            pai_id,
            prioridade
        FROM planner
        ORDER BY prioridade ASC, id ASC
    """)

    rows = cur.fetchall()
    conn.close()

    planner = [dict(r) for r in rows]
    return jsonify(planner)

# ================================================================
# 🔶 2) API — SALVAR / CRIAR ITEM
# ================================================================
@dashboard_api.post("/dashboard/planner/save")
def save_planner():
    data = request.json

    conn = db()
    cur = conn.cursor()

    cur.execute("""
        INSERT INTO planner (
            demanda, responsavel, tipo, status,
            progresso, data_inicial, data_final, pai_id, prioridade
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    """, (
        data.get("demanda"),
        data.get("responsavel"),
        data.get("tipo"),
        data.get("status"),
        data.get("progresso", 0),
        data.get("data_inicial"),
        data.get("data_final"),
        data.get("pai_id"),
        data.get("prioridade", 999)
    ))

    conn.commit()
    conn.close()
    return jsonify({"ok": True})

# ================================================================
# 🔶 3) API — EDITAR ITEM
# ================================================================
@dashboard_api.post("/dashboard/planner/update/<int:item_id>")
def update_planner(item_id):
    data = request.json

    conn = db()
    cur = conn.cursor()

    cur.execute("""
        UPDATE planner
        SET demanda=?, responsavel=?, tipo=?, status=?, progresso=?,
            data_inicial=?, data_final=?, pai_id=?, prioridade=?
        WHERE id=?
    """, (
        data.get("demanda"),
        data.get("responsavel"),
        data.get("tipo"),
        data.get("status"),
        data.get("progresso", 0),
        data.get("data_inicial"),
        data.get("data_final"),
        data.get("pai_id"),
        data.get("prioridade", 999),
        item_id
    ))

    conn.commit()
    conn.close()
    return jsonify({"ok": True})

# ================================================================
# 🔶 4) API — REMOVER
# ================================================================
@dashboard_api.delete("/dashboard/planner/delete/<int:item_id>")
def delete_planner(item_id):
    conn = db()
    cur = conn.cursor()

    cur.execute("DELETE FROM planner WHERE id=?", (item_id,))

    conn.commit()
    conn.close()
    return jsonify({"ok": True})

# ================================================================
# 🔶 5) API — KPIs / OVERVIEW
# ================================================================
@dashboard_api.get("/dashboard/kpis")
def get_kpis():
    conn = db()
    cur = conn.cursor()

    cur.execute("SELECT COUNT(*) FROM planner")
    total = cur.fetchone()[0]

    cur.execute("SELECT COUNT(*) FROM planner WHERE status='Concluído'")
    concluidas = cur.fetchone()[0]

    cur.execute("SELECT COUNT(*) FROM planner WHERE status='Execução'")
    execucao = cur.fetchone()[0]

    cur.execute("""
        SELECT COUNT(*)
        FROM planner
        WHERE status!='Concluído' AND data_final < DATE('now')
    """)
    atrasadas = cur.fetchone()[0]

    cur.execute("SELECT COUNT(*) FROM planner WHERE tipo='Bug'")
    bugs = cur.fetchone()[0]

    sla = round((concluidas / total * 100), 1) if total > 0 else 0

    conn.close()

    return jsonify({
        "total": total,
        "concluidas": concluidas,
        "execucao": execucao,
        "atrasadas": atrasadas,
        "bugs": bugs,
        "sla": sla
    })

# ================================================================
# 🔶 6) API — CRONOGRAMA (HIERARQUIA PRONTA PARA O FRONT)
# ================================================================
@dashboard_api.get("/dashboard/cronograma")
def api_cronograma():
    conn = db()
    cur = conn.cursor()

    cur.execute("""
        SELECT *
        FROM planner
        ORDER BY pai_id ASC, prioridade ASC
    """)

    rows = [dict(x) for x in cur.fetchall()]
    conn.close()

    return jsonify(rows)

# ================================================================
# 🔶 7) API — EQUIPE
# ================================================================
@dashboard_api.get("/dashboard/equipe")
def equipe_carga():
    conn = db()
    cur = conn.cursor()

    cur.execute("""
        SELECT responsavel,
               COUNT(*) AS total,
               SUM(CASE WHEN status='Execução' THEN 1 ELSE 0 END) AS execucao
        FROM planner
        GROUP BY responsavel
    """)

    items = [dict(x) for x in cur.fetchall()]
    conn.close()
    return jsonify(items)
