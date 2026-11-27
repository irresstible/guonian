import type { Env } from './env'

// D1 访问入口：后续业务 handler 统一从这里取数据库，避免各处重复声明类型。
export function getDb(env: Env): D1Database {
  return env.DB
}

// D1 读取 BLOB 时可能返回 ArrayBuffer 或字节数组（number[]），
// 直接传给 Response 会被当作字符串拼成 "255,216,..."，必须先归一成 Uint8Array。
export function blobToBytes(value: unknown): Uint8Array {
  if (value instanceof ArrayBuffer) return new Uint8Array(value)
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
  }
  if (Array.isArray(value)) return new Uint8Array(value as number[])
  return new Uint8Array(0)
}
