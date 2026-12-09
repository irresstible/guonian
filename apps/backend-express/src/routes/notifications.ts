// 站内通知：列表（游标分页）与已读标记。
// 从 server/src/routes/notifications.ts（Hono 版）按同语义直译为 Express 版。
import { Router } from 'express'
import type { AuthUser } from '../lib/env.js'
import type { NotificationRow } from '../lib/notifications.js'
import { toNotificationDto } from '../lib/notifications.js'
import { makeCtx, queryParam, readJsonObject } from '../lib/http.js'
import { ApiError } from '../lib/errors.js'
import { broadcast } from '../lib/realtime.js'
import { requireAuth } from '../middleware/auth.js'

const router = Router()

const DEFAULT_PAGE_SIZE = 20
const MAX_PAGE_SIZE = 50

// 通知列表：id 游标分页（before/limit），按时间倒序，附带未读数
router.get('/', requireAuth, async (req, res) => {
  const { env } = makeCtx(req)
  const user = makeCtx(req).user as AuthUser
  const { id: userId } = user

  const rawLimit = Number(queryParam(req, 'limit'))
  const limit = Number.isInteger(rawLimit)
    ? Math.min(Math.max(rawLimit, 1), MAX_PAGE_SIZE)
    : DEFAULT_PAGE_SIZE
  const rawBefore = Number(queryParam(req, 'before'))
  const before = Number.isInteger(rawBefore) && rawBefore > 0 ? rawBefore : null

  const { results } = before
    ? await env.db
        .prepare(
          `SELECT id, user_id, actor_id, actor_name, type, target_type, target_id, preview, read_at, created_at, count
           FROM notifications
           WHERE user_id = ? AND id < ?
           ORDER BY id DESC LIMIT ?`,
        )
        .bind(userId, before, limit + 1)
        .all<NotificationRow>()
    : await env.db
        .prepare(
          `SELECT id, user_id, actor_id, actor_name, type, target_type, target_id, preview, read_at, created_at, count
           FROM notifications
           WHERE user_id = ?
           ORDER BY id DESC LIMIT ?`,
        )
        .bind(userId, limit + 1)
        .all<NotificationRow>()

  const hasMore = results.length > limit
  const page = results.slice(0, limit)
  const unreadRow = await env.db
    .prepare('SELECT COUNT(*) AS total FROM notifications WHERE user_id = ? AND read_at IS NULL')
    .bind(userId)
    .first<{ total: number }>()

  return res.json({
    ok: true,
    notifications: page.map(toNotificationDto),
    hasMore,
    nextCursor: hasMore ? (page[page.length - 1]?.id ?? null) : null,
    unreadCount: unreadRow?.total ?? 0,
  })
})

// 标记已读：all 为 true 时清空全部未读，否则按 ids 逐条标记
router.post('/read', requireAuth, async (req, res) => {
  const { env } = makeCtx(req)
  const user = makeCtx(req).user as AuthUser
  const { id: userId } = user
  const body = readJsonObject(req)

  const readAt = new Date().toISOString()
  let updated = 0
  let readIds: number[] = []

  if (body.all === true) {
    const result = await env.db
      .prepare('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL')
      .bind(readAt, userId)
      .run()
    updated = result.meta.changes
  } else if (Array.isArray(body.ids)) {
    const ids = body.ids.map((v) => Number(v))
    if (ids.length === 0 || ids.some((id) => !Number.isInteger(id) || id <= 0)) {
      throw new ApiError(400, 'VALIDATION_ERROR', '通知编号不合法')
    }
    const placeholders = ids.map(() => '?').join(', ')
    const result = await env.db
      .prepare(
        `UPDATE notifications SET read_at = ?
         WHERE user_id = ? AND read_at IS NULL AND id IN (${placeholders})`,
      )
      .bind(readAt, userId, ...ids)
      .run()
    updated = result.meta.changes
    readIds = ids
  } else {
    throw new ApiError(400, 'VALIDATION_ERROR', '请提供 all 或 ids 参数')
  }

  // 已读变化实时推送给本人，用于角标清零
  broadcast(env, {
    type: 'notification',
    action: 'read',
    actor: userId,
    userIds: [userId],
    data: { all: body.all === true, ids: readIds, readAt },
  })

  return res.json({ ok: true, updated })
})

export default router
