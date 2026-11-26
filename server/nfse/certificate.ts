/**
 * The A1 certificate (.pfx / PKCS#12) without OpenSSL tooling or npm packages:
 *  - the certificate and the password check come from Node's TLS stack (createSecureContext);
 *  - the private key comes from the PKCS#12 "shrouded key bag", read with a small BER parser and
 *    decrypted by `crypto.createPrivateKey` (PBES2 or the PKCS#12 3DES scheme).
 * Older ICP-Brasil .pfx files encrypt the certificates with RC2-40: Node must run with
 * --openssl-legacy-provider for those (the npm scripts do).
 */
import { createPrivateKey, X509Certificate, type KeyObject } from 'node:crypto'
import { createSecureContext, TLSSocket, type SecureContext } from 'node:tls'

export interface Certificate {
  /** For mTLS: built once, so new connections don't decode the PKCS#12 again. */
  secureContext: SecureContext
  key: KeyObject
  certDer: Buffer
  holder: string
  cnpj: string | null
  notAfter: Date
}

interface Ber {
  tag: number
  constructed: boolean
  /** Raw bytes of the whole element (header included). */
  raw: Buffer
  /** Content of a primitive element (constructed OCTET STRINGs are concatenated). */
  content: Buffer
  children: Ber[]
}

/** Parses one BER element at `pos` (supports indefinite lengths and constructed strings). */
function parseBer(buf: Buffer, pos = 0): { node: Ber; end: number } {
  const start = pos
  const tag = buf[pos++]
  const constructed = (tag & 0x20) !== 0
  let len = buf[pos++]
  let indefinite = false
  if (len === 0x80) indefinite = true
  else if (len & 0x80) {
    const n = len & 0x7f
    len = 0
    for (let i = 0; i < n; i++) len = len * 256 + buf[pos++]
  }
  const children: Ber[] = []
  let end: number
  if (constructed) {
    const limit = indefinite ? buf.length : pos + len
    while (pos < limit) {
      if (indefinite && buf[pos] === 0 && buf[pos + 1] === 0) {
        pos += 2
        break
      }
      const child = parseBer(buf, pos)
      children.push(child.node)
      pos = child.end
    }
    end = pos
  } else {
    end = pos + len
  }
  const content = constructed ? Buffer.concat(children.map((c) => c.content)) : buf.subarray(pos, end)
  return { node: { tag, constructed, raw: buf.subarray(start, end), content, children }, end }
}

const OID = {
  data: '2a864886f70d010701',
  shroudedKeyBag: '2a864886f70d010c0a0102',
}

const oidHex = (n: Ber | undefined) => (n && n.tag === 0x06 ? n.content.toString('hex') : '')

/** The EncryptedPrivateKeyInfo of the first shrouded key bag in an unencrypted ContentInfo. */
function findShroudedKey(pfx: Buffer): Buffer {
  const root = parseBer(pfx).node
  const authSafe = root.children[1] // ContentInfo { data, [0] OCTET STRING }
  if (oidHex(authSafe?.children[0]) !== OID.data) throw new Error('Unsupported PKCS#12 (public-key integrity mode)')
  const contentInfos = parseBer(authSafe.children[1].children[0].content).node.children
  for (const ci of contentInfos) {
    if (oidHex(ci.children[0]) !== OID.data) continue // certificates usually sit in encryptedData
    const bags = parseBer(ci.children[1].children[0].content).node.children
    const bag = bags.find((b) => oidHex(b.children[0]) === OID.shroudedKeyBag)
    if (bag) return bag.children[1].children[0].raw
  }
  throw new Error('No private key found in the .pfx (encrypted key containers are not supported)')
}

export function loadCertificate(pfx: Buffer, password: string): Certificate {
  let certDer: Buffer
  let secureContext: SecureContext
  try {
    secureContext = createSecureContext({ pfx, passphrase: password })
    const socket = new TLSSocket(null as never, { isServer: true, secureContext })
    const peer = socket.getCertificate()
    socket.destroy()
    if (!peer || !('raw' in peer)) throw new Error('The .pfx has no certificate')
    certDer = peer.raw
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    if (/mac verify|bad decrypt/i.test(message)) throw new Error('Wrong certificate password')
    if (/unsupported/i.test(message)) throw new Error('Legacy .pfx: run Node with --openssl-legacy-provider (use the npm scripts)')
    throw new Error(`Could not open the certificate: ${message}`)
  }
  const key = createPrivateKey({ key: findShroudedKey(pfx), format: 'der', type: 'pkcs8', passphrase: password })
  const x509 = new X509Certificate(certDer)
  const cn = /CN=([^\n]+)/.exec(x509.subject)?.[1] ?? x509.subject
  // ICP-Brasil e-CNPJ: "RAZAO SOCIAL:CNPJ".
  const cnpj = /:(\d{14})$/.exec(cn)?.[1] ?? null
  return { secureContext, key, certDer, holder: cn, cnpj, notAfter: new Date(x509.validTo) }
}
