// 认证与账号接口（对应 Express 版 auth.ts）：图形验证码、注册、登录、令牌刷新与轮换、
// 登录设备管理、找回密码、资料更新、密码修改、注销与头像上传。
import {
  Controller,
  Delete,
  Get,
  Inject,
  Patch,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common'
import type { Request, Response } from 'express'
import { APP_ENV, type AppEnv, type AuthUser } from '../../common/app-env'
import { ApiError } from '../../common/errors'
import { deleteCode, getCode, putCaptcha, putCode, takeCaptcha, type CodeKind } from '../../common/kv'
import { deleteImages, putImage } from '../../common/storage'
import { hashPassword, randomToken, sha256Hex, timingSafeEqual, verifyPassword } from '../../common/crypto'
import { getJwtSecret, signAccessToken } from '../../common/jwt'
import {
  ACCESS_TTL_SECONDS,
  REFRESH_COOKIE,
  REFRESH_TTL_SECONDS,
  clearAuthCookies,
  setAuthCookies,
} from '../../common/cookies'
import { RequireAuth } from '../../common/auth.guard'
import { clientInfo, getUploadedFile, readJsonObject } from '../../common/http'

const MAX_FAILED_ATTEMPTS = 5
const LOCK_SECONDS = 15 * 60
const MAX_REFRESH_TOKEN_LENGTH = 256
const MAX_AVATAR_BYTES = 2 * 1024 * 1024
const AVATAR_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

// 找回密码：验证码 5 分钟有效，60 秒内不可重复发送，输错 5 次作废
const RESET_CODE_TTL_SECONDS = 5 * 60
const RESET_CODE_RESEND_SECONDS = 60
const MAX_RESET_ATTEMPTS = 5

// 图形验证码：4 位字符，5 分钟过期，一次性使用（无论对错都作废）
const CAPTCHA_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const CAPTCHA_TTL_SECONDS = 5 * 60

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

interface RefreshTokenRow {
  id: string
  user_id: number
  account: string
  expires_at: string
  revoked_at: string | null
}

interface SessionRow {
  id: string
  token_hash: string
  user_agent: string | null
  ip_address: string | null
  created_at: string
  last_used_at: string | null
  expires_at: string
}

@Controller('api/v1/auth')
export class AuthController {
  constructor(@Inject(APP_ENV) private readonly env: AppEnv) {}

  // 图形验证码：后端生成字符与 SVG 图片，答案只存哈希；前端只负责展示图片。
  // demoAnswer 仅在非生产环境返回，供本地自动化测试使用；生产环境不回传答案。
  @Get('captcha')
  async captcha(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const id = crypto.randomUUID()
    const answer = createCaptchaAnswer()
    const answerHash = await sha256Hex(`${id}:${answer}`)
    // 存 KV，TTL 到期自动清理，无需再手动删除过期行
    await putCaptcha(env, id, answerHash, CAPTCHA_TTL_SECONDS)

    const svg = createCaptchaSvg(answer)
    res.json({
      ok: true,
      captchaId: id,
      image: `data:image/svg+xml;base64,${btoa(svg)}`,
      expiresInSeconds: CAPTCHA_TTL_SECONDS,
      // 生产环境绝不回传答案，否则验证码形同虚设
      ...(env.APP_ENV === 'production' ? {} : { demoAnswer: answer }),
    })
  }

  // 注册第一步：校验手机号未被占用后生成验证码。
  // 演示环境没有短信通道：验证码明文写入 KV 供管理员查询，接口不返回、页面不显示。
  @Post('register-code')
  async registerCode(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const body = readJsonObject(req)
    const account = normalizeAccount(body.account)

    const existing = await env.db.prepare('SELECT id FROM users WHERE account = ?')
      .bind(account)
      .first<{ id: number }>()
    if (existing) throw new ApiError(409, 'ACCOUNT_EXISTS', '该手机号已注册')

    const previous = await getCode(env, 'reg', account)
    if (previous) {
      const elapsed = Date.now() - previous.createdAt
      const wait = RESET_CODE_RESEND_SECONDS * 1000 - elapsed
      if (wait > 0) {
        throw new ApiError(429, 'CODE_TOO_FREQUENT', '验证码发送过于频繁，请稍后再试', {
          retryAfterSeconds: Math.ceil(wait / 1000),
        })
      }
    }

    const code = (crypto.getRandomValues(new Uint32Array(1))[0] % 1000000)
      .toString()
      .padStart(6, '0')
    const codeHash = await sha256Hex(`${account}:${code}`)
    const now = Date.now()
    await putCode(env, 'reg', account, {
      hash: codeHash,
      code,
      expiresAt: now + RESET_CODE_TTL_SECONDS * 1000,
      createdAt: now,
      attempts: 0,
    })

    res.json({ ok: true, expiresInSeconds: RESET_CODE_TTL_SECONDS })
  }

  // 注册第二步：校验短信验证码后创建账号与默认资料，并直接登录
  @Post('register')
  async register(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const body = readJsonObject(req)
    const account = normalizeAccount(body.account)
    const password = normalizePassword(body.password)
    const nickname = normalizeNickname(body.nickname, account)
    // 验证码不通过时不创建账号
    await verifySmsCode(env, 'reg', account, body.code)

    const existing = await env.db.prepare('SELECT id FROM users WHERE account = ?')
      .bind(account)
      .first<{ id: number }>()
    if (existing) throw new ApiError(409, 'ACCOUNT_EXISTS', '该账号已被注册')

    const { hash, salt, iterations } = await hashPassword(password)
    const inserted = await env.db.prepare(
      'INSERT INTO users (account, password_hash, password_salt, password_iterations) VALUES (?, ?, ?, ?) RETURNING id',
    )
      .bind(account, hash, salt, iterations)
      .first<{ id: number }>()
    if (!inserted) throw new ApiError(500, 'INTERNAL', '账号创建失败')

    await env.db.prepare('INSERT INTO profiles (user_id, nickname, signature) VALUES (?, ?, ?)')
      .bind(inserted.id, nickname, '')
      .run()

    await issueSession(req, res, env, inserted.id, account)
    const user = await getPublicUser(env, inserted.id)
    res.status(201).json({ ok: true, user })
  }

  // 登录：连续失败 5 次锁定 15 分钟
  @Post('login')
  async login(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const body = readJsonObject(req)
    // 图形验证码不通过时不进入密码校验，也不累计密码失败次数
    await verifyCaptcha(env, body.captchaId, body.captchaInput)
    const account = normalizeAccount(body.account)
    const password = normalizePassword(body.password)

    const user = await env.db.prepare(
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
      await env.db.prepare('UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?')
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
      await env.db.prepare('UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE id = ?')
        .bind(user.id)
        .run()
    }

    await issueSession(req, res, env, user.id, user.account)
    const publicUser = await getPublicUser(env, user.id)
    res.json({ ok: true, user: publicUser })
  }

  // 刷新：旧刷新令牌立即吊销并轮换新令牌
  @Post('refresh')
  async refresh(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const rawToken = req.cookies[REFRESH_COOKIE] as string | undefined
    if (!rawToken || rawToken.length > MAX_REFRESH_TOKEN_LENGTH) {
      clearAuthCookies(req, res)
      throw new ApiError(401, 'REFRESH_INVALID', '登录已失效，请重新登录')
    }

    const tokenHash = await sha256Hex(rawToken)
    const row = await env.db.prepare(
      `SELECT rt.id, rt.user_id, rt.expires_at, rt.revoked_at, u.account
     FROM refresh_tokens rt JOIN users u ON u.id = rt.user_id
     WHERE rt.token_hash = ?`,
    )
      .bind(tokenHash)
      .first<RefreshTokenRow>()

    if (!row || row.revoked_at !== null || Date.parse(row.expires_at) <= Date.now()) {
      clearAuthCookies(req, res)
      throw new ApiError(401, 'REFRESH_INVALID', '登录已失效，请重新登录')
    }

    // 刷新时复用同一会话行并轮换令牌：设备列表里仍是一台设备，而不是每次刷新新增一台
    const tokens = await createSessionTokens(env, row.user_id, row.account)
    const { userAgent, ipAddress } = clientInfo(req)
    const rotated = await env.db.prepare(
      `UPDATE refresh_tokens
     SET token_hash = ?, expires_at = ?, user_agent = ?, ip_address = ?, last_used_at = ?
     WHERE id = ? AND token_hash = ? AND revoked_at IS NULL`,
    )
      .bind(
        tokens.tokenHash,
        tokens.expiresAt,
        userAgent,
        ipAddress,
        new Date().toISOString(),
        row.id,
        tokenHash,
      )
      .run()

    // 并发刷新时旧令牌可能已被另一个请求轮换，按失效处理
    if (rotated.meta.changes === 0) {
      clearAuthCookies(req, res)
      throw new ApiError(401, 'REFRESH_INVALID', '登录已失效，请重新登录')
    }

    setAuthCookies(req, res, tokens.accessToken, tokens.refreshToken)
    const user = await getPublicUser(env, row.user_id)
    res.json({ ok: true, user })
  }

  // 登出：吊销刷新令牌并清除 Cookie（访问令牌自然过期）
  @Post('logout')
  async logout(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const rawToken = req.cookies[REFRESH_COOKIE] as string | undefined
    if (rawToken && rawToken.length <= MAX_REFRESH_TOKEN_LENGTH) {
      const tokenHash = await sha256Hex(rawToken)
      await env.db.prepare('UPDATE refresh_tokens SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL')
        .bind(new Date().toISOString(), tokenHash)
        .run()
    }
    clearAuthCookies(req, res)
    res.json({ ok: true })
  }

  // 登录设备列表：只返回未吊销且未过期的会话，当前设备单独标记
  @Get('sessions')
  @UseGuards(RequireAuth)
  async sessions(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const user = req.user as AuthUser
    const { id: userId } = user
    const currentHash = await currentSessionHash(req)

    const { results } = await env.db.prepare(
      `SELECT id, token_hash, user_agent, ip_address, created_at, last_used_at, expires_at
     FROM refresh_tokens
     WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ?
     ORDER BY COALESCE(last_used_at, created_at) DESC`,
    )
      .bind(userId, new Date().toISOString())
      .all<SessionRow>()

    // 历史上同一台设备可能重复登录留下多条记录：按 UA + IP 合并，只展示最近一条。
    // 当前设备优先保留，保证“当前设备”标记不会因合并而丢失。
    const deviceKey = (row: SessionRow) => `${row.user_agent ?? ''}|${row.ip_address ?? ''}`
    const byDevice = new Map<string, SessionRow>()
    for (const row of results) {
      const kept = byDevice.get(deviceKey(row))
      if (!kept || row.token_hash === currentHash) byDevice.set(deviceKey(row), row)
    }

    const sessions = [...byDevice.values()]
      .sort((a, b) => (b.last_used_at ?? b.created_at).localeCompare(a.last_used_at ?? a.created_at))
      .map((row) => toSessionDto(row, row.token_hash === currentHash))

    res.json({ ok: true, sessions })
  }

  // 退出指定设备：不能在这里退出当前设备，避免误操作把自己踢下线
  @Post('sessions/revoke')
  @UseGuards(RequireAuth)
  async revokeSession(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const user = req.user as AuthUser
    const { id: userId } = user
    const body = readJsonObject(req)
    const sessionId = typeof body.id === 'string' ? body.id.trim() : ''
    if (!sessionId) {
      throw new ApiError(400, 'VALIDATION_ERROR', '缺少会话标识', { field: 'id' })
    }

    const currentHash = await currentSessionHash(req)
    const row = await env.db.prepare(
      'SELECT token_hash FROM refresh_tokens WHERE id = ? AND user_id = ? AND revoked_at IS NULL',
    )
      .bind(sessionId, userId)
      .first<{ token_hash: string }>()

    if (!row) throw new ApiError(404, 'SESSION_NOT_FOUND', '该设备已退出登录')
    if (row.token_hash === currentHash) {
      throw new ApiError(400, 'SESSION_CURRENT', '不能退出当前设备，请使用退出登录')
    }

    await env.db.prepare(
      'UPDATE refresh_tokens SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL',
    )
      .bind(new Date().toISOString(), sessionId, userId)
      .run()
    res.json({ ok: true })
  }

  // 退出其他设备：保留当前会话，其余全部吊销
  @Post('sessions/revoke-others')
  @UseGuards(RequireAuth)
  async revokeOtherSessions(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const user = req.user as AuthUser
    const { id: userId } = user
    const currentHash = await currentSessionHash(req)
    const result = await env.db.prepare(
      'UPDATE refresh_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL AND token_hash != ?',
    )
      .bind(new Date().toISOString(), userId, currentHash)
      .run()
    res.json({ ok: true, revoked: result.meta.changes ?? 0 })
  }

  // 找回密码第一步：校验账号后下发验证码。
  // 演示环境没有接短信通道，验证码明文写入 KV 供站长查询，接口不返回。
  @Post('sms-code')
  async smsCode(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const body = readJsonObject(req)
    const account = normalizeAccount(body.account)

    const user = await env.db.prepare('SELECT id FROM users WHERE account = ?')
      .bind(account)
      .first<{ id: number }>()
    if (!user) throw new ApiError(404, 'ACCOUNT_NOT_FOUND', '该账号尚未注册')

    const previous = await getCode(env, 'reset', account)
    if (previous) {
      const elapsed = Date.now() - previous.createdAt
      const wait = RESET_CODE_RESEND_SECONDS * 1000 - elapsed
      if (wait > 0) {
        throw new ApiError(429, 'CODE_TOO_FREQUENT', '验证码发送过于频繁，请稍后再试', {
          retryAfterSeconds: Math.ceil(wait / 1000),
        })
      }
    }

    const code = (crypto.getRandomValues(new Uint32Array(1))[0] % 1000000)
      .toString()
      .padStart(6, '0')
    const codeHash = await sha256Hex(`${account}:${code}`)
    const now = Date.now()
    await putCode(env, 'reset', account, {
      hash: codeHash,
      code,
      expiresAt: now + RESET_CODE_TTL_SECONDS * 1000,
      createdAt: now,
      attempts: 0,
    })

    res.json({ ok: true, expiresInSeconds: RESET_CODE_TTL_SECONDS })
  }

  // 找回密码第二步：校验验证码后重置密码，并吊销该账号全部刷新令牌
  @Post('reset-password')
  async resetPassword(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const body = readJsonObject(req)
    const account = normalizeAccount(body.account)
    const password = normalizePassword(body.password)
    const code = typeof body.code === 'string' ? body.code.trim() : ''
    if (!/^\d{6}$/u.test(code)) {
      throw new ApiError(400, 'VALIDATION_ERROR', '请输入 6 位数字验证码', { field: 'code' })
    }

    const record = await getCode(env, 'reset', account)
    if (!record) throw new ApiError(400, 'CODE_INVALID', '请先获取验证码')

    if (record.expiresAt <= Date.now()) {
      await deleteCode(env, 'reset', account)
      throw new ApiError(400, 'CODE_EXPIRED', '验证码已过期，请重新获取')
    }
    if (record.attempts >= MAX_RESET_ATTEMPTS) {
      throw new ApiError(429, 'CODE_LOCKED', '验证码尝试次数过多，请重新获取')
    }

    const expected = await sha256Hex(`${account}:${code}`)
    if (!timingSafeEqual(expected, record.hash)) {
      await putCode(env, 'reset', account, { ...record, attempts: record.attempts + 1 })
      throw new ApiError(400, 'CODE_INVALID', '验证码不正确')
    }

    const user = await env.db.prepare('SELECT id FROM users WHERE account = ?')
      .bind(account)
      .first<{ id: number }>()
    if (!user) throw new ApiError(404, 'ACCOUNT_NOT_FOUND', '该账号尚未注册')

    const { hash, salt, iterations } = await hashPassword(password)
    const now = new Date().toISOString()
    await env.db.batch([
      env.db.prepare(
        `UPDATE users SET password_hash = ?, password_salt = ?, password_iterations = ?,
         failed_attempts = 0, locked_until = NULL, updated_at = ?
       WHERE id = ?`,
      ).bind(hash, salt, iterations, now, user.id),
      env.db.prepare(
        'UPDATE refresh_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL',
      ).bind(now, user.id),
    ])
    await deleteCode(env, 'reset', account)

    // 重置后所有旧会话失效，浏览器里的 Cookie 一并清掉
    clearAuthCookies(req, res)
    res.json({ ok: true })
  }

  // 当前用户资料
  @Get('me')
  @UseGuards(RequireAuth)
  async me(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const user = req.user as AuthUser
    const { id } = user
    const publicUser = await getPublicUser(env, id)
    if (!publicUser) throw new ApiError(401, 'UNAUTHORIZED', '账号不存在')
    res.json({ ok: true, user: publicUser })
  }

  // 更新资料：昵称与个性签名（头像单独走上传接口）
  @Patch('me')
  @UseGuards(RequireAuth)
  async updateMe(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const user = req.user as AuthUser
    const { id, account } = user
    const body = readJsonObject(req)
    const current = await env.db.prepare('SELECT nickname, signature FROM profiles WHERE user_id = ?')
      .bind(id)
      .first<{ nickname: string; signature: string }>()

    const nickname =
      normalizeProfileNickname(body.nickname) ?? current?.nickname ?? account
    const signature =
      normalizeSignature(body.signature) ?? current?.signature ?? ''

    await env.db.prepare(
      `INSERT INTO profiles (user_id, nickname, signature, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       nickname = excluded.nickname,
       signature = excluded.signature,
       updated_at = excluded.updated_at`,
    )
      .bind(id, nickname, signature, new Date().toISOString())
      .run()

    const publicUser = await getPublicUser(env, id)
    if (!publicUser) throw new ApiError(401, 'UNAUTHORIZED', '账号不存在')
    res.json({ ok: true, user: publicUser })
  }

  // 修改密码：登录状态下校验当前密码后更新；其他已登录设备全部退出，当前会话保留
  @Post('me/password')
  @UseGuards(RequireAuth)
  async changePassword(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const user = req.user as AuthUser
    const { id: userId } = user
    const body = readJsonObject(req)
    const currentPassword = normalizePassword(body.currentPassword)
    const newPassword = normalizePassword(body.newPassword)
    if (newPassword === currentPassword) {
      throw new ApiError(400, 'PASSWORD_UNCHANGED', '新密码不能与当前密码相同')
    }

    const row = await env.db.prepare(
      'SELECT password_hash, password_salt, password_iterations FROM users WHERE id = ?',
    )
      .bind(userId)
      .first<{
        password_hash: string
        password_salt: string
        password_iterations: number
      }>()
    if (!row) throw new ApiError(401, 'UNAUTHORIZED', '账号不存在')

    const matched = await verifyPassword(
      currentPassword,
      row.password_hash,
      row.password_salt,
      row.password_iterations,
    )
    if (!matched) {
      throw new ApiError(400, 'INVALID_PASSWORD', '当前密码不正确', { field: 'currentPassword' })
    }

    const { hash, salt, iterations } = await hashPassword(newPassword)
    const now = new Date().toISOString()
    // 当前设备的刷新令牌保留（sha256 后比对），其余已登录会话全部吊销
    const currentToken = req.cookies[REFRESH_COOKIE] as string | undefined
    const currentHash = currentToken ? await sha256Hex(currentToken) : ''
    await env.db.batch([
      env.db.prepare(
        `UPDATE users SET password_hash = ?, password_salt = ?, password_iterations = ?,
         failed_attempts = 0, locked_until = NULL, updated_at = ?
       WHERE id = ?`,
      ).bind(hash, salt, iterations, now, userId),
      env.db.prepare(
        'UPDATE refresh_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL AND token_hash != ?',
      ).bind(now, userId, currentHash),
    ])
    res.json({ ok: true })
  }

  // 注销账户：校验密码与账号确认后，永久删除账号及其全部关联数据
  @Delete('me')
  @UseGuards(RequireAuth)
  async deleteMe(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const user = req.user as AuthUser
    const { id: userId, account } = user
    const body = readJsonObject(req)

    const confirm = typeof body.confirm === 'string' ? body.confirm.trim() : ''
    if (confirm !== account) {
      throw new ApiError(400, 'CONFIRM_MISMATCH', '请输入完整账号以确认注销', { field: 'confirm' })
    }

    const password = typeof body.password === 'string' ? body.password : ''
    if (!password) {
      throw new ApiError(400, 'VALIDATION_ERROR', '请输入当前密码', { field: 'password' })
    }

    const row = await env.db.prepare(
      'SELECT password_hash, password_salt, password_iterations FROM users WHERE id = ?',
    )
      .bind(userId)
      .first<{
        password_hash: string
        password_salt: string
        password_iterations: number
      }>()
    if (!row) throw new ApiError(401, 'UNAUTHORIZED', '账号不存在')

    const matched = await verifyPassword(
      password,
      row.password_hash,
      row.password_salt,
      row.password_iterations,
    )
    if (!matched) throw new ApiError(401, 'INVALID_PASSWORD', '密码不正确')

    // 账号删除会级联清空数据，先取出关联的图片 KV 键，稍后一并删除
    const [avatarRow, photoRows, wishRows, replyRows] = await Promise.all([
      env.db.prepare('SELECT avatar_key FROM profiles WHERE user_id = ?')
        .bind(userId)
        .first<{ avatar_key: string | null }>(),
      env.db.prepare('SELECT storage_key FROM photos WHERE owner_id = ?')
        .bind(userId)
        .all<{ storage_key: string | null }>(),
      env.db.prepare('SELECT avatar_key, image_key FROM wishes WHERE user_id = ?')
        .bind(userId)
        .all<{ avatar_key: string | null; image_key: string | null }>(),
      env.db.prepare(
        `SELECT image_key FROM wish_replies
       WHERE user_id = ? OR wish_id IN (SELECT id FROM wishes WHERE user_id = ?)`,
      )
        .bind(userId, userId)
        .all<{ image_key: string | null }>(),
    ])
    const imageKeys = [
      avatarRow?.avatar_key ?? null,
      ...photoRows.results.map((r) => r.storage_key),
      ...wishRows.results.flatMap((r) => [r.avatar_key, r.image_key]),
      ...replyRows.results.map((r) => r.image_key),
    ]

    // 按依赖顺序清理：先删互动与回复，再删祝福/照片/消息，最后删账号本身
    await env.db.batch([
      env.db.prepare(
        `DELETE FROM message_reactions
       WHERE user_id = ?
          OR message_id IN (SELECT id FROM messages WHERE sender_id = ? OR receiver_id = ?)`,
      ).bind(userId, userId, userId),
      env.db.prepare(
        'DELETE FROM messages WHERE sender_id = ? OR receiver_id = ?',
      ).bind(userId, userId),

      env.db.prepare(
        `DELETE FROM wish_reply_mentions
       WHERE user_id = ?
          OR reply_id IN (
            SELECT id FROM wish_replies
            WHERE user_id = ? OR wish_id IN (SELECT id FROM wishes WHERE user_id = ?)
          )`,
      ).bind(userId, userId, userId),
      env.db.prepare(
        `DELETE FROM wish_mentions
       WHERE user_id = ?
          OR wish_id IN (SELECT id FROM wishes WHERE user_id = ?)`,
      ).bind(userId, userId),
      env.db.prepare(
        `DELETE FROM wish_reactions
       WHERE user_id = ?
          OR wish_id IN (SELECT id FROM wishes WHERE user_id = ?)`,
      ).bind(userId, userId),
      env.db.prepare(
        `DELETE FROM wish_replies
       WHERE user_id = ?
          OR wish_id IN (SELECT id FROM wishes WHERE user_id = ?)`,
      ).bind(userId, userId),
      env.db.prepare('DELETE FROM wishes WHERE user_id = ?').bind(userId),

      env.db.prepare(
        `DELETE FROM photo_comments
       WHERE user_id = ?
          OR photo_id IN (SELECT id FROM photos WHERE owner_id = ?)`,
      ).bind(userId, userId),
      env.db.prepare(
        `DELETE FROM photo_likes
       WHERE user_id = ?
          OR photo_id IN (SELECT id FROM photos WHERE owner_id = ?)`,
      ).bind(userId, userId),
      env.db.prepare('DELETE FROM photos WHERE owner_id = ?').bind(userId),

      env.db.prepare('DELETE FROM friendships WHERE user_id = ? OR friend_id = ?')
        .bind(userId, userId),
      env.db.prepare('DELETE FROM friend_requests WHERE from_user_id = ? OR to_user_id = ?')
        .bind(userId, userId),
      env.db.prepare('DELETE FROM conversation_reads WHERE user_id = ? OR peer_id = ?')
        .bind(userId, userId),

      env.db.prepare('DELETE FROM chat_nudges WHERE sender_id = ? OR receiver_id = ?')
        .bind(userId, userId),
      env.db.prepare('DELETE FROM refresh_tokens WHERE user_id = ?').bind(userId),
      env.db.prepare('DELETE FROM profiles WHERE user_id = ?').bind(userId),
      env.db.prepare('DELETE FROM users WHERE id = ?').bind(userId),
    ])

    // 清理 KV 里的图片与验证码，避免孤儿对象
    await deleteImages(env, imageKeys)
    await Promise.all([
      deleteCode(env, 'reg', account),
      deleteCode(env, 'reset', account),
    ])

    clearAuthCookies(req, res)
    res.json({ ok: true })
  }

  // 上传头像：图片存 KV，返回带版本参数的访问地址
  @Post('me/avatar')
  @UseGuards(RequireAuth)
  async uploadAvatar(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const user = req.user as AuthUser
    const { id, account } = user

    const file = getUploadedFile(req, 'avatar')
    if (!file) {
      throw new ApiError(400, 'VALIDATION_ERROR', '请选择要上传的头像文件')
    }
    if (file.size === 0 || file.size > MAX_AVATAR_BYTES) {
      throw new ApiError(400, 'VALIDATION_ERROR', '头像大小需在 2MB 以内')
    }
    if (!AVATAR_TYPES[file.mimetype]) {
      throw new ApiError(400, 'VALIDATION_ERROR', '仅支持 JPG、PNG 或 WebP 图片')
    }

    const bytes = file.arrayBuffer()
    const avatarKey = await putImage(env, 'avatar', bytes)

    const old = await env.db.prepare(
      'SELECT nickname, signature, avatar_key FROM profiles WHERE user_id = ?',
    )
      .bind(id)
      .first<{ nickname: string; signature: string; avatar_key: string | null }>()

    await env.db.prepare(
      `INSERT INTO profiles (user_id, nickname, signature, avatar_key, avatar_mime, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       avatar_key = excluded.avatar_key,
       avatar_mime = excluded.avatar_mime,
       updated_at = excluded.updated_at`,
    )
      .bind(
        id,
        old?.nickname ?? account,
        old?.signature ?? '',
        avatarKey,
        file.mimetype,
        new Date().toISOString(),
      )
      .run()

    // 换新图后删除旧图，避免 KV 堆积
    if (old?.avatar_key && old.avatar_key !== avatarKey) {
      await deleteImages(env, [old.avatar_key])
    }

    const publicUser = await getPublicUser(env, id)
    if (!publicUser) throw new ApiError(401, 'UNAUTHORIZED', '账号不存在')
    res.json({ ok: true, user: publicUser })
  }
}

// 生成一对新的访问令牌与刷新令牌；刷新时用同一套逻辑轮换
async function createSessionTokens(
  env: AppEnv,
  userId: number,
  account: string,
): Promise<{ accessToken: string; refreshToken: string; tokenHash: string; expiresAt: string }> {
  const secret = getJwtSecret(env)
  const accessToken = await signAccessToken({ sub: userId, account }, secret, ACCESS_TTL_SECONDS)

  const refreshToken = `${crypto.randomUUID()}.${randomToken(32)}`
  const tokenHash = await sha256Hex(refreshToken)
  const expiresAt = new Date(Date.now() + REFRESH_TTL_SECONDS * 1000).toISOString()
  return { accessToken, refreshToken, tokenHash, expiresAt }
}

async function issueSession(
  req: Request,
  res: Response,
  env: AppEnv,
  userId: number,
  account: string,
): Promise<void> {
  const tokens = await createSessionTokens(env, userId, account)
  const { userAgent, ipAddress } = clientInfo(req)
  const now = new Date().toISOString()

  // 同一设备（UA + IP 相同）重复登录时复用最近的会话行，并吊销历史重复行，
  // 避免每次重新登录都在设备列表里多出一条相同记录。
  const existing = await env.db.prepare(
    `SELECT id FROM refresh_tokens
     WHERE user_id = ? AND user_agent = ? AND ip_address = ? AND revoked_at IS NULL
     ORDER BY COALESCE(last_used_at, created_at) DESC LIMIT 1`,
  )
    .bind(userId, userAgent, ipAddress)
    .first<{ id: string }>()

  if (existing) {
    await env.db.batch([
      env.db.prepare(
        `UPDATE refresh_tokens
         SET token_hash = ?, expires_at = ?, last_used_at = ?
         WHERE id = ?`,
      ).bind(tokens.tokenHash, tokens.expiresAt, now, existing.id),
      env.db.prepare(
        `UPDATE refresh_tokens SET revoked_at = ?
         WHERE user_id = ? AND user_agent = ? AND ip_address = ? AND id != ? AND revoked_at IS NULL`,
      ).bind(now, userId, userAgent, ipAddress, existing.id),
    ])
  } else {
    await env.db.prepare(
      `INSERT INTO refresh_tokens (id, user_id, token_hash, expires_at, user_agent, ip_address, last_used_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(crypto.randomUUID(), userId, tokens.tokenHash, tokens.expiresAt, userAgent, ipAddress, now)
      .run()
  }

  setAuthCookies(req, res, tokens.accessToken, tokens.refreshToken)
}

// 当前请求 Cookie 对应的刷新令牌哈希，用于识别“当前设备”
async function currentSessionHash(req: Request): Promise<string> {
  const token = req.cookies[REFRESH_COOKIE] as string | undefined
  return token ? sha256Hex(token) : ''
}

function toSessionDto(row: SessionRow, current: boolean) {
  return {
    id: row.id,
    current,
    userAgent: row.user_agent ?? '',
    ipAddress: row.ip_address ?? '',
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at ?? row.created_at,
    expiresAt: row.expires_at,
  }
}

async function getPublicUser(env: AppEnv, userId: number): Promise<PublicUser | null> {
  const row = await env.db
    .prepare(
      `SELECT u.id, u.account, p.nickname, p.signature,
              (p.avatar_key IS NOT NULL AND p.avatar_mime IS NOT NULL) AS has_avatar,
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

function randomInt(maxExclusive: number): number {
  return crypto.getRandomValues(new Uint32Array(1))[0] % maxExclusive
}

function createCaptchaAnswer(length = 4): string {
  let result = ''
  for (let i = 0; i < length; i += 1) {
    result += CAPTCHA_CHARS[randomInt(CAPTCHA_CHARS.length)]
  }
  return result
}

// Node 没有 Canvas，用 SVG 绘制：干扰线 + 随机旋转字符 + 干扰点
function createCaptchaSvg(answer: string): string {
  const width = 120
  const height = 40
  const channel = (min: number, span: number) => min + randomInt(span)
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<rect width="${width}" height="${height}" fill="#f3f4f6"/>`,
  ]
  for (let i = 0; i < 4; i += 1) {
    parts.push(
      `<line x1="${randomInt(width)}" y1="${randomInt(height)}" x2="${randomInt(width)}" y2="${randomInt(height)}" stroke="rgb(${channel(120, 80)},${channel(120, 80)},${channel(120, 80)})" stroke-opacity="0.6"/>`,
    )
  }
  for (let i = 0; i < answer.length; i += 1) {
    const fontSize = 22 + randomInt(7)
    const rotate = randomInt(41) - 20
    const x = 12 + i * 27
    const y = Math.round(height / 2 + fontSize / 3)
    parts.push(
      `<text x="${x}" y="${y}" font-family="Arial" font-weight="bold" font-size="${fontSize}" fill="rgb(${channel(30, 90)},${channel(30, 90)},${channel(30, 90)})" transform="rotate(${rotate} ${x} ${y})">${answer.charAt(i)}</text>`,
    )
  }
  for (let i = 0; i < 30; i += 1) {
    parts.push(
      `<circle cx="${randomInt(width)}" cy="${randomInt(height)}" r="1" fill="rgb(${randomInt(256)},${randomInt(256)},${randomInt(256)})" fill-opacity="0.5"/>`,
    )
  }
  parts.push('</svg>')
  return parts.join('')
}

// 校验图形验证码：一次性使用，取出后即删除；过期或答案不一致都视为失败
async function verifyCaptcha(
  env: AppEnv,
  captchaId: unknown,
  captchaInput: unknown,
): Promise<void> {
  const id = typeof captchaId === 'string' ? captchaId : ''
  const input = typeof captchaInput === 'string' ? captchaInput.trim().toUpperCase() : ''
  if (!id || input.length !== 4) {
    throw new ApiError(400, 'CAPTCHA_INVALID', '请输入 4 位图形验证码', { field: 'captcha' })
  }

  // 取出即删除，保证一次性使用
  const answerHash = await takeCaptcha(env, id)
  if (!answerHash) {
    throw new ApiError(400, 'CAPTCHA_INVALID', '图形验证码已失效，请刷新后重试', {
      field: 'captcha',
    })
  }
  const expected = await sha256Hex(`${id}:${input}`)
  if (!timingSafeEqual(expected, answerHash)) {
    throw new ApiError(400, 'CAPTCHA_INVALID', '图形验证码不正确', { field: 'captcha' })
  }
}

// 校验短信验证码：过期、次数超限、答案不一致都视为失败；成功后立即删除，一次性使用
async function verifySmsCode(
  env: AppEnv,
  kind: CodeKind,
  account: string,
  value: unknown,
): Promise<void> {
  const code = typeof value === 'string' ? value.trim() : ''
  if (!/^\d{6}$/u.test(code)) {
    throw new ApiError(400, 'VALIDATION_ERROR', '请输入 6 位数字验证码', { field: 'code' })
  }

  const record = await getCode(env, kind, account)
  if (!record) throw new ApiError(400, 'CODE_INVALID', '请先获取验证码')

  if (record.expiresAt <= Date.now()) {
    await deleteCode(env, kind, account)
    throw new ApiError(400, 'CODE_EXPIRED', '验证码已过期，请重新获取')
  }
  if (record.attempts >= MAX_RESET_ATTEMPTS) {
    throw new ApiError(429, 'CODE_LOCKED', '验证码尝试次数过多，请重新获取')
  }

  const expected = await sha256Hex(`${account}:${code}`)
  if (!timingSafeEqual(expected, record.hash)) {
    await putCode(env, kind, account, { ...record, attempts: record.attempts + 1 })
    throw new ApiError(400, 'CODE_INVALID', '验证码不正确')
  }

  await deleteCode(env, kind, account)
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
