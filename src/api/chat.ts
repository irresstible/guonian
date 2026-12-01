// 聊天与好友接口：好友申请、会话消息、已读进度
import { apiRequest } from './http'

export interface ChatReactionDto {
  emoji: string
  count: number
  mine: boolean
}

export type ChatMessageKindDto = 'text' | 'image' | 'sticker'

export interface ChatReplyPreviewDto {
  id: number
  senderId: number
  content: string
  kind: ChatMessageKindDto
  revoked: boolean
  imageUrl: string | null
}

export interface MessageDto {
  id: number
  senderId: number
  receiverId: number
  content: string
  createdAt: string
  reactions?: ChatReactionDto[]
  // 消息类型，缺省按文本处理
  kind?: ChatMessageKindDto
  // 是否已撤回
  revoked?: boolean
  // 图片消息地址
  imageUrl?: string | null
  // 引用回复的摘要
  replyTo?: ChatReplyPreviewDto | null
  // @提及的用户 id
  mentions?: number[]
  // 自己发出的消息对方是否已读
  read?: boolean
  // 客户端幂等键
  clientId?: string | null
}

export interface FriendOverviewDto {
  id: number
  account: string
  name: string
  unread: number
  pinned?: boolean
  muted?: boolean
  lastReadId?: number
  lastMessage: MessageDto | null
}

export interface FriendProfileDto {
  id: number
  account: string
  name: string
  signature: string
  avatarUrl: string | null
  friendSince: string
  joinedAt: string
  wishCount: number
  photoCount: number
}

export interface FriendRequestDto {
  id: number
  from: string
  fromName: string
  to: string
  time: string
}

interface FriendsResponse {
  ok: true
  friends: FriendOverviewDto[]
}

export const fetchChatOverview = (): Promise<FriendsResponse> =>
  apiRequest<FriendsResponse>('/friends')

export const deleteFriend = (friendId: number): Promise<{ ok: true }> =>
  apiRequest<{ ok: true }>(`/friends/${friendId}`, { method: 'DELETE' })

// 好友资料卡：仅好友关系可读取
export const fetchFriendProfile = (
  friendId: number,
): Promise<{ ok: true; profile: FriendProfileDto }> =>
  apiRequest<{ ok: true; profile: FriendProfileDto }>(`/friends/${friendId}/profile`)

export interface FetchMessagesOptions {
  // 增量轮询：只取该 id 之后的新消息
  since?: number
  // 历史分页：取该 id 之前的更早消息
  before?: number
}

export const fetchMessages = (
  friendId: number,
  options: FetchMessagesOptions = {},
): Promise<{ ok: true; messages: MessageDto[]; peerLastReadId?: number; hasMore: boolean }> => {
  const params = new URLSearchParams()
  if (options.since && options.since > 0) params.set('since', String(options.since))
  if (options.before && options.before > 0) params.set('before', String(options.before))
  const query = params.toString()
  return apiRequest<{
    ok: true
    messages: MessageDto[]
    peerLastReadId?: number
    hasMore: boolean
  }>(`/friends/${friendId}/messages${query ? `?${query}` : ''}`)
}

// 发送消息：图片走 multipart，文本/贴纸/引用走 JSON
export interface SendMessagePayload {
  content?: string
  image?: File | null
  sticker?: string
  replyToId?: number | null
  // 客户端幂等键：弱网重试时避免重复入库
  clientId?: string
}

export const sendChatMessage = (
  friendId: number,
  payload: SendMessagePayload | string,
): Promise<{ ok: true; message: MessageDto }> => {
  const input: SendMessagePayload = typeof payload === 'string' ? { content: payload } : payload

  if (input.image) {
    const form = new FormData()
    if (input.content) form.set('content', input.content)
    if (input.replyToId) form.set('replyToId', String(input.replyToId))
    if (input.clientId) form.set('clientId', input.clientId)
    form.set('image', input.image, input.image.name || 'chat.webp')
    return apiRequest<{ ok: true; message: MessageDto }>(`/friends/${friendId}/messages`, {
      method: 'POST',
      body: form,
    })
  }

  return apiRequest<{ ok: true; message: MessageDto }>(`/friends/${friendId}/messages`, {
    method: 'POST',
    body: {
      content: input.content ?? '',
      sticker: input.sticker,
      replyToId: input.replyToId ?? undefined,
      clientId: input.clientId,
    },
  })
}

// 撤回消息：本人发出后 2 分钟内可撤回
export const revokeMessage = (messageId: number): Promise<{ ok: true }> =>
  apiRequest<{ ok: true }>(`/messages/${messageId}`, { method: 'DELETE' })

// 会话内搜索
export const searchMessages = (
  friendId: number,
  keyword: string,
): Promise<{ ok: true; messages: MessageDto[] }> =>
  apiRequest<{ ok: true; messages: MessageDto[] }>(
    `/friends/${friendId}/search?q=${encodeURIComponent(keyword)}`,
  )

// 正在输入：只广播给对方，不落库
export const sendTyping = (friendId: number): Promise<{ ok: true }> =>
  apiRequest<{ ok: true }>(`/friends/${friendId}/typing`, { method: 'POST' })

// 拍一拍：纯实时事件
export const nudgeFriend = (friendId: number): Promise<{ ok: true }> =>
  apiRequest<{ ok: true }>(`/friends/${friendId}/nudge`, { method: 'POST' })

export const toggleFriendPin = (friendId: number): Promise<{ ok: true; pinned: boolean }> =>
  apiRequest<{ ok: true; pinned: boolean }>(`/friends/${friendId}/pin`, { method: 'POST' })

export const toggleFriendMute = (friendId: number): Promise<{ ok: true; muted: boolean }> =>
  apiRequest<{ ok: true; muted: boolean }>(`/friends/${friendId}/mute`, { method: 'POST' })

// 消息表情回应：再次请求即取消
export const toggleMessageReaction = (
  messageId: number,
  emoji: string,
): Promise<{ ok: true; reactions: ChatReactionDto[] }> =>
  apiRequest<{ ok: true; reactions: ChatReactionDto[] }>(`/messages/${messageId}/reactions`, {
    method: 'POST',
    body: { emoji },
  })

export const markChatRead = (friendId: number, lastMessageId: number): Promise<{ ok: true }> =>
  apiRequest<{ ok: true }>(`/friends/${friendId}/read`, {
    method: 'POST',
    body: { lastMessageId },
  })

export const fetchFriendRequests = (): Promise<{ ok: true; requests: FriendRequestDto[] }> =>
  apiRequest<{ ok: true; requests: FriendRequestDto[] }>('/friend-requests')

export const sendFriendRequest = (account: string): Promise<{ ok: true }> =>
  apiRequest<{ ok: true }>('/friend-requests', { method: 'POST', body: { account } })

export const acceptFriendRequest = (
  id: number,
): Promise<{ ok: true; friend: { id: number; account: string; name: string } | null }> =>
  apiRequest<{ ok: true; friend: { id: number; account: string; name: string } | null }>(
    `/friend-requests/${id}/accept`,
    { method: 'POST' },
  )

export const rejectFriendRequest = (id: number): Promise<{ ok: true }> =>
  apiRequest<{ ok: true }>(`/friend-requests/${id}/reject`, { method: 'POST' })
