// 鉴权中间件：从请求中取访问令牌并校验 JWT。
// 优先 Authorization Bearer（非浏览器），其次 httpOnly Cookie（浏览器）；
// 校验通过后只注入 req.user，不查库，保持中间件轻量。
import type { NextFunction, Request, Response } from 'express'
import type { AuthUser } from '../lib/env.js'
import { ApiError } from '../lib/errors.js'
import { getJwtSecret, verifyAccessToken } from '../lib/jwt.js'
import { ACCESS_COOKIE } from '../lib/cookies.js'
import { getAppEnv } from '../lib/http.js'

// Bearer 头优先，便于非浏览器客户端；浏览器则依赖 Cookie 自动携带
function readAccessToken(req: Request): string | null {
  const authorization = req.get('authorization')
  if (authorization?.startsWith('Bearer ')) return authorization.slice(7).trim() || null
  return (req.cookies?.[ACCESS_COOKIE] as string | undefined) ?? null
}

function setUser(req: Request, payload: { sub: string; account: string }): void {
  // sub 是字符串，注入前转回数字用户 id，供后续接口直接使用
  req.user = { id: Number(payload.sub), account: payload.account }
}

// 校验访问令牌：优先 Authorization，其次 httpOnly Cookie
export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  const token = readAccessToken(req)
  // 缺少令牌直接 401；令牌存在但校验失败由下一步抛 TOKEN_EXPIRED
  if (!token) return next(new ApiError(401, 'UNAUTHORIZED', '请先登录'))

  verifyAccessToken(token, getJwtSecret(getAppEnv()))
    .then((payload) => {
      if (!payload) {
        throw new ApiError(401, 'TOKEN_EXPIRED', '登录状态已过期，请刷新令牌')
      }
      setUser(req, payload)
      next()
    })
    .catch(next)
}

// 可选登录：有有效令牌时注入当前用户，游客请求继续放行（用于返回个性化的公开列表）
// 令牌无效不抛错，避免公开接口因过期 Cookie 而不可用
export function optionalAuth(req: Request, _res: Response, next: NextFunction): void {
  const token = readAccessToken(req)
  if (!token) return next()
  verifyAccessToken(token, getJwtSecret(getAppEnv()))
    .then((payload) => {
      if (payload) setUser(req, payload)
      next()
    })
    .catch(next)
}

export type { AuthUser }
