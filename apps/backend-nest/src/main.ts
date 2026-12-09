// NestJS 版后端入口：全局异常过滤器 + Cookie 解析 + /api 404 + 静态托管 + WebSocket 实时通道。
// API 契约与 Express 版 backend/、原 Workers 版 server/ 完全一致。
import 'reflect-metadata'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import type { Request, Response, NextFunction } from 'express'
import express from 'express'
import cookieParser from 'cookie-parser'
import { AppModule } from './app.module'
import { AllExceptionsFilter } from './common/all-exceptions.filter'
import { RealtimeService } from './common/realtime'
import { baseDir } from './common/app-env.provider'

const PORT = Number(process.env.PORT) || 8787
const FRONTEND_DIST = process.env.FRONTEND_DIST ?? join(baseDir(), '..', 'frontend', 'dist')

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule)

  // 全局异常过滤器：统一错误结构 { ok:false, error:{code,message,details} }
  app.useGlobalFilters(new AllExceptionsFilter())

  // Cookie 解析：守卫读取访问令牌 Cookie
  const server = app.getHttpAdapter().getInstance() as import('express').Express
  server.use(cookieParser())

  // 注册全部路由
  await app.init()

  // 未匹配的 /api 路由返回 JSON 404（置于 Nest 路由之后，静态资源之前）
  server.use('/api', (req: Request, res: Response) => {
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
    server.use(express.static(FRONTEND_DIST))
    server.use((req: Request, res: Response, next: NextFunction) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next()
      res.sendFile(join(FRONTEND_DIST, 'index.html'))
    })
  }

  await app.listen(PORT)
  const httpServer = app.getHttpServer()
  // WebSocket 实时通道（/api/v1/realtime 协议升级）
  app.get(RealtimeService).attach(httpServer)

  console.log(`[newyears-backend-nest] listening on http://127.0.0.1:${PORT} (env=${process.env.APP_ENV ?? 'development'})`)
}

void bootstrap()
