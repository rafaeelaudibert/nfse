/**
 * A tiny XML tree with two serializations:
 *  - `c14n`: Canonical XML 1.0 (what XMLDSig digests and signs);
 *  - `serialize`: the document as lxml writes it (empty elements self-closed), so the bytes we
 *    send match PyNFSeNacional's.
 * The only namespace handling needed: a default `xmlns` on the root, inherited by the children.
 */

export interface XmlNode {
  tag: string
  attrs: [string, string][]
  children: XmlNode[]
  text?: string
}

type Child = XmlNode | null | undefined | false

/** Element with child elements; falsy children are skipped. */
export function el(tag: string, attrs: Record<string, string>, ...children: Child[]): XmlNode {
  return { tag, attrs: Object.entries(attrs), children: children.filter((c): c is XmlNode => Boolean(c)) }
}

/** Element with text content. */
export function txt(tag: string, text: string | number): XmlNode {
  return { tag, attrs: [], children: [], text: String(text) }
}

const escText = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r/g, '&#xD;')

const escAttr = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;').replace(/\t/g, '&#x9;').replace(/\n/g, '&#xA;').replace(/\r/g, '&#xD;')

function render(node: XmlNode, selfClose: boolean, extraAttrs: [string, string][] = []): string {
  const attrs = [...extraAttrs, ...node.attrs].map(([k, v]) => ` ${k}="${escAttr(v)}"`).join('')
  const inner = node.text !== undefined ? escText(node.text) : node.children.map((c) => render(c, selfClose)).join('')
  if (!inner && selfClose) return `<${node.tag}${attrs}/>`
  return `<${node.tag}${attrs}>${inner}</${node.tag}>`
}

/** Canonical form of `node`, rendering the namespace it inherits (`ns`) on it. */
export function c14n(node: XmlNode, ns?: string): string {
  return render(node, false, ns ? [['xmlns', ns]] : [])
}

export function serialize(node: XmlNode): string {
  return render(node, true)
}

export const XML_PROLOG = "<?xml version='1.0' encoding='UTF-8'?>\n"
