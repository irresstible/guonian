// 站内通知接口（对应 Express 版 notifications.ts）：分页列表、未读数与已读标记。
import { Controller, Get, Inject, Post, Req, Res, UseGuards } from '@nestjs/common'
import type { Request, Response } from 'express'
import { APP_ENV, type AppEnv } from '../../common/app-env'
import { ApiError } from '../../common/errors'
import { toNotificationDto, type NotificationRow } from '../../common/notifications'
import { readJsonObject } from '../../common/http'
import { RequireAuth } from '../../common/auth.guard'

const MAX_PAGE_SIZE = 50

@Controller('api/v1/notifications')
@UseGuards(RequireAuth)
export class NotificationsController {
  constructor(@Inject(APP_ENV) private readonly env: AppEnv) {}

  // 通知列表：按 id 倒序游标分页，附带未读总数
  @Get()
  async list(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const user = req.user!
    const { id: userId } = user

    const rawBefore = Number(req.query.before)
    const before = Number.isInteger(rawBefore) && rawBefore > 0 ? rawBefore : null
    const rawLimit = Number(req.query.limit)
    const limit = Number.isInteger(rawLimit) ? Math.min(Math.max(rawLimit, 1), MAX_PAGE_SIZE) : 20

    const { results } = before
      ? await env.db
          .prepare(
            `SELECT id, user_id, actor_id, actor_name, type, target_type, target_id,
                preview, read_at, created_at, count
         FROM notifications
         WHERE user_id = ? AND id < ?
         ORDER BY id DESC LIMIT ?`,
          )
          .bind(userId, before, limit)
          .all<NotificationRow>()
      : await env.db
          .prepare(
            `SELECT id, user_id, actor_id, actor_name, type, target_type, target_id,
                preview, read_at, created_at, count
         FROM notifications
         WHERE user_id = ?
         ORDER BY id DESC LIMIT ?`,
          )
          .bind(userId, limit)
          .all<NotificationRow>()

    const unreadRow = await env.db
      .prepare('SELECT COUNT(*) AS total FROM notifications WHERE user_id = ? AND read_at IS NULL')
      .bind(userId)
      .first<{ total: number }>()

    res.json({
      ok: true,
      notifications: results.map(toNotificationDto),
      unread: unreadRow?.total ?? 0,
    })
  }

  // 标记已读：all 或指定 ids；重复调用幂等
  @Post('read')
  async markRead(@Req() req: Request, @Res() res: Response): Promise<void> {
    const env = this.env
    const user = req.user!
    const { id: userId } = user

    const body = readJsonObject(req)
    const all = body.all === true
    const ids = Array.isArray(body.ids)
      ? body.ids
          .filter((id): id is number => Number.isInteger(id) && Number(id) > 0)
          .slice(0, 100)
      : []

    if (!all && ids.length === 0) return void res.json({ ok: true })

    const now = new Date().toISOString()
    if (all) {
      await env.db
        .prepare('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL')
        .bind(now, userId)
        .run()
    } else {
      const placeholders = ids.map(() => '?').join(', ')
      await env.db
        .prepare(
          `UPDATE notifications SET read_at = ?
       WHERE user_id = ? AND id IN (${placeholders}) AND read_at IS NULL`,
        )
        .bind(now, userId, ...ids)
        .run()
    }

    env.broadcast({
      type: 'notification',
      action: 'read',
      actor: userId,
      userIds: [userId],
      data: { all, ids },
    })
    res.json({ ok: true })
  }
}
