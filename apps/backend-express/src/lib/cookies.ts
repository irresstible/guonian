// 认证 Cookie 的读写封装。访问令牌作用于全站，刷新令牌只在 /api/v1/auth 下发送。
// HttpOnly 防脚本读取，SameSite=Lax 兼顾站内跳转与基础 CSRF 防护。
import type { Request, Response } from 'express'

export const ACCESS_COOKIE = 'ny_access'
export const REFRESH_COOKIE = 'ny_refresh'

export const ACCESS_TTL_SECONDS = 15 * 60
export const REFRESH_TTL_SECONDS = 30 * 24 * 60 * 60

// 刷新令牌只随 /api/v1/auth 下的请求发送，缩小暴露面
const REFRESH_COOKIE_PATH = '/api/v1/auth'

// 是否加 Secure 必须看实际请求协议，而不是环境变量：
// 移动端用局域网 IP / 纯 HTTP 访问时，浏览器会直接丢弃 Secure Cookie，
// 表现为登录成功但刷新页面后掉线、所有接口 401，重新登录也无法恢复。
function isSecureRequest(req: Request): boolean {
  const forwarded = req.get('x-forwarded-proto')
  if (forwarded) return forwarded.split(',')[0]?.trim() === 'https'
  return req.protocol === 'https'
}

export function setAuthCookies(
  req: Request,
  res: Response,
  accessToken: string,
  refreshToken: string,
): void {
  // 两个令牌都设 HttpOnly，前端拿不到明文，只能随请求自动携带
  const secure = isSecureRequest(req)
  res.cookie(ACCESS_COOKIE, accessToken, {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/',
    maxAge: ACCESS_TTL_SECONDS * 1000,
  })
  res.cookie(REFRESH_COOKIE, refreshToken, {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: REFRESH_COOKIE_PATH,
    maxAge: REFRESH_TTL_SECONDS * 1000,
  })
}

// 删除时 path/secure 必须与写入时一致，否则浏览器不会清掉同名 Cookie
export function clearAuthCookies(req: Request, res: Response): void {
  const secure = isSecureRequest(req)
  res.clearCookie(ACCESS_COOKIE, { secure, path: '/' })
  res.clearCookie(REFRESH_COOKIE, { secure, path: REFRESH_COOKIE_PATH })
}
