import type { Environment } from '../shared/schemas'

export type AppEnv = {
  Bindings: Env
  Variables: { user: string }
}

export function environmentOf(env: Env): Environment {
  return env.NFSE_ENVIRONMENT === 'producao' ? 'producao' : 'homologacao'
}
