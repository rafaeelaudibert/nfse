import { describe, expect, it } from 'vitest'
import { renderDescription } from './description.ts'
import { convertToBrl, toFixed2 } from './money.ts'

describe('money', () => {
  it('converts with half-up rounding', () => {
    expect(convertToBrl('1000', '5.8273')).toBe('5827.30')
    expect(convertToBrl('1234.56', '5.82735')).toBe('7194.21')
    expect(convertToBrl('0.01', '5.5')).toBe('0.06')
  })
  it('normalizes to 2 decimals', () => {
    expect(toFixed2('10')).toBe('10.00')
    expect(toFixed2('10.005')).toBe('10.01')
  })
})

describe('description', () => {
  it('renders placeholders from the competência', () => {
    expect(renderDescription('Serviços de {{mes}}/{{ano}} ({{month}})', { competencia: '2026-11-26' })).toBe(
      'Serviços de novembro/2026 (November)',
    )
    expect(renderDescription('{{Mes_anterior}} {{ano_mes_anterior}}', { competencia: '2026-01-05' })).toBe('Dezembro 2025')
    expect(renderDescription('{{valor_moeda}} @ {{cambio}} {{nope}}', { competencia: '2026-11-26', currency: 'USD', amount: '1000', exchangeRate: '5.8' })).toBe(
      'USD 1,000.00 @ 5.8 {{nope}}',
    )
  })
})

describe('isoDate', () => {
  it('accepts real dates only', async () => {
    const { isoDate } = await import('./schemas.ts')
    expect(isoDate.safeParse('2026-02-28').success).toBe(true)
    expect(isoDate.safeParse('2026-02-30').success).toBe(false)
    expect(isoDate.safeParse('2026-13-01').success).toBe(false)
  })
})
