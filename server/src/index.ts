import { Hono } from 'hono'
import type { AppEnv } from './lib/env'
import { ApiError, errorResponse } from './lib/errors'
import auth from './routes/auth'
import avatars from './routes/avatars'
import chat from './routes/chat'
import photos from './routes/photos'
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

app.route('/api/v1/auth', auth)
app.route('/api/v1/avatars', avatars)
app.route('/api/v1/photos', photos)
app.route('/api/v1', chat)
app.route('/api/v1/realtime', realtime)
app.route('/api/v1/wishes', wishes)

// 未匹配路由：/api 下的请求返回 JSON 404，其余交给静态资源（SPA 回退到 index.html）
app.notFound((c) => {
  const isApi = c.req.path.startsWith('/api/')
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
