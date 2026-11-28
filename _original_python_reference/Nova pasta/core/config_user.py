# -*- coding: utf-8 -*-

import json, os

CONFIG_PATH = "data/config_user.json"

def carregar_config():
    if os.path.exists(CONFIG_PATH):
        with open(CONFIG_PATH, "r", encoding="utf-8") as f:
            return json.load(f)
    return {"modo_ia": "online", "chave_api": "", "tema": "dark"}

def salvar_config(cfg):
    os.makedirs("data", exist_ok=True)
    with open(CONFIG_PATH, "w", encoding="utf-8") as f:
        json.dump(cfg, f, indent=2, ensure_ascii=False)
