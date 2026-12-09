import { DurableObject } from 'cloudflare:workers'
import type { Env } from '../lib/env'
import type { RealtimeEvent } from '../lib/realtime'

// 全局实时广播中心：所有在线页面（含游客）共用一个实例。
// 业务接口通过内部 /broadcast 推送事件，聊天类事件按 userIds 定向发送。
export class RealtimeHub extends DurableObject<Env> {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)

    // 内部广播入口：由业务 Worker 调用
    if (url.pathname.endsWith('/broadcast')) {
      if (request.method !== 'POST') return new Response('Method Not Allowed', { status: 405 })
      const event = (await request.json()) as RealtimeEvent
      this.broadcast(event)
      return new Response('ok')
    }

    // 其余请求按 WebSocket 升级处理（原请求由 Worker 转发而来）
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('Expected WebSocket upgrade', { status: 426 })
    }

    // 握手时由 Worker 校验登录态并注入用户 id，游客为 null
    const userId = Number(request.headers.get('x-user-id')) || null
    const pair = new WebSocketPair()
    const [client, server] = Object.values(pair) as [WebSocket, WebSocket]
    // Hibernation API：连接空闲时 DO 可休眠，降低费用
    this.ctx.acceptWebSocket(server)
    server.serializeAttachment({ userId })
    return new Response(null, { status: 101, webSocket: client })
  }

  private broadcast(event: RealtimeEvent) {
    // userIds 只用于路由，不发给客户端
    const { userIds, ...payload } = event
    const message = JSON.stringify(payload)
    for (const ws of this.ctx.getWebSockets()) {
      if (userIds) {
        const meta = ws.deserializeAttachment() as { userId?: number | null } | null
        const uid = meta?.userId ?? null
        if (uid === null || !userIds.includes(uid)) continue
      }
      try {
        ws.send(message)
      } catch {
        try {
          ws.close(1011, 'send failed')
        } catch {
          // 连接已关闭，忽略
        }
      }
    }
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    // 客户端心跳：回 pong 保活并探测断线
    if (message === 'ping') ws.send('pong')
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    ws.close(code, reason)
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    ws.close(1011, 'websocket error')
  }
}
