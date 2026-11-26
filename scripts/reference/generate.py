"""Reference fixtures for the TypeScript port, produced by PyNFSeNacional itself.

Dev-only. Runs in any image with `PyNFSeNacionalGT` installed:

  docker run --rm -v "$PWD/scripts/reference:/ref" -v "$PWD/server/nfse/fixtures:/fx" \
    python:3.13-slim sh -c 'pip -q install "PyNFSeNacionalGT==1.9.0" && python /ref/generate.py'

Writes server/nfse/fixtures/reference.json: for each case and XSD layout, the unsigned DPS, the
signed DPS (fixtures/modern.pfx, password "test") and the signed cancellation event.
"""
import json
from datetime import datetime

from pynfsenacional import __version__, dps, eventos
from pynfsenacional.assinatura import assinar_dps, assinar_xml
from pynfsenacional.config import LEIAUTE_NT009, LEIAUTE_PRODUCAO, ClienteConfig

spec = json.load(open("/ref/cases.json"))
base = spec["base"]
pfx = open("/fx/modern.pfx", "rb").read()
out = {"library": __version__, "base": base, "dps": {}, "cancel": {}}

for name, case in spec["cases"].items():
    issuer, service, note = case["issuer"], case["service"], case["note"]
    cfg = ClienteConfig.from_dict({
        "id": "x", "nome_cliente": "x", "certificado": {"path": "/fx/modern.pfx", "senha": "test"},
        "prestador": {"cnpj": issuer["cnpj"], "codigo_municipio": issuer["municipio"],
                      "inscricao_municipal": issuer["inscricao_municipal"], "regime": issuer["regime"]},
        "servico": {"codigo_municipio_prestacao": issuer["municipio"], "cTribNac": service["cTribNac"],
                    "cTribMun": service["cTribMun"], "cNBS": service["cNBS"],
                    "info_complementares": service["info_complementares"],
                    "tributos": service["tributos"], "ibscbs": service["ibscbs"]},
    })
    problems = cfg.validar()
    assert not problems, (name, problems)
    for layout in (LEIAUTE_PRODUCAO, LEIAUTE_NT009):
        xml = dps.montar_dps(cfg, numero=str(note["numero"]), serie=note["serie"], valor=note["valor"],
                             descricao=note["descricao"], tomador=note["tomador"], ambiente="homologacao",
                             comercio_exterior=note["comercio_exterior"], leiaute=layout,
                             dh_emi=base["dh_emi"], d_comp=base["d_comp"], ver_aplic=base["ver_aplic"])
        signed = assinar_dps(xml, pkcs12_data=pfx, senha="test")
        out["dps"].setdefault(name, {})[layout] = {"id": dps.id_dps(cfg, str(note["numero"]), note["serie"]),
                                                   "unsigned": xml, "signed": signed}

c = spec["cancel"]
for ambiente in ("homologacao", "producao"):
    xml = eventos.montar_cancelamento(chave=c["chave"], autor=c["autor"], motivo=c["motivo"],
                                      justificativa=c["justificativa"], ambiente=ambiente,
                                      dh_evento=datetime.fromisoformat(c["dh_evento"]),
                                      ver_aplic=base["ver_aplic"])
    out["cancel"][ambiente] = {"unsigned": xml, "signed": assinar_xml(xml, "infPedReg", pkcs12_data=pfx, senha="test")}

json.dump(out, open("/fx/reference.json", "w"), ensure_ascii=False, indent=1)
print("ok", __version__, list(out["dps"]))
