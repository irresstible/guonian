// Express 版后端入口：挂载 /api/v1 路由，处理 404 与全局异常，
// 并承载 WebSocket 实时通道（/api/v1/realtime）。
// 生产构建后可直接托管 frontend/dist 静态资源（与原 Workers ASSETS 行为一致）。
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { join, resolve } from 'node:path'
import express, { type NextFunction, type Request, type Response } from 'express'
import cookieParser from 'cookie-parser'
import multer from 'multer'
import { ApiError, errorResponse } from './lib/errors.js'
import { openDatabase } from './lib/db.js'
import { KvStore } from './lib/kv.js'
import { ImageStore } from './lib/storage.js'
import { bindAppEnv } from './lib/http.js'
import { broadcast, attachRealtime } from './lib/realtime.js'
import type { AppEnv } from './lib/env.js'
import auth from './routes/auth.js'
import avatars from './routes/avatars.js'
import chat from './routes/chat.js'
import notifications from './routes/notifications.js'
import photos from './routes/photos.js'
import search from './routes/search.js'
import wishes from './routes/wishes.js'

// 基准目录：默认取进程工作目录（backend/），生产可用 BASE_DIR 覆盖；
// 相对导入（如 import.meta.url）在 src/ 与 dist/ 运行时层级不同，不可靠
const BASE_DIR = process.env.BASE_DIR ? resolve(process.env.BASE_DIR) : process.cwd()
const DATA_DIR = process.env.DATA_DIR ?? join(BASE_DIR, 'data')
const MIGRATIONS_DIR = process.env.MIGRATIONS_DIR ?? join(BASE_DIR, 'migrations')
const UPLOADS_DIR = join(DATA_DIR, 'uploads')
// 构建后的前端目录：存在时托管静态资源（SPA 回退）
const FRONTEND_DIST = process.env.FRONTEND_DIST ?? join(BASE_DIR, '..', 'frontend', 'dist')

const PORT = Number(process.env.PORT) || 8787
const APP_ENV = process.env.APP_ENV ?? 'development'

mkdirSync(UPLOADS_DIR, { recursive: true })

// JWT 密钥：优先环境变量；否则持久化到 data/.jwt-secret，重启后已登录会话不失效
function loadJwtSecret(): string {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET
  const file = join(DATA_DIR, '.jwt-secret')
  try {
    const existing = readFileSync(file, 'utf8').trim()
    if (existing) return existing
  } catch {
    // 文件不存在则生成
  }
  const secret = randomBytes(48).toString('hex')
  writeFileSync(file, secret)
  return secret
}

const db = openDatabase(join(DATA_DIR, 'newyears.db'), MIGRATIONS_DIR)

const env: AppEnv = {
  db,
  kv: new KvStore(db),
  images: new ImageStore(UPLOADS_DIR),
  broadcast: (event) => broadcast(env, event),
  APP_ENV,
  JWT_SECRET: loadJwtSecret(),
}
bindAppEnv(env)

const app = express()

// 健康检查：用于本地联调和部署后探活
app.get('/api/v1/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'newyears-backend',
    env: APP_ENV,
    time: new Date().toISOString(),
  })
})

// JSON 请求体；multipart 由各上传路由的 multer 中间件处理，二者互不干扰
app.use(express.json({ limit: '1mb' }))
app.use(cookieParser())

// 业务路由统一挂载，具体路径由各模块内部再细分
app.use('/api/v1/auth', auth)
app.use('/api/v1/avatars', avatars)
app.use('/api/v1/notifications', notifications)
app.use('/api/v1/photos', photos)
app.use('/api/v1/search', search)
app.use('/api/v1', chat)
app.use('/api/v1/wishes', wishes)

// 未匹配的 /api 路由返回 JSON 404
app.use('/api', (req, res) => {
  res.status(404).json({
    ok: false,
    error: {
      code: 'NOT_FOUND',
      message: `接口不存在：${req.method} ${req.originalUrl}`,
    },
  })
})

// 静态资源 + SPA 回退：与原 Workers assets 的 single-page-application 行为一致
if (existsSync(FRONTEND_DIST)) {
  app.use(express.static(FRONTEND_DIST))
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next()
    res.sendFile(join(FRONTEND_DIST, 'index.html'))
  })
}

// 已知 ApiError 走统一结构；未知异常只记日志，对外不暴露堆栈
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof ApiError) return errorResponse(res, err)
  if (err instanceof multer.MulterError) {
    const message =
      err.code === 'LIMIT_FILE_SIZE' ? '上传文件大小超出限制' : '上传格式不正确'
    return errorResponse(res, new ApiError(400, 'VALIDATION_ERROR', message))
  }
  // JSON 请求体解析失败（express.json 抛出的 SyntaxError）
  if (err instanceof SyntaxError && 'body' in (err as object)) {
    return errorResponse(res, new ApiError(400, 'VALIDATION_ERROR', '请求体必须是合法的 JSON'))
  }
  console.error('[unhandled]', err)
  return errorResponse(res, new ApiError(500, 'INTERNAL', '服务器内部错误'))
})

const server = createServer(app)
attachRealtime(server, env)

server.listen(PORT, () => {
  console.log(`[newyears-backend] listening on http://127.0.0.1:${PORT} (env=${APP_ENV})`)
})
