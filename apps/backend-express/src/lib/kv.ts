// 短 TTL 数据（验证码等）的 KV 兼容实现，落在 SQLite kv_store 表。
// 键前缀按用途区分（注册/找回密码/图形验证码），与原 Cloudflare KV 语义一致。
import type { Db } from './db.js'

const CAPTCHA_PREFIX = 'captcha:'
const CODE_PREFIX = { reg: 'code:reg:', reset: 'code:reset:' } as const

export type CodeKind = keyof typeof CODE_PREFIX

export interface CodeRecord {
  hash: string
  code: string
  expiresAt: number
  createdAt: number
  attempts: number
}

export class KvStore {
  constructor(private readonly db: Db) {}

  // 顺手清理过期键；验证码量小，惰性清理足够
  private purgeExpired(): void {
    this.db
      .prepare('DELETE FROM kv_store WHERE expires_at <= ?')
      .bind(Date.now())
      .run()
      .catch(() => {})
  }

  async put(key: string, value: string, ttlSeconds?: number): Promise<void> {
    this.purgeExpired()
    // KV 的 TTL 最小 60 秒；不传 TTL 时长期保存（当前只有验证码用，均带 TTL）
    const ttl = Math.max(60, ttlSeconds ?? 86400)
    const expiresAt = Date.now() + ttl * 1000
    await this.db
      .prepare(
        `INSERT INTO kv_store (key, value, expires_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, expires_at = excluded.expires_at`,
      )
      .bind(key, value, expiresAt)
      .run()
  }

  async get(key: string): Promise<string | null> {
    this.purgeExpired()
    const row = await this.db
      .prepare('SELECT value FROM kv_store WHERE key = ? AND expires_at > ?')
      .bind(key, Date.now())
      .first<{ value: string }>()
    return row?.value ?? null
  }

  // 取出即删除：一次性使用
  async take(key: string): Promise<string | null> {
    const row = await this.db
      .prepare('DELETE FROM kv_store WHERE key = ? AND expires_at > ? RETURNING value')
      .bind(key, Date.now())
      .first<{ value: string }>()
    return row?.value ?? null
  }

  async delete(key: string): Promise<void> {
    await this.db.prepare('DELETE FROM kv_store WHERE key = ?').bind(key).run()
  }
}

// 图形验证码：只存答案哈希，TTL 到期自动清理
export async function putCaptcha(
  env: { kv: KvStore },
  id: string,
  answerHash: string,
  ttlSeconds: number,
): Promise<void> {
  await env.kv.put(CAPTCHA_PREFIX + id, answerHash, ttlSeconds)
}

// 取出即删除：一次性使用，无论对错都作废
export async function takeCaptcha(env: { kv: KvStore }, id: string): Promise<string | null> {
  return env.kv.take(CAPTCHA_PREFIX + id)
}

// 解析失败视为无记录，避免脏数据让接口直接 500
export async function getCode(
  env: { kv: KvStore },
  kind: CodeKind,
  account: string,
): Promise<CodeRecord | null> {
  const raw = await env.kv.get(CODE_PREFIX[kind] + account)
  if (!raw) return null
  try {
    return JSON.parse(raw) as CodeRecord
  } catch {
    return null
  }
}

// 剩余时间不足 60 秒时按 60 秒存，真正的过期仍以 record.expiresAt 为准
export async function putCode(
  env: { kv: KvStore },
  kind: CodeKind,
  account: string,
  record: CodeRecord,
): Promise<void> {
  const remaining = Math.ceil((record.expiresAt - Date.now()) / 1000)
  await env.kv.put(CODE_PREFIX[kind] + account, JSON.stringify(record), Math.min(86400, Math.max(60, remaining)))
}

export async function deleteCode(
  env: { kv: KvStore },
  kind: CodeKind,
  account: string,
): Promise<void> {
  await env.kv.delete(CODE_PREFIX[kind] + account)
}
