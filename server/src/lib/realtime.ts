// 业务侧实时事件的定义与广播入口。
// 业务接口只描述“发生了什么”（type/action/数据），
// 真正的连接管理与定向投递由全局 RealtimeHub（DO）负责。

import type { Context } from 'hono'
import type { AppEnv } from './env'

// 实时事件：type 对应业务域，action 表示变化类型；
// 带 userIds 时只推送给这些登录用户（聊天等私密事件）
export interface RealtimeEvent {
  type: 'wish' | 'album' | 'chat' | 'friend' | 'notification'
  // typing / nudge 只做即时广播，不落库
  action: 'created' | 'updated' | 'deleted' | 'revoked' | 'read' | 'typing' | 'nudge'
  // 操作者用户 id，便于客户端识别本人触发
  actor?: number | null
  userIds?: number[]
  data?: unknown
}

// 向所有在线客户端广播；广播失败只记日志，不影响业务请求
export function broadcast(c: Context<AppEnv>, event: RealtimeEvent): void {
  const send = async () => {
    try {
      // 统一投递到名为 global 的 DO 实例，所有页面共享同一个广播中心
      const hub = c.env.REALTIME
      await hub.get(hub.idFromName('global')).fetch('https://realtime.internal/broadcast', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(event),
      })
    } catch (error) {
      console.error('[realtime] 广播失败', error)
    }
  }
  // 广播属于旁路逻辑，用 waitUntil 异步执行，不阻塞也不影响主请求
  try {
    c.executionCtx.waitUntil(send())
  } catch {
    // 无执行上下文（如单测）时退化为直接触发
    void send()
  }
}
