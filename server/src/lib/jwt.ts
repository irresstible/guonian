import { ApiError } from './errors'
import type { Env } from './env'
import { base64UrlToBytes, bytesToBase64Url } from './crypto'

const encoder = new TextEncoder()

export interface AccessTokenPayload {
  sub: string
  account: string
  iat: number
  exp: number
}

export function getJwtSecret(env: Env): string {
  if (!env.JWT_SECRET) {
    throw new ApiError(500, 'CONFIG_ERROR', '服务端缺少 JWT_SECRET 配置')
  }
  return env.JWT_SECRET
}

export async function signAccessToken(
  claims: { sub: number; account: string },
  secret: string,
  ttlSeconds: number,
): Promise<string> {
  const now = Math.floor(Date.now() / 1000)
  const header = bytesToBase64Url(encoder.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })))
  const payload = bytesToBase64Url(
    encoder.encode(
      JSON.stringify({
        sub: String(claims.sub),
        account: claims.account,
        iat: now,
        exp: now + ttlSeconds,
      }),
    ),
  )
  const data = `${header}.${payload}`
  const key = await importHmacKey(secret)
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(data))
  return `${data}.${bytesToBase64Url(new Uint8Array(signature))}`
}

export async function verifyAccessToken(token: string, secret: string): Promise<AccessTokenPayload | null> {
  const parts = token.split('.')
  if (parts.length !== 3) return null
  const [header, payload, signature] = parts as [string, string, string]

  const key = await importHmacKey(secret)
  const valid = await crypto.subtle.verify(
    'HMAC',
    key,
    base64UrlToBytes(signature) as BufferSource,
    encoder.encode(`${header}.${payload}`),
  )
  if (!valid) return null

  try {
    const decoded = JSON.parse(new TextDecoder().decode(base64UrlToBytes(payload))) as Partial<AccessTokenPayload>
    if (typeof decoded.sub !== 'string' || typeof decoded.account !== 'string') return null
    if (typeof decoded.exp !== 'number' || decoded.exp * 1000 <= Date.now()) return null
    if (typeof decoded.iat !== 'number') return null
    return { sub: decoded.sub, account: decoded.account, iat: decoded.iat, exp: decoded.exp }
  } catch {
    return null
  }
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
    'verify',
  ])
}
