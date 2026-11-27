// 许愿墙接口：游客可读，登录后可发布/编辑/删除自己的祝福
import { apiRequest } from './http'

export interface WishReplyDto {
  id: number
  // 回复时的昵称快照
  name: string
  content: string
  createdAt: string
  // 回复者账号
  author: string | null
  authorId: number
  avatarUrl: string | null
}

export interface WishDto {
  id: number
  // 发布时的昵称快照
  name: string
  content: string
  createdAt: string
  ownerId: number | null
  // 发布者账号
  owner: string | null
  avatarUrl: string | null
  replies: WishReplyDto[]
}

export const fetchWishes = (): Promise<{ ok: true; wishes: WishDto[] }> =>
  apiRequest<{ ok: true; wishes: WishDto[] }>('/wishes?limit=100')

export const createWish = (content: string): Promise<{ ok: true; wish: WishDto }> =>
  apiRequest<{ ok: true; wish: WishDto }>('/wishes', { method: 'POST', body: { content } })

export const editWish = (id: number, content: string): Promise<{ ok: true; wish: WishDto }> =>
  apiRequest<{ ok: true; wish: WishDto }>(`/wishes/${id}`, {
    method: 'PATCH',
    body: { content },
  })

export const deleteWish = (id: number): Promise<{ ok: true }> =>
  apiRequest<{ ok: true }>(`/wishes/${id}`, { method: 'DELETE' })

export const createReply = (
  wishId: number,
  content: string,
): Promise<{ ok: true; reply: WishReplyDto }> =>
  apiRequest<{ ok: true; reply: WishReplyDto }>(`/wishes/${wishId}/replies`, {
    method: 'POST',
    body: { content },
  })

export const deleteReply = (wishId: number, replyId: number): Promise<{ ok: true }> =>
  apiRequest<{ ok: true }>(`/wishes/${wishId}/replies/${replyId}`, { method: 'DELETE' })
