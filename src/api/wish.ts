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

export interface WishPage {
  ok: true
  wishes: WishDto[]
  hasMore?: boolean
}

export type WishSort = 'latest' | 'hot'

// 我发出的回复：用户中心「我的回复」使用
export interface MyReplyDto {
  id: number
  wishId: number
  content: string
  createdAt: string
  wishContent: string
  wishOwnerId: number | null
}

export const fetchWishes = (
  options: { limit?: number; offset?: number; sort?: WishSort } = {},
): Promise<WishPage> => {
  const params = new URLSearchParams()
  params.set('limit', String(options.limit ?? 100))
  if (options.offset) params.set('offset', String(options.offset))
  if (options.sort) params.set('sort', options.sort)
  return apiRequest<WishPage>(`/wishes?${params.toString()}`)
}

export const fetchMyWishes = (): Promise<{ ok: true; wishes: WishDto[] }> =>
  apiRequest<{ ok: true; wishes: WishDto[] }>('/wishes/mine')

export const fetchMyReplies = (): Promise<{ ok: true; replies: MyReplyDto[] }> =>
  apiRequest<{ ok: true; replies: MyReplyDto[] }>('/wishes/replies/mine')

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
