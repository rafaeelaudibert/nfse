import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose'
import { createMiddleware } from 'hono/factory'
import { HTTPException } from 'hono/http-exception'
import type { AppEnv } from './types'

// Cloudflare Access already blocks unauthenticated requests at the edge. Verifying the JWT here as
// well means a misconfigured route (or a future workers.dev URL) can never expose the API.
const jwksByTeam = new Map<string, JWTVerifyGetKey>()

function jwks(teamDomain: string): JWTVerifyGetKey {
  let set = jwksByTeam.get(teamDomain)
  if (!set) {
    set = createRemoteJWKSet(new URL(`https://${teamDomain}/cdn-cgi/access/certs`))
    jwksByTeam.set(teamDomain, set)
  }
  return set
}

export const accessAuth = createMiddleware<AppEnv>(async (c, next) => {
  const env = c.env
  if (env.DEV_BYPASS_ACCESS === 'true') {
    c.set('user', env.DEV_USER_EMAIL || 'dev@localhost')
    return next()
  }
  const team = env.ACCESS_TEAM_DOMAIN?.replace(/^https?:\/\//, '').replace(/\/$/, '')
  if (!team || !env.ACCESS_AUD) {
    throw new HTTPException(503, { message: 'Cloudflare Access is not configured (ACCESS_TEAM_DOMAIN / ACCESS_AUD).' })
  }
  const token = c.req.header('cf-access-jwt-assertion')
  if (!token) throw new HTTPException(401, { message: 'Missing Cloudflare Access token.' })
  try {
    const { payload } = await jwtVerify(token, jwks(team), { issuer: `https://${team}`, audience: env.ACCESS_AUD })
    c.set('user', typeof payload.email === 'string' ? payload.email : String(payload.sub ?? 'unknown'))
  } catch {
    throw new HTTPException(401, { message: 'Invalid Cloudflare Access token.' })
  }
  return next()
})
