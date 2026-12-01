import type { Env } from './env'

// 验证码类短 TTL 数据统一存 KV；D1 不再保留对应表。
// 键前缀按用途区分（注册/找回密码/图形验证码），互不覆盖。
// 明文 code 仅用于演示环境站长排查，生产可删掉该字段。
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

// 图形验证码：只存答案哈希，TTL 到期自动清理
export async function putCaptcha(
  env: Env,
  id: string,
  answerHash: string,
  ttlSeconds: number,
): Promise<void> {
  await env.KV.put(CAPTCHA_PREFIX + id, answerHash, { expirationTtl: ttlSeconds })
}

// 取出即删除：一次性使用，无论对错都作废
export async function takeCaptcha(env: Env, id: string): Promise<string | null> {
  const key = CAPTCHA_PREFIX + id
  const answerHash = await env.KV.get(key)
  await env.KV.delete(key)
  return answerHash
}

// 解析失败视为无记录，避免 KV 中的脏数据让接口直接 500
export async function getCode(
  env: Env,
  kind: CodeKind,
  account: string,
): Promise<CodeRecord | null> {
  const raw = await env.KV.get(CODE_PREFIX[kind] + account)
  if (!raw) return null
  try {
    return JSON.parse(raw) as CodeRecord
  } catch {
    return null
  }
}

// KV 的 TTL 最小 60 秒；剩余时间不足时按 60 秒存，真正的过期仍以 record.expiresAt 为准
export async function putCode(
  env: Env,
  kind: CodeKind,
  account: string,
  record: CodeRecord,
): Promise<void> {
  const remaining = Math.ceil((record.expiresAt - Date.now()) / 1000)
  await env.KV.put(CODE_PREFIX[kind] + account, JSON.stringify(record), {
    expirationTtl: Math.min(86400, Math.max(60, remaining)),
  })
}

export async function deleteCode(env: Env, kind: CodeKind, account: string): Promise<void> {
  await env.KV.delete(CODE_PREFIX[kind] + account)
}
