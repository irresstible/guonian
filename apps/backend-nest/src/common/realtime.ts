// 实时通道服务：进程内 WebSocket hub（与 Express 版 realtime.ts 相同），替代原 RealtimeHub DO。
// 所有在线页面（含游客）共用一个广播中心；业务接口通过 env.broadcast() 推送事件，
// 带 userIds 的事件只投递给对应登录用户的连接。客户端心跳：ping → pong。
import { Injectable } from '@nestjs/common'
import type { IncomingMessage } from 'node:http'
import type { Server } from 'node:http'
import type { Duplex } from 'node:stream'
import { WebSocketServer, type WebSocket } from 'ws'
import type { RealtimeEvent } from './app-env'
import { verifyAccessToken } from './jwt'
import { ACCESS_COOKIE } from './cookies'

interface Client {
  ws: WebSocket
  userId: number | null
}

// 握手前的可选鉴权：优先 Authorization Bearer，其次 HttpOnly Cookie；
// 游客为 null，收不到 userIds 定向的私密事件
async function resolveUserId(req: IncomingMessage, jwtSecret: string): Promise<number | null> {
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
    const payload = await verifyAccessToken(token, jwtSecret)
    return payload ? Number(payload.sub) : null
  } catch {
    return null
  }
}

@Injectable()
export class RealtimeService {
  private readonly clients = new Set<Client>()
  private jwtSecret = ''

  // 注入签名密钥（AppEnv 工厂完成后调用）
  setJwtSecret(secret: string): void {
    this.jwtSecret = secret
  }

  // 挂到 HTTP 服务器上处理 /api/v1/realtime 的协议升级
  attach(server: Server): void {
    const wss = new WebSocketServer({ noServer: true })

    server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
      const pathname = (req.url ?? '/').split('?')[0]
      // 实时通道固定为 /api/v1/realtime；其他升级请求直接拒绝
      if (pathname !== '/api/v1/realtime') {
        socket.destroy()
        return
      }
      void resolveUserId(req, this.jwtSecret).then((userId) => {
        if (socket.destroyed) return
        wss.handleUpgrade(req, socket, head, (ws) => {
          const client: Client = { ws, userId }
          this.clients.add(client)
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
          ws.on('close', () => this.clients.delete(client))
          ws.on('error', () => {
            this.clients.delete(client)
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
  broadcast(event: RealtimeEvent): void {
    // userIds 只用于路由，不发给客户端
    const { userIds, ...payload } = event
    const message = JSON.stringify(payload)
    for (const client of this.clients) {
      if (userIds && (client.userId === null || !userIds.includes(client.userId))) continue
      try {
        client.ws.send(message)
      } catch {
        try {
          client.ws.close(1011, 'send failed')
        } catch {
          // 连接已关闭，忽略
        }
        this.clients.delete(client)
      }
    }
  }
}
