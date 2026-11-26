"""HTTP gateway around PyNFSeNacional, called only by the Worker (through the Container binding).

Every request carries the certificate (base64 PKCS#12 + password) and the issuer profile, so the
container holds no state besides the layout the SEFIN last accepted (a cache the library keeps).

Routes (all POST + JSON, except /health):
  GET  /health
  POST /certificate   -> who the certificate belongs to and when it expires
  POST /emit          -> build + sign + send a DPS (idempotent by nDPS: a retry recovers the note)
  POST /consult       -> NFS-e XML by access key
  POST /cancel        -> cancellation event (e101101)
  POST /danfse        -> PDF rendered from the NFS-e XML
  POST /aliquota      -> ISS rate the municipality parametrized for a service code
  POST /convenio      -> municipality agreement parameters
"""

from __future__ import annotations

import base64
import contextlib
import json
import logging
import os
import tempfile
import threading
import traceback
from dataclasses import asdict
from decimal import Decimal
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Iterator

from pynfsenacional import Emissor, __version__ as LIB_VERSION
from pynfsenacional import danfse as _danfse
from pynfsenacional import relogio
from pynfsenacional.certificado import Certificado
from pynfsenacional.config import Certificado as CertConfig
from pynfsenacional.config import ClienteConfig, ConfigError

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("gateway")

STATE_DIR = Path(os.environ.get("STATE_DIR", "/var/lib/nfse"))
AMBIENTES = {"homologacao", "producao"}

# The library reads the competence date from a module-level clock; emissions are serialized so a
# per-request override cannot leak into a concurrent request.
_EMIT_LOCK = threading.Lock()


class BadRequest(Exception):
    pass


@contextlib.contextmanager
def pfx_file(body: dict[str, Any]) -> Iterator[CertConfig]:
    """Writes the PKCS#12 to a private temp file for the duration of the request."""
    cert = body.get("certificate") or {}
    pfx_b64, password = cert.get("pfx"), cert.get("password")
    if not pfx_b64 or password is None:
        raise BadRequest("certificate.pfx and certificate.password are required")
    fd, path = tempfile.mkstemp(suffix=".pfx")
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write(base64.b64decode(pfx_b64))
        os.chmod(path, 0o600)
        yield CertConfig(path=path, senha=password)
    finally:
        with contextlib.suppress(OSError):
            os.unlink(path)


def ambiente_of(body: dict[str, Any]) -> str:
    amb = body.get("environment")
    if amb not in AMBIENTES:
        raise BadRequest(f"environment must be one of {sorted(AMBIENTES)}")
    return amb


def build_config(body: dict[str, Any], cert: CertConfig, ambiente: str) -> ClienteConfig:
    issuer = body.get("issuer") or {}
    service = body.get("service") or {}
    regime = issuer.get("regime") or {}
    return ClienteConfig.from_dict({
        "id": issuer.get("cnpj", "issuer"),
        "nome_cliente": issuer.get("name") or issuer.get("cnpj", "issuer"),
        "ambiente": ambiente,
        "certificado": {"path": cert.path, "senha": cert.senha},
        "prestador": {
            "cnpj": issuer["cnpj"],
            "codigo_municipio": issuer["municipio"],
            "inscricao_municipal": issuer.get("inscricao_municipal") or None,
            "regime": {
                "opSimpNac": int(regime.get("opSimpNac", 1)),
                "regEspTrib": int(regime.get("regEspTrib", 0)),
                **({"regApTribSN": int(regime["regApTribSN"])} if regime.get("regApTribSN") else {}),
            },
        },
        "servico": {
            "codigo_municipio_prestacao": service.get("municipio_prestacao") or issuer["municipio"],
            # Non-emission calls (cancel, consult, rates…) have no service; the library still wants one.
            "cTribNac": service.get("cTribNac") or "010101",
            "cTribMun": service.get("cTribMun") or "",
            "cNBS": service.get("cNBS") or "",
            "descricao_padrao": "Serviço prestado",
            "info_complementares": service.get("info_complementares") or "",
            "tributos": service.get("tributos") or {},
            "ibscbs": service.get("ibscbs") or {},
        },
    })


def emissor_for(body: dict[str, Any], cert: CertConfig) -> Emissor:
    ambiente = ambiente_of(body)
    return Emissor(build_config(body, cert, ambiente), ambiente=ambiente, out_dir=STATE_DIR)


@contextlib.contextmanager
def competencia(d_comp: str | None) -> Iterator[None]:
    if not d_comp:
        yield
        return
    original = relogio.d_comp
    relogio.d_comp = lambda *a, **k: d_comp  # type: ignore[assignment]
    try:
        yield
    finally:
        relogio.d_comp = original  # type: ignore[assignment]


