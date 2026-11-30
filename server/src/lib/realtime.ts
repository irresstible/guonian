import type { Context } from 'hono'
import type { AppEnv } from './env'

// 实时事件：type 对应业务域，action 表示变化类型；
// 带 userIds 时只推送给这些登录用户（聊天等私密事件）
export interface RealtimeEvent {
  type: 'wish' | 'album' | 'chat' | 'friend'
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
  try {
    c.executionCtx.waitUntil(send())
  } catch {
    void send()
  }
}
