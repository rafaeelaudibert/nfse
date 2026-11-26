/**
 * Enveloped XMLDSig, the profile PyNFSeNacional signs with (via erpbrasil.assinatura): inclusive
 * C14N 1.0, RSA-SHA1, Reference to the `Id` of the signed child, <Signature> as the last child
 * of the root. Since we build the XML ourselves, its canonical form is rendered directly.
 */
import { createHash, sign, type KeyObject } from 'node:crypto'
import { DSIG, NS } from './constants.ts'
import { c14n, el, serialize, txt, XML_PROLOG, type XmlNode } from './xml.ts'

const C14N = 'http://www.w3.org/TR/2001/REC-xml-c14n-20010315'

/** base64 in 64-char lines, each ending in "\n" (as the library writes the certificate). */
const wrap64 = (der: Buffer) => `${der.toString('base64').replace(/.{1,64}/g, '$&\n')}`

export function signDocument(root: XmlNode, signed: XmlNode, key: KeyObject, certDer: Buffer): string {
  const id = signed.attrs.find(([k]) => k === 'Id')?.[1]
  if (!id) throw new Error(`<${signed.tag}> has no Id to sign`)
  const digest = createHash('sha1').update(c14n(signed, NS)).digest('base64')
  const signedInfo = el(
    'SignedInfo',
    {},
    el('CanonicalizationMethod', { Algorithm: C14N }),
    el('SignatureMethod', { Algorithm: `${DSIG}rsa-sha1` }),
    el(
      'Reference',
      { URI: `#${id}` },
      el('Transforms', {}, el('Transform', { Algorithm: `${DSIG}enveloped-signature` }), el('Transform', { Algorithm: C14N })),
      el('DigestMethod', { Algorithm: `${DSIG}sha1` }),
      txt('DigestValue', digest),
    ),
  )
  const value = sign('sha1', Buffer.from(c14n(signedInfo, DSIG)), key).toString('base64')
  const signature = el(
    'Signature',
    { xmlns: DSIG },
    signedInfo,
    txt('SignatureValue', value),
    el('KeyInfo', {}, el('X509Data', {}, txt('X509Certificate', wrap64(certDer)))),
  )
  return XML_PROLOG + serialize({ ...root, children: [...root.children, signature] })
}
