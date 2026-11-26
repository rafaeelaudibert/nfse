# NFS-e

Issue Brazilian service invoices (NFS-e) through the **Sistema Nacional NFS-e** with one click, from templates. Built for a Lucro Presumido company in Porto Alegre, invoicing clients in Brazil and abroad (export of services).

- **Templates**: client, service codes (cTribNac / NBS), taxes, IBS/CBS classification, currency and a description with placeholders such as `{{month}} {{ano}}`.
- **One click**: pick a template, check the preview and issue. Foreign-currency invoices are converted with the Banco Central PTAX rate of the previous business day, and the rate can be overridden.
- **Exports**: foreign clients (NIF and address abroad), the `comExt` group and `tribISSQN = 3`.
- **Safe retries**: each click carries an idempotency key, and each invoice keeps its DPS number. A retry asks SEFIN whether that DPS exists before sending again, so a note is never issued twice.
- **After issuing**: PDF (DANFSe rendered locally), XML download, public lookup link and cancellation.

## Architecture

```
Browser (TanStack Router + Query + Form, shadcn/ui)
   │  Cloudflare Access (SSO)
   ▼
Worker  (worker/, Hono)  ── D1: settings, clients, templates, invoices, DPS counters
   │  Durable Object + Container binding
   ▼
Gateway container  (container/, Python + PyNFSeNacional)
   │  XMLDSig signature, mTLS with the A1 certificate
   ▼
SEFIN Nacional  (sefin.nfse.gov.br / sefin.producaorestrita.nfse.gov.br)
```

**Why the container:** SEFIN requests the client certificate through a TLS renegotiation *after* the connection is open. The initial handshake sends no CA list. The Workers runtime, including mTLS certificate bindings, cannot answer that. So signing and transport run in a small container next to the Worker, using [PyNFSeNacional](https://github.com/Gomes343/PyNFSeNacional) (MIT). That library handles:
- non-Simples (Regime Regular) DPS layouts
- the IBS/CBS group
- foreign clients
- the switch to the NT 009 layout

The Worker owns everything else.

## Development

Requires Node 22+, pnpm and Docker.

```sh
pnpm install
cp .dev.vars.example .dev.vars                 # skips Access locally, uses homologação
pnpm certificate --local path/to/cert.pfx       # writes the cert into .dev.vars
pnpm migrate:local
pnpm dev                                        # http://localhost:5173 (API on :8787)
```

`pnpm ci` runs the typecheck, tests and build.

## Deployment (Cloudflare)

One-time setup:

1. **Workers Paid plan.** Containers need it ($5/month).
2. **Workers Builds.** In the dashboard, open Workers & Pages → Create → *Import a repository*, then pick this repo and set:
   - Build command: `pnpm run ci`
   - Deploy command: `pnpm run deploy:ci` (applies D1 migrations, then `wrangler deploy`)

   Every push to `main` then deploys. The first deploy creates the `nfse.rafaaudibert.dev` custom domain.
3. **Cloudflare Access.** In Zero Trust, open Access → Applications → *Add* → Self-hosted, set the domain to `nfse.rafaaudibert.dev`, and add a policy that allows your email. Copy the application's **AUD tag** and your team domain (`<team>.cloudflareaccess.com`) into `ACCESS_AUD` / `ACCESS_TEAM_DOMAIN` in `wrangler.jsonc`, then push. Until both are set, the API answers 503: the Worker verifies the Access JWT itself as well.
4. **Certificate.** Run `pnpm certificate path/to/cert.pfx`. It asks for the password and uploads `CERT_PASSWORD` plus `CERT_PFX_B64_1..N` as secrets. The base64 is split into chunks because a secret holds at most 5 KB.
5. **Settings** in the app: CNPJ, municipality (Porto Alegre = `4314902`), inscrição municipal (only if you are in the CNC), and the DPS series.

`NFSE_ENVIRONMENT` in `wrangler.jsonc` starts as `homologacao` (Produção Restrita: test notes with no fiscal value). Change it to `producao` once a test note goes through. Invoices and DPS counters are kept per environment.

## Fiscal notes and sources

- Porto Alegre made the national standard mandatory for all providers on 01/11/2025, and it uses the national issuers, so API issuance is allowed.
- Lucro Presumido notes:
  - `opSimpNac = 1`, no `regApTribSN`.
  - The ISS rate comes from the municipal parametrization and is not sent (E0617). The template editor can look it up.
  - The IBS/CBS group is mandatory since 01/10/2026 (01/12/2026 for software items 1.03/1.05/1.09).
- **Confirm the codes with your accountant:** cTribNac, NBS, the PIS/COFINS CST, the IBS/CBS cIndOp/CST/cClassTrib, the export immunity classification (CST 410), and which PTAX quote (compra/venda) to use.
- References:
  - [Contributor API manual](https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica)
  - [Swagger (production)](https://sefin.nfse.gov.br/API/SefinNacional/docs/index)
  - [Swagger (Produção Restrita)](https://sefin.producaorestrita.nfse.gov.br/API/SefinNacional/docs/index)
  - [PyNFSeNacional fiscal notes](https://github.com/Gomes343/PyNFSeNacional/blob/main/docs/conhecimento-fiscal.md)
