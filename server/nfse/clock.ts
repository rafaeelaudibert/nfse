/**
 * SEFIN runs on Brasília time and rejects a dhEmi in its future (E0008). Its front-end pool lags
 * up to ~1 s behind, so dhEmi is set 5 s back, without crossing midnight (that would move the
 * date). Port of PyNFSeNacional's `relogio`.
 */
const MARGIN_MS = 5_000
const TZ = 'America/Sao_Paulo'

const FORMAT = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
  timeZoneName: 'longOffset',
})

function parts(ms: number) {
  const p = Object.fromEntries(FORMAT.formatToParts(ms).map((x) => [x.type, x.value]))
  const offset = p.timeZoneName === 'GMT' ? '+00:00' : p.timeZoneName.replace('GMT', '')
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}:${p.second}`, offset }
}

/** `YYYY-MM-DDTHH:MM:SS-03:00`, 5 s in the past but never on the previous day. */
export function dhEmi(now = Date.now()): string {
  const current = parts(now)
  const back = parts(now - MARGIN_MS)
  const p = back.date === current.date ? back : { ...current, time: '00:00:00' }
  return `${p.date}T${p.time}${p.offset}`
}

export function todayInBrazil(now = Date.now()): string {
  return parts(now).date
}
