// Worker 入口：挂载 /api/v1 路由，并处理 404 与全局异常。
// API 与前端静态资源同域：/api 下返回 JSON，其余 GET/HEAD 交给 ASSETS。
// Durable Object 类必须在此导出，运行时才能实例化。

import { Hono } from 'hono'
import type { AppEnv } from './lib/env'
import { ApiError, errorResponse } from './lib/errors'
import auth from './routes/auth'
import avatars from './routes/avatars'
import chat from './routes/chat'
import notifications from './routes/notifications'
import photos from './routes/photos'
import search from './routes/search'
import realtime from './routes/realtime'
import wishes from './routes/wishes'
import { ChatRoom } from './durable/ChatRoom'

const app = new Hono<AppEnv>()

// 健康检查：用于本地联调和部署后探活
app.get('/api/v1/health', (c) =>
  c.json({
    ok: true,
    service: 'newyears-api',
    env: c.env.APP_ENV,
    time: new Date().toISOString(),
  }),
)

// 业务路由统一挂载，具体路径由各模块内部再细分
app.route('/api/v1/auth', auth)
app.route('/api/v1/avatars', avatars)
app.route('/api/v1/notifications', notifications)
app.route('/api/v1/photos', photos)
app.route('/api/v1/search', search)
app.route('/api/v1', chat)
app.route('/api/v1/realtime', realtime)
app.route('/api/v1/wishes', wishes)

// 未匹配路由：/api 下的请求返回 JSON 404，其余交给静态资源（SPA 回退到 index.html）
app.notFound((c) => {
  const isApi = c.req.path.startsWith('/api/')
  // 非 API 的 GET/HEAD 视为静态资源请求，交给 ASSETS 做 SPA 回退
  const isAssetRequest = c.req.method === 'GET' || c.req.method === 'HEAD'
  if (!isApi && isAssetRequest) {
    return c.env.ASSETS.fetch(c.req.raw)
  }
  return c.json(
    {
      ok: false,
      error: {
        code: 'NOT_FOUND',
        message: `接口不存在：${c.req.method} ${c.req.path}`,
      },
    },
    404,
  )
})

app.onError((err, c) => {
  // 已知 ApiError 走统一结构；未知异常只记日志，对外不暴露堆栈
  if (err instanceof ApiError) return errorResponse(c, err)
  console.error('[unhandled]', err)
  return c.json(
    {
      ok: false,
      error: { code: 'INTERNAL', message: '服务器内部错误' },
    },
    500,
  )
})

// Durable Object 需要在入口文件导出，供运行时实例化
export { ChatRoom }
export { RealtimeHub } from './durable/RealtimeHub'

export default app
