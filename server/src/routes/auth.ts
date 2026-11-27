import { Hono } from 'hono'
import type { Context } from 'hono'
import { getCookie } from 'hono/cookie'
import type { AppEnv } from '../lib/env'
import { ApiError } from '../lib/errors'
import { hashPassword, randomToken, sha256Hex, verifyPassword } from '../lib/crypto'
import { getJwtSecret, signAccessToken } from '../lib/jwt'
import {
  ACCESS_TTL_SECONDS,
  REFRESH_COOKIE,
  REFRESH_TTL_SECONDS,
  clearAuthCookies,
  setAuthCookies,
} from '../lib/cookies'
import { requireAuth } from '../middleware/auth'

const auth = new Hono<AppEnv>()

const MAX_FAILED_ATTEMPTS = 5
const LOCK_SECONDS = 15 * 60
const MAX_REFRESH_TOKEN_LENGTH = 256
const MAX_AVATAR_BYTES = 2 * 1024 * 1024
const AVATAR_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

interface UserRow {
  id: number
  account: string
  password_hash: string
  password_salt: string
  password_iterations: number
  failed_attempts: number
  locked_until: string | null
}

interface PublicUser {
  id: number
  account: string
  nickname: string
  signature: string
  avatarKey: string | null
  avatarUrl: string | null
}

interface PublicUserRow {
  id: number
  account: string
  nickname: string | null
  signature: string | null
  updated_at: string | null
}

interface RefreshTokenRow {
  id: string
  user_id: number
  account: string
  expires_at: string
  revoked_at: string | null
}

// 注册：创建账号与默认资料，并直接登录
auth.post('/register', async (c) => {
  const body = await readJsonObject(c)
  const account = normalizeAccount(body.account)
  const password = normalizePassword(body.password)
  const nickname = normalizeNickname(body.nickname, account)

  const existing = await c.env.DB.prepare('SELECT id FROM users WHERE account = ?')
    .bind(account)
    .first<{ id: number }>()
  if (existing) throw new ApiError(409, 'ACCOUNT_EXISTS', '该账号已被注册')

  const { hash, salt, iterations } = await hashPassword(password)
  const inserted = await c.env.DB.prepare(
    'INSERT INTO users (account, password_hash, password_salt, password_iterations) VALUES (?, ?, ?, ?) RETURNING id',
  )
    .bind(account, hash, salt, iterations)
    .first<{ id: number }>()
  if (!inserted) throw new ApiError(500, 'INTERNAL', '账号创建失败')

  await c.env.DB.prepare('INSERT INTO profiles (user_id, nickname, signature) VALUES (?, ?, ?)')
    .bind(inserted.id, nickname, '')
    .run()

  await issueSession(c, inserted.id, account)
  const user = await getPublicUser(c.env.DB, inserted.id)
  return c.json({ ok: true, user }, 201)
})

// 登录：连续失败 5 次锁定 15 分钟
auth.post('/login', async (c) => {
  const body = await readJsonObject(c)
  const account = normalizeAccount(body.account)
  const password = normalizePassword(body.password)

  const user = await c.env.DB.prepare(
    `SELECT id, account, password_hash, password_salt, password_iterations, failed_attempts, locked_until
     FROM users WHERE account = ?`,
  )
    .bind(account)
    .first<UserRow>()

  if (!user) throw new ApiError(401, 'INVALID_CREDENTIALS', '账号或密码不正确')

  const now = Date.now()
  if (user.locked_until && Date.parse(user.locked_until) > now) {
    throw new ApiError(423, 'ACCOUNT_LOCKED', '尝试次数过多，账号已临时锁定', {
      retryAfterSeconds: Math.ceil((Date.parse(user.locked_until) - now) / 1000),
    })
  }

  const matched = await verifyPassword(password, user.password_hash, user.password_salt, user.password_iterations)
  if (!matched) {
    const attempts = user.failed_attempts + 1
    const lockedUntil = attempts >= MAX_FAILED_ATTEMPTS ? new Date(now + LOCK_SECONDS * 1000).toISOString() : null
    await c.env.DB.prepare('UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?')
      .bind(attempts, lockedUntil, user.id)
      .run()

    if (lockedUntil) {
      throw new ApiError(423, 'ACCOUNT_LOCKED', '尝试次数过多，账号已临时锁定 15 分钟', {
        retryAfterSeconds: LOCK_SECONDS,
      })
    }
    throw new ApiError(401, 'INVALID_CREDENTIALS', '账号或密码不正确')
  }

  if (user.failed_attempts !== 0 || user.locked_until !== null) {
    await c.env.DB.prepare('UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE id = ?')
      .bind(user.id)
      .run()
  }

  await issueSession(c, user.id, user.account)
  const publicUser = await getPublicUser(c.env.DB, user.id)
  return c.json({ ok: true, user: publicUser })
})

