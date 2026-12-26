"""Copia os dados (pasta dados/) e o modelo treinado (pasta modelo/) para o app web/APK.

Gera web/dados.js e, se existir modelo/mlp_geomaker.json, web/modelo.js.
Rode sempre que editar os JSON ou treinar um novo modelo:

    python ferramentas/sincronizar_web.py
"""
import json
import pathlib

RAIZ = pathlib.Path(__file__).resolve().parents[1]
DADOS, WEB = RAIZ / "dados", RAIZ / "web"


def ler(nome):
    """Lê um arquivo JSON da pasta dados/."""
    return json.loads((DADOS / nome).read_text(encoding="utf-8"))


def main():
    """Gera web/dados.js (dados do app) e web/modelo.js (modelo treinado, se houver)."""
    solos, biomas = ler("solos_sibcs.json"), ler("biomas_ibge.json")
    pacote = {
        "autor": ler("autor.json"),
        "fichas": ler("munsell_fichas.json"),
        "classes": solos["classes"],
        "perfil_textural": solos["perfil_textural"],
        "perguntas": solos["perguntas"],
        "referencia": ler("referencia_solos.json"),
        "modelo_solos": ler("modelo_solos.json"),
        "calibracao": ler("calibracao.json"),
        "conformal": ler("conformal.json"),
        "culturas": ler("culturas.json")["culturas"],
        "biomas": biomas["biomas"],
        "fonte_biomas": biomas["fonte"],
        "territorio": ler("territorio.json"),
        "geociencias": ler("geociencias.json"),
        "agro": ler("agro.json"),
        "bases_agro": ler("bases_agro.json"),
        "agua": ler("agua.json"),
        "ajuste_et0": ler("ajuste_et0.json"),
        "imovel": ler("imovel.json"),
        "cruzamentos": ler("cruzamentos.json"),
        "hortalicas": ler("hortalicas.json"),
        "provas": ler("provas.json"),
        "programas": ler("programas.json"),
        "criterios_sibcs": ler("criterios_sibcs.json"),
        "criterios_validacao": ler("criterios_validacao.json"),
    }
    txt = json.dumps(pacote, ensure_ascii=False, separators=(",", ":"))
    (WEB / "dados.js").write_text("/* Gerado por ferramentas/sincronizar_web.py – não editar */\n"
                                  f"window.GEO_DADOS = {txt};\n", encoding="utf-8")
    print(f"web/dados.js: {len(txt) // 1024} KB")

    mlp, destino = RAIZ / "modelo" / "mlp_geomaker.json", WEB / "modelo.js"
    if mlp.exists():
        modelo = json.dumps(json.loads(mlp.read_text(encoding="utf-8")), separators=(",", ":"))
        destino.write_text(f"/* Modelo treinado – gerado por sincronizar_web.py */\nwindow.GEO_MODELO = {modelo};\n",
                           encoding="utf-8")
        print("web/modelo.js: modelo treinado incluído")
    else:
        destino.write_text("/* Nenhum modelo treinado com fotos: a conta usa os perfis medidos. */\n"
                           "window.GEO_MODELO = null;\n", encoding="utf-8")
        print("web/modelo.js: sem modelo treinado com fotos")


if __name__ == "__main__":
    main()
