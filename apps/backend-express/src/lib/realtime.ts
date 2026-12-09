// 实时通道：进程内 WebSocket hub，替代原全局 RealtimeHub（Durable Object）。
// 所有在线页面（含游客）共用同一个广播中心；业务接口通过 broadcast() 推送事件，
// 带 userIds 的事件只投递给对应登录用户的连接。客户端心跳：ping → pong。
import type { IncomingMessage } from 'node:http'
import type { Server } from 'node:http'
import type { Duplex } from 'node:stream'
import { WebSocketServer, type WebSocket } from 'ws'
import type { AppEnv, RealtimeEvent } from './env.js'
import { verifyAccessToken } from './jwt.js'
import { ACCESS_COOKIE } from './cookies.js'

interface Client {
  ws: WebSocket
  userId: number | null
}

const clients = new Set<Client>()

// 握手前的可选鉴权：优先 Authorization Bearer，其次 HttpOnly Cookie；
// 游客为 null，收不到 userIds 定向的私密事件
async function resolveUserId(req: IncomingMessage, env: AppEnv): Promise<number | null> {
  const authorization = req.headers.authorization
  let token: string | null = null
  if (typeof authorization === 'string' && authorization.startsWith('Bearer ')) {
    token = authorization.slice(7).trim() || null
  }
  if (!token) {
    const header = req.headers.cookie ?? ''
    for (const part of header.split(';')) {
      const trimmed = part.trim()
      if (trimmed.startsWith(`${ACCESS_COOKIE}=`)) {
        token = decodeURIComponent(trimmed.slice(ACCESS_COOKIE.length + 1))
        break
      }
    }
  }
  if (!token) return null
  try {
    const payload = await verifyAccessToken(token, env.JWT_SECRET)
    return payload ? Number(payload.sub) : null
  } catch {
    return null
  }
}

export function attachRealtime(server: Server, env: AppEnv): void {
  const wss = new WebSocketServer({ noServer: true })

  server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const pathname = (req.url ?? '/').split('?')[0]
    // 实时通道固定为 /api/v1/realtime；其他升级请求直接拒绝
    if (pathname !== '/api/v1/realtime') {
      socket.destroy()
      return
    }
    void resolveUserId(req, env).then((userId) => {
      if (socket.destroyed) return
      wss.handleUpgrade(req, socket, head, (ws) => {
        const client: Client = { ws, userId }
        clients.add(client)
        ws.on('message', (data) => {
          // 客户端心跳：回 pong 保活并探测断线
          if (String(data) === 'ping') {
            try {
              ws.send('pong')
            } catch {
              // 连接已关闭，忽略
            }
          }
        })
        ws.on('close', () => clients.delete(client))
        ws.on('error', () => {
          clients.delete(client)
          try {
            ws.close(1011, 'websocket error')
          } catch {
            // 已关闭，忽略
          }
        })
      })
    })
  })
}

// 向所有在线客户端广播；广播失败只记日志，不影响业务请求
export function broadcast(env: AppEnv, event: RealtimeEvent): void {
  // userIds 只用于路由，不发给客户端
  const { userIds, ...payload } = event
  const message = JSON.stringify(payload)
  for (const client of clients) {
    if (userIds && (client.userId === null || !userIds.includes(client.userId))) continue
    try {
      client.ws.send(message)
    } catch {
      try {
        client.ws.close(1011, 'send failed')
      } catch {
        // 连接已关闭，忽略
      }
      clients.delete(client)
    }
  }
}
