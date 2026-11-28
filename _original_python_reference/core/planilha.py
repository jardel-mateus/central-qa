# -*- coding: utf-8 -*-

import pandas as pd, os
from datetime import datetime
from core.database import conectar

PLANILHA_PATH = "data/Planejamento de Demandas para Testes.xlsx"

def importar_planilha():
    if not os.path.exists(PLANILHA_PATH):
        print(f"?? Planilha não encontrada: {PLANILHA_PATH}")
        return
    df = pd.read_excel(PLANILHA_PATH)
    conn = conectar()
    cur = conn.cursor()
    cur.execute("DELETE FROM projetos")
    for _, r in df.iterrows():
        cur.execute("""
        INSERT INTO projetos (nome, tipo, status, aprovados, falhas, reteste, nao_testados, responsavel, observacoes, data_atualizacao)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, (
            str(r.get("Demanda", "")),
            "Funcional",
            str(r.get("Status", "Planejado")),
            int(r.get("Aprovados", 0)),
            int(r.get("Falhas", 0)),
            int(r.get("Reteste", 0)),
            int(r.get("Não Testados", 0)),
            str(r.get("Responsável", "")),
            str(r.get("Observações", "")),
            datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        ))
    conn.commit()
    conn.close()
    print("? Planilha importada com sucesso!")
