import { getSettings } from './db.ts'

export class HttpError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export function requireSettings() {
  const settings = getSettings()
  if (!settings) throw new HttpError(400, 'Fill in the issuer settings first.')
  return settings
}

export function found<T>(value: T | null | undefined, what: string): T {
  if (!value) throw new HttpError(404, `${what} not found.`)
  return value
}
