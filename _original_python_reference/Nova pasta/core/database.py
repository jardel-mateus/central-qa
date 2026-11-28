# -*- coding: utf-8 -*-

import sqlite3, os

DB_PATH = "data/qa.db"

def conectar():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn

def init_db():
    os.makedirs("data", exist_ok=True)
    conn = conectar()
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
        observacoes TEXT,
        data_atualizacao TEXT
    )
    """)
    conn.commit()
    conn.close()

def listar_projetos():
    conn = conectar()
    cur = conn.cursor()
    cur.execute("SELECT * FROM projetos")
    data = [dict(r) for r in cur.fetchall()]
    conn.close()
    return data

def atualizar_projeto(id, campo, valor):
    conn = conectar()
    cur = conn.cursor()
    cur.execute(f"UPDATE projetos SET {campo}=? WHERE id=?", (valor, id))
    conn.commit()
    conn.close()
def inicializar_tabelas_extras():
    con = sqlite3.connect("data/central.db")
    cur = con.cursor()
    cur.execute("""
        CREATE TABLE IF NOT EXISTS historico_roi (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            projeto TEXT,
            valor_ev_bugs REAL,
            custo_testes REAL,
            roi REAL,
            data TEXT
        )
    """)
    cur.execute("""
        CREATE TABLE IF NOT EXISTS casos_gerados (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            projeto TEXT,
            prompt TEXT,
            caso TEXT,
            data TEXT
        )
    """)
    con.commit()
    con.close()

inicializar_tabelas_extras()
