// JWT 访问令牌的签发与校验（与 Express 版 jwt.ts 相同，密钥来源改为 AppEnv）。
import { ApiError } from './errors'
import type { AppEnv } from './app-env'
import { base64UrlToBytes, bytesToBase64Url } from './crypto'

const encoder = new TextEncoder()

export interface AccessTokenPayload {
  sub: string
  account: string
  iat: number
  exp: number
}

// 缺少密钥时直接报配置错误，避免用空字符串签发可被伪造的令牌
export function getJwtSecret(env: AppEnv): string {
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
  // sub 统一转字符串以符合 JWT 规范；exp 由 TTL 计算，调用方无需关心时间戳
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

export async function verifyAccessToken(
  token: string,
  secret: string,
): Promise<AccessTokenPayload | null> {
  // 段数不符直接拒绝；先验签再解析，杜绝伪造 payload 被当作可信数据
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
    const decoded = JSON.parse(
      new TextDecoder().decode(base64UrlToBytes(payload)),
    ) as Partial<AccessTokenPayload>
    if (typeof decoded.sub !== 'string' || typeof decoded.account !== 'string') return null
    // exp 以秒存储，这里换算成毫秒判断；iat 缺失或类型不对同样视为非法
    if (typeof decoded.exp !== 'number' || decoded.exp * 1000 <= Date.now()) return null
    if (typeof decoded.iat !== 'number') return null
    return { sub: decoded.sub, account: decoded.account, iat: decoded.iat, exp: decoded.exp }
  } catch {
    return null
  }
}

// 签发与校验共用同一 HMAC 密钥；每次导入 CryptoKey，代价可忽略
async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
    'verify',
  ])
}
