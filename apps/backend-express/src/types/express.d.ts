// 扩展 Express Request：鉴权中间件注入的当前用户
declare global {
  namespace Express {
    interface Request {
      user?: import('../lib/env.js').AuthUser
    }
  }
}

export {}
