// 鉴权中间件：从请求中取访问令牌并校验 JWT。
// 优先 Authorization: Bearer（脚本/移动端），其次 httpOnly Cookie（浏览器）；
// 校验通过后只注入 user 变量，不查库，保持中间件轻量。

import { createMiddleware } from 'hono/factory'
import { getCookie } from 'hono/cookie'
import type { Context } from 'hono'
import type { AppEnv } from '../lib/env'
import { ApiError } from '../lib/errors'
import { getJwtSecret, verifyAccessToken } from '../lib/jwt'
import { ACCESS_COOKIE } from '../lib/cookies'

// Bearer 头优先，便于非浏览器客户端；浏览器则依赖 Cookie 自动携带
function readAccessToken(c: Context): string | null {
  const authorization = c.req.header('Authorization')
  if (authorization?.startsWith('Bearer ')) return authorization.slice(7).trim() || null
  return getCookie(c, ACCESS_COOKIE) ?? null
}

// 校验访问令牌：优先 Authorization: Bearer，其次 httpOnly Cookie
export const requireAuth = createMiddleware<AppEnv>(async (c, next) => {
  const token = readAccessToken(c)
  // 缺少令牌直接 401；令牌存在但校验失败由下一步抛 TOKEN_EXPIRED
  if (!token) throw new ApiError(401, 'UNAUTHORIZED', '请先登录')

  const payload = await verifyAccessToken(token, getJwtSecret(c.env))
  if (!payload) throw new ApiError(401, 'TOKEN_EXPIRED', '登录状态已过期，请刷新令牌')

  // sub 是字符串，注入前转回数字用户 id，供后续接口直接使用
  c.set('user', { id: Number(payload.sub), account: payload.account })
  await next()
})

// 可选登录：有有效令牌时注入当前用户，游客请求继续放行（用于返回个性化的公开列表）
// 令牌无效不抛错，避免公开接口因过期 Cookie 而不可用
export const optionalAuth = createMiddleware<AppEnv>(async (c, next) => {
  const token = readAccessToken(c)
  if (token) {
    const payload = await verifyAccessToken(token, getJwtSecret(c.env))
    if (payload) c.set('user', { id: Number(payload.sub), account: payload.account })
  }
  await next()
})
