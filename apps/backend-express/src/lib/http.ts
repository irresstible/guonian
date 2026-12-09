// 请求级通用工具：上下文构建、JSON 读取、multipart 文件读取、公共缓存头。
// 路由层从 Hono 语境迁移过来时统一使用这里的助手。
import type { Request, Response } from 'express'
import multer from 'multer'
import { ApiError } from './errors.js'
import type { AppEnv, AuthUser, Ctx } from './env.js'

// AppEnv 单例：index.ts 启动时绑定，路由内 makeCtx(req) 取用
let appEnvRef: AppEnv | null = null

export function bindAppEnv(env: AppEnv): void {
  appEnvRef = env
}

export function getAppEnv(): AppEnv {
  if (!appEnvRef) throw new Error('AppEnv 尚未绑定')
  return appEnvRef
}

export function makeCtx(req: Request): Ctx {
  return { env: getAppEnv(), user: req.user }
}

export function currentUser(req: Request): AuthUser {
  if (!req.user) throw new ApiError(401, 'UNAUTHORIZED', '请先登录')
  return req.user
}

// 读取 JSON 对象请求体；解析失败或不是对象都按校验错误处理
export function readJsonObject(req: Request): Record<string, unknown> {
  const data = req.body
  if (data === undefined) {
    throw new ApiError(400, 'VALIDATION_ERROR', '请求体必须是合法的 JSON')
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    throw new ApiError(400, 'VALIDATION_ERROR', '请求体必须是 JSON 对象')
  }
  return data as Record<string, unknown>
}

// 上传文件的统一读取视图，字段语义对齐原 Workers 的 File：
// size / type 对应 file.size / file.type，arrayBuffer() 供二进制入库
export interface UploadedFile {
  buffer: Buffer
  mimetype: string
  size: number
  arrayBuffer(): ArrayBuffer
}

export function getUploadedFile(req: Request, field: string): UploadedFile | null {
  const files = (req as Request & { files?: Array<{ fieldname: string; buffer: Buffer; mimetype: string; size: number }> })
    .files
  if (!files) return null
  const file = files.find((f) => f.fieldname === field)
  if (!file || file.size === 0) return null
  return {
    buffer: file.buffer,
    mimetype: file.mimetype,
    size: file.size,
    arrayBuffer: () => file.buffer.buffer.slice(file.buffer.byteOffset, file.buffer.byteOffset + file.buffer.byteLength) as ArrayBuffer,
  }
}

// 游客可读的公开列表：响应带短缓存头（原边缘缓存语义：20 秒内直接命中，SWR 兜底）
export function setPublicCache(res: Response): void {
  res.set('Cache-Control', 'public, max-age=20, stale-while-revalidate=40')
}

// 查询参数统一取字符串（Express 5 的 req.query 值可能是 string | string[]）
export function queryParam(req: Request, name: string): string | undefined {
  const value = req.query[name]
  if (Array.isArray(value)) return value[0] as string | undefined
  return value as string | undefined
}

// multipart 上传共用实例：内存存储，单文件上限 6MB（照片 5MB 为最大业务限制）
function makeUploadAny() {
  return multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 6 * 1024 * 1024 },
  }).any()
}
export const uploadAny = makeUploadAny()