// 刷新：旧刷新令牌立即吊销并轮换新令牌
auth.post('/refresh', async (c) => {
  const rawToken = getCookie(c, REFRESH_COOKIE)
  if (!rawToken || rawToken.length > MAX_REFRESH_TOKEN_LENGTH) {
    clearAuthCookies(c, c.env)
    throw new ApiError(401, 'REFRESH_INVALID', '登录已失效，请重新登录')
  }

  const tokenHash = await sha256Hex(rawToken)
  const row = await c.env.DB.prepare(
    `SELECT rt.id, rt.user_id, rt.expires_at, rt.revoked_at, u.account
     FROM refresh_tokens rt JOIN users u ON u.id = rt.user_id
     WHERE rt.token_hash = ?`,
  )
    .bind(tokenHash)
    .first<RefreshTokenRow>()

  if (!row || row.revoked_at !== null || Date.parse(row.expires_at) <= Date.now()) {
    clearAuthCookies(c, c.env)
    throw new ApiError(401, 'REFRESH_INVALID', '登录已失效，请重新登录')
  }

  await c.env.DB.prepare('UPDATE refresh_tokens SET revoked_at = ? WHERE id = ?')
    .bind(new Date().toISOString(), row.id)
    .run()

  await issueSession(c, row.user_id, row.account)
  const user = await getPublicUser(c.env.DB, row.user_id)
  return c.json({ ok: true, user })
})

// 登出：吊销刷新令牌并清除 Cookie（访问令牌自然过期）
auth.post('/logout', async (c) => {
  const rawToken = getCookie(c, REFRESH_COOKIE)
  if (rawToken && rawToken.length <= MAX_REFRESH_TOKEN_LENGTH) {
    const tokenHash = await sha256Hex(rawToken)
    await c.env.DB.prepare('UPDATE refresh_tokens SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL')
      .bind(new Date().toISOString(), tokenHash)
      .run()
  }
  clearAuthCookies(c, c.env)
  return c.json({ ok: true })
})

// 当前用户资料
auth.get('/me', requireAuth, async (c) => {
  const { id } = c.get('user')
  const user = await getPublicUser(c.env.DB, id)
  if (!user) throw new ApiError(401, 'UNAUTHORIZED', '账号不存在')
  return c.json({ ok: true, user })
})

// 更新资料：昵称与个性签名（头像单独走上传接口）
auth.patch('/me', requireAuth, async (c) => {
  const { id, account } = c.get('user')
  const body = await readJsonObject(c)
  const current = await c.env.DB.prepare('SELECT nickname, signature FROM profiles WHERE user_id = ?')
    .bind(id)
    .first<{ nickname: string; signature: string }>()

  const nickname =
    normalizeProfileNickname(body.nickname) ?? current?.nickname ?? account
  const signature =
    normalizeSignature(body.signature) ?? current?.signature ?? ''

  await c.env.DB.prepare(
    `INSERT INTO profiles (user_id, nickname, signature, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       nickname = excluded.nickname,
       signature = excluded.signature,
       updated_at = excluded.updated_at`,
  )
    .bind(id, nickname, signature, new Date().toISOString())
    .run()

  const user = await getPublicUser(c.env.DB, id)
  if (!user) throw new ApiError(401, 'UNAUTHORIZED', '账号不存在')
  return c.json({ ok: true, user })
})

// 上传头像：存 D1 BLOB，返回带版本参数的访问地址
auth.post('/me/avatar', requireAuth, async (c) => {
  const { id, account } = c.get('user')

  let form: FormData
  try {
    form = await c.req.formData()
  } catch {
    throw new ApiError(400, 'VALIDATION_ERROR', '请使用 multipart/form-data 上传头像')
  }

  const file = form.get('avatar')
  if (!(file instanceof File)) {
    throw new ApiError(400, 'VALIDATION_ERROR', '请选择要上传的头像文件')
  }
  if (file.size === 0 || file.size > MAX_AVATAR_BYTES) {
    throw new ApiError(400, 'VALIDATION_ERROR', '头像大小需在 2MB 以内')
  }
  if (!AVATAR_TYPES[file.type]) {
    throw new ApiError(400, 'VALIDATION_ERROR', '仅支持 JPG、PNG 或 WebP 图片')
  }

  const bytes = await file.arrayBuffer()

  const old = await c.env.DB.prepare('SELECT nickname, signature FROM profiles WHERE user_id = ?')
    .bind(id)
    .first<{ nickname: string; signature: string }>()

  await c.env.DB.prepare(
    `INSERT INTO profiles (user_id, nickname, signature, avatar_bytes, avatar_mime, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       avatar_bytes = excluded.avatar_bytes,
       avatar_mime = excluded.avatar_mime,
       updated_at = excluded.updated_at`,
  )
    .bind(
      id,
      old?.nickname ?? account,
      old?.signature ?? '',
      bytes,
      file.type,
      new Date().toISOString(),
    )
    .run()

  const user = await getPublicUser(c.env.DB, id)
  if (!user) throw new ApiError(401, 'UNAUTHORIZED', '账号不存在')
  return c.json({ ok: true, user })
})

