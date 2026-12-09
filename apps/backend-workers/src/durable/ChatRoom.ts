import { DurableObject } from 'cloudflare:workers'
import type { Env } from '../lib/env'

// 每个聊天会话（一对好友）一个房间实例，由 CHAT_ROOM 命名空间按会话 id 定位。
// 当前只搭骨架：完成 WebSocket 握手与连接管理，
// 消息持久化（D1）与广播逻辑在鉴权/聊天接口阶段补充。
export class ChatRoom extends DurableObject<Env> {
  async fetch(request: Request): Promise<Response> {
    // 只处理 WebSocket 升级，普通 HTTP 请求明确拒绝
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('Expected WebSocket upgrade', { status: 426 })
    }

    const pair = new WebSocketPair()
    // 双向端点：client 交给浏览器，server 留在 DO 侧接收消息
    const [client, server] = Object.values(pair) as [WebSocket, WebSocket]

    // Hibernation API：连接空闲时 DO 可休眠，降低费用
    this.ctx.acceptWebSocket(server)

    return new Response(null, { status: 101, webSocket: client })
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    // 占位：后续实现消息落库、广播给对端、回执
    if (typeof message === 'string') {
      ws.send(JSON.stringify({ type: 'echo', data: message }))
    }
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    // 收到关闭帧时同步关闭服务端端点，让 DO 及时回收连接
    ws.close(code, reason)
  }
}
