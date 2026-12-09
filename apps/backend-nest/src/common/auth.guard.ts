// 鉴权守卫：从请求中取访问令牌并校验 JWT（对应 Express 版 middleware/auth.ts）。
// 优先 Authorization Bearer（非浏览器），其次 httpOnly Cookie（浏览器）；
// 校验通过后只注入 req.user，不查库，保持守卫轻量。
import { type CanActivate, type ExecutionContext, Injectable, Inject } from '@nestjs/common'
import type { Request } from 'express'
import type { AuthUser } from './app-env'
import { APP_ENV, type AppEnv } from './app-env'
import { ApiError } from './errors'
import { getJwtSecret, verifyAccessToken } from './jwt'
import { ACCESS_COOKIE } from './cookies'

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

@Injectable()
export class RequireAuth implements CanActivate {
  constructor(@Inject(APP_ENV) private readonly env: AppEnv) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>()
    const token = readAccessToken(req)
    // 缺少令牌直接 401；令牌存在但校验失败由下一步抛 TOKEN_EXPIRED
    if (!token) throw new ApiError(401, 'UNAUTHORIZED', '请先登录')

    const payload = await verifyAccessToken(token, getJwtSecret(this.env))
    if (!payload) throw new ApiError(401, 'TOKEN_EXPIRED', '登录状态已过期，请刷新令牌')
    setUser(req, payload)
    return true
  }
}

// 可选登录：有有效令牌时注入当前用户，游客请求继续放行（用于返回个性化的公开列表）
// 令牌无效不抛错，避免公开接口因过期 Cookie 而不可用
@Injectable()
export class OptionalAuth implements CanActivate {
  constructor(@Inject(APP_ENV) private readonly env: AppEnv) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>()
    const token = readAccessToken(req)
    if (token) {
      try {
        const payload = await verifyAccessToken(token, getJwtSecret(this.env))
        if (payload) setUser(req, payload)
      } catch {
        // 令牌无效时静默放行
      }
    }
    return true
  }
}

export type { AuthUser }
