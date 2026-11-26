#!/usr/bin/env node
// Stores the A1 certificate as Worker secrets: the .pfx in base64 split into CERT_PFX_B64_1..N
// (a secret holds at most 5 KB) plus CERT_PASSWORD. Leftover chunks from a bigger certificate are
// deleted. With --local, writes them to .dev.vars instead (for `pnpm dev`).
//
//   pnpm certificate path/to/cert.pfx            # production secrets
//   pnpm certificate --local path/to/cert.pfx    # .dev.vars
//
// The password is asked without echo, or read from CERT_PASSWORD.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createSecureContext } from 'node:tls'

const CHUNK = 4000
const ROOT = join(import.meta.dirname, '..')
const args = process.argv.slice(2)
const local = args.includes('--local')
const file = args.find((a) => !a.startsWith('--'))

const fail = (msg) => {
  console.error(`\n✖ ${msg}`)
  process.exit(1)
}

const askHidden = (question) =>
  new Promise((resolve, reject) => {
    const { stdin, stdout } = process
    if (!stdin.isTTY) return reject(new Error('no terminal to ask for the password; set CERT_PASSWORD'))
    const chars = []
    const done = (fn) => {
      stdin.off('data', onData)
      stdin.setRawMode(false)
      stdin.pause()
      stdout.write('\n')
      fn()
    }
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') return done(() => resolve(chars.join('')))
        if (ch === '\u0003') return done(() => reject(new Error('cancelled')))
        if (ch === '\u007f' || ch === '\b') chars.pop()
        else chars.push(ch)
      }
    }
    stdin.setRawMode(true)
    stdin.setEncoding('utf8')
    stdin.on('data', onData)
    stdin.resume()
    stdout.write(question)
  })

if (!file) fail('usage: pnpm certificate [--local] <file.pfx>')
if (!existsSync(file)) fail(`file not found: ${file}`)
const pfx = readFileSync(file)
const password = process.env.CERT_PASSWORD ?? (await askHidden('Certificate password: ').catch((e) => fail(e.message)))

try {
  createSecureContext({ pfx, passphrase: password })
} catch (e) {
  // Old ICP-Brasil .pfx files use RC2/3DES, which OpenSSL 3 only opens with the legacy provider.
  if (/unsupported/i.test(e.message)) {
    console.warn('! Node could not open this .pfx (legacy cipher). The gateway (Python) handles it; continuing.')
  } else {
    fail(/mac verify|bad decrypt/i.test(e.message) ? 'wrong password.' : `could not open the certificate (${e.message}).`)
  }
}

const b64 = pfx.toString('base64')
const chunks = []
for (let i = 0; i < b64.length; i += CHUNK) chunks.push(b64.slice(i, i + CHUNK))
const secrets = { CERT_PASSWORD: password }
chunks.forEach((c, i) => (secrets[`CERT_PFX_B64_${i + 1}`] = c))

if (local) {
  const path = join(ROOT, '.dev.vars')
  const kept = existsSync(path)
    ? readFileSync(path, 'utf8')
        .split('\n')
        .filter((l) => l.trim() && !/^(CERT_PASSWORD|CERT_PFX_B64_\d+)=/.test(l))
    : []
  const quote = (v) => JSON.stringify(v)
  writeFileSync(path, [...kept, ...Object.entries(secrets).map(([k, v]) => `${k}=${quote(v)}`)].join('\n') + '\n', { mode: 0o600 })
  console.log(`✔ Wrote ${chunks.length} chunk(s) + password to .dev.vars`)
  process.exit(0)
}

const wrangler = (cmdArgs, input) =>
  execFileSync(process.execPath, [join(ROOT, 'node_modules/wrangler/bin/wrangler.js'), ...cmdArgs], {
    cwd: ROOT,
    input,
    stdio: [input === undefined ? 'inherit' : 'pipe', 'pipe', 'inherit'],
  }).toString()

wrangler(['secret', 'bulk'], JSON.stringify(secrets))
console.log(`✔ Uploaded CERT_PASSWORD and ${chunks.length} certificate chunk(s)`)

// Remove chunks left over from a previous, bigger certificate.
const existing = JSON.parse(wrangler(['secret', 'list', '--format', 'json']))
for (const { name } of existing) {
  const m = /^CERT_PFX_B64_(\d+)$/.exec(name)
  if (m && Number(m[1]) > chunks.length) {
    wrangler(['secret', 'delete', name, '--force'])
    console.log(`✔ Deleted stale ${name}`)
  }
}
