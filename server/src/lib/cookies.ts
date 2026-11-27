import type { Context } from 'hono'
import { deleteCookie, setCookie } from 'hono/cookie'
import type { Env } from './env'

export const ACCESS_COOKIE = 'ny_access'
export const REFRESH_COOKIE = 'ny_refresh'

export const ACCESS_TTL_SECONDS = 15 * 60
export const REFRESH_TTL_SECONDS = 30 * 24 * 60 * 60

// 刷新令牌只随 /api/v1/auth 下的请求发送，缩小暴露面
const REFRESH_COOKIE_PATH = '/api/v1/auth'

function isProduction(env: Env): boolean {
  return env.APP_ENV === 'production'
}

export function setAuthCookies(
  c: Context,
  env: Env,
  accessToken: string,
  refreshToken: string,
): void {
  const secure = isProduction(env)
  setCookie(c, ACCESS_COOKIE, accessToken, {
    httpOnly: true,
    secure,
    sameSite: 'Lax',
    path: '/',
    maxAge: ACCESS_TTL_SECONDS,
  })
  setCookie(c, REFRESH_COOKIE, refreshToken, {
    httpOnly: true,
    secure,
    sameSite: 'Lax',
    path: REFRESH_COOKIE_PATH,
    maxAge: REFRESH_TTL_SECONDS,
  })
}

export function clearAuthCookies(c: Context, env: Env): void {
  const secure = isProduction(env)
  deleteCookie(c, ACCESS_COOKIE, { secure, path: '/' })
  deleteCookie(c, REFRESH_COOKIE, { secure, path: REFRESH_COOKIE_PATH })
}
