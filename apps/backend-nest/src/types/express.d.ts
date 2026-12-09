// 扩展 Express Request：鉴权守卫注入的当前用户
import 'express-serve-static-core'

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: import('../common/app-env').AuthUser
    }
  }
}

export {}
