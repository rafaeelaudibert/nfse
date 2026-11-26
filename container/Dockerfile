# Gateway to the Sistema Nacional NFS-e (SEFIN Nacional).
#
# Why a container: SEFIN only asks for the client certificate through a TLS renegotiation after the
# connection is open, which the Workers runtime cannot do. Signing (XMLDSig) and mTLS live here; the
# Worker owns everything else (auth, templates, numbering, storage).
FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

# PyNFSeNacional (MIT) builds the DPS, signs it and talks to SEFIN. The [danfse] extra renders the
# PDF locally (the government PDF API is being retired by NT 008/2026). Minor-version range on
# purpose: fiscal layout fixes land as minor releases.
RUN pip install "PyNFSeNacionalGT[danfse]>=1.9.0,<2"

WORKDIR /app
COPY server.py .

RUN useradd --system --uid 10001 gateway && mkdir -p /var/lib/nfse && chown gateway /var/lib/nfse
USER gateway

EXPOSE 8080
CMD ["python", "-I", "/app/server.py"]
