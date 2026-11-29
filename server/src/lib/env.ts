// Workers 运行时绑定与变量。secret 通过 `wrangler secret put` 注入。

export interface AuthUser {
  id: number
  account: string
}

export interface Env {
  // D1：业务数据 + 图片 BLOB
  DB: D1Database
  // Durable Objects：聊天房间
  CHAT_ROOM: DurableObjectNamespace
  // Durable Objects：全局实时广播中心
  REALTIME: DurableObjectNamespace
  // 静态资源：构建后的前端文件，与 API 同域
  ASSETS: Fetcher
  // 环境标识：development / production
  APP_ENV: string
  // JWT 签名密钥（鉴权接口使用）
  JWT_SECRET?: string
  // Cloudflare Turnstile 服务端校验密钥
  TURNSTILE_SECRET_KEY?: string
}

// Hono 应用上下文类型：绑定 + 中间件注入的当前用户
export type AppEnv = {
  Bindings: Env
  Variables: {
    user: AuthUser
  }
}