# ── handlers ────────────────────────────────────────────────────────────────────────────────────

def h_certificate(body: dict[str, Any]) -> dict[str, Any]:
    with pfx_file(body) as cert:
        c = Certificado(cert).carregar()
        return {
            "holder": c.titular,
            "document": c.documento,
            "documentType": c.tipo_documento,
            "cnpj": c.cnpj,
            "notAfter": c.validade.isoformat(),
        }


def h_emit(body: dict[str, Any]) -> dict[str, Any]:
    note = body.get("note") or {}
    with pfx_file(body) as cert, _EMIT_LOCK, competencia(note.get("competencia")):
        emissor = emissor_for(body, cert)
        nota = emissor.emitir(
            valor=Decimal(str(note["valor"])),
            descricao=note["descricao"],
            tomador=note.get("tomador"),
            numero=str(note["numero"]),
            serie=str(note.get("serie") or "1"),
            comercio_exterior=note.get("comercio_exterior"),
        )
        out = asdict(nota)
        out.pop("xml_path", None)
        out.pop("pdf_path", None)
        return out


def h_consult(body: dict[str, Any]) -> dict[str, Any]:
    with pfx_file(body) as cert:
        nota = emissor_for(body, cert).consultar(body["chave"])
        return {"found": nota is not None, "xml": nota.nfse_xml if nota else None}


def h_cancel(body: dict[str, Any]) -> dict[str, Any]:
    with pfx_file(body) as cert:
        r = emissor_for(body, cert).cancelar(
            body["chave"],
            justificativa=body["justificativa"],
            motivo=int(body.get("motivo", 1)),
        )
        out = asdict(r)
        out["ambiguo"] = r.ambiguo
        return out


def h_danfse(body: dict[str, Any]) -> bytes:
    xml = body.get("xml")
    if not xml:
        raise BadRequest("xml is required")
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "danfse.pdf"
        _danfse.render(xml, path)
        return path.read_bytes()


def h_aliquota(body: dict[str, Any]) -> dict[str, Any]:
    with pfx_file(body) as cert:
        emissor = emissor_for(body, cert)
        lista = emissor.consultar_aliquota(body["codigo"], body.get("competencia"))
        return {"aliquotas": lista}


def h_convenio(body: dict[str, Any]) -> dict[str, Any]:
    with pfx_file(body) as cert:
        return {"convenio": emissor_for(body, cert).consultar_convenio(body.get("municipio"))}


ROUTES = {
    "/certificate": h_certificate,
    "/emit": h_emit,
    "/consult": h_consult,
    "/cancel": h_cancel,
    "/danfse": h_danfse,
    "/aliquota": h_aliquota,
    "/convenio": h_convenio,
}


class Handler(BaseHTTPRequestHandler):
    server_version = "nfse-gateway"

    def log_message(self, fmt: str, *args: Any) -> None:  # route access logs through logging
        log.info("%s %s", self.address_string(), fmt % args)

    def _send(self, status: int, payload: Any, content_type: str = "application/json") -> None:
        data = payload if isinstance(payload, bytes) else json.dumps(payload, default=str).encode()
        self.send_response(status)
        self.send_header("content-type", content_type)
        self.send_header("content-length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self) -> None:  # noqa: N802
        if self.path in ("/health", "/ping"):
            self._send(200, {"ok": True, "library": LIB_VERSION})
        else:
            self._send(404, {"error": "not found"})

    def do_POST(self) -> None:  # noqa: N802
        handler = ROUTES.get(self.path)
        if handler is None:
            self._send(404, {"error": "not found"})
            return
        try:
            length = int(self.headers.get("content-length") or 0)
            body = json.loads(self.rfile.read(length) or b"{}")
            result = handler(body)
            if isinstance(result, bytes):
                self._send(200, result, "application/pdf")
            else:
                self._send(200, result)
        except (BadRequest, ConfigError, KeyError, ValueError) as e:
            # ConfigError carries the library's local fiscal validation (E-codes caught before SEFIN).
            self._send(400, {"error": str(e), "kind": type(e).__name__})
        except Exception as e:  # noqa: BLE001
            log.error("unhandled error on %s: %s", self.path, traceback.format_exc())
            self._send(502, {"error": str(e), "kind": type(e).__name__})


def main() -> None:
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    port = int(os.environ.get("PORT", "8080"))
    log.info("nfse gateway listening on :%d (PyNFSeNacional %s)", port, LIB_VERSION)
    ThreadingHTTPServer(("0.0.0.0", port), Handler).serve_forever()


if __name__ == "__main__":
    main()
