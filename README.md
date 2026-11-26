# NFS-e

A local app to issue Brazilian service invoices (NFS-e) through the **Sistema Nacional NFS-e** with one click, from templates. It is built for a Lucro Presumido company in Porto Alegre that invoices clients in Brazil and abroad (export of services).

- **Templates** hold the client, the service codes (cTribNac / NBS), taxes, the IBS/CBS classification, the currency, and a description with placeholders such as `{{month}} {{ano}}`.
- **One click**: pick a template, check the preview, issue. Foreign-currency invoices are converted with the Banco Central PTAX rate of the previous business day, which you can override.
- **Exports** support foreign clients (NIF and an address abroad), the `comExt` group and `tribISSQN = 3`. An export can be priced in a foreign currency (converted with PTAX) or directly in BRL (`tpMoeda` 790, the Real in the Banco Central table, with the BRL value and no conversion).
- **Safe retries**: each click carries an idempotency key, and each invoice keeps its DPS number. A retry asks SEFIN whether that DPS already exists before sending again, so a note is never issued twice.
- **After issuing** you get a printable DANFSe, the XML, a public lookup link and cancellation.

## Running it

Requires Node 22.18+ and pnpm.

```sh
pnpm install
cp .env.example .env     # set CERT_PATH and CERT_PASSWORD (your A1 .pfx)
pnpm start               # builds the UI and serves everything at http://localhost:8787
```

For development, `pnpm dev` runs the API with `--watch` on :8787 and Vite on http://localhost:5173. `pnpm check` runs the typecheck, the tests and the build.

Then:
1. Go to **Settings** and enter your CNPJ, the municipality (Porto Alegre is `4314902`), and the inscrição municipal. Only fill in the inscrição municipal if the city registered you in the CNC. Also set the DPS series.
2. Use **Check certificate** to confirm the certificate opens.

`NFSE_ENVIRONMENT=homologacao` (the default) sends notes to Produção Restrita: they are test notes with no fiscal value. Switch to `producao` once a test note goes through. Invoices and DPS counters are kept per environment in `data/nfse.sqlite`.

The server listens on 127.0.0.1 only, refuses requests whose Host or Origin is not localhost, and accepts only JSON writes. Nothing is exposed to the network.

## How it works

Everything is TypeScript on Node built-ins, with no Python, OpenSSL CLI or external services besides SEFIN and the Banco Central:

| | |
|---|---|
| `server/nfse/` | Port of the parts of [PyNFSeNacional](https://github.com/Gomes343/PyNFSeNacional) (MIT) this app needs: DPS builder for both XSD layouts, XMLDSig signature, cancellation event, SEFIN client and the issue/cancel flow |
| `server/nfse/certificate.ts` | Reads the `.pfx`: the certificate via Node's TLS stack and the private key from the PKCS#12 key bag. A small BER parser plus `crypto.createPrivateKey` does this |
| `server/nfse/sefin.ts` | mTLS with `node:https`. SEFIN asks for the client certificate through a TLS renegotiation, which Node handles |
| `server/` | Local HTTP API (`node:http`), SQLite (`node:sqlite`), PTAX rates |
| `src/` | TanStack Router + Query + Form UI with shadcn/ui |

**Parity with PyNFSeNacional.** `server/nfse/fixtures/reference.json` holds DPS and cancellation documents produced and signed by PyNFSeNacional 1.9.0 for the cases in `scripts/reference/cases.json`. Those cases cover domestic and export notes, CPF/CNPJ, NIF and no-NIF clients, a client address, special characters, and both layouts. `server/nfse/dps.test.ts` checks that the port produces the same bytes, signature included. To regenerate the fixtures, see `scripts/reference/generate.py` (needs Docker).

**Beyond the library**, the app normalizes the text fields that the XSD restricts to Latin-1 on one line: additional info, addresses and the cancellation reason. It also refuses what can't be normalized, because SEFIN would reject it with E1235.

Old ICP-Brasil `.pfx` files encrypt the certificate with RC2. Opening them needs `--openssl-legacy-provider`, which the npm scripts pass.

## Fiscal notes

- Porto Alegre made the national standard mandatory on 01/11/2025 and uses the national issuers, so issuing through the API is allowed.
- For Lucro Presumido:
  - The DPS sets `opSimpNac = 1` and omits `regApTribSN`.
  - The ISS rate comes from the municipal parametrization and is not sent (E0617). The template editor can look it up.
  - The IBS/CBS group is mandatory since 01/10/2026, or 01/12/2026 for software items 1.03/1.05/1.09.
- If the client withholds the ISS, the client's Brazilian address is required (E0237).
- SEFIN switches XSD packages on its own dates. When it refuses the layout (an E1235 that mentions `finNFSe`), the same DPS is re-sent once in the other layout, and the accepted one is remembered.
- **Confirm these with your accountant:** cTribNac, NBS, the PIS/COFINS CST, the IBS/CBS cIndOp/CST/cClassTrib, the export immunity classification (CST 410), and the PTAX quote to use (compra or venda).
- The DANFSe here is rendered from the authorized XML. The official layout is available from the public lookup (nfse.gov.br/ConsultaPublica).
