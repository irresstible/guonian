import { Hono } from 'hono'
import type { AppEnv, AuthUser } from '../lib/env'
import { optionalAuth } from '../middleware/auth'

const realtime = new Hono<AppEnv>()

// WebSocket 实时通道：游客也可连接（接收祝福墙/相册公开更新）；
// 登录用户由服务端注入 userId，聊天等定向事件只推送给对应的登录连接。
realtime.get('/', optionalAuth, (c) => {
  const user = c.get('user') as AuthUser | undefined
  // 内部身份头只信任服务端注入，先清掉客户端可能伪造的同名头
  const headers = new Headers(c.req.raw.headers)
  headers.delete('x-user-id')
  if (user) headers.set('x-user-id', String(user.id))
  // 转发原始升级请求，运行时据此完成 WebSocket 握手
  const request = new Request(c.req.raw, { headers })
  const hub = c.env.REALTIME
  return hub.get(hub.idFromName('global')).fetch(request)
})

export default realtime
