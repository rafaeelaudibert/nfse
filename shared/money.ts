/** Decimal helpers on strings, avoiding binary floating point for fiscal values. */

const SCALE = 10n ** 8n

function toScaled(value: string): bigint {
  const [int, frac = ''] = value.trim().split('.')
  return BigInt(int || '0') * SCALE + BigInt((frac + '00000000').slice(0, 8))
}

/** amount × rate, rounded half-up to 2 decimals. */
export function convertToBrl(amount: string, rate: string): string {
  const product = toScaled(amount) * toScaled(rate) // scale 10^16
  const cents = (product + 5n * 10n ** 13n) / 10n ** 14n
  return `${cents / 100n}.${String(cents % 100n).padStart(2, '0')}`
}

export function toFixed2(value: string): string {
  const cents = (toScaled(value) + 5n * 10n ** 5n) / 10n ** 6n
  return `${cents / 100n}.${String(cents % 100n).padStart(2, '0')}`
}

export function formatMoney(value: string | number, currency: string): string {
  const n = typeof value === 'string' ? Number(value) : value
  const locale = currency === 'BRL' ? 'pt-BR' : 'en-US'
  return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(n)
}
