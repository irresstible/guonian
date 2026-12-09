// 应用上下文：替代原 Workers 的 Env 绑定。
// 数据库、KV（SQLite 表实现）、图片存储（本地文件）、实时广播由单例持有，
// 通过请求级 Ctx 传给路由层。
import type { Db } from './db.js'
import type { KvStore } from './kv.js'
import type { ImageStore } from './storage.js'

export interface AuthUser {
  id: number
  account: string
}

export interface AppEnv {
  db: Db
  kv: KvStore
  images: ImageStore
  // 实时事件广播（进程内 WebSocket hub）；失败只记日志，不影响业务
  broadcast(event: RealtimeEvent): void
  // 环境标识：development / production
  APP_ENV: string
  // JWT 签名密钥（鉴权接口使用）
  JWT_SECRET: string
}

// 请求级上下文：env 单例 + 鉴权中间件注入的当前用户（游客为 undefined）
export interface Ctx {
  env: AppEnv
  user: AuthUser | undefined
}

// 实时事件：type 对应业务域，action 表示变化类型；
// 带 userIds 时只推送给这些登录用户（聊天等私密事件）
export interface RealtimeEvent {
  type: 'wish' | 'album' | 'chat' | 'friend' | 'notification'
  action: 'created' | 'updated' | 'deleted' | 'revoked' | 'read' | 'typing' | 'nudge'
  actor?: number | null
  userIds?: number[]
  data?: unknown
}
