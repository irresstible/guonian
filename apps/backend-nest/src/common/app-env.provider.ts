// 应用上下文工厂：组装 AppEnv（DB/KV/图片存储/实时广播/JWT 密钥），与 Express 版 index.ts 对应。
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { randomBytes } from 'node:crypto'
import { FactoryProvider } from '@nestjs/common'
import { openDatabase } from './db'
import { KvStore } from './kv'
import { ImageStore } from './storage'
import { RealtimeService } from './realtime'
import { APP_ENV, type AppEnv } from './app-env'

// 基准目录：默认取进程工作目录（backend-nest/），生产可用 BASE_DIR 覆盖
export function baseDir(): string {
  return process.env.BASE_DIR ? resolve(process.env.BASE_DIR) : process.cwd()
}

export function dataDir(): string {
  return process.env.DATA_DIR ?? join(baseDir(), 'data')
}

// JWT 密钥：优先环境变量；否则持久化到 data/.jwt-secret，重启后已登录会话不失效
function loadJwtSecret(dir: string): string {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET
  const file = join(dir, '.jwt-secret')
  try {
    if (existsSync(file)) {
      const existing = readFileSync(file, 'utf8').trim()
      if (existing) return existing
    }
  } catch {
    // 读取失败则重新生成
  }
  const secret = randomBytes(48).toString('hex')
  writeFileSync(file, secret)
  return secret
}

export const appEnvProvider: FactoryProvider<AppEnv> = {
  provide: APP_ENV,
  useFactory: (realtime: RealtimeService): AppEnv => {
    const data = dataDir()
    mkdirSync(join(data, 'uploads'), { recursive: true })
    const db = openDatabase(join(data, 'newyears.db'), process.env.MIGRATIONS_DIR ?? join(baseDir(), 'migrations'))
    const env: AppEnv = {
      db,
      kv: new KvStore(db),
      images: new ImageStore(join(data, 'uploads')),
      broadcast: (event) => realtime.broadcast(event),
      APP_ENV: process.env.APP_ENV ?? 'development',
      JWT_SECRET: loadJwtSecret(data),
    }
    // 实时通道握手时校验 JWT 需要同一个密钥
    realtime.setJwtSecret(env.JWT_SECRET)
    return env
  },
  inject: [RealtimeService],
}
