// 应用上下文与 DI token：与 Express 版 backend/src/lib/env.ts 语义一致。
// 通过工厂 Provider 组装为单一 AppEnv 对象，控制器注入后可直接沿用
// `env.db.prepare(...)`、`broadcast(env, ...)` 的调用习惯。

import { Db } from './db'
import { KvStore } from './kv'
import { ImageStore } from './storage'

export const APP_ENV = Symbol('APP_ENV')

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

// 实时事件：type 对应业务域，action 表示变化类型；
// 带 userIds 时只推送给这些登录用户（聊天等私密事件）
export interface RealtimeEvent {
  type: 'wish' | 'album' | 'chat' | 'friend' | 'notification'
  action: 'created' | 'updated' | 'deleted' | 'revoked' | 'read' | 'typing' | 'nudge'
  actor?: number | null
  userIds?: number[]
  data?: unknown
}