async function issueSession(c: Context<AppEnv>, userId: number, account: string): Promise<void> {
  const secret = getJwtSecret(c.env)
  const accessToken = await signAccessToken({ sub: userId, account }, secret, ACCESS_TTL_SECONDS)

  const refreshToken = `${crypto.randomUUID()}.${randomToken(32)}`
  const tokenHash = await sha256Hex(refreshToken)
  const expiresAt = new Date(Date.now() + REFRESH_TTL_SECONDS * 1000).toISOString()

  await c.env.DB.prepare(
    'INSERT INTO refresh_tokens (id, user_id, token_hash, expires_at) VALUES (?, ?, ?, ?)',
  )
    .bind(crypto.randomUUID(), userId, tokenHash, expiresAt)
    .run()

  setAuthCookies(c, c.env, accessToken, refreshToken)
}

async function getPublicUser(db: D1Database, userId: number): Promise<PublicUser | null> {
  const row = await db
    .prepare(
      `SELECT u.id, u.account, p.nickname, p.signature,
              (p.avatar_bytes IS NOT NULL AND p.avatar_mime IS NOT NULL) AS has_avatar,
              p.updated_at
       FROM users u LEFT JOIN profiles p ON p.user_id = u.id
       WHERE u.id = ?`,
    )
    .bind(userId)
    .first<{
      id: number
      account: string
      nickname: string | null
      signature: string | null
      has_avatar: number
      updated_at: string | null
    }>()

  if (!row) return null
  const hasAvatar = Boolean(row.has_avatar)
  return {
    id: row.id,
    account: row.account,
    nickname: row.nickname ?? row.account,
    signature: row.signature ?? '',
    avatarKey: null,
    avatarUrl: hasAvatar
      ? `/api/v1/avatars/${row.id}?v=${encodeURIComponent(row.updated_at ?? '')}`
      : null,
  }
}

async function readJsonObject(c: Context<AppEnv>): Promise<Record<string, unknown>> {
  let data: unknown
  try {
    data = await c.req.json()
  } catch {
    throw new ApiError(400, 'VALIDATION_ERROR', '请求体必须是合法的 JSON')
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    throw new ApiError(400, 'VALIDATION_ERROR', '请求体必须是 JSON 对象')
  }
  return data as Record<string, unknown>
}

function normalizeAccount(value: unknown): string {
  const account = typeof value === 'string' ? value.trim().toLowerCase() : ''
  if (account.length < 2 || account.length > 32) {
    throw new ApiError(400, 'VALIDATION_ERROR', '账号长度需为 2-32 个字符', { field: 'account' })
  }
  if (/\s/u.test(account)) {
    throw new ApiError(400, 'VALIDATION_ERROR', '账号不能包含空格', { field: 'account' })
  }
  return account
}

function normalizePassword(value: unknown): string {
  const password = typeof value === 'string' ? value : ''
  if (password.length < 6 || password.length > 128) {
    throw new ApiError(400, 'VALIDATION_ERROR', '密码长度需为 6-128 个字符', { field: 'password' })
  }
  return password
}

function normalizeNickname(value: unknown, account: string): string {
  if (value === undefined || value === null || value === '') return account
  if (typeof value !== 'string') {
    throw new ApiError(400, 'VALIDATION_ERROR', '昵称必须是字符串', { field: 'nickname' })
  }
  const nickname = value.trim()
  if (nickname.length === 0) return account
  if (nickname.length > 20) {
    throw new ApiError(400, 'VALIDATION_ERROR', '昵称不能超过 20 个字符', { field: 'nickname' })
  }
  return nickname
}

// 资料更新时昵称和签名都是可选字段，未传表示保持原值
function normalizeProfileNickname(value: unknown): string | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'string') {
    throw new ApiError(400, 'VALIDATION_ERROR', '昵称必须是字符串', { field: 'nickname' })
  }
  const nickname = value.trim()
  if (nickname.length < 1 || nickname.length > 20) {
    throw new ApiError(400, 'VALIDATION_ERROR', '昵称长度需为 1-20 个字符', { field: 'nickname' })
  }
  return nickname
}

function normalizeSignature(value: unknown): string | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'string') {
    throw new ApiError(400, 'VALIDATION_ERROR', '个性签名必须是字符串', { field: 'signature' })
  }
  const signature = value.trim()
  if (signature.length > 60) {
    throw new ApiError(400, 'VALIDATION_ERROR', '个性签名不能超过 60 个字符', { field: 'signature' })
  }
  return signature
}

export default auth
