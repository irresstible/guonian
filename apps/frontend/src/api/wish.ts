// 许愿墙接口：游客可读，登录后可发布/编辑/删除自己的祝福
import { apiRequest } from './http'

export interface WishReplyDto {
  id: number
  // 回复时的昵称快照
  name: string
  content: string
  createdAt: string
  // 指向的楼层 id：null 表示根楼层
  parentId: number | null
  // 回复者账号
  author: string | null
  authorId: number
  avatarUrl: string | null
  // 回复附带的动图地址
  imageUrl: string | null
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
  // 祝福附带的动图地址
  imageUrl: string | null
  // 是否匿名发布：匿名祝福不在列表暴露发布者
  isAnonymous: boolean
  // 当前登录用户是否就是发布者
  mine?: boolean
  // 表情回应：key 为表情，value 为累计数量
  reactionCounts?: Record<string, number>
  // 当前用户已回应的表情
  myReactions?: string[]
  replies: WishReplyDto[]
}

// 表情回应结果：reacted 表示本次是新增还是取消
export interface WishReactionResult {
  ok: true
  reaction: string
  reacted: boolean
  counts: Record<string, number>
}

// 弹幕条目：只包含飘屏需要的字段
export interface DanmakuWishDto {
  id: number
  name: string
  content: string
}

export interface DanmakuResult {
  ok: true
  latestId: number
  wishes: DanmakuWishDto[]
}

export interface WishPage {
  ok: true
  wishes: WishDto[]
  // 祝福总数：分页器据此计算页数
  total?: number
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
  options: { limit?: number; offset?: number; sort?: WishSort; fresh?: boolean } = {},
): Promise<WishPage> => {
  const params = new URLSearchParams()
  params.set('limit', String(options.limit ?? 100))
  if (options.offset) params.set('offset', String(options.offset))
  if (options.sort) params.set('sort', options.sort)
  // 实时刷新时附加时间戳，跳过边缘缓存拿最新数据
  if (options.fresh) params.set('_rt', String(Date.now()))
  return apiRequest<WishPage>(`/wishes?${params.toString()}`)
}

export const fetchMyWishes = (): Promise<{ ok: true; wishes: WishDto[] }> =>
  apiRequest<{ ok: true; wishes: WishDto[] }>('/wishes/mine')

export const fetchMyReplies = (): Promise<{ ok: true; replies: MyReplyDto[] }> =>
  apiRequest<{ ok: true; replies: MyReplyDto[] }>('/wishes/replies/mine')

// 发布/回复走 multipart，便于同时携带文字与动图附件
export const createWish = (
  content: string,
  image?: File | null,
  anonymous = false,
): Promise<{ ok: true; wish: WishDto }> => {
  const form = new FormData()
  form.set('content', content)
  form.set('anonymous', anonymous ? '1' : '0')
  if (image) form.set('image', image)
  return apiRequest<{ ok: true; wish: WishDto }>('/wishes', { method: 'POST', body: form })
}

export const editWish = (id: number, content: string): Promise<{ ok: true; wish: WishDto }> =>
  apiRequest<{ ok: true; wish: WishDto }>(`/wishes/${id}`, {
    method: 'PATCH',
    body: { content },
  })

export const deleteWish = (id: number): Promise<{ ok: true }> =>
  apiRequest<{ ok: true }>(`/wishes/${id}`, { method: 'DELETE' })

// 表情回应：再次点击同一表情即取消
export const toggleWishReaction = (
  wishId: number,
  reaction: string,
): Promise<WishReactionResult> =>
  apiRequest<WishReactionResult>(`/wishes/${wishId}/reactions`, {
    method: 'POST',
    body: { reaction },
  })

export const createReply = (
  wishId: number,
  content: string,
  image?: File | null,
  // 指向的楼层：传了即作为该楼的子回复（多层楼）
  parentId?: number | null,
): Promise<{ ok: true; reply: WishReplyDto }> => {
  const form = new FormData()
  form.set('content', content)
  if (parentId) form.set('parentId', String(parentId))
  if (image) form.set('image', image)
  return apiRequest<{ ok: true; reply: WishReplyDto }>(`/wishes/${wishId}/replies`, {
    method: 'POST',
    body: form,
  })
}

export const deleteReply = (wishId: number, replyId: number): Promise<{ ok: true }> =>
  apiRequest<{ ok: true }>(`/wishes/${wishId}/replies/${replyId}`, { method: 'DELETE' })

// 祝福弹幕：after 传上次看到的最大 id，首次传 0 仅获取基线
export const fetchDanmaku = (after: number): Promise<DanmakuResult> =>
  apiRequest<DanmakuResult>(`/wishes/danmaku?after=${after}`)
