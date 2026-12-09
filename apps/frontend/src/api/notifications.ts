// 站内通知接口：列表、未读数与已读标记
import { apiRequest } from './http'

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

export const fetchNotifications = (
  before?: number,
): Promise<{ ok: true; notifications: NotificationDto[]; unread: number }> =>
  apiRequest<{ ok: true; notifications: NotificationDto[]; unread: number }>(
    `/notifications${before ? `?before=${before}` : ''}`,
  )

export const markNotificationsRead = (
  payload: { all?: boolean; ids?: number[] } = { all: true },
): Promise<{ ok: true }> =>
  apiRequest<{ ok: true }>('/notifications/read', { method: 'POST', body: payload })
