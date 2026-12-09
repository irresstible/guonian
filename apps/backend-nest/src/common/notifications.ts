// 站内通知：统一写入与实时推送（与 Express 版 notifications.ts 相同）。
// 只负责“通知谁、来自谁、跳转到哪里”，具体业务在各自控制器里调用 notify()。
import type { AppEnv } from './app-env'
import type { RealtimeEvent } from './app-env'

export interface NotificationRow {
  id: number
  user_id: number
  actor_id: number | null
  actor_name: string
  type: string
  target_type: string
  target_id: number
  preview: string
  read_at: string | null
  created_at: string
  count: number
}

export interface NotificationDto {
  id: number
  type: string
  actorId: number | null
  actorName: string
  targetType: string
  targetId: number
  preview: string
  read: boolean
  createdAt: string
  // 同一目标合并后的互动次数
  count: number
}

export interface NotifyInput {
  // 接收者
  userId: number
  // 触发者；自己操作自己时不产生通知
  actorId?: number | null
  actorName?: string
  type: string
  targetType: string
  targetId: number
  preview?: string
}

// 聚合窗口：点赞/回应 1 小时内合并；回复/评论/@ 3 分钟内合并。
// 未列出的类型（好友申请等）逐条通知，不做合并。
const AGGREGATE_WINDOWS_MS: Record<string, number> = {
  photo_like: 60 * 60 * 1000,
  wish_reaction: 60 * 60 * 1000,
  wish_reply: 3 * 60 * 1000,
  wish_mention: 3 * 60 * 1000,
  photo_comment: 3 * 60 * 1000,
}

const NOTIFICATION_COLUMNS =
  'id, user_id, actor_id, actor_name, type, target_type, target_id, preview, read_at, created_at, count'

export const toNotificationDto = (row: NotificationRow): NotificationDto => ({
  id: row.id,
  type: row.type,
  actorId: row.actor_id,
  actorName: row.actor_name,
  targetType: row.target_type,
  targetId: row.target_id,
  preview: row.preview,
  read: Boolean(row.read_at),
  createdAt: row.created_at,
  count: row.count ?? 1,
})

// 写入一条通知并推送给接收者；通知失败不影响主业务
export async function notify(env: AppEnv, input: NotifyInput): Promise<void> {
  if (!input.userId || input.userId === input.actorId) return

  try {
    const windowMs = AGGREGATE_WINDOWS_MS[input.type]
    if (windowMs) {
      // 只合并未读通知，已读后的新互动重新生成一条
      const existing = await env.db
        .prepare(
          `SELECT id, actor_id FROM notifications
           WHERE user_id = ? AND type = ? AND target_type = ? AND target_id = ?
             AND read_at IS NULL AND created_at >= ?
           ORDER BY id DESC LIMIT 1`,
        )
        .bind(
          input.userId,
          input.type,
          input.targetType,
          input.targetId,
          new Date(Date.now() - windowMs).toISOString(),
        )
        .first<{ id: number; actor_id: number | null }>()

      if (existing) {
        // 同一个人反复操作同一目标只保留一条，避免刷屏
        if ((existing.actor_id ?? null) === (input.actorId ?? null)) return

        const updated = await env.db
          .prepare(
            `UPDATE notifications
             SET actor_id = ?, actor_name = ?, preview = ?, count = count + 1, created_at = ?
             WHERE id = ?
             RETURNING ${NOTIFICATION_COLUMNS}`,
          )
          .bind(
            input.actorId ?? null,
            input.actorName ?? '',
            input.preview ?? '',
            new Date().toISOString(),
            existing.id,
          )
          .first<NotificationRow>()

        if (!updated) return
        env.broadcast({
          type: 'notification',
          action: 'updated',
          actor: input.actorId ?? null,
          userIds: [input.userId],
          data: { notification: toNotificationDto(updated) },
        })
        return
      }
    }

    const row = await env.db
      .prepare(
        `INSERT INTO notifications (user_id, actor_id, actor_name, type, target_type, target_id, preview)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         RETURNING ${NOTIFICATION_COLUMNS}`,
      )
      .bind(
        input.userId,
        input.actorId ?? null,
        input.actorName ?? '',
        input.type,
        input.targetType,
        input.targetId,
        input.preview ?? '',
      )
      .first<NotificationRow>()

    if (!row) return
    env.broadcast({
      type: 'notification',
      action: 'created',
      actor: input.actorId ?? null,
      userIds: [input.userId],
      data: { notification: toNotificationDto(row) },
    })
  } catch (error) {
    // 通知属于旁路能力，失败只记日志
    console.error('[notification] 写入失败', error)
  }
}

export type { RealtimeEvent }
