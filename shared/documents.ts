/** CPF/CNPJ helpers, ported from PyNFSeNacional's `documentos.py`. Used by the schemas and the DPS builder. */

export const digits = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '')

/** CNPJ/CPF without mask, uppercase; keeps the letters of alphanumeric CNPJs (NT 2025.001). */
export const normDocument = (s: string | null | undefined) => (s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')

function mod11(base: string, weights: number[]): number {
  // Each character counts as ASCII - 48 (digits keep their value; A = 17 … Z = 42).
  const sum = [...base].reduce((acc, c, i) => acc + (c.charCodeAt(0) - 48) * weights[i], 0)
  const rest = sum % 11
  return rest < 2 ? 0 : 11 - rest
}

export function validCpf(value: string): boolean {
  const cpf = digits(value)
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false
  return (
    cpf[9] === String(mod11(cpf.slice(0, 9), [10, 9, 8, 7, 6, 5, 4, 3, 2])) &&
    cpf[10] === String(mod11(cpf.slice(0, 10), [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]))
  )
}

export function validCnpj(value: string): boolean {
  const cnpj = normDocument(value)
  if (!/^[A-Z0-9]{12}[0-9]{2}$/.test(cnpj) || /^(.)\1{13}$/.test(cnpj)) return false
  return (
    cnpj[12] === String(mod11(cnpj.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2])) &&
    cnpj[13] === String(mod11(cnpj.slice(0, 13), [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]))
  )
}
