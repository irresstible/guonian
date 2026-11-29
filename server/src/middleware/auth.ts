import { createMiddleware } from 'hono/factory'
import { getCookie } from 'hono/cookie'
import type { Context } from 'hono'
import type { AppEnv } from '../lib/env'
import { ApiError } from '../lib/errors'
import { getJwtSecret, verifyAccessToken } from '../lib/jwt'
import { ACCESS_COOKIE } from '../lib/cookies'

function readAccessToken(c: Context): string | null {
  const authorization = c.req.header('Authorization')
  if (authorization?.startsWith('Bearer ')) return authorization.slice(7).trim() || null
  return getCookie(c, ACCESS_COOKIE) ?? null
}

// 校验访问令牌：优先 Authorization: Bearer，其次 httpOnly Cookie
export const requireAuth = createMiddleware<AppEnv>(async (c, next) => {
  const token = readAccessToken(c)
  if (!token) throw new ApiError(401, 'UNAUTHORIZED', '请先登录')

  const payload = await verifyAccessToken(token, getJwtSecret(c.env))
  if (!payload) throw new ApiError(401, 'TOKEN_EXPIRED', '登录状态已过期，请刷新令牌')

  c.set('user', { id: Number(payload.sub), account: payload.account })
  await next()
})

// 可选登录：有有效令牌时注入当前用户，游客请求继续放行（用于返回个性化的公开列表）
export const optionalAuth = createMiddleware<AppEnv>(async (c, next) => {
  const token = readAccessToken(c)
  if (token) {
    const payload = await verifyAccessToken(token, getJwtSecret(c.env))
    if (payload) c.set('user', { id: Number(payload.sub), account: payload.account })
  }
  await next()
})
