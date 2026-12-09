// 站内通知接口：分页列表、未读数与已读标记。
import { Hono } from 'hono'
import type { AppEnv } from '../lib/env'
import { ApiError } from '../lib/errors'
import { broadcast } from '../lib/realtime'
import { toNotificationDto } from '../lib/notifications'
import type { NotificationRow } from '../lib/notifications'
import { requireAuth } from '../middleware/auth'

const notifications = new Hono<AppEnv>()

const MAX_PAGE_SIZE = 50

// 通知列表：按 id 倒序游标分页，附带未读总数
notifications.get('/', requireAuth, async (c) => {
  const { id: userId } = c.get('user')

  const rawBefore = Number(c.req.query('before'))
  const before = Number.isInteger(rawBefore) && rawBefore > 0 ? rawBefore : null
  const rawLimit = Number(c.req.query('limit'))
  const limit = Number.isInteger(rawLimit)
    ? Math.min(Math.max(rawLimit, 1), MAX_PAGE_SIZE)
    : 20

  const { results } = before
    ? await c.env.DB.prepare(
        `SELECT id, user_id, actor_id, actor_name, type, target_type, target_id,
                preview, read_at, created_at, count
         FROM notifications
         WHERE user_id = ? AND id < ?
         ORDER BY id DESC LIMIT ?`,
      )
        .bind(userId, before, limit)
        .all<NotificationRow>()
    : await c.env.DB.prepare(
        `SELECT id, user_id, actor_id, actor_name, type, target_type, target_id,
                preview, read_at, created_at, count
         FROM notifications
         WHERE user_id = ?
         ORDER BY id DESC LIMIT ?`,
      )
        .bind(userId, limit)
        .all<NotificationRow>()

  const unreadRow = await c.env.DB.prepare(
    'SELECT COUNT(*) AS total FROM notifications WHERE user_id = ? AND read_at IS NULL',
  )
    .bind(userId)
    .first<{ total: number }>()

  return c.json({
    ok: true,
    notifications: results.map(toNotificationDto),
    unread: unreadRow?.total ?? 0,
  })
})

// 标记已读：all 或指定 ids；重复调用幂等
notifications.post('/read', requireAuth, async (c) => {
  const { id: userId } = c.get('user')

  let body: unknown
  try {
    body = await c.req.json()
  } catch {
    throw new ApiError(400, 'VALIDATION_ERROR', '请求体必须是合法的 JSON')
  }

  const input = (body ?? {}) as { all?: unknown; ids?: unknown }
  const all = input.all === true
  const ids = Array.isArray(input.ids)
    ? input.ids
        .filter((id): id is number => Number.isInteger(id) && Number(id) > 0)
        .slice(0, 100)
    : []

  if (!all && ids.length === 0) return c.json({ ok: true })

  const now = new Date().toISOString()
  if (all) {
    await c.env.DB.prepare(
      'UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL',
    )
      .bind(now, userId)
      .run()
  } else {
    const placeholders = ids.map(() => '?').join(', ')
    await c.env.DB.prepare(
      `UPDATE notifications SET read_at = ?
       WHERE user_id = ? AND id IN (${placeholders}) AND read_at IS NULL`,
    )
      .bind(now, userId, ...ids)
      .run()
  }

  broadcast(c, {
    type: 'notification',
    action: 'read',
    actor: userId,
    userIds: [userId],
    data: { all, ids },
  })
  return c.json({ ok: true })
})

export default notifications
